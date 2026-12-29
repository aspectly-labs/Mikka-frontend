import { createContext, useContext, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot, Environment } from '@mikka/client'
import { Modal, SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel } from './ContextPanel'
import { Icon, type OpenView } from './controls'

type ConversationPaneContextValue = {
  open?: OpenView
  selectedWorkerStepId: string | null
  selectWorkerStep: (stepId: string | null) => void
}

const ConversationPaneContext = createContext<ConversationPaneContextValue>({
  selectedWorkerStepId: null,
  selectWorkerStep: () => {},
})

export function useConversationPane() {
  return useContext(ConversationPaneContext)
}

function readInspectorPreference(storageKey: string): boolean {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved === 'open') return true
    if (saved === 'closed') return false
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
  }
  return matchMedia('(min-width: 1360px)').matches
}

type ConversationPanesProps = {
  scope: string
  owner: string
  bot?: Bot
  threadId?: string
  environments: Environment[]
  narrow: boolean
  conversation: (key: string) => ReactNode
  open: OpenView
}

export function ConversationPanes({
  scope,
  owner,
  bot,
  threadId,
  environments,
  narrow,
  conversation,
  open,
}: ConversationPanesProps) {
  const { t } = useTranslation('shell')
  const storageKey = scope + ':inspector'
  const [desktopOpen, setDesktopOpen] = useState(() => readInspectorPreference(storageKey))
  const [mobileOpen, setMobileOpen] = useState(false)
  const [selectedWorkerStepId, setSelectedWorkerStepId] = useState<string | null>(null)
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setSelectedWorkerStepId(null)
  }
  const openInspector = narrow ? mobileOpen : desktopOpen

  function toggleInspector() {
    if (narrow) {
      setMobileOpen((prev) => {
        if (prev) setSelectedWorkerStepId(null)
        return !prev
      })
      return
    }
    const next = !desktopOpen
    setDesktopOpen(next)
    if (!next) setSelectedWorkerStepId(null)
    try {
      localStorage.setItem(storageKey, next ? 'open' : 'closed')
    } catch {
      // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
    }
  }

  function selectWorkerStep(stepId: string | null) {
    setSelectedWorkerStepId(stepId)
    if (!stepId) return
    if (narrow) {
      setMobileOpen(true)
      return
    }
    if (!desktopOpen) {
      setDesktopOpen(true)
      try {
        localStorage.setItem(storageKey, 'open')
      } catch {
        // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
      }
    }
  }

  const panel = (
    <ContextPanel
      scope={scope}
      bot={bot}
      threadId={threadId}
      environments={environments}
      open={open}
      selectedWorkerStepId={selectedWorkerStepId}
      onCloseWorkerStep={() => setSelectedWorkerStepId(null)}
    />
  )
  const content = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center justify-end px-2 py-1" data-context-toggle>
        <Icon label={t('Thread context')} pressed={openInspector} action={toggleInspector}>
          <PanelRight aria-hidden="true" />
        </Icon>
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{conversation(owner)}</div>
    </div>
  )

  return (
    <ConversationPaneContext value={{ open, selectedWorkerStepId, selectWorkerStep }}>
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
          }}
        >
          {panel}
        </Modal>
      )}
    </ConversationPaneContext>
  )
}
