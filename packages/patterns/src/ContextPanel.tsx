import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  threadMessages,
  type Account,
  type Bot,
  type ChangedFile,
  type Chat,
  type Detail,
  type Environment,
  type FactoryActivityData,
  type FactoryPublicStage,
  type Pull,
  type ThreadChangesResult,
  type ThreadGitStatus,
} from '@mikka/client'
import { useEffect, useMemo, useState } from 'react'
import { Button, Input, SectionTabs } from '@mikka/ui'
import {
  ChevronRight,
  ExternalLink,
  FolderOpen,
  GitBranch,
  GitPullRequest,
  History,
  MessagesSquare,
  RefreshCw,
} from 'lucide-react'
import {
  Icon,
  Notice,
  ThreadLink,
  useDirectory,
  useIntentKey,
  type DiffView,
  type OpenView,
} from './controls'
import {
  DiffViewPresentation,
  FileStatusBadge,
  type DiffHunk,
  type DiffLine,
  type ParsedDiffFile,
} from './DiffViewer'
import { factoryStageLabel, projectWarpFactory, type PullsReadState } from './FactoryFlow'
import { pages } from './NavigationSidebar'
import { SandboxInspector } from './SandboxInspector'

export {
  DiffViewPresentation,
  threadFileStatusLabel,
  toSplitDiffRows,
  type DiffHunk,
  type DiffLine,
  type DiffLineKind,
  type ParsedDiffFile,
  type SplitDiffRow,
} from './DiffViewer'
export { formatUptime, resolveSandboxLifecycleAction, threadMachineStateLabel } from './SandboxInspector'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

type DiffViewRoot = { dataset?: { diffView?: string }; getAttribute?: (name: string) => string | null }

export function readDocumentDiffView(root?: DiffViewRoot | null): DiffView {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null)
  const raw = target?.dataset?.diffView ?? target?.getAttribute?.('data-diff-view')
  return raw === 'split' ? 'split' : 'unified'
}

export function observeDiffView(onChange: (next: DiffView) => void, root?: HTMLElement | null): () => void {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null)
  if (!target) return () => {}
  onChange(readDocumentDiffView(target))
  if (typeof MutationObserver === 'undefined') return () => {}
  const observer = new MutationObserver(() => onChange(readDocumentDiffView(target)))
  observer.observe(target, { attributes: true, attributeFilter: ['data-diff-view'] })
  return () => observer.disconnect()
}

export function useDiffView(override?: DiffView): DiffView {
  const [observed, setObserved] = useState<DiffView>(() => override ?? readDocumentDiffView())
  useEffect(() => (override ? undefined : observeDiffView(setObserved)), [override])
  return override ?? observed
}

export function DiffViewSection({
  files,
  diffView,
  onLayoutChange,
  source,
}: {
  files: ParsedDiffFile[]
  diffView?: DiffView
  onLayoutChange?: (next: DiffView) => void
  source?: 'checkpoint' | 'prose'
}) {
  const baseLayout = useDiffView(diffView)
  const [localLayout, setLocalLayout] = useState<DiffView | null>(null)
  const [prevBase, setPrevBase] = useState(baseLayout)
  if (baseLayout !== prevBase) {
    setPrevBase(baseLayout)
    setLocalLayout(null)
  }
  const layout = localLayout ?? baseLayout
  return (
    <DiffViewPresentation
      files={files}
      layout={layout}
      source={source}
      onLayoutChange={(next) => {
        setLocalLayout(next)
        onLayoutChange?.(next)
      }}
    />
  )
}

type InspectorTabId = 'overview' | 'diff' | 'files' | 'setup'

const ACTIVITY_STAGE_LABELS: Record<string, string> = {
  triage: '分诊',
  clarify: '澄清',
  spec: '方案',
  implement: '实现',
  execute: '实现',
  review: '审阅',
  approval: '验收',
  publish: '发布',
  monitor: '监控',
  handoff: '交给你',
  completed: '完成',
  cancelled: '已取消',
}

const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  pending: '等待中',
  running: '进行中',
  waiting: '等待回应',
  passed: '已通过',
  failed: '失败',
  blocked: '阻塞',
  cancelled: '已取消',
  revoked: '已撤销',
}

const EVIDENCE_KIND_LABELS: Record<string, string> = {
  plan: '方案文档',
  acceptance: '验收报告',
  document: '文档',
  image: '截图',
  video: '录屏',
  pull_request: '拉取请求',
}

const ACTIVE_THREAD_STATUSES = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])
const hunkHeaderPattern = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/
const fencedDiffPattern = /^(`{3,})(?:diff|patch)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gm
const standaloneDiffChunkTypes = new Set(['diff', 'file-diff', 'patch'])

function formatActivityTime(iso?: string | null): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  const hour = String(parsed.getHours()).padStart(2, '0')
  const minute = String(parsed.getMinutes()).padStart(2, '0')
  return month + '-' + day + ' ' + hour + ':' + minute
}

function stripDiffPrefix(rawPath: string) {
  const cleaned = rawPath.trim().split('\t')[0].trim()
  if (cleaned === '/dev/null') return ''
  return cleaned.replace(/^[ab]\//, '')
}

export function changedFileToDiffFile(file: ChangedFile): ParsedDiffFile {
  const hunks: DiffHunk[] = []
  let currentLines: DiffLine[] = []
  let pendingUnchanged = 0

  for (const block of file.blocks) {
    if (block.kind === 'unchanged') {
      if (currentLines.length > 0) {
        hunks.push({
          header: '',
          lines: currentLines,
          ...(pendingUnchanged > 0 ? { unchangedBefore: pendingUnchanged } : {}),
        })
        currentLines = []
        pendingUnchanged = block.count
      } else {
        pendingUnchanged += block.count
      }
      continue
    }
    const line = block.line
    currentLines.push({
      kind: line.kind === 'added' ? 'add' : line.kind === 'removed' ? 'remove' : 'context',
      text: line.text,
      ...(line.old !== null ? { oldLine: line.old } : {}),
      ...(line.new !== null ? { newLine: line.new } : {}),
    })
  }

  if (currentLines.length > 0) {
    hunks.push({
      header: '',
      lines: currentLines,
      ...(pendingUnchanged > 0 ? { unchangedBefore: pendingUnchanged } : {}),
    })
  } else if (pendingUnchanged > 0) {
    if (hunks.length > 0) {
      const last = hunks[hunks.length - 1]
      last.unchangedAfter = (last.unchangedAfter ?? 0) + pendingUnchanged
    } else {
      hunks.push({ header: '', lines: [], unchangedBefore: pendingUnchanged })
    }
  }

  return {
    path: file.path,
    previousPath: file.previousPath,
    status: file.status,
    binary: file.binary,
    ...(file.url ? { url: file.url } : {}),
    additions: file.additions,
    deletions: file.deletions,
    hunks,
  }
}

export function changedFilesToDiffFiles(files: readonly ChangedFile[]): ParsedDiffFile[] {
  return files.map(changedFileToDiffFile)
}

export function parseUnifiedDiff(raw: string, fallbackPath = '变更片段'): ParsedDiffFile[] {
  const normalized = raw.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []
  const rawLines = normalized.split('\n')
  const files: ParsedDiffFile[] = []
  let currentFile: ParsedDiffFile | null = null
  let currentHunk: DiffHunk | null = null
  let pendingOldPath = ''
  let oldLine = 1
  let newLine = 1
  let hasStructuredHeader = false

  function ensureFile(pathHint?: string) {
    if (!currentFile) {
      currentFile = { path: pathHint || fallbackPath, additions: 0, deletions: 0, hunks: [] }
      files.push(currentFile)
    } else if (pathHint && currentFile.path === fallbackPath) {
      currentFile.path = pathHint
    }
    return currentFile
  }

  function ensureHunk(header = '') {
    const file = ensureFile()
    if (!currentHunk) {
      currentHunk = { header, lines: [] }
      file.hunks.push(currentHunk)
    }
    return currentHunk
  }

  for (const line of rawLines) {
    if (line.startsWith('diff --git ')) {
      hasStructuredHeader = true
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/)
      currentFile = { path: match ? match[2] : fallbackPath, additions: 0, deletions: 0, hunks: [] }
      files.push(currentFile)
      currentHunk = null
      pendingOldPath = ''
      continue
    }
    if (
      line.startsWith('index ') ||
      line.startsWith('new file mode ') ||
      line.startsWith('deleted file mode ') ||
      line.startsWith('similarity index ') ||
      line.startsWith('rename from ') ||
      line.startsWith('rename to ')
    ) {
      hasStructuredHeader = true
      continue
    }
    if (line.startsWith('--- ')) {
      hasStructuredHeader = true
      pendingOldPath = stripDiffPrefix(line.slice(4))
      if (!currentFile || currentFile.hunks.length > 0) {
        currentFile = { path: pendingOldPath || fallbackPath, additions: 0, deletions: 0, hunks: [] }
        files.push(currentFile)
        currentHunk = null
      } else if (pendingOldPath) {
        currentFile.path = pendingOldPath
      }
      continue
    }
    if (line.startsWith('+++ ')) {
      hasStructuredHeader = true
      const nextPath = stripDiffPrefix(line.slice(4)) || pendingOldPath || fallbackPath
      ensureFile(nextPath).path = nextPath
      continue
    }
    const hunkMatch = line.match(hunkHeaderPattern)
    if (hunkMatch) {
      hasStructuredHeader = true
      oldLine = Number.parseInt(hunkMatch[1], 10)
      newLine = Number.parseInt(hunkMatch[2], 10)
      currentHunk = { header: line, lines: [] }
      ensureFile().hunks.push(currentHunk)
      continue
    }
    if (line.startsWith('\\ ')) {
      if (currentHunk) currentHunk.lines.push({ kind: 'meta', text: line })
      continue
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const hunk = ensureHunk()
      ensureFile().additions++
      hunk.lines.push({ kind: 'add', text: line.slice(1), newLine: newLine++ })
      continue
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
      const hunk = ensureHunk()
      ensureFile().deletions++
      hunk.lines.push({ kind: 'remove', text: line.slice(1), oldLine: oldLine++ })
      continue
    }
    if (currentHunk || hasStructuredHeader) {
      ensureHunk().lines.push({
        kind: 'context',
        text: line.startsWith(' ') ? line.slice(1) : line,
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }

  return files.filter((file) => file.hunks.some((hunk) => hunk.lines.length > 0))
}

function isRawUnifiedDiff(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (!/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(trimmed)) return false
  return /^diff --git /m.test(trimmed) || (/^--- /m.test(trimmed) && /^\+\+\+ /m.test(trimmed))
}

export function splitTextAndDiffs(text: string): { prose: string; diffs: ParsedDiffFile[] } {
  if (!text) return { prose: '', diffs: [] }
  const diffs: ParsedDiffFile[] = []
  let matchedFence = false
  const stripped = text.replace(fencedDiffPattern, (full, _fence, body: string) => {
    const parsed = parseUnifiedDiff(body)
    if (!parsed.length) return full
    matchedFence = true
    diffs.push(...parsed)
    return ''
  })
  if (matchedFence) return { prose: stripped.replace(/\n{3,}/g, '\n\n').trim(), diffs }
  if (isRawUnifiedDiff(text)) {
    const parsed = parseUnifiedDiff(text)
    if (parsed.length) return { prose: '', diffs: parsed }
  }
  return { prose: text, diffs: [] }
}

export function extractStandaloneDiffChunks(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = []
  for (const entry of view.chunks) {
    if (!standaloneDiffChunkTypes.has(entry.chunk.type)) continue
    const raw = entry.chunk.text ?? entry.chunk.delta
    if (raw) files.push(...parseUnifiedDiff(raw))
  }
  return files
}

export function extractThreadDiffs(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [...extractStandaloneDiffChunks(view)]
  for (const row of threadMessages(view)) {
    if (row.from === 'person') continue
    files.push(...splitTextAndDiffs(row.text).diffs)
  }
  return files
}

function StageBadge({
  stage,
  working,
  needsYou,
}: {
  stage: FactoryPublicStage
  working: boolean
  needsYou?: string
}) {
  const label = factoryStageLabel(stage)
  if (stage === 'cancelled' || needsYou === '执行失败')
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  if (needsYou)
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  if (working)
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  if (stage === 'completed')
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  return (
    <span
      data-slot="inspector-stage-badge"
      className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-foreground"
    >
      {label}
    </span>
  )
}

function FactoryActivityTimeline({ activity }: { activity: FactoryActivityData }) {
  const entries = useMemo(() => {
    if (activity.events.length > 0) {
      return activity.events.map((event) => {
        if (event.kind === 'factory_gate') {
          const stageLabel = ACTIVITY_STAGE_LABELS[event.stage] ?? event.stage
          const statusLabel = ACTIVITY_STATUS_LABELS[event.status] ?? event.status
          return {
            id: event.id,
            title: stageLabel + ' · ' + statusLabel,
            at: event.at,
            tone:
              event.status === 'failed' || event.status === 'cancelled'
                ? ('error' as const)
                : event.status === 'waiting' || event.status === 'blocked'
                  ? ('attention' as const)
                  : event.status === 'passed'
                    ? ('success' as const)
                    : ('working' as const),
          }
        }
        const kindLabel = EVIDENCE_KIND_LABELS[event.evidenceKind] ?? event.evidenceKind
        return {
          id: event.id,
          title: event.title ? kindLabel + ' · ' + event.title : kindLabel,
          at: event.at,
          tone: 'success' as const,
        }
      })
    }
    return activity.timeline.attempts.map((attempt) => {
      const stageLabel = factoryStageLabel(attempt.stage)
      const statusLabel = ACTIVITY_STATUS_LABELS[attempt.status] ?? attempt.status
      return {
        id: attempt.id,
        title: attempt.title ? stageLabel + ' · ' + attempt.title : stageLabel + ' · ' + statusLabel,
        at: attempt.startedAt ?? attempt.createdAt ?? '',
        tone:
          attempt.status === 'failed' || attempt.status === 'cancelled'
            ? ('error' as const)
            : attempt.status === 'waiting' || attempt.status === 'blocked'
              ? ('attention' as const)
              : attempt.status === 'passed'
                ? ('success' as const)
                : ('working' as const),
      }
    })
  }, [activity])

  if (!entries.length) return <p className="text-xs text-muted-foreground">暂无阶段流转记录</p>
  return (
    <ol data-slot="factory-activity-timeline" className="flex flex-col gap-2 border-l pl-3">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-start justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {entry.tone === 'error' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
            ) : entry.tone === 'attention' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
            ) : entry.tone === 'success' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
            ) : (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
            )}
            <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
          </div>
          {entry.at && (
            <time dateTime={entry.at} className="shrink-0 tabular-nums text-muted-foreground">
              {formatActivityTime(entry.at)}
            </time>
          )}
        </li>
      ))}
    </ol>
  )
}

function WorkspaceLinks({
  scope,
  open,
  route,
  pulls,
}: {
  scope: string
  open: OpenView
  route?: OpenView
  pulls: boolean
}) {
  const rowOpen = pulls && route ? route : open
  const filters = { search: '', state: pulls ? 'all' : 'waiting', pullState: pulls ? 'open' : 'all' }
  const list = useDirectory(scope, filters)
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.state === 'waiting'))
    .slice(0, 4)
  return (
    <section className="flex flex-col gap-1">
      <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
        {pulls ? <GitPullRequest aria-hidden="true" /> : <MessagesSquare aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-medium">{pulls ? '开放的 PR' : '等待回应'}</span>
        <span className="text-muted-foreground">
          <ChevronRight aria-hidden="true" />
        </span>
      </Button>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="pl-9 pt-1 pb-2 text-xs text-muted-foreground">
          {pulls ? '暂无开放的 PR' : '暂无线程等待回应'}
        </p>
      )}
      {list.isSuccess &&
        rows.map((item) => (
          <ThreadLink key={item.directoryId} item={item} open={rowOpen}>
            <span className="truncate">
              {pulls ? item.pulls?.find((p) => p.state === 'open')?.title || item.title : item.title}
            </span>
          </ThreadLink>
        ))}
      {list.hasNextPage && rows.length < 4 && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </section>
  )
}

function Results({ scope, search, open }: { scope: string; search: string; open: OpenView }) {
  const list = useDirectory(scope, { search, state: 'all', pullState: 'all' })
  const rows = list.error ? [] : (list.data?.pages.flatMap((page) => page.items) ?? [])
  return (
    <section className="flex flex-col gap-1">
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="px-2 text-xs text-muted-foreground">未找到线程</p>
      )}
      {rows.map((row) => (
        <ThreadLink key={row.directoryId} item={row} open={open}>
          <MessagesSquare aria-hidden="true" />
          <span className="truncate">{row.title || '工作线程'}</span>
        </ThreadLink>
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </section>
  )
}

function InspectorPullsSection({
  scope,
  threadId,
  pulls,
  pullsError,
  pullsPending,
  refetchPulls,
}: {
  scope: string
  threadId: string
  pulls: Pull[] | null | undefined
  pullsError: unknown
  pullsPending: boolean
  refetchPulls: () => void
}) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const pullsKey = [scope, 'pulls', threadId]
  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const intent = 'merge:' + pull.repo + ':' + pull.number + ':' + String(pull.autoMerge)
        const result = await api.setMerge(threadId, pull, intents.keyFor(intent))
        intents.clear(intent)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled')) return '请核对最新状态'
        if (result.state === 'cancelled') return '已取消自动合并'
        if (result.outcome?.outcome === 'failed') return '合并失败'
        if (result.outcome?.outcome === 'refused') return '合并请求被拒绝'
        if (result.outcome?.outcome === 'merged') return '已合并'
        return '已设置自动合并'
      }
      const intent = 'sync:' + threadId
      const result = await api.syncMerges(threadId, intents.keyFor(intent))
      intents.clear(intent)
      if (!result) return '未能同步'
      if (result.some((row) => row.outcome === 'refused')) return '部分合并请求被拒绝'
      if (result.some((row) => row.outcome === 'failed')) return '部分合并失败'
      return result.length ? '已同步' : '暂无待同步项'
    },
    onSettled: () => client.invalidateQueries({ queryKey: pullsKey }),
  })
  const resetChange = change.reset
  useEffect(() => {
    resetChange()
  }, [threadId, resetChange])

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2 pb-1">
        <GitPullRequest aria-hidden="true" />
        <h3 className="font-medium">拉取请求</h3>
      </div>
      <Notice error={pullsError} retry={refetchPulls} />
      {pullsPending && <p role="status">加载中…</p>}
      {!pullsError && pulls === null && <p>暂时无法读取拉取请求</p>}
      {!pullsError && pulls?.length === 0 && <p className="text-muted-foreground">暂无拉取请求</p>}
      {!pullsError &&
        pulls?.map((p, i) => (
          <article key={p.url + i} className="flex flex-col gap-2 border-t py-3">
            <p className="text-xs text-muted-foreground break-all">
              {p.repo} #{p.number} · {pullState[p.state]}
            </p>
            {p.url.startsWith('https://github.com/') && (
              <a
                className="flex items-center gap-2 font-medium hover:underline wrap-anywhere"
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="min-w-0 flex-1">{p.title || p.url}</span>
                <ExternalLink aria-hidden="true" />
              </a>
            )}
            {(p.autoMerge || (p.state === 'open' && /^[a-f0-9]{40}$/.test(p.headSha ?? ''))) && (
              <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate(p)}>
                {p.autoMerge ? '取消自动合并' : '检查通过后合并'}
              </Button>
            )}
          </article>
        ))}
      {!pullsError && pulls?.some((p) => p.autoMerge) && (
        <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
          <RefreshCw aria-hidden="true" />
          同步并尝试合并
        </Button>
      )}
      <Notice error={change.error} />
      {change.isSuccess && <p role="status">{change.data}</p>}
    </section>
  )
}

function InspectorOverviewTab({
  scope,
  threadId,
  history,
  owned,
  workspaceId,
  pulls,
  pullsError,
  pullsPending,
  refetchPulls,
}: {
  scope: string
  threadId: string
  history: Detail
  owned: boolean
  workspaceId?: string
  pulls: Pull[] | null | undefined
  pullsError: unknown
  pullsPending: boolean
  refetchPulls: () => void
}) {
  const directFactoryTaskId = history.thread.factoryTaskId ?? undefined
  const directIssueId = history.thread.issueId
  const threadIssueQuery = useQuery({
    queryKey: [scope, 'threadIssue', threadId],
    queryFn: ({ signal }) => api.threadIssue(threadId, signal),
    enabled: owned && !directFactoryTaskId && directIssueId === undefined,
    retry: false,
  })
  const issueId = directIssueId ?? (!threadIssueQuery.error ? threadIssueQuery.data : null) ?? undefined
  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', issueId],
    queryFn: ({ signal }) => api.taskPresentationForIssue(workspaceId!, issueId!, signal),
    enabled: owned && !directFactoryTaskId && Boolean(issueId && workspaceId),
    retry: false,
  })
  const factoryTaskId = directFactoryTaskId ?? presentation.data?.factoryTaskId ?? undefined
  const factoryFlowQuery = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: owned && Boolean(factoryTaskId),
    retry: false,
  })
  const activityQuery = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: owned && Boolean(factoryTaskId),
    retry: false,
  })
  const toolCount = history.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const pullsState: PullsReadState =
    !owned || pullsError || pulls === null ? 'unavailable' : pullsPending ? 'loading' : 'ready'
  const serverFlow =
    (!factoryFlowQuery.error ? factoryFlowQuery.data : null) ??
    (!activityQuery.error ? activityQuery.data?.task : null) ??
    null
  const flow = projectWarpFactory(
    history,
    pullsError ? null : pulls,
    pullsState,
    serverFlow,
    presentation.error ? null : presentation.data,
  )
  const working = Boolean(flow.working || ACTIVE_THREAD_STATUSES.has(history.thread.status))

  return (
    <div data-slot="inspector-overview" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
        <h2 className="font-semibold wrap-anywhere">{history.thread.detail.name || '工作线程'}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StageBadge stage={flow.stage} working={working} needsYou={flow.needsYou} />
          {flow.needsYou && <span>{flow.needsYou}</span>}
          {toolCount > 0 && <span>工具调用 {toolCount} 次</span>}
        </div>
      </div>
      {owned && factoryTaskId && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <History aria-hidden="true" />
            <h3>Warp Factory 动态</h3>
          </div>
          <Notice error={activityQuery.error} retry={activityQuery.refetch} />
          {activityQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在加载流程记录…
            </p>
          )}
          {!activityQuery.error && activityQuery.data && (
            <FactoryActivityTimeline activity={activityQuery.data} />
          )}
          {!activityQuery.error && activityQuery.data === null && (
            <p className="text-xs text-muted-foreground">暂无流程动态</p>
          )}
        </section>
      )}
      {owned && (
        <InspectorPullsSection
          scope={scope}
          threadId={threadId}
          pulls={pulls}
          pullsError={pullsError}
          pullsPending={pullsPending}
          refetchPulls={refetchPulls}
        />
      )}
    </div>
  )
}

function InspectorDiffTab({
  owned,
  changesData,
  changesError,
  changesLoading,
  refetchChanges,
  checkpointDiffs,
  threadDiffs,
  diffView,
}: {
  owned: boolean
  changesData: ThreadChangesResult | undefined
  changesError: unknown
  changesLoading: boolean
  refetchChanges: () => void
  checkpointDiffs: ParsedDiffFile[]
  threadDiffs: ParsedDiffFile[]
  diffView?: DiffView
}) {
  return (
    <div data-slot="inspector-diff" className="flex flex-col gap-3">
      {owned && <Notice error={changesError} retry={refetchChanges} />}
      {owned && !changesError && changesData?.state === 'ready' ? (
        <DiffViewSection files={checkpointDiffs} diffView={diffView} source="checkpoint" />
      ) : owned && !changesError && changesData?.state === 'tooLarge' ? (
        <div
          data-slot="diff-too-large"
          role="status"
          className="flex flex-col gap-1.5 rounded-lg border bg-card p-4 text-xs text-foreground"
        >
          <p className="font-medium">代码变更过大，请在 PR 中查看完整 Diff</p>
          <p className="text-muted-foreground">
            当前检查点超出单页预览上限，可在「总览」标签页打开关联 PR 查看。
          </p>
        </div>
      ) : (
        <>
          {owned && changesLoading && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取代码变更…
            </p>
          )}
          {threadDiffs.length > 0 ? (
            <DiffViewSection files={threadDiffs} diffView={diffView} source="prose" />
          ) : (
            !(owned && changesLoading) &&
            !(owned && changesError) && (
              <div
                data-slot="diff-empty"
                className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
              >
                当前线程暂无代码变更
              </div>
            )
          )}
        </>
      )}
    </div>
  )
}

function InspectorFilesTab({
  owned,
  latestRunId,
  data,
  error,
  isPending,
  isFetching,
  refetch,
}: {
  owned: boolean
  latestRunId?: string
  data: Awaited<ReturnType<typeof api.threadFiles>> | undefined
  error: unknown
  isPending: boolean
  isFetching: boolean
  refetch: () => void
}) {
  return (
    <section data-slot="inspector-files" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <FolderOpen aria-hidden="true" />
          <h3>变更文件</h3>
          {data &&
            (data.source === 'live' ? (
              <span className="rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-status-success">
                实时工作区
              </span>
            ) : (
              <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
                执行报告
              </span>
            ))}
        </div>
        {owned && latestRunId && (
          <Icon label="刷新文件列表" action={refetch} disabled={isFetching}>
            <RefreshCw aria-hidden="true" />
          </Icon>
        )}
      </div>
      {!owned ? (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          非本人线程，暂不支持查看文件列表
        </p>
      ) : (
        <>
          <Notice error={error} retry={refetch} />
          {isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取文件列表…
            </p>
          )}
          {!error && data === null && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              暂时无法读取当前线程的文件列表
            </p>
          )}
          {!error && data && data.files.length === 0 && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              当前线程暂无变更文件
            </p>
          )}
          {!error && data && data.files.length > 0 && (
            <ul data-slot="thread-files-list" className="flex flex-col divide-y rounded-lg border bg-card">
              {data.files.map((file, idx) => (
                <li
                  key={file.path + ':' + file.status + ':' + idx}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <code className="min-w-0 flex-1 truncate text-foreground" title={file.path}>
                    {file.path}
                  </code>
                  <FileStatusBadge status={file.status} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

function BotSummarySection({
  scope,
  open,
  route,
  env,
  chat,
}: {
  scope: string
  open: OpenView
  route: OpenView
  env?: Environment
  chat: { error: unknown; data?: Chat }
}) {
  return (
    <>
      <WorkspaceLinks scope={scope} open={open} pulls={false} />
      <WorkspaceLinks scope={scope} open={open} route={route} pulls />
      {env && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">工作环境</h3>
          <div className="flex flex-col gap-1 rounded-lg border bg-card p-3">
            <p className="font-medium wrap-anywhere">{env.name}</p>
            {env.repositoryKeys.map((repo) => (
              <p key={repo} className="text-xs text-muted-foreground break-all">
                {repo}
              </p>
            ))}
          </div>
        </section>
      )}
      {!chat.error && chat.data && !!Object.keys(chat.data.artifacts).length && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">产物</h3>
          <div className="flex flex-col divide-y rounded-lg border bg-card">
            {Object.values(chat.data.artifacts).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="truncate font-medium">{a.title}</span>
                <span className="shrink-0 text-muted-foreground">v{a.latestVersion}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

const OFFLINE_GIT_REASON_LABELS = {
  machine_unavailable: '沙箱未运行，显示已保留快照信息',
  checkout_unavailable: '工作树暂不可用，显示已保留信息',
  no_live_checkout: '无实时工作树，显示已保留信息',
} as const

export type ThreadGitStatusSummary = {
  availability: 'online' | 'offline'
  branchLabel: string
  detached: boolean
  shortSha: string | null
  clean: boolean | null
  dirtyCount: number
  stagedCount: number
  untrackedCount: number
  conflictedCount: number
  truncated: boolean
  ahead: number | null
  behind: number | null
  upstreamLabel: string | null
  offlineReasonLabel: string | null
}

export function summarizeThreadGitStatus(status: ThreadGitStatus): ThreadGitStatusSummary | null {
  if (!status) return null
  if (status.availability === 'online') {
    const dirtyCount = status.entries.length
    const upstream = status.branch.upstream
    return {
      availability: 'online',
      branchLabel: status.branch.branch || (status.branch.detached ? '游离 HEAD' : '未知分支'),
      detached: status.branch.detached,
      shortSha: status.commitSha.slice(0, 7),
      clean: dirtyCount === 0 && !status.truncated,
      dirtyCount,
      stagedCount: status.entries.filter((e) => e.index !== null).length,
      untrackedCount: status.entries.filter((e) => e.untracked).length,
      conflictedCount: status.entries.filter((e) => e.conflicted).length,
      truncated: status.truncated,
      ahead: upstream ? upstream.ahead : null,
      behind: upstream ? upstream.behind : null,
      upstreamLabel: upstream ? upstream.remote + '/' + upstream.branch : null,
      offlineReasonLabel: null,
    }
  }
  return {
    availability: 'offline',
    branchLabel: status.branch || '未知分支',
    detached: false,
    shortSha: status.commitSha ? status.commitSha.slice(0, 7) : null,
    clean: null,
    dirtyCount: 0,
    stagedCount: 0,
    untrackedCount: 0,
    conflictedCount: 0,
    truncated: false,
    ahead: null,
    behind: null,
    upstreamLabel: null,
    offlineReasonLabel: OFFLINE_GIT_REASON_LABELS[status.reason],
  }
}

function ThreadGitStatusSection({
  scope,
  runId,
  enabled,
}: {
  scope: string
  runId?: string
  enabled: boolean
}) {
  const gitStatusQuery = useQuery({
    queryKey: [scope, 'threadGitStatus', runId],
    queryFn: ({ signal }) => api.threadGitStatus(runId!, signal),
    enabled: enabled && Boolean(runId),
    retry: false,
  })
  const summary = useMemo(
    () =>
      !gitStatusQuery.error && gitStatusQuery.data ? summarizeThreadGitStatus(gitStatusQuery.data) : null,
    [gitStatusQuery.error, gitStatusQuery.data],
  )
  return (
    <>
      <Notice error={gitStatusQuery.error} retry={gitStatusQuery.refetch} />
      {gitStatusQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取 Git 状态…
        </p>
      )}
      {!gitStatusQuery.error && summary && (
        <div
          data-slot="thread-git-status"
          data-git-availability={summary.availability}
          className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <GitBranch aria-hidden="true" />
              <span data-slot="thread-git-branch" className="truncate font-mono" title={summary.branchLabel}>
                {summary.branchLabel}
              </span>
            </div>
            {summary.availability === 'online' ? (
              summary.clean ? (
                <span
                  data-slot="thread-git-clean-badge"
                  className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-success"
                >
                  工作区干净
                </span>
              ) : (
                <span
                  data-slot="thread-git-dirty-badge"
                  className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-status-attention"
                >
                  {summary.dirtyCount} 个未提交变更{summary.truncated ? '+' : ''}
                </span>
              )
            ) : (
              <span
                data-slot="thread-git-offline-badge"
                className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground"
              >
                离线快照
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-2">
            {summary.shortSha && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">当前提交</dt>
                <dd className="truncate font-mono text-foreground">{summary.shortSha}</dd>
              </div>
            )}
            {summary.availability === 'online' && summary.ahead !== null && summary.behind !== null && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">同步状态</dt>
                <dd data-slot="thread-git-sync" className="tabular-nums text-foreground">
                  {summary.ahead === 0 && summary.behind === 0
                    ? '与上游一致'
                    : '领先 ' + summary.ahead + ' · 落后 ' + summary.behind}
                </dd>
              </div>
            )}
            {summary.availability === 'online' && summary.upstreamLabel && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">上游分支</dt>
                <dd className="truncate font-mono text-foreground" title={summary.upstreamLabel}>
                  {summary.upstreamLabel}
                </dd>
              </div>
            )}
            {summary.availability === 'online' && !summary.clean && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">变更明细</dt>
                <dd data-slot="thread-git-counts" className="tabular-nums text-foreground">
                  {'已暂存 ' +
                    summary.stagedCount +
                    ' · 未跟踪 ' +
                    summary.untrackedCount +
                    (summary.conflictedCount > 0 ? ' · 冲突 ' + summary.conflictedCount : '')}
                </dd>
              </div>
            )}
          </dl>
          {summary.offlineReasonLabel && (
            <p className="text-muted-foreground">{summary.offlineReasonLabel}</p>
          )}
        </div>
      )}
    </>
  )
}

type ThreadInspectorTabsProps = {
  scope: string
  threadId: string
  history: Detail
  workspaceId?: string
  diffView?: DiffView
  diffs?: ParsedDiffFile[]
}

function ThreadInspectorTabs({
  scope,
  threadId,
  history,
  workspaceId,
  diffView,
  diffs,
}: ThreadInspectorTabsProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
  }
  const owned = Boolean(history.thread.ownedByCurrentUser)
  const latestRunId = history.thread.latestRunId
  const machineRunId = latestRunId ?? threadId
  const list = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled: owned,
  })
  const filesQuery = useQuery({
    queryKey: [scope, 'threadFiles', latestRunId],
    queryFn: ({ signal }) => api.threadFiles(latestRunId!, signal),
    enabled: owned && Boolean(latestRunId) && inspectorTab === 'files',
    retry: false,
  })
  const changesQuery = useQuery({
    queryKey: [scope, 'threadChanges', threadId],
    queryFn: ({ signal }) => api.threadChanges(threadId, signal),
    enabled: owned && inspectorTab === 'diff',
    retry: false,
  })
  const threadDiffs = useMemo(() => (diffs ? diffs : extractThreadDiffs(history)), [diffs, history])
  const checkpointDiffs = useMemo(
    () =>
      changesQuery.data?.state === 'ready' ? changedFilesToDiffFiles(changesQuery.data.changes.files) : [],
    [changesQuery.data],
  )
  const diffBadge =
    owned && changesQuery.data?.state === 'ready'
      ? changesQuery.data.changes.files.length
      : owned && changesQuery.data?.state === 'tooLarge'
        ? undefined
        : threadDiffs.length

  const overview = (
    <InspectorOverviewTab
      scope={scope}
      threadId={threadId}
      history={history}
      owned={owned}
      workspaceId={workspaceId}
      pulls={list.data}
      pullsError={list.error}
      pullsPending={list.isPending}
      refetchPulls={() => void list.refetch()}
    />
  )
  const diff = (
    <InspectorDiffTab
      owned={owned}
      changesData={changesQuery.data}
      changesError={changesQuery.error}
      changesLoading={changesQuery.isLoading}
      refetchChanges={() => void changesQuery.refetch()}
      checkpointDiffs={checkpointDiffs}
      threadDiffs={threadDiffs}
      diffView={diffView}
    />
  )
  const files = (
    <InspectorFilesTab
      owned={owned}
      latestRunId={latestRunId}
      data={filesQuery.data}
      error={filesQuery.error}
      isPending={filesQuery.isPending}
      isFetching={filesQuery.isFetching}
      refetch={() => void filesQuery.refetch()}
    />
  )
  const setup = (
    <SandboxInspector
      scope={scope}
      threadId={threadId}
      latestRunId={latestRunId}
      owned={owned}
      active={inspectorTab === 'setup'}
      footer={
        <ThreadGitStatusSection
          scope={scope}
          runId={machineRunId}
          enabled={owned && inspectorTab === 'setup'}
        />
      }
    />
  )
  return (
    <SectionTabs
      label="线程检查器"
      activation="manual"
      value={inspectorTab}
      onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
      items={[
        { value: 'overview', label: '总览', content: overview },
        { value: 'diff', label: '变更', badge: diffBadge, content: diff },
        { value: 'files', label: '文件', badge: filesQuery.data?.files.length, content: files },
        { value: 'setup', label: '沙箱', content: setup },
      ]}
    />
  )
}

export function ContextPanel({
  scope,
  threadId,
  bot,
  environments,
  open,
  route,
  tabs,
  summary,
  diffView,
  diffs,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  route: OpenView
  tabs: { id: string; label: string }[]
  summary: boolean
  diffView?: DiffView
  diffs?: ParsedDiffFile[]
}) {
  const [term, setTerm] = useState('')
  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const accountQuery = useQuery<Account | null>({ queryKey: ['account'], enabled: false })
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const isThreadInspector = Boolean(summary && threadId && !history.error && history.data)

  return (
    <aside
      aria-label="上下文"
      data-slot="context-panel"
      className="workspace-nav capy-scroll h-full overflow-y-auto"
    >
      <div className="flex flex-col gap-4 p-3">
        <Input
          type="search"
          aria-label="查找工作线程"
          placeholder="查找工作线程"
          maxLength={120}
          value={term}
          onChange={(event) => setTerm(event.currentTarget.value)}
        />
        {matches.length > 0 && (
          <section className="flex flex-col gap-1">
            <h3 className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground">已打开</h3>
            {matches.map((tab) => (
              <Button key={tab.id} variant="row" onClick={() => open(tab.id)}>
                <span className="truncate">{tab.label}</span>
              </Button>
            ))}
          </section>
        )}
        {term.trim() ? (
          <Results scope={scope} search={term.trim()} open={open} />
        ) : (
          <>
            {!isThreadInspector && (
              <div className="flex items-center flex-wrap gap-1.5">
                {pages
                  .filter(([id]) => ['threads', 'pulls', 'environments'].includes(id))
                  .map(([id, label, Symbol]) => (
                    <Button key={id} variant="outline" aria-label={'打开' + label} onClick={() => open(id)}>
                      <Symbol aria-hidden="true" />
                      {label}
                    </Button>
                  ))}
              </div>
            )}
            {summary && bot && (
              <BotSummarySection scope={scope} open={open} route={route} env={env} chat={chat} />
            )}
            {isThreadInspector && history.data && threadId && (
              <ThreadInspectorTabs
                scope={scope}
                threadId={threadId}
                history={history.data}
                workspaceId={accountQuery.data?.workspace.id}
                diffView={diffView}
                diffs={diffs}
              />
            )}
          </>
        )}
      </div>
    </aside>
  )
}
