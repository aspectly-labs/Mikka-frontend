import { useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, type PullDetail, type PullReviewEvent, type PullReviewThread } from '@mikka/client'
import { Button, Disclosure, SegmentedControl, Textarea } from '@mikka/ui'
import { MessageSquare, MessagesSquare, Send } from 'lucide-react'
import { useIntentKey } from './controls'
import { parseUnifiedDiff } from './diffParsing'
import { SemanticPill } from './PlanningBadges'
import * as pull from './PullDiffSections'

export * from './PullDiffSections'

const REVIEW_EVENT_OPTIONS: { value: PullReviewEvent; label: string }[] = [
  { value: 'APPROVE', label: '批准' },
  { value: 'REQUEST_CHANGES', label: '请求修改' },
  { value: 'COMMENT', label: '仅评论' },
]

export function useRefusableMutation<TArg, TRes extends { kind: string; code?: string }>(opts: {
  intentFor: (arg: TArg) => string
  run: (arg: TArg, idempotencyKey: string) => Promise<TRes>
  onAccepted?: (res: TRes, arg: TArg) => void
  onRefused?: () => void
  onMutated: () => void
}) {
  const intents = useIntentKey()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [status, setStatus] = useState('')
  const mutation = useMutation({
    mutationFn: (arg: TArg) => opts.run(arg, intents.keyFor(opts.intentFor(arg))),
    onSuccess: (res, arg) => {
      intents.clear(opts.intentFor(arg))
      if (res.kind === 'refused') {
        setRefusal(res.code ?? 'githubReviewRefused')
        opts.onRefused?.()
        return
      }
      setRefusal(null)
      opts.onAccepted?.(res, arg)
      opts.onMutated()
    },
  })
  const clear = (arg?: TArg) => {
    if (arg !== undefined) intents.clear(opts.intentFor(arg))
    if (mutation.isError) mutation.reset()
    setRefusal(null)
    setStatus('')
  }
  const submit = (arg: TArg) => {
    setRefusal(null)
    setStatus('')
    mutation.mutate(arg)
  }
  return { mutation, refusal, setRefusal, status, setStatus, clear, submit }
}

function PullThreadHunkPreview({ thread }: { thread: PullReviewThread }) {
  const raw = thread.diffHunk || thread.comments.find((c) => c.diffHunk)?.diffHunk
  if (!raw) return null
  const lines =
    parseUnifiedDiff(raw, thread.path || '行内讨论')[0]
      ?.hunks.at(-1)
      ?.lines.slice(-6) ?? []
  if (!lines.length) return null
  const snippet = lines
    .map((l) => (l.kind === 'add' ? '+' : l.kind === 'remove' ? '-' : l.kind === 'meta' ? '' : ' ') + l.text)
    .join('\n')
  return (
    <pre
      data-slot="pull-thread-diff-hunk"
      tabIndex={0}
      role="region"
      aria-label="行内代码上下文"
      className="overflow-x-auto rounded-md border bg-muted px-2 py-1.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <code>{snippet}</code>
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
  successText?: string
  onSubmit: (body: string, key: string) => Promise<{ kind: string; code?: string }>
  onCancel?: () => void
  onMutated: () => void
}

function PullTextReplyForm(p: TextReplyFormProps) {
  const [body, setBody] = useState('')
  const action = useRefusableMutation({
    intentFor: () => p.intentKey,
    run: p.onSubmit,
    onAccepted: () => {
      setBody('')
      if (p.successText) action.setStatus(p.successText)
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
        <pull.PullStatusBadge status={action.status} />
        <div className="flex items-center gap-1.5">
          {p.onCancel && (
            <Button variant="ghost" disabled={busy} onClick={p.onCancel}>
              取消
            </Button>
          )}
          <Button variant={p.variant} type="submit" disabled={!body.trim() || busy}>
            {p.icon}
            {busy ? p.pendingLabel : p.submitLabel}
          </Button>
        </div>
      </div>
      <pull.PullRefusalBanner error={action.mutation.error} refusedCode={action.refusal} />
    </form>
  )
}

function ReviewThreadCard(p: {
  repo: string
  number: number
  thread: PullReviewThread
  onMutated: () => void
}) {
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
        <span className="min-w-0 font-mono font-medium text-foreground break-all">
          {pull.formatThreadLocation(thread)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {thread.isOutdated && <SemanticPill label="已过时" tone="muted" />}
          <SemanticPill
            label={thread.isResolved ? '已解决' : '未解决'}
            tone={thread.isResolved ? 'success' : 'attention'}
          />
        </div>
      </div>
      <PullThreadHunkPreview thread={thread} />
      <div className="flex flex-col gap-2">
        {thread.comments.map((c) => (
          <div key={c.id} className="flex flex-col gap-0.5 border-l-2 pl-2">
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span className="truncate font-medium text-foreground">{c.author || '未知用户'}</span>
              {c.createdAt && (
                <span className="shrink-0 tabular-nums">{pull.formatPullTimestamp(c.createdAt)}</span>
              )}
            </div>
            <p className="whitespace-pre-wrap text-foreground wrap-anywhere">{c.body || c.bodyText}</p>
          </div>
        ))}
        {thread.hasMoreComments && (
          <p className="text-muted-foreground">还有更多回复，请在 GitHub 查看完整记录</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="ghost" disabled={busy} onClick={toggleReply}>
          {replyOpen ? '收起回复' : '回复'}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => resolve.submit(!thread.isResolved)}>
          {busy ? '更新中…' : thread.isResolved ? '重新打开' : '标记已解决'}
        </Button>
      </div>
      {replyOpen && (
        <PullTextReplyForm
          slot="pull-thread-reply-form"
          ariaLabel="回复行内讨论"
          placeholder="输入回复内容…"
          submitLabel="发送回复"
          pendingLabel="发送中…"
          variant="primary"
          intentKey={`reply:${repo}:${number}:${thread.id}`}
          onSubmit={(body, key) => api.replyPullThread({ repo, number, threadId: thread.id, body }, key)}
          onCancel={() => setReplyOpen(false)}
          onMutated={onMutated}
        />
      )}
      <pull.PullRefusalBanner error={resolve.mutation.error} refusedCode={resolve.refusal} />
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
  const [filter, setFilter] = useState<pull.PullReviewFilter>('unresolved')
  const threads = detail.reviewThreads ?? []
  const counts = pull.summarizeReviewThreads(threads)
  const visible = pull.filterReviewThreads(threads, filter)
  const summaryLabel = counts.total
    ? `行内讨论 · ${counts.unresolved} 未解决 / ${counts.total} 全部`
    : '行内讨论 · 暂无'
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
                label="筛选行内讨论"
                value={filter}
                onValueChange={(next) => {
                  if (next === 'unresolved' || next === 'all') setFilter(next)
                }}
                options={[
                  { value: 'unresolved', label: '未解决' },
                  { value: 'all', label: '全部' },
                ]}
              />
              {detail.moreReviewThreads && <span className="text-xs text-muted-foreground">部分记录</span>}
            </div>
          )}
          {!visible.length ? (
            <p className="text-xs text-muted-foreground">
              {counts.total === 0 ? '暂无行内审查讨论' : '当前没有未解决的行内讨论'}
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

export function canSubmitPullReview(input: {
  event: PullReviewEvent
  body: string
  headSha: string | null | undefined
  state: PullDetail['state']
  isPending: boolean
}): { allowed: boolean; reason?: string } {
  if (input.state === 'merged' || input.state === 'closed')
    return { allowed: false, reason: '已关闭或已合并的 PR 无法提交审查' }
  if (input.isPending) return { allowed: false }
  if (input.event === 'APPROVE' && !pull.isValidHeadSha(input.headSha))
    return { allowed: false, reason: '缺少有效的提交 SHA，无法批准' }
  if (input.event !== 'APPROVE' && input.body.trim().length === 0)
    return { allowed: false, reason: '请求修改或仅评论时需填写审查意见' }
  return { allowed: true }
}

function PullReviewForm({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
  const [event, setEvent] = useState<PullReviewEvent>('COMMENT')
  const [body, setBody] = useState('')
  const review = useRefusableMutation({
    intentFor: (ev: PullReviewEvent) => `review:${detail.repo}:${detail.number}:${ev}`,
    run: (ev, key) =>
      api.reviewPull(
        {
          repo: detail.repo,
          number: detail.number,
          event: ev,
          body: body.trim(),
          expectedHeadSha: pull.isValidHeadSha(detail.headSha) ? detail.headSha : undefined,
        },
        key,
      ),
    onAccepted: () => {
      setBody('')
      review.setStatus('已提交审查')
    },
    onMutated,
  })
  const check = canSubmitPullReview({
    event,
    body,
    headSha: detail.headSha,
    state: detail.state,
    isPending: review.mutation.isPending,
  })

  return (
    <form
      data-slot="pull-review-form"
      className="flex flex-col gap-2 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (check.allowed) review.submit(event)
      }}
    >
      <span className="text-xs font-medium text-muted-foreground">提交审查</span>
      <SegmentedControl
        label="审查结论"
        value={event}
        onValueChange={(next) => {
          if (next === 'APPROVE' || next === 'REQUEST_CHANGES' || next === 'COMMENT') {
            review.clear(event)
            setEvent(next)
          }
        }}
        options={REVIEW_EVENT_OPTIONS}
      />
      <Textarea
        aria-label="审查意见"
        rows={2}
        maxLength={65536}
        disabled={review.mutation.isPending}
        placeholder={event === 'APPROVE' ? '补充批准说明（可选）…' : '填写审查意见…'}
        value={body}
        onChange={(e) => {
          review.clear(event)
          setBody(e.currentTarget.value)
        }}
      />
      {!check.allowed && check.reason && <p className="text-xs text-muted-foreground">{check.reason}</p>}
      <div className="flex items-center justify-between gap-2">
        <pull.PullStatusBadge status={review.status} />
        <Button variant="primary" type="submit" disabled={!check.allowed}>
          {review.mutation.isPending ? '提交中…' : '提交审查'}
        </Button>
      </div>
      <pull.PullRefusalBanner error={review.mutation.error} refusedCode={review.refusal} />
    </form>
  )
}

export function PullDiscussionAndReviewSection({
  detail,
  onMutated,
}: {
  detail: PullDetail
  onMutated: () => void
}) {
  const timeline = pull.buildDiscussionTimeline(detail.issueComments, detail.reviews)
  return (
    <section data-slot="pull-discussion" className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <MessageSquare aria-hidden="true" />
          <h3>讨论与审查</h3>
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">{timeline.length} 条</span>
      </div>
      {!timeline.length ? (
        <p className="text-xs text-muted-foreground">暂无评论或审查记录</p>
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
        ariaLabel="添加 PR 评论"
        placeholder="添加讨论评论…"
        submitLabel="发表评论"
        pendingLabel="发表中…"
        variant="outline"
        icon={<Send aria-hidden="true" />}
        intentKey={`comment:${detail.repo}:${detail.number}`}
        successText="已发表评论"
        onSubmit={(body, key) => api.commentOnPull({ repo: detail.repo, number: detail.number, body }, key)}
        onMutated={onMutated}
      />
      {detail.state !== 'merged' && detail.state !== 'closed' && (
        <PullReviewForm detail={detail} onMutated={onMutated} />
      )}
    </section>
  )
}
