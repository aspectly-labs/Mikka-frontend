import { useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError, type Account, type FactoryBinding, type InboxItem } from '@mikka/client'
import { Button, DropdownMenu, Input } from '@mikka/ui'
import { Ellipsis, ExternalLink, RotateCcw } from 'lucide-react'
import { Notice, useIntentKey } from './controls'

function DeliverableAcceptButton({
  scope,
  taskId,
  revision,
  busy,
  onAccepted,
}: {
  scope: string
  taskId: string
  revision: number
  busy: boolean
  onAccepted: (taskId: string, label?: string) => Promise<void>
}) {
  const { t } = useTranslation('factory')
  const intents = useIntentKey()
  const evidence = useQuery({
    queryKey: [scope, 'factoryApproval', taskId, revision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(taskId, signal),
    retry: false,
  })
  const accept = useMutation({
    mutationFn: (binding: FactoryBinding) => {
      const intent = 'accept:' + taskId + ':' + binding.revision
      const key = intents.keyFor(intent)
      return api.factorySubmitApproval(taskId, 'accept', { binding, eventId: key }, key)
    },
    onSuccess: async (_, binding) => {
      intents.clear('accept:' + taskId + ':' + binding.revision)
      await onAccepted(taskId, t('Accepted'))
    },
  })
  if (evidence.error) {
    if (
      evidence.error instanceof ApiError &&
      evidence.error.status === 409 &&
      evidence.error.code === 'factoryTransition'
    )
      return null
    return <Notice error={evidence.error} retry={() => void evidence.refetch()} />
  }
  const binding = evidence.data?.binding
  if (!binding) return null
  return (
    <>
      <Button variant="primary" disabled={busy || accept.isPending} onClick={() => accept.mutate(binding)}>
        {accept.isPending ? t('Accepting…') : t('Accept')}
      </Button>
      {accept.error && (
        <Notice
          error={accept.error}
          retry={accept.variables ? () => accept.mutate(accept.variables) : undefined}
        />
      )}
    </>
  )
}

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

function resolveFallbackPrimary(item: InboxItem, tab: 'open' | 'done'): InboxAction | undefined {
  if (item.actions.includes('accept')) return 'accept'
  if (tab === 'done' && item.actions.includes('reopen')) return 'reopen'
  if (item.actions.includes('open')) return 'open'
  if (item.actions.includes('dismiss')) return 'dismiss'
  return undefined
}

function InboxPrimaryControl(p: {
  scope: string
  item: InboxItem
  tab: 'open' | 'done'
  disabled: boolean
  hasNote: boolean
  sendingNote: boolean
  approvingTaskId: string | null
  specTask: { taskId: string; revision: number } | null
  pullUrl?: string
  showDeliverableAccept: boolean
  fallbackPrimary?: InboxAction
  onAction: (item: InboxItem, action: InboxAction) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onAccepted: (taskId: string, label?: string) => Promise<void>
}) {
  const { t } = useTranslation(['shell', 'factory', 'threads'])
  if (p.hasNote) {
    return (
      <Button type="submit" variant="primary" disabled={p.disabled}>
        {p.sendingNote ? t('Submitting…', { ns: 'factory' }) : t('Send', { ns: 'threads' })}
      </Button>
    )
  }
  if (p.specTask) {
    return (
      <Button
        variant="primary"
        aria-keyshortcuts="Enter"
        disabled={p.disabled}
        onClick={() => p.onApprovePlan(p.specTask!.taskId, p.specTask!.revision)}
      >
        {p.approvingTaskId === p.specTask.taskId
          ? t('Approving…', { ns: 'factory' })
          : t('Approve plan', { ns: 'factory' })}
      </Button>
    )
  }
  if (p.pullUrl && p.tab === 'open') {
    return (
      <a
        href={p.pullUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-variant="primary"
        className="btn text-sm"
      >
        {t('Review and merge PR', { ns: 'factory' })}
        <ExternalLink aria-hidden="true" />
      </a>
    )
  }
  if (p.showDeliverableAccept && p.item.factoryTaskId && p.item.factoryRevision) {
    return (
      <DeliverableAcceptButton
        key={p.item.factoryTaskId + ':' + p.item.factoryRevision}
        scope={p.scope}
        taskId={p.item.factoryTaskId}
        revision={p.item.factoryRevision}
        busy={p.disabled}
        onAccepted={p.onAccepted}
      />
    )
  }
  if (p.fallbackPrimary === 'accept') {
    return (
      <Button variant="primary" disabled={p.disabled} onClick={() => p.onAction(p.item, 'accept')}>
        {t('Delegate to bot')}
      </Button>
    )
  }
  if (p.fallbackPrimary === 'reopen') {
    return (
      <Button
        variant="outline"
        title={t('Move to pending')}
        disabled={p.disabled}
        onClick={() => p.onAction(p.item, 'reopen')}
      >
        <RotateCcw aria-hidden="true" />
        {t('Reopen', { ns: 'factory' })}
      </Button>
    )
  }
  if (p.fallbackPrimary === 'open') {
    return (
      <Button variant="primary" disabled={p.disabled} onClick={() => p.onAction(p.item, 'open')}>
        {t('Open thread', { ns: 'factory' })}
      </Button>
    )
  }
  if (p.fallbackPrimary === 'dismiss') {
    return (
      <Button variant="primary" disabled={p.disabled} onClick={() => p.onAction(p.item, 'dismiss')}>
        {t('Mark done')}
      </Button>
    )
  }
  return null
}

export function InboxActionBar(p: {
  scope: string
  account: Account
  item: InboxItem
  tab: 'open' | 'done'
  busy: boolean
  approvingTaskId: string | null
  specTask: { taskId: string; revision: number } | null
  pullUrl?: string
  showDeliverableAccept: boolean
  showReplyInput: boolean
  noteContainerRef: RefObject<HTMLDivElement | null>
  onAction: (item: InboxItem, action: InboxAction) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onAccepted: (taskId: string, label?: string) => Promise<void>
  onThreadReplied: (label?: string) => Promise<void>
}) {
  const { t } = useTranslation('factory')
  const [note, setNote] = useState('')
  const [submissionId, setSubmissionId] = useState<string>()
  const sendNote = useMutation({
    mutationFn: ({ text, requestId }: { text: string; requestId: string }) =>
      api.replyToThread(p.item.threadId!, p.account, text, requestId),
    onSuccess: async (_, { text }) => {
      setNote('')
      setSubmissionId(undefined)
      await p.onThreadReplied(text)
    },
  })

  const hasRichPrimary = Boolean(p.specTask || (p.pullUrl && p.tab === 'open') || p.showDeliverableAccept)
  const fallbackPrimary = hasRichPrimary ? undefined : resolveFallbackPrimary(p.item, p.tab)
  const hasNote = Boolean(p.showReplyInput && p.item.threadId && note.trim())
  const disabled = p.busy || sendNote.isPending

  function submitNote() {
    const trimmed = note.trim()
    if (!trimmed || !p.item.threadId || disabled) return
    const requestId = submissionId ?? crypto.randomUUID()
    setSubmissionId(requestId)
    sendNote.mutate({ text: trimmed, requestId })
  }

  return (
    <div data-slot="inbox-actions" className="flex flex-col gap-2">
      <form
        className="inbox-foot"
        onSubmit={(event) => {
          event.preventDefault()
          submitNote()
        }}
      >
        {p.showReplyInput && p.item.threadId && (
          <div ref={p.noteContainerRef} className="inbox-reply-box">
            <Input
              value={note}
              onChange={(event) => {
                setNote(event.currentTarget.value)
                setSubmissionId(undefined)
                if (sendNote.error) sendNote.reset()
              }}
              placeholder={t('Or tell it something else…')}
              aria-label={t('Or tell it something else…')}
              maxLength={2000}
              disabled={disabled}
            />
          </div>
        )}
        <div className="inbox-foot-actions">
          <InboxSecondaryControls
            item={p.item}
            tab={p.tab}
            busy={disabled}
            skipPrimary={fallbackPrimary}
            onAction={p.onAction}
          />
          <InboxPrimaryControl
            scope={p.scope}
            item={p.item}
            tab={p.tab}
            disabled={disabled}
            hasNote={hasNote}
            sendingNote={sendNote.isPending}
            approvingTaskId={p.approvingTaskId}
            specTask={p.specTask}
            pullUrl={p.pullUrl}
            showDeliverableAccept={p.showDeliverableAccept}
            fallbackPrimary={fallbackPrimary}
            onAction={p.onAction}
            onApprovePlan={p.onApprovePlan}
            onAccepted={p.onAccepted}
          />
        </div>
      </form>
      <Notice
        error={sendNote.error}
        retry={sendNote.variables ? () => sendNote.mutate(sendNote.variables) : undefined}
      />
    </div>
  )
}
