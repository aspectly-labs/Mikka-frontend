import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useQuery } from '@tanstack/react-query'
import { api, isValidHeadSha } from '@mikka/client'
import type * as C from '@mikka/client'
import { Disclosure } from '@mikka/ui'
import { ExternalLink, FileDiff, ShieldCheck } from 'lucide-react'
import { Notice } from './controls'
import { AgentBrandMark } from './ProviderMark'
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

const ti = i18n.getFixedT(null, 'inspector')
const tf = i18n.getFixedT(null, 'factory')

export const PULL_MERGE_METHOD_LABELS: Record<C.PullMergeMethod, string> = {
  get squash() {
    return ti('Squash and merge')
  },
  get merge() {
    return ti('Merge commit')
  },
  get rebase() {
    return ti('Rebase and merge')
  },
}
const PULL_STATE_KEYS = {
  open: { label: 'Open', tone: 'working' },
  closed: { label: 'Closed', tone: 'destructive' },
  draft: { label: 'Draft', tone: 'muted' },
} as const
const PULL_MERGEABLE_KEYS = {
  MERGEABLE: { label: 'Mergeable', tone: 'success' },
  CONFLICTING: { label: 'Conflicting', tone: 'destructive' },
  UNKNOWN: { label: 'Checking', tone: 'attention' },
} as const
const REVIEW_STATE_KEYS = {
  APPROVED: { label: 'Approved', tone: 'success' },
  CHANGES_REQUESTED: { label: 'Changes requested', tone: 'destructive' },
  COMMENTED: { label: 'Comment', tone: 'muted' },
  PENDING: { label: 'Pending submission', tone: 'attention' },
  DISMISSED: { label: 'Dismissed', tone: 'muted' },
} as const
const REVIEW_DECISION_KEYS = {
  APPROVED: { label: 'Review approved', tone: 'success' },
  CHANGES_REQUESTED: { label: 'Changes requested', tone: 'destructive' },
  REVIEW_REQUIRED: { label: 'Review required', tone: 'attention' },
} as const
const GITHUB_PULL_PATH_RE = /^\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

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
export const pullStateMeta = (state: C.PullDetail['state']): ToneMeta =>
  state === 'merged'
    ? { label: tf('Merged'), tone: 'success' }
    : { label: ti(PULL_STATE_KEYS[state].label), tone: PULL_STATE_KEYS[state].tone }
export const pullMergeableMeta = (mergeable: C.PullDetail['mergeable']): ToneMeta => ({
  label: ti(PULL_MERGEABLE_KEYS[mergeable].label),
  tone: PULL_MERGEABLE_KEYS[mergeable].tone,
})
export const pullCheckStateMeta = (state: C.PullCheck['state']): ToneMeta =>
  state === 'failure'
    ? { label: tf('Failed'), tone: 'destructive' }
    : state === 'pending'
      ? { label: tf('In progress'), tone: 'working' }
      : {
          label: ti(state === 'success' ? 'Passed' : 'Skipped'),
          tone: state === 'success' ? 'success' : 'muted',
        }
export const reviewStateMeta = (state: C.PullReview['state']): ToneMeta => ({
  label: ti(REVIEW_STATE_KEYS[state].label),
  tone: REVIEW_STATE_KEYS[state].tone,
})
export const pullReviewDecisionMeta = (decision: string | null | undefined): ToneMeta | null => {
  if (!decision || !Object.hasOwn(REVIEW_DECISION_KEYS, decision)) return null
  const entry = REVIEW_DECISION_KEYS[decision as keyof typeof REVIEW_DECISION_KEYS]
  return { label: ti(entry.label), tone: entry.tone }
}

export function summarizePullChecks(checks: readonly C.PullCheck[]) {
  const c = { total: checks.length, passed: 0, failed: 0, pending: 0, skipped: 0 }
  for (const check of checks) {
    if (check.state === 'success') c.passed++
    else if (check.state === 'failure') c.failed++
    else if (check.state === 'pending') c.pending++
    else c.skipped++
  }
  const parts: string[] = []
  if (c.passed) parts.push(ti('{{count, number}} passed', { count: c.passed }))
  if (c.failed) parts.push(ti('{{count, number}} failed', { count: c.failed }))
  if (c.pending) parts.push(ti('{{count, number}} in progress', { count: c.pending }))
  if (c.skipped) parts.push(ti('{{count, number}} skipped', { count: c.skipped }))
  const summaryText = parts.length
    ? ti('Checks · {{summary}}', { summary: parts.join(' · ') })
    : ti('Checks · None')
  return { ...c, summaryText }
}

export function pullChecksRollupMeta(
  checks: C.PullDetail['checks'],
  checkRuns: readonly C.PullCheck[],
): ToneMeta {
  const c = summarizePullChecks(checkRuns)
  if (checks === 'FAILURE' || checks === 'ERROR' || c.failed > 0)
    return {
      label:
        c.failed > 0 ? ti('Checks failed ({{count, number}})', { count: c.failed }) : ti('Checks failed'),
      tone: 'destructive',
    }
  if (checks === 'PENDING' || checks === 'EXPECTED' || c.pending > 0)
    return {
      label:
        c.pending > 0
          ? ti('Checks in progress ({{count, number}})', { count: c.pending })
          : ti('Checks in progress'),
      tone: 'working',
    }
  if (checks === 'SUCCESS' || (c.total > 0 && c.passed > 0))
    return {
      label:
        c.total > 0
          ? ti('Checks passed ({{passed, number}}/{{total, number}})', { passed: c.passed, total: c.total })
          : ti('Checks passed'),
      tone: 'success',
    }
  return { label: ti(c.total > 0 && c.skipped === c.total ? 'Checks skipped' : 'No checks'), tone: 'muted' }
}

export function summarizeReviewThreads(threads: readonly C.PullReviewThread[]) {
  const unresolved = threads.filter((t) => !t.isResolved).length
  return { total: threads.length, unresolved, resolved: threads.length - unresolved }
}

export const filterReviewThreads = (threads: readonly C.PullReviewThread[], filter: PullReviewFilter) =>
  filter === 'unresolved' ? threads.filter((t) => !t.isResolved) : [...threads]

export function formatThreadLocation(thread: Pick<C.PullReviewThread, 'path' | 'line' | 'originalLine'>) {
  const line = thread.line ?? thread.originalLine
  return thread.path && line !== null ? `${thread.path}:${line}` : thread.path || ti('Inline discussion')
}

export function formatPullTimestamp(iso: string | null | undefined) {
  const parsed = iso ? new Date(iso) : null
  if (!parsed || Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat(i18n.language, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(parsed)
}

export function buildDiscussionTimeline(
  issueComments: readonly C.PullIssueComment[] = [],
  reviews: readonly C.PullReview[] = [],
): PullDiscussionItem[] {
  const toTime = (iso: string | null) => {
    const t = iso ? Date.parse(iso) : Number.NaN
    return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t
  }
  const unknownUser = ti('Unknown user')
  const commentLabel = ti('Comment')
  const rows: PullDiscussionItem[] = [
    ...issueComments.map((c) => ({
      key: 'c:' + c.id,
      kind: 'comment' as const,
      author: c.author || unknownUser,
      badgeLabel: commentLabel,
      badgeTone: 'muted' as SemanticTone,
      body: c.body || c.bodyText,
      at: c.createdAt,
    })),
    ...reviews.flatMap((r, idx) => {
      const body = (r.body || r.bodyMarkdown || '').trim()
      if (r.state === 'COMMENTED' && !body) return []
      const m = reviewStateMeta(r.state)
      return [
        {
          key: 'r:' + (r.id || r.databaseId || String(idx)),
          kind: 'review' as const,
          author: r.author || unknownUser,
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
  if (detail.state === 'merged') return { allowed: false, reason: ti('PR is already merged') }
  if (detail.state === 'closed') return { allowed: false, reason: tf('PR closed') }
  if (detail.state === 'draft' || detail.isDraft)
    return { allowed: false, reason: ti('Mark PR ready before merging') }
  if (!isValidHeadSha(detail.headSha))
    return { allowed: false, reason: ti('Missing commit SHA. Refresh to retry.') }
  if (detail.mergeable === 'CONFLICTING')
    return { allowed: false, reason: ti('Resolve merge conflicts first') }
  const methods = resolveMergeMethods(detail.mergeSettings)
  if (!methods.length) return { allowed: false, reason: ti('No merge methods enabled') }
  if (!method || !methods.includes(method)) return { allowed: false, reason: ti('Select a merge method') }
  return { allowed: !isPending }
}

const hunkKey = (hunk: DiffHunk) =>
  hunk.header + '\n' + hunk.lines.map((l) => l.kind + ':' + l.text).join('\n')

export function extractReviewThreadDiffs(threads: readonly C.PullReviewThread[] = []): ParsedDiffFile[] {
  const byPath = new Map<string, { file: ParsedDiffFile; seen: Set<string> }>()
  for (const thread of threads) {
    const raw = thread.diffHunk || thread.comments.find((c) => c.diffHunk)?.diffHunk
    if (!raw) continue
    for (const parsed of parseUnifiedDiff(raw, thread.path || ti('Inline discussion'))) {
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
  const { t } = useTranslation('inspector')
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 font-medium tabular-nums">
      {typeof detail.additions === 'number' && <span className="text-diff-add-fg">+{detail.additions}</span>}
      {typeof detail.deletions === 'number' && (
        <span className="text-diff-remove-fg">-{detail.deletions}</span>
      )}
      <span className="text-muted-foreground">
        {t('{{count, number}} files', { count: detail.changedFiles })}
      </span>
    </span>
  )
}

export function PullChecksSection({ detail }: { detail: C.PullDetail }) {
  const { t } = useTranslation('inspector')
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
          {!detail.checkRuns.length && <p className="text-muted-foreground">{t('No CI checks')}</p>}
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
                      aria-label={t('View check {{name}}', { name: check.name })}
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
            <p className="text-muted-foreground">{t('Partial checks shown. View all on GitHub.')}</p>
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
  const { t, i18n: currentI18n } = useTranslation('inspector')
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
  const hunkDiffs = useMemo(
    () => extractReviewThreadDiffs(p.detail.reviewThreads),
    [p.detail.reviewThreads, currentI18n.language],
  )
  const filesUrl = safeGitHubPullFilesUrl(p.detail.url)
  const tooLarge = q.data?.state === 'tooLarge'
  const emptyText = p.detail.changedFiles
    ? t('No local diff. View {{count, number}} files on GitHub.', {
        count: p.detail.changedFiles,
      })
    : t('No file changes')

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
            <AgentBrandMark brand="github" />
            <span>{t('View full diff on GitHub')}</span>
            <ExternalLink aria-hidden="true" />
          </a>
        )}
      </div>
      {p.threadId && <Notice error={q.error} retry={() => void q.refetch()} />}
      {p.threadId && q.isLoading && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading code changes…')}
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
          {t('Diff too large. View on GitHub above.')}
        </p>
      ) : hunkDiffs.length > 0 ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-muted-foreground">{t('Hunks from inline discussions')}</p>
          <DiffViewSection files={hunkDiffs} source="discussion" />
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
