import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { api, type PullDetail, type PullReviewThread } from '@mikka/client'
import { Button, Disclosure, SegmentedControl, Textarea } from '@mikka/ui'
import { MessageSquare, MessagesSquare, Send } from 'lucide-react'
import { parseUnifiedDiff } from './diffParsing'
import { SemanticPill } from './PlanningBadges'
import * as pull from './PullDiffSections'
import { PullRefusalBanner, PullReviewForm, PullStatusBadge, useRefusableMutation } from './PullReviewForm'

export * from './PullDiffSections'
export {
  canSubmitPullReview,
  describePullRefusal,
  isKnownMergeNoticeCode,
  PullRefusalBanner,
  PullStatusBadge,
  useRefusableMutation,
} from './PullReviewForm'

function PullThreadHunkPreview({ thread }: { thread: PullReviewThread }) {
  const { t } = useTranslation('inspector')
  const raw = thread.diffHunk || thread.comments.find((c) => c.diffHunk)?.diffHunk
  if (!raw) return null
  const lines =
    parseUnifiedDiff(raw, thread.path || t('Inline discussion'))[0]
      ?.hunks.at(-1)
      ?.lines.slice(-6) ?? []
  if (!lines.length) return null
  return (
    <pre
      data-slot="pull-thread-diff-hunk"
      tabIndex={0}
      role="region"
      aria-label={t('Inline code context')}
      className="overflow-x-auto rounded-md border bg-muted py-1 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <code>
        {lines.map((l, i) => {
          if (l.kind === 'add')
            return (
              <span key={i} className="block px-2 diff-add">
                +{l.text}
              </span>
            )
          if (l.kind === 'remove')
            return (
              <span key={i} className="block px-2 diff-remove">
                -{l.text}
              </span>
            )
          return (
            <span key={i} className="block px-2">
              {l.kind === 'meta' ? '' : ' '}
              {l.text}
            </span>
          )
        })}
      </code>
    </pre>
  )
}

type TextReplyFormProps = {
  slot: string
  ariaLabel: string
  placeholder: string
  submitLabel: string
  pendingLabel: string
  variant: 'outline' | 'primary'
  icon?: ReactNode
  intentKey: string
  successKey?: 'Comment posted'
  onSubmit: (body: string, key: string) => Promise<{ kind: string; code?: string }>
  onCancel?: () => void
  onMutated: () => void
}

function PullTextReplyForm(p: TextReplyFormProps) {
  const { t } = useTranslation()
  const [body, setBody] = useState('')
  const action = useRefusableMutation({
    intentFor: () => p.intentKey,
    run: p.onSubmit,
    onAccepted: () => {
      setBody('')
      if (p.successKey) action.setStatus({ key: p.successKey })
      p.onCancel?.()
    },
    onMutated: p.onMutated,
  })
  const busy = action.mutation.isPending
  return (
    <form
      data-slot={p.slot}
      className="flex flex-col gap-2 border-t pt-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        if (body.trim() && !busy) action.submit(body)
      }}
    >
      <Textarea
        aria-label={p.ariaLabel}
        rows={2}
        maxLength={65536}
        disabled={busy}
        placeholder={p.placeholder}
        value={body}
        onChange={(e) => {
          action.clear('')
          setBody(e.currentTarget.value)
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <PullStatusBadge status={action.status} />
        <div className="flex items-center gap-1.5">
          {p.onCancel && (
            <Button variant="ghost" disabled={busy} onClick={p.onCancel}>
              {t('Cancel')}
            </Button>
          )}
          <Button variant={p.variant} type="submit" disabled={!body.trim() || busy}>
            {p.icon}
            {busy ? p.pendingLabel : p.submitLabel}
          </Button>
        </div>
      </div>
      <PullRefusalBanner error={action.mutation.error} refusedCode={action.refusal} />
    </form>
  )
}

function ReviewThreadCard(p: {
  repo: string
  number: number
  thread: PullReviewThread
  onMutated: () => void
}) {
  const { t } = useTranslation('inspector')
  const { repo, number, thread, onMutated } = p
  const [replyOpen, setReplyOpen] = useState(false)
  const resolve = useRefusableMutation({
    intentFor: (resolved: boolean) => `resolve:${repo}:${number}:${thread.id}:${String(resolved)}`,
    run: (resolved, key) => api.resolvePullThread({ repo, number, threadId: thread.id, resolved }, key),
    onMutated,
  })
  const busy = resolve.mutation.isPending
  const toggleReply = () => {
    resolve.setRefusal(null)
    setReplyOpen((o) => !o)
  }
  return (
    <article
      data-slot="pull-review-thread"
      className="flex flex-col gap-2 rounded-lg border bg-background p-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="min-w-0 font-mono font-medium text-foreground wrap-anywhere">
          {pull.formatThreadLocation(thread)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {thread.isOutdated && <SemanticPill label={t('Outdated')} tone="muted" />}
          <SemanticPill
            label={thread.isResolved ? t('Resolved') : t('Unresolved')}
            tone={thread.isResolved ? 'success' : 'attention'}
          />
        </div>
      </div>
      <PullThreadHunkPreview thread={thread} />
      <div className="flex flex-col gap-2">
        {thread.comments.map((c) => (
          <div key={c.id} className="flex flex-col gap-0.5 border-l-2 pl-2">
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span className="truncate font-medium text-foreground">{c.author || t('Unknown user')}</span>
              {c.createdAt && (
                <span className="shrink-0 tabular-nums">{pull.formatPullTimestamp(c.createdAt)}</span>
              )}
            </div>
            <p className="whitespace-pre-wrap text-foreground wrap-anywhere">{c.body || c.bodyText}</p>
          </div>
        ))}
        {thread.hasMoreComments && (
          <p className="text-muted-foreground">{t('More replies available on GitHub')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="ghost" disabled={busy} onClick={toggleReply}>
          {replyOpen ? t('Hide reply') : t('Reply')}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => resolve.submit(!thread.isResolved)}>
          {busy ? t('Updating…') : thread.isResolved ? t('Reopen') : t('Resolve')}
        </Button>
      </div>
      {replyOpen && (
        <PullTextReplyForm
          slot="pull-thread-reply-form"
          ariaLabel={t('Reply to inline discussion')}
          placeholder={t('Write your reply…', { ns: 'factory' })}
          submitLabel={t('Send reply')}
          pendingLabel={t('Sending…')}
          variant="primary"
          intentKey={`reply:${repo}:${number}:${thread.id}`}
          onSubmit={(body, key) => api.replyPullThread({ repo, number, threadId: thread.id, body }, key)}
          onCancel={() => setReplyOpen(false)}
          onMutated={onMutated}
        />
      )}
      <PullRefusalBanner error={resolve.mutation.error} refusedCode={resolve.refusal} />
    </article>
  )
}

export function PullReviewThreadsSection({
  detail,
  onMutated,
}: {
  detail: PullDetail
  onMutated: () => void
}) {
  const { t } = useTranslation('inspector')
  const [filter, setFilter] = useState<pull.PullReviewFilter>('unresolved')
  const threads = detail.reviewThreads ?? []
  const counts = pull.summarizeReviewThreads(threads)
  const visible = pull.filterReviewThreads(threads, filter)
  const summaryLabel = counts.total
    ? t('Inline discussions · {{unresolved, number}} unresolved / {{total, number}} total', {
        unresolved: counts.unresolved,
        total: counts.total,
      })
    : t('Inline discussions · None')
  return (
    <section data-slot="pull-review-threads" className="rounded-xl border bg-card p-1.5">
      <Disclosure
        defaultOpen={counts.unresolved > 0}
        trigger={
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground">
            <MessagesSquare aria-hidden="true" />
            <span className="truncate tabular-nums">{summaryLabel}</span>
          </span>
        }
      >
        <div className="flex flex-col gap-2.5 border-t px-2 py-2.5">
          {counts.total > 0 && (
            <div className="flex items-center justify-between gap-2">
              <SegmentedControl
                label={t('Filter inline discussions')}
                value={filter}
                onValueChange={(next) => {
                  if (next === 'unresolved' || next === 'all') setFilter(next)
                }}
                options={[
                  { value: 'unresolved', label: t('Unresolved') },
                  { value: 'all', label: t('All') },
                ]}
              />
              {detail.moreReviewThreads && (
                <span className="text-xs text-muted-foreground">{t('Partial list')}</span>
              )}
            </div>
          )}
          {!visible.length ? (
            <p className="text-xs text-muted-foreground">
              {counts.total === 0 ? t('No inline review discussions') : t('No unresolved inline discussions')}
            </p>
          ) : (
            visible.map((thread) => (
              <ReviewThreadCard
                key={thread.id}
                repo={detail.repo}
                number={detail.number}
                thread={thread}
                onMutated={onMutated}
              />
            ))
          )}
        </div>
      </Disclosure>
    </section>
  )
}

export function PullDiscussionAndReviewSection({
  detail,
  onMutated,
}: {
  detail: PullDetail
  onMutated: () => void
}) {
  const { t } = useTranslation('inspector')
  const timeline = pull.buildDiscussionTimeline(detail.issueComments, detail.reviews)
  return (
    <section data-slot="pull-discussion" className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <MessageSquare aria-hidden="true" />
          <h3>{t('Discussion & reviews')}</h3>
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">
          {t('{{count, number}} items', { count: timeline.length })}
        </span>
      </div>
      {!timeline.length ? (
        <p className="text-xs text-muted-foreground">{t('No comments or reviews yet')}</p>
      ) : (
        <div className="flex flex-col gap-2">
          {timeline.map((item) => (
            <article
              key={item.key}
              data-slot="pull-discussion-item"
              className="flex flex-col gap-1 rounded-lg border bg-background p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate font-medium text-foreground">{item.author}</span>
                  <SemanticPill label={item.badgeLabel} tone={item.badgeTone} />
                </div>
                {item.at && (
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {pull.formatPullTimestamp(item.at)}
                  </span>
                )}
              </div>
              {item.body && <p className="whitespace-pre-wrap text-foreground wrap-anywhere">{item.body}</p>}
            </article>
          ))}
        </div>
      )}
      <PullTextReplyForm
        slot="pull-comment-form"
        ariaLabel={t('Add PR comment')}
        placeholder={t('Add a comment…')}
        submitLabel={t('Post comment')}
        pendingLabel={t('Posting…')}
        variant="outline"
        icon={<Send aria-hidden="true" />}
        intentKey={`comment:${detail.repo}:${detail.number}`}
        successKey="Comment posted"
        onSubmit={(body, key) => api.commentOnPull({ repo: detail.repo, number: detail.number, body }, key)}
        onMutated={onMutated}
      />
      {detail.state !== 'merged' && detail.state !== 'closed' && (
        <PullReviewForm detail={detail} onMutated={onMutated} />
      )}
    </section>
  )
}
