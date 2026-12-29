import { createContext, useContext, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot, Environment } from '@mikka/client'
import { Modal, SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel, useContextPanelState, WorkAreaArtifacts } from './ContextPanel'
import { Icon, type OpenView } from './controls'

type ConversationPaneContextValue = {
  open?: OpenView
  selectedWorkerStepId: string | null
  selectWorkerStep: (stepId: string | null) => void
  inspectorOpen?: boolean
  toggleInspector?: () => void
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
  const { scope, owner, bot, threadId, environments, narrow, conversation, open } = p
  const { t } = useTranslation('shell')
  const isThread = Boolean(threadId)
  const storageKey = isThread ? scope + ':thread-inspector' : scope + ':inspector'
  const [desktopOpen, setDesktopOpen] = useState(
    () =>
      p.inspectPull ||
      readInspectorPreference(storageKey, !isThread && matchMedia('(min-width: 1360px)').matches),
  )
  const [mobileOpen, setMobileOpen] = useState(Boolean(p.inspectPull && narrow))
  const [selectedWorkerStepId, setSelectedWorkerStepId] = useState<string | null>(null)
  const [openedForStep, setOpenedForStep] = useState(false)
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setSelectedWorkerStepId(null)
    setOpenedForStep(false)
  }
  const openInspector = narrow
    ? mobileOpen || Boolean(selectedWorkerStepId)
    : desktopOpen || (openedForStep && Boolean(selectedWorkerStepId))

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
  const panel = (
    <ContextPanel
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
  const content = <div className="flex h-full min-h-0 flex-col">{conversation(owner)}</div>

  return (
    <ConversationPaneContext
      value={{ open, selectedWorkerStepId, selectWorkerStep, inspectorOpen: openInspector, toggleInspector }}
    >
      <WorkAreaArtifacts key={state.workArea.resetKey} scope={scope} state={state} />
      <SplitView
        primary="conversation"
        resizeLabel={t('Resize details')}
        storageKey={scope + ':inspector:width'}
        detail={!narrow && openInspector ? panel : undefined}
      >
        {content}
      </SplitView>
      {narrow && openInspector && (
        <Modal
          side="right"
          title={t('Thread inspector')}
          closeLabel={t('Close')}
          close={() => {
            setMobileOpen(false)
            setSelectedWorkerStepId(null)
            setOpenedForStep(false)
          }}
        >
          {panel}
        </Modal>
      )}
    </ConversationPaneContext>
  )
}
