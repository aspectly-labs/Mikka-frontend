import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError, describeError } from '@mikka/client'
import type * as C from '@mikka/client'
import { Disclosure } from '@mikka/ui'
import { Check, ExternalLink, FileDiff, ShieldCheck } from 'lucide-react'
import { Notice } from './controls'
import { changedFilesToDiffFiles, parseUnifiedDiff } from './diffParsing'
import type { DiffHunk, ParsedDiffFile } from './DiffViewer'
import { DiffViewSection } from './InspectorDiffTab'
import { SemanticPill } from './PlanningBadges'
import type { SemanticTone } from './schedule'

export type PullTarget = { repo: string; number: number; title?: string; url: string }
export type PullReviewFilter = 'unresolved' | 'all'
export type PullDiscussionItem = {
  key: string
  kind: 'comment' | 'review'
  author: string
  badgeLabel: string
  badgeTone: SemanticTone
  body: string
  at: string | null
}
type ToneMeta = { label: string; tone: SemanticTone }

export const PULL_MERGE_METHOD_LABELS: Record<C.PullMergeMethod, string> = {
  squash: '压缩合并',
  merge: '合并提交',
  rebase: '变基合并',
}
const PULL_STATE_META: Record<C.PullDetail['state'], ToneMeta> = {
  open: { label: '开放中', tone: 'working' },
  merged: { label: '已合并', tone: 'success' },
  closed: { label: '已关闭', tone: 'destructive' },
  draft: { label: '草稿', tone: 'muted' },
}
const PULL_MERGEABLE_META: Record<C.PullDetail['mergeable'], ToneMeta> = {
  MERGEABLE: { label: '可合并', tone: 'success' },
  CONFLICTING: { label: '存在冲突', tone: 'destructive' },
  UNKNOWN: { label: '检查中', tone: 'attention' },
}
const PULL_CHECK_STATE_META: Record<C.PullCheck['state'], ToneMeta> = {
  success: { label: '通过', tone: 'success' },
  failure: { label: '失败', tone: 'destructive' },
  pending: { label: '进行中', tone: 'working' },
  skipped: { label: '已跳过', tone: 'muted' },
}
const REVIEW_STATE_META: Record<C.PullReview['state'], ToneMeta> = {
  APPROVED: { label: '已批准', tone: 'success' },
  CHANGES_REQUESTED: { label: '请求修改', tone: 'destructive' },
  COMMENTED: { label: '评论', tone: 'muted' },
  PENDING: { label: '待提交', tone: 'attention' },
  DISMISSED: { label: '已撤回', tone: 'muted' },
}
const REVIEW_DECISION_META: Record<string, ToneMeta> = {
  APPROVED: { label: '审查通过', tone: 'success' },
  CHANGES_REQUESTED: { label: '请求修改', tone: 'destructive' },
  REVIEW_REQUIRED: { label: '待审查', tone: 'attention' },
}
const PULL_TIME_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})
const HEAD_SHA_RE = /^[a-f0-9]{40}$/
const GITHUB_PULL_PATH_RE = /^\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/
const KNOWN_MERGE_NOTICE_CODES = new Set(
  'githubMergeAuthorizationRequired githubMergeForbidden githubMergeConflict githubMergeBlocked githubMergeHeadMoved githubMergeClosed githubUnavailable'.split(
    ' ',
  ),
)
const PULL_REFUSAL_MESSAGES: Record<string, string> = {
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
}

export const isValidHeadSha = (sha: string | null | undefined): sha is string =>
  typeof sha === 'string' && HEAD_SHA_RE.test(sha)

function parseSafeHttpsUrl(url: string | null | undefined): URL | null {
  const trimmed = url?.trim() ?? ''
  if (!trimmed || /[\s\\]/.test(trimmed)) return null
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.protocol !== 'https:' || !parsed.hostname) return null
  return parsed.username || parsed.password ? null : parsed
}

export function isSafeGitHubPullUrl(url: string | null | undefined): url is string {
  const parsed = parseSafeHttpsUrl(url)
  return Boolean(
    parsed && parsed.hostname === 'github.com' && !parsed.port && GITHUB_PULL_PATH_RE.test(parsed.pathname),
  )
}

export const isSafeExternalCheckUrl = (url: string | null | undefined): url is string =>
  parseSafeHttpsUrl(url) !== null
export const safeGitHubPullFilesUrl = (url: string | null | undefined): string | null =>
  isSafeGitHubPullUrl(url) ? url.trim().replace(/\/$/, '') + '/files' : null
export const resolveEffectivePullState = (detail: Pick<C.PullDetail, 'state' | 'isDraft'>) =>
  detail.state === 'open' && detail.isDraft ? 'draft' : detail.state
export const pullStateMeta = (state: C.PullDetail['state']) => PULL_STATE_META[state]
export const pullMergeableMeta = (mergeable: C.PullDetail['mergeable']) => PULL_MERGEABLE_META[mergeable]
export const pullCheckStateMeta = (state: C.PullCheck['state']) => PULL_CHECK_STATE_META[state]
export const reviewStateMeta = (state: C.PullReview['state']) => REVIEW_STATE_META[state]
export const pullReviewDecisionMeta = (decision: string | null | undefined): ToneMeta | null =>
  decision && Object.hasOwn(REVIEW_DECISION_META, decision) ? REVIEW_DECISION_META[decision] : null

export function summarizePullChecks(checks: readonly C.PullCheck[]) {
  const c = { total: checks.length, passed: 0, failed: 0, pending: 0, skipped: 0 }
  for (const check of checks) {
    if (check.state === 'success') c.passed++
    else if (check.state === 'failure') c.failed++
    else if (check.state === 'pending') c.pending++
    else c.skipped++
  }
  const parts: string[] = []
  if (c.passed) parts.push(`${c.passed} 通过`)
  if (c.failed) parts.push(`${c.failed} 失败`)
  if (c.pending) parts.push(`${c.pending} 进行中`)
  if (c.skipped) parts.push(`${c.skipped} 已跳过`)
  const summaryText = parts.length ? `检查项 · ${parts.join(' · ')}` : '检查项 · 暂无'
  return { ...c, summaryText }
}

export function pullChecksRollupMeta(
  checks: C.PullDetail['checks'],
  checkRuns: readonly C.PullCheck[],
): ToneMeta {
  const c = summarizePullChecks(checkRuns)
  if (checks === 'FAILURE' || checks === 'ERROR' || c.failed > 0)
    return { label: c.failed > 0 ? `检查失败 (${c.failed})` : '检查失败', tone: 'destructive' }
  if (checks === 'PENDING' || checks === 'EXPECTED' || c.pending > 0)
    return { label: c.pending > 0 ? `检查进行中 (${c.pending})` : '检查进行中', tone: 'working' }
  if (checks === 'SUCCESS' || (c.total > 0 && c.passed > 0))
    return { label: c.total > 0 ? `检查通过 (${c.passed}/${c.total})` : '检查通过', tone: 'success' }
  return { label: c.total > 0 && c.skipped === c.total ? '检查已跳过' : '暂无检查', tone: 'muted' }
}

export function summarizeReviewThreads(threads: readonly C.PullReviewThread[]) {
  const unresolved = threads.filter((t) => !t.isResolved).length
  return { total: threads.length, unresolved, resolved: threads.length - unresolved }
}

export const filterReviewThreads = (threads: readonly C.PullReviewThread[], filter: PullReviewFilter) =>
  filter === 'unresolved' ? threads.filter((t) => !t.isResolved) : [...threads]

export function formatThreadLocation(thread: Pick<C.PullReviewThread, 'path' | 'line' | 'originalLine'>) {
  const line = thread.line ?? thread.originalLine
  return thread.path && line !== null ? `${thread.path}:${line}` : thread.path || '行内讨论'
}

export function formatPullTimestamp(iso: string | null | undefined) {
  const parsed = iso ? new Date(iso) : null
  return parsed && !Number.isNaN(parsed.getTime()) ? PULL_TIME_FORMAT.format(parsed) : ''
}

export function buildDiscussionTimeline(
  issueComments: readonly C.PullIssueComment[] = [],
  reviews: readonly C.PullReview[] = [],
): PullDiscussionItem[] {
  const toTime = (iso: string | null) => {
    const t = iso ? Date.parse(iso) : Number.NaN
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
  }
  const rows: PullDiscussionItem[] = [
    ...issueComments.map((c) => ({
      key: 'c:' + c.id,
      kind: 'comment' as const,
      author: c.author || '未知用户',
      badgeLabel: '评论',
      badgeTone: 'muted' as SemanticTone,
      body: c.body || c.bodyText,
      at: c.createdAt,
    })),
    ...reviews.flatMap((r, idx) => {
      const body = (r.body || r.bodyMarkdown || '').trim()
      if (r.state === 'COMMENTED' && !body) return []
      const m = REVIEW_STATE_META[r.state]
      return [
        {
          key: 'r:' + (r.id || r.databaseId || String(idx)),
          kind: 'review' as const,
          author: r.author || '未知用户',
          badgeLabel: m.label,
          badgeTone: m.tone,
          body,
          at: r.submittedAt,
        },
      ]
    }),
  ]
  return rows.sort((a, b) => {
    const ta = toTime(a.at)
    const tb = toTime(b.at)
    return ta === tb ? 0 : ta - tb
  })
}

export const resolveMergeMethods = (settings?: C.PullRepositoryMergeSettings): C.PullMergeMethod[] =>
  settings ? [...settings.allowedMethods] : ['squash', 'merge', 'rebase']

export function canDirectMerge(
  detail: Pick<C.PullDetail, 'state' | 'isDraft' | 'headSha' | 'mergeable' | 'mergeSettings'>,
  method: C.PullMergeMethod | undefined,
  isPending: boolean,
): { allowed: boolean; reason?: string } {
  if (detail.state === 'merged') return { allowed: false, reason: 'PR 已合并' }
  if (detail.state === 'closed') return { allowed: false, reason: 'PR 已关闭' }
  if (detail.state === 'draft' || detail.isDraft)
    return { allowed: false, reason: '草稿 PR 需先标记为可审查' }
  if (!isValidHeadSha(detail.headSha)) return { allowed: false, reason: '缺少有效的提交 SHA，请刷新后重试' }
  if (detail.mergeable === 'CONFLICTING') return { allowed: false, reason: '存在合并冲突，请先解决冲突' }
  const methods = resolveMergeMethods(detail.mergeSettings)
  if (!methods.length) return { allowed: false, reason: '仓库未启用可用的合并方式' }
  if (!method || !methods.includes(method)) return { allowed: false, reason: '请选择合并方式' }
  return { allowed: !isPending }
}

export const isKnownMergeNoticeCode = (code: string) => KNOWN_MERGE_NOTICE_CODES.has(code)
export function describePullRefusal(code: string) {
  if (isKnownMergeNoticeCode(code)) return describeError(new ApiError(409, code))
  return Object.hasOwn(PULL_REFUSAL_MESSAGES, code)
    ? PULL_REFUSAL_MESSAGES[code]
    : '操作被 GitHub 拒绝，请刷新后重试'
}

const hunkKey = (hunk: DiffHunk) =>
  hunk.header + '\n' + hunk.lines.map((l) => l.kind + ':' + l.text).join('\n')

export function extractReviewThreadDiffs(threads: readonly C.PullReviewThread[] = []): ParsedDiffFile[] {
  const byPath = new Map<string, { file: ParsedDiffFile; seen: Set<string> }>()
  for (const thread of threads) {
    const raw = thread.diffHunk || thread.comments.find((c) => c.diffHunk)?.diffHunk
    if (!raw) continue
    for (const parsed of parseUnifiedDiff(raw, thread.path || '行内讨论')) {
      const entry = byPath.get(parsed.path) ?? {
        file: { path: parsed.path, additions: 0, deletions: 0, hunks: [] },
        seen: new Set<string>(),
      }
      byPath.set(parsed.path, entry)
      for (const hunk of parsed.hunks) {
        const key = hunkKey(hunk)
        if (entry.seen.has(key)) continue
        entry.seen.add(key)
        entry.file.hunks.push(hunk)
        entry.file.additions += hunk.lines.filter((l) => l.kind === 'add').length
        entry.file.deletions += hunk.lines.filter((l) => l.kind === 'remove').length
      }
    }
  }
  return [...byPath.values()].map((e) => e.file)
}

export function PullDiffStats({
  detail,
}: {
  detail: Pick<C.PullDetail, 'additions' | 'deletions' | 'changedFiles'>
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 font-medium tabular-nums">
      {typeof detail.additions === 'number' && <span className="text-diff-add-fg">+{detail.additions}</span>}
      {typeof detail.deletions === 'number' && (
        <span className="text-diff-remove-fg">-{detail.deletions}</span>
      )}
      <span className="text-muted-foreground">{detail.changedFiles} 文件</span>
    </span>
  )
}

export function PullStatusBadge({ status }: { status: string }) {
  if (!status) return null
  return (
    <span role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
      <Check aria-hidden="true" />
      {status}
    </span>
  )
}

export function PullRefusalBanner({ error, refusedCode }: { error: unknown; refusedCode: string | null }) {
  const known = Boolean(refusedCode && isKnownMergeNoticeCode(refusedCode))
  return (
    <>
      <Notice error={error ?? (known && refusedCode ? new ApiError(409, refusedCode) : null)} />
      {!error && refusedCode && !known && (
        <div role="alert" data-slot="pull-refusal-notice" className="text-xs text-destructive">
          {describePullRefusal(refusedCode)}
        </div>
      )}
    </>
  )
}

export function PullChecksSection({ detail }: { detail: C.PullDetail }) {
  const summary = summarizePullChecks(detail.checkRuns)
  return (
    <section data-slot="pull-checks" className="rounded-xl border bg-card p-1.5">
      <Disclosure
        defaultOpen={summary.failed > 0 || summary.pending > 0}
        trigger={
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-foreground">
            <ShieldCheck aria-hidden="true" />
            <span className="truncate tabular-nums">{summary.summaryText}</span>
          </span>
        }
      >
        <div className="flex flex-col gap-2 border-t px-2 py-2.5 text-xs">
          {!detail.checkRuns.length && <p className="text-muted-foreground">暂无 CI 检查记录</p>}
          {detail.checkRuns.map((check, idx) => {
            const meta = pullCheckStateMeta(check.state)
            const subtitle = check.title || check.description || check.appName
            return (
              <div
                key={(check.id || check.name) + ':' + idx}
                data-slot="pull-check-item"
                className="flex items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate font-medium text-foreground">{check.name}</span>
                  {subtitle && <span className="truncate text-muted-foreground">{subtitle}</span>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <SemanticPill label={meta.label} tone={meta.tone} />
                  {isSafeExternalCheckUrl(check.url) && (
                    <a
                      href={check.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`查看检查 ${check.name}`}
                      className="btn shrink-0 text-muted-foreground hover:text-foreground"
                      data-variant="icon"
                    >
                      <ExternalLink aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            )
          })}
          {detail.moreChecks && (
            <p className="text-muted-foreground">仅显示部分检查项，完整列表请在 GitHub 查看</p>
          )}
        </div>
      </Disclosure>
    </section>
  )
}

export function PullDiffSection(p: {
  scope: string
  threadId?: string
  detail: C.PullDetail
  active: boolean
}) {
  const q = useQuery({
    queryKey: [p.scope, 'threadChanges', p.threadId],
    queryFn: ({ signal }) => api.threadChanges(p.threadId!, signal),
    enabled: p.active && Boolean(p.threadId),
    retry: false,
  })
  const checkpointDiffs = useMemo(
    () => (q.data?.state === 'ready' ? changedFilesToDiffFiles(q.data.changes.files) : []),
    [q.data],
  )
  const hunkDiffs = useMemo(() => extractReviewThreadDiffs(p.detail.reviewThreads), [p.detail.reviewThreads])
  const filesUrl = safeGitHubPullFilesUrl(p.detail.url)
  const tooLarge = q.data?.state === 'tooLarge'
  const emptyText = p.detail.changedFiles
    ? `当前工作区暂无本地检查点 Diff，可在 GitHub 查看全部 ${p.detail.changedFiles} 个变更文件`
    : '暂无文件变更'

  return (
    <section data-slot="pull-diff-section" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <FileDiff aria-hidden="true" />
          <PullDiffStats detail={p.detail} />
        </div>
        {filesUrl && (
          <a
            data-slot="pull-files-github-link"
            href={filesUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
          >
            <span>在 GitHub 查看完整 Diff</span>
            <ExternalLink aria-hidden="true" />
          </a>
        )}
      </div>
      {p.threadId && <Notice error={q.error} retry={() => void q.refetch()} />}
      {p.threadId && q.isLoading && (
        <p role="status" className="text-xs text-muted-foreground">
          正在加载代码变更…
        </p>
      )}
      {checkpointDiffs.length > 0 ? (
        <DiffViewSection files={checkpointDiffs} source="checkpoint" />
      ) : tooLarge ? (
        <p
          data-slot="pull-diff-too-large"
          role="status"
          className="rounded-lg border bg-card p-3.5 text-center text-xs text-muted-foreground"
        >
          工作区代码变更过大，请点击上方链接在 GitHub 查看完整 Diff。
        </p>
      ) : hunkDiffs.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">行内审查讨论关联的代码片段</p>
          <DiffViewSection files={hunkDiffs} source="prose" />
        </div>
      ) : (
        !(p.threadId && (q.isLoading || q.error)) && (
          <p
            data-slot="pull-diff-empty"
            className="rounded-lg border bg-card p-3.5 text-center text-xs text-muted-foreground"
          >
            {emptyText}
          </p>
        )
      )}
    </section>
  )
}
