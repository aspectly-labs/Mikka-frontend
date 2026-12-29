import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Clock3, ExternalLink } from 'lucide-react'
import { DeliverableAcceptButton } from './InboxItemForms'

const ACTION_LABELS = {
  open: 'Open',
  reply: 'Reply',
  snooze: 'Snooze 1 hour',
  dismiss: 'Mark done',
  reopen: 'Move to pending',
  reject: 'Dismiss',
  undo_reject: 'Undo dismiss',
  accept: 'Delegate to bot',
} as const

export function buildSecondaryButtons(
  t: ReturnType<typeof useTranslation<['shell', 'factory']>>['t'],
  item: InboxItem,
  tab: 'open' | 'done',
  busy: boolean,
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void,
  skipPrimary?: InboxItem['actions'][number],
): ReactNode[] {
  const buttons: ReactNode[] = []
  if (tab === 'open' && item.actions.includes('snooze') && skipPrimary !== 'snooze') {
    buttons.push(
      <Button
        key="snooze"
        variant="outline"
        title={t('Snooze 1 hour')}
        disabled={busy}
        onClick={() => onAction(item, 'snooze')}
      >
        <Clock3 aria-hidden="true" />
        {t('Later', { ns: 'factory' })}
      </Button>,
    )
  }
  if (tab === 'done' && item.actions.includes('reopen') && skipPrimary !== 'reopen') {
    buttons.push(
      <Button
        key="reopen"
        variant="outline"
        title={t('Move to pending')}
        disabled={busy}
        onClick={() => onAction(item, 'reopen')}
      >
        {t('Reopen', { ns: 'factory' })}
      </Button>,
    )
  }
  if (item.actions.includes('open') && skipPrimary !== 'open') {
    buttons.push(
      <Button key="open" variant="outline" disabled={busy} onClick={() => onAction(item, 'open')}>
        {t('Open thread', { ns: 'factory' })}
      </Button>,
    )
  }
  for (const action of item.actions) {
    if (action === 'snooze' || action === 'reopen' || action === 'open' || action === 'reply') continue
    if (action === skipPrimary) continue
    buttons.push(
      <Button key={action} variant="outline" disabled={busy} onClick={() => onAction(item, action)}>
        {t(ACTION_LABELS[action])}
      </Button>,
    )
  }
  return buttons
}

function resolveFallbackPrimary(
  item: InboxItem,
  tab: 'open' | 'done',
): InboxItem['actions'][number] | undefined {
  if (item.actions.includes('accept')) return 'accept'
  if (tab === 'done' && item.actions.includes('reopen')) return 'reopen'
  if (item.actions.includes('open')) return 'open'
  if (item.actions.includes('dismiss')) return 'dismiss'
  return undefined
}

export function InboxActionBar(p: {
  scope: string
  item: InboxItem
  tab: 'open' | 'done'
  busy: boolean
  approvingTaskId: string | null
  specTask: { taskId: string; revision: number } | null
  pullUrl?: string
  showDeliverableAccept: boolean
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onAccepted: (taskId: string) => Promise<void>
}) {
  const { t } = useTranslation(['shell', 'factory'])
  const { item, tab, busy, specTask, pullUrl, showDeliverableAccept, onAction, onApprovePlan } = p
  const hasRichPrimary = Boolean(specTask || (pullUrl && tab === 'open') || showDeliverableAccept)
  const fallbackPrimary = hasRichPrimary ? undefined : resolveFallbackPrimary(item, tab)

  return (
    <div data-slot="inbox-actions" className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {buildSecondaryButtons(t, item, tab, busy, onAction, fallbackPrimary)}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {specTask && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => onApprovePlan(specTask.taskId, specTask.revision)}
          >
            {p.approvingTaskId === specTask.taskId
              ? t('Approving…', { ns: 'factory' })
              : t('Approve plan', { ns: 'factory' })}
          </Button>
        )}
        {!specTask && pullUrl && tab === 'open' && (
          <a
            href={pullUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-variant="primary"
            className="btn text-sm"
          >
            {t('Review and merge PR', { ns: 'factory' })}
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        {showDeliverableAccept && item.factoryTaskId && item.factoryRevision && (
          <DeliverableAcceptButton
            key={item.factoryTaskId + ':' + item.factoryRevision}
            scope={p.scope}
            taskId={item.factoryTaskId}
            revision={item.factoryRevision}
            busy={busy}
            onAccepted={p.onAccepted}
          />
        )}
        {fallbackPrimary === 'accept' && (
          <Button variant="primary" disabled={busy} onClick={() => onAction(item, 'accept')}>
            {t('Delegate to bot')}
          </Button>
        )}
        {fallbackPrimary === 'reopen' && (
          <Button
            variant="primary"
            title={t('Move to pending')}
            disabled={busy}
            onClick={() => onAction(item, 'reopen')}
          >
            {t('Reopen', { ns: 'factory' })}
          </Button>
        )}
        {fallbackPrimary === 'open' && (
          <Button variant="primary" disabled={busy} onClick={() => onAction(item, 'open')}>
            {t('Open thread', { ns: 'factory' })}
          </Button>
        )}
        {fallbackPrimary === 'dismiss' && (
          <Button variant="primary" disabled={busy} onClick={() => onAction(item, 'dismiss')}>
            {t('Mark done')}
          </Button>
        )}
      </div>
    </div>
  )
}
