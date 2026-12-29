import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import type { Bot, Environment } from '@mikka/client'
import { Modal, SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel, useContextPanelState, WorkAreaArtifacts } from './ContextPanel'
import { Icon, type OpenView } from './controls'
import { artifactToWorkAreaTab } from './WorkAreaTabs'
import type { ArtifactListRow } from './InspectorFilesTab'
import { INSPECTOR_TAB_ID, type WorkAreaTab } from './workAreaModel'

type ConversationPaneContextValue = {
  open?: OpenView
  selectedWorkerStepId: string | null
  selectWorkerStep: (stepId: string | null) => void
  inspectorOpen?: boolean
  toggleInspector?: () => void
  openArtifact?: (artifact: ArtifactListRow) => void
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
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'open') return true
    if (saved === 'closed') return false
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
  }
  return defaultOpen
}

type ConversationPanesProps = {
  scope: string
  owner: string
  active: boolean
  trackEdits: (owner: string, tabs: WorkAreaTab[]) => void
  bot?: Bot
  threadId?: string
  inspectPull?: boolean
  environments: Environment[]
  narrow: boolean
  conversation: (key: string) => ReactNode
  open: OpenView
}

function saveInspectorPreference(storageKey: string, open: boolean) {
  try {
    localStorage.setItem(storageKey, open ? 'open' : 'closed')
  } catch {
    // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
  }
}

export function ConversationPanes(p: ConversationPanesProps) {
  const { scope, owner, active, trackEdits, bot, threadId, environments, narrow, conversation, open } = p
  const isThread = Boolean(threadId)
  const storageKey = isThread ? scope + ':thread-inspector' : scope + ':inspector'
  const [desktopOpen, setDesktopOpen] = useState(() =>
    readInspectorPreference(storageKey, !isThread && matchMedia('(min-width: 1360px)').matches),
  )
  const [mobileOpen, setMobileOpen] = useState(false)
  const [selectedWorkerStepId, setSelectedWorkerStepId] = useState<string | null>(null)
  const [openedForStep, setOpenedForStep] = useState(false)
  const openInspector =
    active &&
    (narrow
      ? mobileOpen || Boolean(selectedWorkerStepId)
      : desktopOpen || (openedForStep && Boolean(selectedWorkerStepId)))

  function toggleInspector() {
    const next = !openInspector
    setOpenedForStep(false)
    if (!next) setSelectedWorkerStepId(null)
    if (narrow) {
      setMobileOpen(next)
      return
    }
    setDesktopOpen(next)
    saveInspectorPreference(storageKey, next)
  }

  function selectWorkerStep(stepId: string | null) {
    setSelectedWorkerStepId(stepId)
    if (!stepId) {
      setOpenedForStep(false)
      return
    }
    if (narrow) setMobileOpen(true)
    if (!openInspector) setOpenedForStep(true)
  }

  function closeWorkerStep() {
    setSelectedWorkerStepId(null)
    if (openedForStep) {
      setOpenedForStep(false)
      if (narrow) setMobileOpen(false)
    }
  }

  const state = useContextPanelState(scope, openInspector && !selectedWorkerStepId, threadId, bot)
  // A draft can keep this owner mounted between visits. Consume each PR entry
  // before mounting readers, then leave the inspector under manual control.
  const pullEntry = useLocation({
    select: (location) => (active && p.inspectPull ? location.state.__TSR_key : null),
  })
  const [handledPull, setHandledPull] = useState<typeof pullEntry>(null)
  if (pullEntry !== handledPull) {
    setHandledPull(pullEntry)
    if (pullEntry !== null) {
      if (narrow) setMobileOpen(true)
      else setDesktopOpen(true)
      setSelectedWorkerStepId(null)
      setOpenedForStep(false)
      state.dispatchWorkArea({ type: 'select', id: INSPECTOR_TAB_ID })
    }
  }
  function openArtifact(artifact: ArtifactListRow) {
    setSelectedWorkerStepId(null)
    setOpenedForStep(false)
    if (narrow) setMobileOpen(true)
    else setDesktopOpen(true)
    state.dispatchWorkArea({ type: 'open', tab: artifactToWorkAreaTab(artifact) })
  }
  const { tabs } = state.workArea
  useLayoutEffect(() => trackEdits(owner, tabs), [owner, tabs, trackEdits])
  useLayoutEffect(() => () => trackEdits(owner, []), [owner, trackEdits])
  const panel = (
    <ContextPanel
      key={pullEntry}
      state={state}
      scope={scope}
      bot={bot}
      threadId={threadId}
      environments={environments}
      open={open}
      selectedWorkerStepId={selectedWorkerStepId}
      stepAction={narrow ? (mobileOpen && !openedForStep ? 'back' : 'none') : 'close'}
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
      }}
    >
      <WorkAreaArtifacts key={state.workArea.resetKey} scope={scope} state={state} active={active} />
      {active && (
        <VisibleConversation
          scope={scope}
          queryKey={threadId ? [scope, 'thread', threadId] : [scope, 'chat', bot?.id]}
          hasEdits={tabs.some((tab) => tab.kind === 'artifact' && tab.edit)}
          narrow={narrow}
          inspector={openInspector ? panel : null}
          close={() => {
            setMobileOpen(false)
            setSelectedWorkerStepId(null)
            setOpenedForStep(false)
          }}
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
  queryKey: readonly unknown[]
  hasEdits: boolean
  narrow: boolean
  inspector: ReactNode
  close: () => void
  children: ReactNode
}) {
  const { t } = useTranslation('shell')
  const source = useQuery({ queryKey, enabled: false })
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
