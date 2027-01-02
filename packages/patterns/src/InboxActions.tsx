import { useTranslation } from 'react-i18next'
import type { Account, InboxItem } from '@mikka/client'
import { Button, DropdownMenu, Input } from '@mikka/ui'
import { Ellipsis } from 'lucide-react'
import { Notice } from './controls'
import { RecoveryAction } from './RecoveryAction'
import { preventRepeatedEnter } from './decisionHelpers'
import { FactoryReviewControl } from './FactoryReviewControl'
import { type DecisionScope, type OnReviewed, type ReviewHandoff } from './factoryDecision'
import { useInboxThreadReply } from './useInboxThreadReply'
import { inboxRecovery, resolveInboxPrimaryAction } from './inboxProjection'

type InboxAction = InboxItem['actions'][number]
type OverflowAction = Exclude<InboxAction, 'snooze' | 'reply'>

const OVERFLOW_SHELL_LABELS = {
  dismiss: 'Mark done',
  reopen: 'Move to pending',
  reject: 'Dismiss',
  undo_reject: 'Undo dismiss',
  accept: 'Delegate to bot',
} as const satisfies Record<Exclude<OverflowAction, 'open'>, string>

function isOverflowAction(action: InboxAction, skipPrimary?: InboxAction): action is OverflowAction {
  return action !== 'snooze' && action !== 'reply' && action !== skipPrimary
}

export function InboxSecondaryControls({
  item,
  tab,
  busy,
  skipPrimary,
  onAction,
}: {
  item: InboxItem
  tab: 'open' | 'done'
  busy: boolean
  skipPrimary?: InboxAction
  onAction: (item: InboxItem, action: InboxAction) => void
}) {
  const { t } = useTranslation(['shell', 'factory'])
  const showLater = tab === 'open' && item.actions.includes('snooze') && skipPrimary !== 'snooze'
  const overflowItems = item.actions
    .filter((action): action is OverflowAction => isOverflowAction(action, skipPrimary))
    .map((action) => ({
      id: action,
      label:
        action === 'open'
          ? t('Open thread', { ns: 'factory' })
          : t(OVERFLOW_SHELL_LABELS[action], { ns: 'shell' }),
      destructive: action === 'reject',
      disabled: busy,
      action: () => onAction(item, action),
    }))

  return (
    <>
      {showLater && (
        <Button
          variant="ghost"
          title={t('Snooze 1 hour')}
          aria-keyshortcuts="L"
          disabled={busy}
          onClick={() => onAction(item, 'snooze')}
        >
          {t('Later', { ns: 'factory' })}
        </Button>
      )}
      {overflowItems.length > 0 && (
        <DropdownMenu
          variant="icon"
          align="end"
          label={t('More actions', { ns: 'factory' })}
          title={t('More actions', { ns: 'factory' })}
          disabled={busy}
          items={overflowItems}
        >
          <Ellipsis aria-hidden="true" />
        </DropdownMenu>
      )}
    </>
  )
}

export function InboxActionBar(p: {
  decision: DecisionScope
  account: Account
  item: InboxItem
  busy: boolean
  handoff: ReviewHandoff | null
  expectedLatestRunId?: string
  onAction: (item: InboxItem, action: InboxAction) => void
  onReviewed: OnReviewed
  refreshThread: (label?: string) => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'shell', 'threads'])
  const reply = useInboxThreadReply(
    p.decision,
    p.expectedLatestRunId ? p.item.threadId : null,
    p.account,
    p.busy,
    p.refreshThread,
    p.expectedLatestRunId,
  )
  const { draft: note, disabled } = reply
  const primary = p.handoff ? undefined : (resolveInboxPrimaryAction(p.item, 'open') ?? undefined)
  const recovery = !p.handoff && inboxRecovery(p.item)
  const hasNote = Boolean(p.expectedLatestRunId && note.length)
  return (
    <div data-slot="inbox-actions" className="flex flex-col gap-2">
      <form
        className="mt-4 flex flex-wrap items-center gap-2 md:flex-nowrap"
        onSubmit={(event) => {
          event.preventDefault()
          reply.submit()
        }}
      >
        {p.expectedLatestRunId && (
          <div className="inbox-reply-box min-w-0 basis-full flex-1 md:basis-auto">
            <Input
              aria-keyshortcuts="R /"
              onKeyDown={preventRepeatedEnter}
              value={note}
              onChange={(event) => reply.edit(event.currentTarget.value)}
              placeholder={t('Or tell it something else…')}
              aria-label={t('Or tell it something else…')}
              maxLength={2000}
              disabled={disabled}
            />
          </div>
        )}
        <div className="inbox-foot-actions ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          {recovery && <RecoveryAction action={recovery} />}
          <InboxSecondaryControls
            item={p.item}
            tab="open"
            busy={disabled}
            skipPrimary={primary}
            onAction={p.onAction}
          />
          {hasNote && (
            <Button
              type="submit"
              onKeyDown={preventRepeatedEnter}
              variant="primary"
              disabled={disabled || !note.trim()}
            >
              {reply.pending ? t('Submitting…') : t('Send', { ns: 'threads' })}
            </Button>
          )}
          {p.handoff ? (
            <div hidden={hasNote}>
              <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                <FactoryReviewControl
                  decision={p.decision}
                  handoff={p.handoff}
                  compact
                  busy={disabled || hasNote}
                  onReviewed={p.onReviewed}
                />
              </div>
            </div>
          ) : primary && !hasNote ? (
            <Button
              variant="primary"
              onKeyDown={preventRepeatedEnter}
              disabled={disabled}
              onClick={() => p.onAction(p.item, primary)}
            >
              {primary === 'open' ? t('Open thread') : t(OVERFLOW_SHELL_LABELS[primary], { ns: 'shell' })}
            </Button>
          ) : null}
        </div>
      </form>
      <Notice error={reply.error} retry={reply.retry} />
    </div>
  )
}
