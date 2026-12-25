import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type PullCheck,
  type PullDetail,
  type PullIssueComment,
  type PullLifecycleAction,
  type PullMergeMethod,
  type PullRepositoryMergeSettings,
  type PullReview,
  type PullReviewEvent,
  type PullReviewThread,
} from '@mikka/client'
import { Button, Disclosure, SegmentedControl, Textarea } from '@mikka/ui'
import { Check, MessageSquare, MessagesSquare, Send } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import { SemanticPill } from './PlanningBadges'
import type { SemanticTone } from './schedule'

export type PullTarget = { repo: string; number: number; title?: string; url: string }
export type PullReviewFilter = 'unresolved' | 'all'
export type PullLifecycleOption = { action: PullLifecycleAction; label: string; requiresHeadSha?: boolean }
export type PullDiscussionItem = {
  key: string
  kind: 'comment' | 'review'
  author: string
  badgeLabel: string
  badgeTone: SemanticTone
  body: string
  at: string | null
}

export const PULL_MERGE_METHOD_LABELS: Record<PullMergeMethod, string> = {
  squash: '压缩合并',
  merge: '合并提交',
  rebase: '变基合并',
}

const HEAD_SHA_RE = /^[a-f0-9]{40}$/
const GITHUB_PULL_PATH_RE = /^\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/
const REVIEW_EVENT_OPTIONS: { value: PullReviewEvent; label: string }[] = [
  { value: 'APPROVE', label: '批准' },
  { value: 'REQUEST_CHANGES', label: '请求修改' },
  { value: 'COMMENT', label: '仅评论' },
]
const KNOWN_MERGE_NOTICE_CODES = new Set([
  'githubMergeAuthorizationRequired',
  'githubMergeForbidden',
  'githubMergeConflict',
  'githubMergeBlocked',
  'githubMergeHeadMoved',
  'githubMergeClosed',
  'githubUnavailable',
])
const PULL_REFUSAL_MESSAGES: Record<string, string> = {
  githubMergeAuthorizationRequired: '请先连接 GitHub 账号后再合并',
  githubMergeForbidden: '没有该仓库的 GitHub 合并权限',
  githubMergeConflict: 'PR 存在合并冲突，请先解决冲突',
  githubMergeBlocked: 'PR 尚未满足合并检查要求',
  githubMergeHeadMoved: 'PR 已有新提交，请刷新后再确认',
  githubMergeClosed: 'PR 已关闭，无法合并',
  githubReviewAuthorizationRequired: '请先连接 GitHub 账号后再提交审查或评论',
  githubReviewForbidden: '没有该仓库的 GitHub 审查权限',
  githubReviewSelf: '无法批准自己创建的 PR',
  githubReviewClosed: 'PR 已关闭，无法提交审查',
  githubReviewHeadMoved: 'PR 已有新提交，请刷新后再批准',
  githubReviewLineInvalid: '行内评论位置已失效，请刷新后重试',
  githubReviewRefused: 'GitHub 拒绝了此次审查或评论操作',
  githubThreadNotFound: '未找到该行内讨论，请刷新后重试',
  githubPullAuthorizationRequired: '请先连接 GitHub 账号后再更新 PR 状态',
  githubPullForbidden: '没有权限更改此 PR 的状态',
  githubPullClosed: 'PR 已关闭，无法执行此操作',
  githubPullAlreadyMerged: 'PR 已合并，无法更改状态',
  githubPullHeadMoved: 'PR 已有新提交，请刷新后再更新分支',
  githubPullUpdateConflict: '更新分支时发生合并冲突，请先手动解决冲突',
  githubPullLifecycleRefused: 'GitHub 拒绝了此次 PR 状态更新',
  githubUnavailable: 'GitHub 服务暂不可用，请稍后重试',
}

export const isValidHeadSha = (sha: string | null | undefined): sha is string =>
  typeof sha === 'string' && HEAD_SHA_RE.test(sha)

export function isSafeGitHubPullUrl(url: string | null | undefined): url is string {
  if (!url) return false
  const trimmed = url.trim()
  if (!trimmed || /[\s\\]/.test(trimmed)) return false
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') return false
  if (parsed.port || parsed.username || parsed.password) return false
  return GITHUB_PULL_PATH_RE.test(parsed.pathname)
}

export function isSafeExternalCheckUrl(url: string | null | undefined): url is string {
  if (!url) return false
  const trimmed = url.trim()
  if (!trimmed || /[\s\\]/.test(trimmed)) return false
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname) return false
  return !parsed.username && !parsed.password
}

export function resolveEffectivePullState(detail: Pick<PullDetail, 'state' | 'isDraft'>): PullDetail['state'] {
  if (detail.state === 'open' && detail.isDraft) return 'draft'
  return detail.state
}

export function pullStateMeta(state: PullDetail['state']): { label: string; tone: SemanticTone } {
  if (state === 'open') return { label: '开放中', tone: 'working' }
  if (state === 'merged') return { label: '已合并', tone: 'success' }
  if (state === 'closed') return { label: '已关闭', tone: 'destructive' }
  return { label: '草稿', tone: 'muted' }
}

export function pullMergeableMeta(mergeable: PullDetail['mergeable']): { label: string; tone: SemanticTone } {
  if (mergeable === 'MERGEABLE') return { label: '可合并', tone: 'success' }
  if (mergeable === 'CONFLICTING') return { label: '存在冲突', tone: 'destructive' }
  return { label: '检查中', tone: 'attention' }
}

export function reviewStateMeta(state: PullReview['state']): { label: string; tone: SemanticTone } {
  if (state === 'APPROVED') return { label: '已批准', tone: 'success' }
  if (state === 'CHANGES_REQUESTED') return { label: '请求修改', tone: 'destructive' }
  if (state === 'COMMENTED') return { label: '评论', tone: 'neutral' }
  if (state === 'PENDING') return { label: '待提交', tone: 'attention' }
  return { label: '已撤回', tone: 'muted' }
}

export function summarizePullChecks(checks: readonly PullCheck[]) {
  let passed = 0
  let failed = 0
  let pending = 0
  let skipped = 0
  for (const check of checks) {
    if (check.state === 'success') passed++
    else if (check.state === 'failure') failed++
    else if (check.state === 'pending') pending++
    else skipped++
  }
  const total = checks.length
  const summaryText =
    total === 0 ? '检查项 · 暂无' : `检查项 · ${passed} 通过 / ${failed} 失败 / ${pending} 进行中`
  return { total, passed, failed, pending, skipped, summaryText }
}

export function summarizeReviewThreads(threads: readonly PullReviewThread[]) {
  let unresolved = 0
  for (const thread of threads) {
    if (!thread.isResolved) unresolved++
  }
  const total = threads.length
  return { total, unresolved, resolved: total - unresolved }
}

export function filterReviewThreads(threads: readonly PullReviewThread[], filter: PullReviewFilter) {
  return filter === 'unresolved' ? threads.filter((t) => !t.isResolved) : [...threads]
}

export function formatThreadLocation(thread: Pick<PullReviewThread, 'path' | 'line' | 'originalLine'>) {
  const line = thread.line ?? thread.originalLine
  if (thread.path && line !== null) return `${thread.path}:${line}`
  return thread.path || '行内讨论'
}

export function formatPullTimestamp(iso: string | null | undefined) {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)
}

export function buildDiscussionTimeline(
  issueComments: readonly PullIssueComment[] = [],
  reviews: readonly PullReview[] = [],
): PullDiscussionItem[] {
  const items: (PullDiscussionItem & { time: number; order: number })[] = []
  const toTime = (iso: string | null) => {
    if (!iso) return Number.POSITIVE_INFINITY
    const t = Date.parse(iso)
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
  }
  for (const [idx, c] of issueComments.entries()) {
    items.push({
      key: 'c:' + c.id,
      kind: 'comment',
      author: c.author || '未知用户',
      badgeLabel: '评论',
      badgeTone: 'muted',
      body: c.body || c.bodyText,
      at: c.createdAt,
      time: toTime(c.createdAt),
      order: idx,
    })
  }
  const offset = issueComments.length
  for (const [idx, r] of reviews.entries()) {
    const meta = reviewStateMeta(r.state)
    items.push({
      key: 'r:' + (r.id || r.databaseId || String(idx)),
      kind: 'review',
      author: r.author || '未知用户',
      badgeLabel: meta.label,
      badgeTone: meta.tone,
      body: (r.body || r.bodyMarkdown || '').trim(),
      at: r.submittedAt,
      time: toTime(r.submittedAt),
      order: offset + idx,
    })
  }
  items.sort((a, b) => (a.time !== b.time ? a.time - b.time : a.order - b.order))
  return items.map(({ time: _t, order: _o, ...rest }) => rest)
}

export function canSubmitPullReview(input: {
  event: PullReviewEvent
  body: string
  headSha: string | null | undefined
  state: PullDetail['state']
  isPending: boolean
}): { allowed: boolean; reason?: string } {
  if (input.state === 'merged' || input.state === 'closed') {
    return { allowed: false, reason: '已关闭或已合并的 PR 无法提交审查' }
  }
  if (input.isPending) return { allowed: false }
  if (input.event === 'APPROVE' && !isValidHeadSha(input.headSha)) {
    return { allowed: false, reason: '缺少有效的提交 SHA，无法批准' }
  }
  if (input.event !== 'APPROVE' && input.body.trim().length === 0) {
    return { allowed: false, reason: '请求修改或仅评论时需填写审查意见' }
  }
  return { allowed: true }
}

export function availableLifecycleActions(
  detail: Pick<PullDetail, 'state' | 'isDraft' | 'viewerCanUpdateBranch' | 'headSha'>,
): PullLifecycleOption[] {
  if (detail.state === 'merged') return []
  if (detail.state === 'closed') return [{ action: 'reopen', label: '重新打开' }]
  const actions: PullLifecycleOption[] =
    detail.isDraft || detail.state === 'draft'
      ? [{ action: 'mark_ready', label: '标记为可审查' }]
      : [{ action: 'convert_to_draft', label: '转为草稿' }]
  if (detail.viewerCanUpdateBranch) {
    actions.push({ action: 'update_branch', label: '更新分支', requiresHeadSha: true })
  }
  return actions
}

export function resolveMergeMethods(settings?: PullRepositoryMergeSettings): PullMergeMethod[] {
  if (!settings) return ['squash', 'merge', 'rebase']
  return [...settings.allowedMethods]
}

export function canDirectMerge(
  detail: Pick<PullDetail, 'state' | 'isDraft' | 'headSha' | 'mergeable' | 'mergeSettings'>,
  method: PullMergeMethod | undefined,
  isPending: boolean,
): { allowed: boolean; reason?: string } {
  if (detail.state === 'merged') return { allowed: false, reason: 'PR 已合并' }
  if (detail.state === 'closed') return { allowed: false, reason: 'PR 已关闭' }
  if (detail.state === 'draft' || detail.isDraft) return { allowed: false, reason: '草稿 PR 需先标记为可审查' }
  if (!isValidHeadSha(detail.headSha)) return { allowed: false, reason: '缺少有效的提交 SHA，请刷新后重试' }
  if (detail.mergeable === 'CONFLICTING') return { allowed: false, reason: '存在合并冲突，请先解决冲突' }
  const methods = resolveMergeMethods(detail.mergeSettings)
  if (!methods.length) return { allowed: false, reason: '仓库未启用可用的合并方式' }
  if (!method || !methods.includes(method)) return { allowed: false, reason: '请选择合并方式' }
  if (isPending) return { allowed: false }
  return { allowed: true }
}

export const isKnownMergeNoticeCode = (code: string) => KNOWN_MERGE_NOTICE_CODES.has(code)

export function describePullRefusal(code: string) {
  return Object.hasOwn(PULL_REFUSAL_MESSAGES, code)
    ? PULL_REFUSAL_MESSAGES[code]
    : '操作被 GitHub 拒绝，请刷新后重试'
}

export function PullRefusalBanner({ error, refusedCode }: { error: unknown; refusedCode: string | null }) {
  const noticeError =
    error ?? (refusedCode && isKnownMergeNoticeCode(refusedCode) ? new ApiError(409, refusedCode) : null)
  return (
    <>
      <Notice error={noticeError} />
      {!error && refusedCode && !isKnownMergeNoticeCode(refusedCode) && (
        <div role="alert" data-slot="pull-refusal-notice" className="text-xs text-destructive">
          {describePullRefusal(refusedCode)}
        </div>
      )}
    </>
  )
}

function ReviewThreadCard({
  repo,
  number,
  thread,
  onMutated,
}: {
  repo: string
  number: number
  thread: PullReviewThread
  onMutated: () => void
}) {
  const intents = useIntentKey()
  const [replyOpen, setReplyOpen] = useState(false)
  const [replyBody, setReplyBody] = useState('')
  const [refusal, setRefusal] = useState<string | null>(null)
  const replyIntent = `reply:${repo}:${number}:${thread.id}`
  const resolveIntent = `resolve:${repo}:${number}:${thread.id}:${String(!thread.isResolved)}`

  const reply = useMutation({
    mutationFn: (body: string) =>
      api.replyPullThread({ repo, number, threadId: thread.id, body }, intents.keyFor(replyIntent)),
    onSuccess: (res) => {
      intents.clear(replyIntent)
      if (res.kind === 'refused') {
        setRefusal(res.code)
        return
      }
      setRefusal(null)
      setReplyBody('')
      setReplyOpen(false)
      onMutated()
    },
  })
  const toggleResolve = useMutation({
    mutationFn: (resolved: boolean) =>
      api.resolvePullThread({ repo, number, threadId: thread.id, resolved }, intents.keyFor(resolveIntent)),
    onSuccess: (res) => {
      intents.clear(resolveIntent)
      if (res.kind === 'refused') {
        setRefusal(res.code)
        return
      }
      setRefusal(null)
      onMutated()
    },
  })

  return (
    <article
      data-slot="pull-review-thread"
      className="flex flex-col gap-2 rounded-lg border bg-background p-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="min-w-0 font-mono font-medium text-foreground break-all">
          {formatThreadLocation(thread)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {thread.isOutdated && <SemanticPill label="已过时" tone="muted" />}
          <SemanticPill
            label={thread.isResolved ? '已解决' : '未解决'}
            tone={thread.isResolved ? 'success' : 'attention'}
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        {thread.comments.map((c) => (
          <div key={c.id} className="flex flex-col gap-0.5 border-l-2 pl-2">
            <div className="flex items-center justify-between gap-2 text-muted-foreground">
              <span className="truncate font-medium text-foreground">{c.author || '未知用户'}</span>
              {c.createdAt && <span className="shrink-0 tabular-nums">{formatPullTimestamp(c.createdAt)}</span>}
            </div>
            <p className="whitespace-pre-wrap text-foreground wrap-anywhere">{c.body || c.bodyText}</p>
          </div>
        ))}
        {thread.hasMoreComments && (
          <p className="text-muted-foreground">还有更多回复，请在 GitHub 查看完整记录</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          variant="ghost"
          disabled={reply.isPending || toggleResolve.isPending}
          onClick={() => {
            setRefusal(null)
            setReplyOpen((open) => !open)
          }}
        >
          {replyOpen ? '收起回复' : '回复'}
        </Button>
        <Button
          variant="outline"
          disabled={toggleResolve.isPending || reply.isPending}
          onClick={() => {
            setRefusal(null)
            toggleResolve.mutate(!thread.isResolved)
          }}
        >
          {toggleResolve.isPending ? '更新中…' : thread.isResolved ? '重新打开' : '标记已解决'}
        </Button>
      </div>
      {replyOpen && (
        <form
          data-slot="pull-thread-reply-form"
          className="flex flex-col gap-2 border-t pt-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (replyBody.trim() && !reply.isPending) reply.mutate(replyBody)
          }}
        >
          <Textarea
            aria-label="回复行内讨论"
            rows={2}
            maxLength={65536}
            disabled={reply.isPending}
            placeholder="输入回复内容…"
            value={replyBody}
            onChange={(e) => {
              intents.clear(replyIntent)
              if (reply.isError) reply.reset()
              setRefusal(null)
              setReplyBody(e.currentTarget.value)
            }}
          />
          <div className="flex justify-end gap-1.5">
            <Button variant="ghost" disabled={reply.isPending} onClick={() => setReplyOpen(false)}>
              取消
            </Button>
            <Button variant="primary" type="submit" disabled={!replyBody.trim() || reply.isPending}>
              {reply.isPending ? '发送中…' : '发送回复'}
            </Button>
          </div>
        </form>
      )}
      <PullRefusalBanner error={reply.error ?? toggleResolve.error} refusedCode={refusal} />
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
  const [filter, setFilter] = useState<PullReviewFilter>('unresolved')
  const threads = detail.reviewThreads ?? []
  const counts = summarizeReviewThreads(threads)
  const visible = filterReviewThreads(threads, filter)
  const summaryLabel =
    counts.total === 0 ? '行内讨论 · 暂无' : `行内讨论 · ${counts.unresolved} 未解决 / ${counts.total} 全部`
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
          {visible.length === 0 ? (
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

export function PullDiscussionAndReviewSection({
  detail,
  onMutated,
}: {
  detail: PullDetail
  onMutated: () => void
}) {
  const intents = useIntentKey()
  const [commentBody, setCommentBody] = useState('')
  const [commentRefusal, setCommentRefusal] = useState<string | null>(null)
  const [commentStatus, setCommentStatus] = useState('')
  const [reviewEvent, setReviewEvent] = useState<PullReviewEvent>('COMMENT')
  const [reviewBody, setReviewBody] = useState('')
  const [reviewRefusal, setReviewRefusal] = useState<string | null>(null)
  const [reviewStatus, setReviewStatus] = useState('')

  const commentIntent = `comment:${detail.repo}:${detail.number}`
  const reviewIntent = `review:${detail.repo}:${detail.number}:${reviewEvent}`
  const timeline = buildDiscussionTimeline(detail.issueComments, detail.reviews)
  const canReview = canSubmitPullReview({
    event: reviewEvent,
    body: reviewBody,
    headSha: detail.headSha,
    state: detail.state,
    isPending: false,
  })

  const postComment = useMutation({
    mutationFn: (body: string) =>
      api.commentOnPull({ repo: detail.repo, number: detail.number, body }, intents.keyFor(commentIntent)),
    onSuccess: (res) => {
      intents.clear(commentIntent)
      if (res.kind === 'refused') {
        setCommentRefusal(res.code)
        return
      }
      setCommentRefusal(null)
      setCommentBody('')
      setCommentStatus('已发表评论')
      onMutated()
    },
  })
  const submitReview = useMutation({
    mutationFn: () =>
      api.reviewPull(
        {
          repo: detail.repo,
          number: detail.number,
          event: reviewEvent,
          body: reviewBody.trim(),
          expectedHeadSha: isValidHeadSha(detail.headSha) ? detail.headSha : undefined,
        },
        intents.keyFor(reviewIntent),
      ),
    onSuccess: (res) => {
      intents.clear(reviewIntent)
      if (res.kind === 'refused') {
        setReviewRefusal(res.code)
        return
      }
      setReviewRefusal(null)
      setReviewBody('')
      setReviewStatus('已提交审查')
      onMutated()
    },
  })
  const reviewCheck = canSubmitPullReview({
    event: reviewEvent,
    body: reviewBody,
    headSha: detail.headSha,
    state: detail.state,
    isPending: submitReview.isPending,
  })

  return (
    <section data-slot="pull-discussion" className="flex flex-col gap-3 rounded-xl border bg-card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
          <MessageSquare aria-hidden="true" />
          <h3>讨论与审查</h3>
        </div>
        <span className="text-xs tabular-nums text-muted-foreground">{timeline.length} 条</span>
      </div>
      {timeline.length === 0 ? (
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
                    {formatPullTimestamp(item.at)}
                  </span>
                )}
              </div>
              {item.body && <p className="whitespace-pre-wrap text-foreground wrap-anywhere">{item.body}</p>}
            </article>
          ))}
        </div>
      )}
      <form
        data-slot="pull-comment-form"
        className="flex flex-col gap-2 border-t pt-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (commentBody.trim() && !postComment.isPending) {
            setCommentStatus('')
            postComment.mutate(commentBody)
          }
        }}
      >
        <Textarea
          aria-label="添加 PR 评论"
          rows={2}
          maxLength={65536}
          disabled={postComment.isPending}
          placeholder="添加讨论评论…"
          value={commentBody}
          onChange={(e) => {
            intents.clear(commentIntent)
            if (postComment.isError) postComment.reset()
            setCommentRefusal(null)
            setCommentStatus('')
            setCommentBody(e.currentTarget.value)
          }}
        />
        <div className="flex items-center justify-between gap-2">
          {commentStatus ? (
            <span role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
              <Check aria-hidden="true" />
              {commentStatus}
            </span>
          ) : (
            <span aria-hidden="true" />
          )}
          <Button variant="outline" type="submit" disabled={!commentBody.trim() || postComment.isPending}>
            <Send aria-hidden="true" />
            {postComment.isPending ? '发表中…' : '发表评论'}
          </Button>
        </div>
        <PullRefusalBanner error={postComment.error} refusedCode={commentRefusal} />
      </form>
      {detail.state !== 'merged' && detail.state !== 'closed' && (
        <form
          data-slot="pull-review-form"
          className="flex flex-col gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault()
            if (reviewCheck.allowed) {
              setReviewStatus('')
              submitReview.mutate()
            }
          }}
        >
          <span className="text-xs font-medium text-muted-foreground">提交审查</span>
          <SegmentedControl
            label="审查结论"
            value={reviewEvent}
            onValueChange={(next) => {
              if (next === 'APPROVE' || next === 'REQUEST_CHANGES' || next === 'COMMENT') {
                intents.clear(reviewIntent)
                submitReview.reset()
                setReviewRefusal(null)
                setReviewStatus('')
                setReviewEvent(next)
              }
            }}
            options={REVIEW_EVENT_OPTIONS}
          />
          <Textarea
            aria-label="审查意见"
            rows={2}
            maxLength={65536}
            disabled={submitReview.isPending}
            placeholder={reviewEvent === 'APPROVE' ? '补充批准说明（可选）…' : '填写审查意见…'}
            value={reviewBody}
            onChange={(e) => {
              intents.clear(reviewIntent)
              if (submitReview.isError) submitReview.reset()
              setReviewRefusal(null)
              setReviewStatus('')
              setReviewBody(e.currentTarget.value)
            }}
          />
          {!canReview.allowed && canReview.reason && (
            <p className="text-xs text-muted-foreground">{canReview.reason}</p>
          )}
          <div className="flex items-center justify-between gap-2">
            {reviewStatus ? (
              <span role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
                <Check aria-hidden="true" />
                {reviewStatus}
              </span>
            ) : (
              <span aria-hidden="true" />
            )}
            <Button variant="primary" type="submit" disabled={!reviewCheck.allowed}>
              {submitReview.isPending ? '提交中…' : '提交审查'}
            </Button>
          </div>
          <PullRefusalBanner error={submitReview.error} refusedCode={reviewRefusal} />
        </form>
      )}
    </section>
  )
}
