import { useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Textarea } from '@mikka/ui'
import { Check, MessageSquare, Pencil, Send, Trash2, X } from 'lucide-react'
import { Notice } from './controls'
import type { DiffLineKind } from './diffParsing'
import { DIFF_REVIEW_MAX_COMMENTS, type DiffReviewDraftComment } from './diffReviewHelpers'

export type DiffReviewDraft = {
  comments: DiffReviewDraftComment[]
  note: string
  submissionId?: string
}

export const EMPTY_DIFF_REVIEW_DRAFT: DiffReviewDraft = {
  comments: [],
  note: '',
}

export type ActiveLineEditor = {
  path: string
  side: 'old' | 'new'
  line: number
  kind: DiffLineKind
  codeLine: string
  hunkContext: string[]
  editingId?: string
}

function isImeConfirming(event: KeyboardEvent) {
  return event.nativeEvent.isComposing || event.keyCode === 229
}

export function InlineDiffCommentEditor({
  anchor,
  initialBody,
  busy,
  onSave,
  onCancel,
}: {
  anchor: ActiveLineEditor
  initialBody: string
  busy: boolean
  onSave: (body: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation(['inspector', 'common', 'settings'])
  const [body, setBody] = useState(initialBody)
  const trimmed = body.trim()
  const locationLabel =
    anchor.side === 'old'
      ? t('Original line {{line}}', { line: anchor.line })
      : t('Line {{line}}', { line: anchor.line })

  const submit = () => {
    if (!trimmed || busy) return
    onSave(trimmed)
  }

  return (
    <div
      data-slot="diff-inline-composer"
      className="sticky left-0 flex min-w-0 flex-col gap-2 border-y bg-card p-2.5 font-sans text-xs text-foreground"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 font-mono text-muted-foreground">
          {anchor.side === 'old' ? (
            <span className="text-diff-remove-fg">−{anchor.line}</span>
          ) : (
            <span className="text-diff-add-fg">+{anchor.line}</span>
          )}
          <span className="truncate">{locationLabel}</span>
        </span>
        <Button variant="icon" aria-label={t('Cancel', { ns: 'common' })} disabled={busy} onClick={onCancel}>
          <X aria-hidden="true" />
        </Button>
      </div>
      {anchor.codeLine && (
        <code className="block truncate rounded bg-sidebar px-2 py-1 font-mono text-muted-foreground">
          {anchor.codeLine}
        </code>
      )}
      <Textarea
        aria-label={t('Review comment text')}
        rows={2}
        maxLength={4000}
        autoFocus
        disabled={busy}
        placeholder={t('Describe the change…')}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            if (isImeConfirming(event)) return
            submit()
          }
        }}
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {t('Cancel', { ns: 'common' })}
        </Button>
        <Button variant="primary" disabled={busy || !trimmed} onClick={submit}>
          {anchor.editingId ? t('Save', { ns: 'settings' }) : t('Add comment')}
        </Button>
      </div>
    </div>
  )
}

export function InlineDiffCommentCard({
  comment,
  busy,
  onEdit,
  onDelete,
}: {
  comment: DiffReviewDraftComment
  busy: boolean
  onEdit: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div
      data-slot="diff-inline-comment"
      className="sticky left-0 flex min-w-0 items-start justify-between gap-2 border-y bg-sidebar px-3 py-2 font-sans text-xs text-foreground"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-mono text-muted-foreground tabular-nums">
          {comment.side === 'old' ? '−' : '+'}
          {comment.line}
        </span>
        <p className="whitespace-pre-wrap wrap-anywhere text-foreground">{comment.body}</p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <Button variant="icon" aria-label={t('Edit comment')} disabled={busy} onClick={onEdit}>
          <Pencil aria-hidden="true" />
        </Button>
        <Button variant="icon" aria-label={t('Remove comment')} disabled={busy} onClick={onDelete}>
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

function ReviewCommentList({
  comments,
  busy,
  onEdit,
  onDelete,
}: {
  comments: readonly DiffReviewDraftComment[]
  busy: boolean
  onEdit: (comment: DiffReviewDraftComment) => void
  onDelete: (id: string) => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div data-slot="diff-review-list" className="flex max-h-44 flex-col gap-1.5 overflow-y-auto">
      {comments.map((comment) => (
        <div
          key={comment.id}
          data-slot="diff-review-item"
          className="flex items-start justify-between gap-2 rounded-md border bg-background px-2 py-1.5"
        >
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate font-mono text-muted-foreground" title={comment.path}>
              {comment.path}:{comment.line}
            </span>
            <p className="line-clamp-2 wrap-anywhere text-foreground">{comment.body}</p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              variant="icon"
              aria-label={t('Edit comment')}
              disabled={busy}
              onClick={() => onEdit(comment)}
            >
              <Pencil aria-hidden="true" />
            </Button>
            <Button
              variant="icon"
              aria-label={t('Remove comment')}
              disabled={busy}
              onClick={() => onDelete(comment.id)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        </div>
      ))}
    </div>
  )
}

export function DiffReviewBatchBar({
  draft,
  busy,
  online,
  canReply,
  sendError,
  sent,
  onNoteChange,
  onEditComment,
  onDeleteComment,
  onClear,
  onSend,
  onRetry,
}: {
  draft: DiffReviewDraft
  busy: boolean
  online: boolean
  canReply: boolean
  sendError: unknown
  sent: boolean
  onNoteChange: (note: string) => void
  onEditComment: (comment: DiffReviewDraftComment) => void
  onDeleteComment: (id: string) => void
  onClear: () => void
  onSend: () => void
  onRetry?: () => void
}) {
  const { t } = useTranslation(['inspector', 'threads'])
  const [expanded, setExpanded] = useState(false)
  const count = draft.comments.length
  if (!count && !draft.note && !sent && !sendError) return null

  return (
    <section
      data-slot="diff-review-batch"
      aria-label={t('Pending review')}
      className="sticky bottom-0 z-10 flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs shadow-sm"
    >
      {count > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded((prev) => !prev)}>
              <MessageSquare aria-hidden="true" />
              <span data-slot="diff-review-count" className="tabular-nums">
                {t('{{count, number}} comments', { count })}
              </span>
            </Button>
            <Button variant="ghost" disabled={busy} onClick={onClear}>
              {t('Discard comments')}
            </Button>
          </div>
          {expanded && (
            <ReviewCommentList
              comments={draft.comments}
              busy={busy}
              onEdit={onEditComment}
              onDelete={onDeleteComment}
            />
          )}
          <Textarea
            aria-label={t('Review note')}
            placeholder={t('Add a note for the agent (optional)')}
            rows={1}
            maxLength={2000}
            value={draft.note}
            disabled={busy}
            onChange={(event) => onNoteChange(event.target.value)}
          />
          {!online && (
            <p role="status" className="text-muted-foreground">
              {t('You’re offline. Send your message when you’re back online.', { ns: 'threads' })}
            </p>
          )}
          {online && !canReply && (
            <p role="status" className="text-muted-foreground">
              {t('Reply unavailable in current thread state')}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground tabular-nums">
              {count}/{DIFF_REVIEW_MAX_COMMENTS}
            </span>
            <Button variant="primary" disabled={busy || !online || !canReply || count === 0} onClick={onSend}>
              <Send aria-hidden="true" />
              <span>{busy ? t('Sending…') : t('Send review to Agent')}</span>
            </Button>
          </div>
        </>
      )}
      <Notice error={sendError} retry={onRetry} />
      {sent && count === 0 && (
        <p
          role="status"
          data-slot="diff-review-sent"
          className="flex items-center gap-1.5 text-status-success"
        >
          <Check aria-hidden="true" />
          <span>{t('Sent to agent')}</span>
        </p>
      )}
    </section>
  )
}
