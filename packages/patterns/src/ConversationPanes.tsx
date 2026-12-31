import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { chatQuery, threadQuery } from './conversationQueries'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import type { Environment } from '@mikka/client'
import { Modal, SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel, useContextPanelState, type WorkAreaOwner } from './ContextPanel'
import { Icon, type OpenView } from './controls'
import { readStorage, writeStorage } from './desktopMenuCommands'
import { artifactToWorkAreaTab } from './WorkAreaTabs'
import {
  INSPECTOR_TAB_ID,
  type ArtifactListRow,
  type InspectorTabId,
  type PaneCommandHandlers,
} from './workAreaModel'

type ConversationPaneContextValue = {
  open?: OpenView
  selectedWorkerStepId: string | null
  selectWorkerStep: (stepId: string | null) => void
  inspectorOpen?: boolean
  toggleInspector?: () => void
  openArtifact?: (artifact: ArtifactListRow) => void
  registerStop?: (fn?: () => void) => void
}

const ConversationPaneContext = createContext<ConversationPaneContextValue>({
  selectedWorkerStepId: null,
  selectWorkerStep: () => {},
})

export function useConversationPane() {
  return useContext(ConversationPaneContext)
}

export function InspectorToggleButton() {
  const { t } = useTranslation('shell')
  const { inspectorOpen, toggleInspector } = useConversationPane()
  if (!toggleInspector) return null
  return (
    <div className="shrink-0" data-context-toggle>
      <Icon label={t('Thread context')} pressed={Boolean(inspectorOpen)} action={toggleInspector}>
        <PanelRight aria-hidden="true" />
      </Icon>
    </div>
  )
}

function readInspectorPreference(storageKey: string, defaultOpen: boolean): boolean {
  const saved = readStorage(storageKey)
  return saved === 'open' ? true : saved === 'closed' ? false : defaultOpen
}

type ConversationPanesProps = WorkAreaOwner & {
  workspaceId: string
  inspectPull?: boolean
  environments: Environment[]
  narrow: boolean
  conversation: (key: string) => ReactNode
  open: OpenView
  commandBridge?: RefObject<PaneCommandHandlers>
}

function usePaneCommandBridge(
  active: boolean,
  commandBridge: RefObject<PaneCommandHandlers> | undefined,
  toggleInspector: () => void,
  selectInspectorTab: (tab: InspectorTabId) => void,
) {
  const stopRef = useRef<(() => void) | undefined>(undefined)
  const ownedToggleRef = useRef<(() => void) | undefined>(undefined)
  const latestHandlers = useRef({ toggleInspector, selectInspectorTab })
  latestHandlers.current = { toggleInspector, selectInspectorTab }
  const registerStop = useCallback(
    (fn?: () => void) => {
      stopRef.current = fn
      if (
        commandBridge &&
        ownedToggleRef.current &&
        commandBridge.current.toggleInspector === ownedToggleRef.current
      ) {
        commandBridge.current.stopActive = fn
      }
    },
    [commandBridge],
  )
  useEffect(() => {
    if (!active || !commandBridge) return
    const toggle = () => latestHandlers.current.toggleInspector()
    const selectTab = (tab: InspectorTabId) => latestHandlers.current.selectInspectorTab(tab)
    ownedToggleRef.current = toggle
    commandBridge.current = {
      toggleInspector: toggle,
      selectInspectorTab: selectTab,
      stopActive: stopRef.current,
    }
    return () => {
      ownedToggleRef.current = undefined
      if (commandBridge.current.toggleInspector === toggle) commandBridge.current = {}
    }
  }, [active, commandBridge])
  return registerStop
}

export function useInspectorState(storageKey: string, isThread: boolean, active: boolean, narrow: boolean) {
  const [desktopOpen, setDesktopOpen] = useState(() =>
    readInspectorPreference(storageKey, !isThread && matchMedia('(min-width: 1360px)').matches),
  )
  const [mobileOpen, setMobileOpen] = useState(false)
  const [selectedWorkerStepId, setSelectedWorkerStepId] = useState<string | null>(null)
  const [openedForStep, setOpenedForStep] = useState(false)
  const [requestedTab, setRequestedTab] = useState<{ tab: InspectorTabId; seq: number } | null>(null)
  const tabSeqRef = useRef(0)
  const openInspector =
    active &&
    (narrow
      ? mobileOpen || Boolean(selectedWorkerStepId)
      : desktopOpen || (openedForStep && Boolean(selectedWorkerStepId)))

  const setOpenMode = (next: boolean, persist = false) => {
    if (narrow) setMobileOpen(next)
    else {
      setDesktopOpen(next)
      if (persist) writeStorage(storageKey, next ? 'open' : 'closed')
    }
  }
  const toggleInspector = () => {
    const next = !openInspector
    setOpenedForStep(false)
    setRequestedTab(null)
    if (!next) setSelectedWorkerStepId(null)
    setOpenMode(next, true)
  }
  const selectWorkerStep = (stepId: string | null) => {
    setSelectedWorkerStepId(stepId)
    if (!stepId) return setOpenedForStep(false)
    if (narrow) setMobileOpen(true)
    if (!openInspector) setOpenedForStep(true)
  }
  const closeWorkerStep = () => {
    setSelectedWorkerStepId(null)
    if (!openedForStep) return
    setOpenedForStep(false)
    if (narrow) setMobileOpen(false)
  }
  const resetToInspector = (persist = false) => {
    setSelectedWorkerStepId(null)
    setOpenedForStep(false)
    setRequestedTab(null)
    setOpenMode(true, persist)
  }
  const requestInspectorTab = (tab: InspectorTabId) => {
    resetToInspector(true)
    setRequestedTab({ tab, seq: ++tabSeqRef.current })
  }
  const closeDrawer = () => {
    setMobileOpen(false)
    setSelectedWorkerStepId(null)
    setOpenedForStep(false)
    setRequestedTab(null)
  }
  return {
    mobileOpen,
    selectedWorkerStepId,
    openedForStep,
    requestedTab,
    requestInspectorTab,
    openInspector,
    toggleInspector,
    selectWorkerStep,
    closeWorkerStep,
    resetToInspector,
    closeDrawer,
  }
}

export function ConversationPanes(p: ConversationPanesProps) {
  const { scope, owner, active, bot, threadId, environments, narrow, conversation, open, commandBridge } = p
  const isThread = Boolean(threadId)
  const storageKey = isThread ? scope + ':thread-inspector' : scope + ':inspector'
  const inspector = useInspectorState(storageKey, isThread, active, narrow)
  const {
    mobileOpen,
    selectedWorkerStepId,
    openedForStep,
    requestedTab,
    requestInspectorTab,
    openInspector,
    toggleInspector,
    selectWorkerStep,
    closeWorkerStep,
    resetToInspector,
    closeDrawer,
  } = inspector
  const state = useContextPanelState(p, openInspector && !selectedWorkerStepId)
  const selectInspectorTab = (tab: InspectorTabId) => {
    requestInspectorTab(tab)
    state.dispatchWorkArea({ type: 'select', id: INSPECTOR_TAB_ID })
  }
  const registerStop = usePaneCommandBridge(active, commandBridge, toggleInspector, selectInspectorTab)

  // A draft can keep this owner mounted between visits. Consume each PR entry
  // before mounting readers, then leave the inspector under manual control.
  const pullEntry = useLocation({
    select: (location) => (active && p.inspectPull ? location.state.__TSR_key : null),
  })
  const [handledPull, setHandledPull] = useState<typeof pullEntry>(null)
  if (pullEntry !== handledPull) {
    setHandledPull(pullEntry)
    if (pullEntry !== null) {
      resetToInspector()
      state.dispatchWorkArea({ type: 'select', id: INSPECTOR_TAB_ID })
    }
  }
  const openArtifact = (artifact: ArtifactListRow) => {
    resetToInspector()
    state.dispatchWorkArea({ type: 'open', tab: artifactToWorkAreaTab(artifact) })
  }
  const panel = (
    <ContextPanel
      key={pullEntry}
      state={state}
      workspaceId={p.workspaceId}
      scope={scope}
      bot={bot}
      threadId={threadId}
      environments={environments}
      open={open}
      selectedWorkerStepId={selectedWorkerStepId}
      stepAction={narrow ? (mobileOpen && !openedForStep ? 'back' : 'none') : 'close'}
      requestedTab={requestedTab}
      onCloseWorkerStep={closeWorkerStep}
      onSelectWorker={selectWorkerStep}
    />
  )

  return (
    <ConversationPaneContext
      value={{
        open,
        openArtifact,
        selectedWorkerStepId,
        selectWorkerStep,
        inspectorOpen: openInspector,
        toggleInspector,
        registerStop,
      }}
    >
      {active && (
        <VisibleConversation
          scope={scope}
          queryKey={threadId ? [scope, 'thread', threadId] : [scope, 'chat', bot?.id]}
          hasEdits={state.workArea.tabs.some((tab) => tab.kind === 'artifact' && tab.edit)}
          narrow={narrow}
          inspector={openInspector ? panel : null}
          close={closeDrawer}
        >
          {conversation(owner)}
        </VisibleConversation>
      )}
    </ConversationPaneContext>
  )
}

// Remount this observer with the conversation. The active thread or chat screen
// fetches access. Keep both document names and content out of the panel until then.
function VisibleConversation({
  scope,
  queryKey,
  hasEdits,
  narrow,
  inspector,
  close,
  children,
}: {
  scope: string
  queryKey: readonly [string, 'thread' | 'chat', string | undefined]
  hasEdits: boolean
  narrow: boolean
  inspector: ReactNode
  close: () => void
  children: ReactNode
}) {
  const { t } = useTranslation('shell')
  const query = queryKey[1] === 'thread' ? threadQuery(scope, queryKey[2]) : chatQuery(scope, queryKey[2])
  const source = useQuery<unknown>({ ...query, enabled: false })
  const panel =
    !hasEdits || (source.isSuccess && source.isFetchedAfterMount) ? (
      inspector
    ) : (
      <aside data-slot="context-panel" aria-label={t('Context')} className="p-3">
        <p role="status" className="text-xs text-muted-foreground">
          {source.error ? t('Thread unavailable', { ns: 'common' }) : t('Loading…', { ns: 'common' })}
        </p>
      </aside>
    )
  return (
    <>
      <SplitView
        primary="conversation"
        resizeLabel={t('Resize details')}
        storageKey={scope + ':inspector:width'}
        detail={!narrow && inspector ? panel : undefined}
      >
        <div className="flex h-full min-h-0 flex-col">{children}</div>
      </SplitView>
      {narrow && inspector && (
        <Modal side="right" title={t('Thread inspector')} closeLabel={t('Close')} close={close}>
          {panel}
        </Modal>
      )}
    </>
  )
}
