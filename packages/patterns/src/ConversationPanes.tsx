import { useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot, Environment } from '@mikka/client'
import { Modal, SplitView } from '@mikka/ui'
import { PanelRight } from 'lucide-react'
import { ContextPanel } from './ContextPanel'
import { Icon, type OpenView } from './controls'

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
  workspaceId: string
  owner: string
  bot?: Bot
  threadId?: string
  environments: Environment[]
  narrow: boolean
  selection: RefObject<number>
  sideRequest?: { seq: number; target: string }
  inspectorOpen?: boolean
  onToggleInspector?: () => void
  conversation: (key: string) => ReactNode
  open: OpenView
  title: (view: string) => string
  create: () => void
  onStartThread?: (environmentId: string) => void
}

export function ConversationPanes({
  scope,
  owner,
  bot,
  threadId,
  environments,
  narrow,
  inspectorOpen,
  onToggleInspector,
  conversation,
  open,
}: ConversationPanesProps) {
  const { t } = useTranslation('shell')
  const storageKey = scope + ':inspector'
  const [desktopOpen, setDesktopOpen] = useState(() => readInspectorPreference(storageKey))
  const [mobileOpen, setMobileOpen] = useState(false)
  const openInspector = inspectorOpen ?? (narrow ? mobileOpen : desktopOpen)

  function toggleInspector() {
    if (onToggleInspector) {
      onToggleInspector()
      return
    }
    if (narrow) {
      setMobileOpen((prev) => !prev)
      return
    }
    const next = !desktopOpen
    setDesktopOpen(next)
    try {
      localStorage.setItem(storageKey, next ? 'open' : 'closed')
    } catch {
      // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
    }
  }

  function closeMobileInspector() {
    if (onToggleInspector) {
      if (openInspector) onToggleInspector()
      return
    }
    setMobileOpen(false)
  }

  const panel = (
    <ContextPanel scope={scope} bot={bot} threadId={threadId} environments={environments} open={open} />
  )
  const content = (
    <div className="flex h-full min-h-0 flex-col">
      {!onToggleInspector && (
        <div className="flex shrink-0 items-center justify-end px-2 py-1" data-context-toggle>
          <Icon label={t('Thread context')} pressed={openInspector} action={toggleInspector}>
            <PanelRight aria-hidden="true" />
          </Icon>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col">{conversation(owner)}</div>
    </div>
  )

  if (narrow) {
    return (
      <>
        {content}
        {openInspector && (
          <Modal
            side="right"
            title={t('Thread inspector')}
            closeLabel={t('Close')}
            close={closeMobileInspector}
          >
            {panel}
          </Modal>
        )}
      </>
    )
  }

  return (
    <SplitView
      primary="conversation"
      resizeLabel={t('Resize details')}
      storageKey={scope + ':inspector:width'}
      detail={openInspector ? panel : undefined}
    >
      {content}
    </SplitView>
  )
}
