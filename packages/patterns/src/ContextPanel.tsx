import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  threadMessages,
  type Account,
  type Bot,
  type Chat,
  type Detail,
  type Environment,
  type FactoryActivityData,
  type FactoryPublicStage,
  type Pull,
  type ThreadFileStatus,
  type ThreadMachineState,
} from '@mikka/client'
import { useEffect, useMemo, useState } from 'react'
import { Button, Disclosure, Input, SectionTabs, SegmentedControl } from '@mikka/ui'
import {
  ChevronRight,
  ExternalLink,
  FileDiff,
  FolderOpen,
  GitPullRequest,
  History,
  MessagesSquare,
  RefreshCw,
  Server,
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
import { factoryStageLabel, projectWarpFactory, type PullsReadState } from './FactoryFlow'
import { pages } from './NavigationSidebar'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

export type DiffLineKind = 'context' | 'add' | 'remove' | 'meta'

export type DiffLine = {
  kind: DiffLineKind
  text: string
  oldLine?: number
  newLine?: number
}

export type DiffHunk = {
  header: string
  lines: DiffLine[]
}

export type ParsedDiffFile = {
  path: string
  additions: number
  deletions: number
  hunks: DiffHunk[]
}

export type SplitDiffRow = {
  left: DiffLine | null
  right: DiffLine | null
}

type DiffViewRoot = {
  dataset?: { diffView?: string }
  getAttribute?: (name: string) => string | null
}

type InspectorTabId = 'overview' | 'diff' | 'files' | 'setup'

const DIFF_LAYOUT_OPTIONS = [
  { value: 'unified', label: '统一视图' },
  { value: 'split', label: '分栏对比' },
]

const THREAD_FILE_STATUS_LABELS: Record<ThreadFileStatus, string> = {
  added: '新增',
  modified: '修改',
  deleted: '删除',
  renamed: '重命名',
  untracked: '未跟踪',
}

const MACHINE_STATE_LABELS: Record<ThreadMachineState, string> = {
  online: '在线',
  offline: '离线',
  starting: '启动中',
  running: '运行中',
  paused: '已暂停',
  restore: '恢复中',
  ended: '已结束',
  error: '异常',
}

const MACHINE_KIND_LABELS = {
  cloud: '云端沙箱',
  laptop: '本地设备',
  server: '服务器',
} as const

const SNAPSHOT_STATE_LABELS: Record<string, string> = {
  ready: '已就绪',
  available: '已就绪',
  saved: '已保存',
  capturing: '快照中',
  pending: '等待中',
  failed: '快照失败',
  none: '无快照',
}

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

export function threadFileStatusLabel(status: ThreadFileStatus): string {
  return THREAD_FILE_STATUS_LABELS[status]
}

export function threadMachineStateLabel(state: ThreadMachineState): string {
  return MACHINE_STATE_LABELS[state]
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return minutes > 0 ? hours + ' 小时 ' + minutes + ' 分钟' : hours + ' 小时'
  if (minutes > 0) return minutes + ' 分钟'
  return secs + ' 秒'
}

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
  const observer = new MutationObserver(() => {
    onChange(readDocumentDiffView(target))
  })
  observer.observe(target, { attributes: true, attributeFilter: ['data-diff-view'] })
  return () => observer.disconnect()
}

export function useDiffView(override?: DiffView): DiffView {
  const [observed, setObserved] = useState<DiffView>(() => override ?? readDocumentDiffView())
  useEffect(() => {
    if (override) return
    return observeDiffView(setObserved)
  }, [override])
  return override ?? observed
}

function stripDiffPrefix(rawPath: string) {
  const cleaned = rawPath.trim().split('\t')[0].trim()
  if (cleaned === '/dev/null') return ''
  return cleaned.replace(/^[ab]\//, '')
}

const hunkHeaderPattern = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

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
      const path = match ? match[2] : fallbackPath
      currentFile = { path, additions: 0, deletions: 0, hunks: [] }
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
      const file = ensureFile(nextPath)
      file.path = nextPath
      continue
    }
    const hunkMatch = line.match(hunkHeaderPattern)
    if (hunkMatch) {
      hasStructuredHeader = true
      oldLine = Number.parseInt(hunkMatch[1], 10)
      newLine = Number.parseInt(hunkMatch[2], 10)
      const file = ensureFile()
      currentHunk = { header: line, lines: [] }
      file.hunks.push(currentHunk)
      continue
    }
    if (line.startsWith('\\ ')) {
      if (currentHunk) currentHunk.lines.push({ kind: 'meta', text: line })
      continue
    }
    if (line.startsWith('+') && !line.startsWith('+++')) {
      const hunk = ensureHunk()
      const file = ensureFile()
      file.additions++
      hunk.lines.push({ kind: 'add', text: line.slice(1), newLine: newLine++ })
      continue
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
      const hunk = ensureHunk()
      const file = ensureFile()
      file.deletions++
      hunk.lines.push({ kind: 'remove', text: line.slice(1), oldLine: oldLine++ })
      continue
    }
    if (currentHunk || hasStructuredHeader) {
      const hunk = ensureHunk()
      hunk.lines.push({
        kind: 'context',
        text: line.startsWith(' ') ? line.slice(1) : line,
        oldLine: oldLine++,
        newLine: newLine++,
      })
    }
  }

  return files.filter((file) => file.hunks.some((hunk) => hunk.lines.length > 0))
}

export function toSplitDiffRows(lines: DiffLine[]): SplitDiffRow[] {
  const rows: SplitDiffRow[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.kind === 'context') {
      rows.push({ left: line, right: line })
      index++
      continue
    }
    if (line.kind === 'meta') {
      rows.push({ left: line, right: null })
      index++
      continue
    }
    const removals: DiffLine[] = []
    while (index < lines.length && lines[index].kind === 'remove') {
      removals.push(lines[index])
      index++
    }
    const additions: DiffLine[] = []
    while (index < lines.length && lines[index].kind === 'add') {
      additions.push(lines[index])
      index++
    }
    const count = Math.max(removals.length, additions.length)
    for (let i = 0; i < count; i++) {
      rows.push({ left: removals[i] ?? null, right: additions[i] ?? null })
    }
  }
  return rows
}

const fencedDiffPattern = /^(`{3,})(?:diff|patch)[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gm

function isRawUnifiedDiff(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  const hasHunk = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(trimmed)
  if (!hasHunk) return false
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
  if (matchedFence) {
    return { prose: stripped.replace(/\n{3,}/g, '\n\n').trim(), diffs }
  }
  if (isRawUnifiedDiff(text)) {
    const parsed = parseUnifiedDiff(text)
    if (parsed.length) return { prose: '', diffs: parsed }
  }
  return { prose: text, diffs: [] }
}

const standaloneDiffChunkTypes = new Set(['diff', 'file-diff', 'patch'])

export function extractStandaloneDiffChunks(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = []
  for (const entry of view.chunks) {
    if (!standaloneDiffChunkTypes.has(entry.chunk.type)) continue
    const raw = entry.chunk.text ?? entry.chunk.delta
    if (!raw) continue
    files.push(...parseUnifiedDiff(raw))
  }
  return files
}

export function extractThreadDiffs(view: Detail): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [...extractStandaloneDiffChunks(view)]
  for (const row of threadMessages(view)) {
    if (row.from === 'person') continue
    const { diffs } = splitTextAndDiffs(row.text)
    files.push(...diffs)
  }
  return files
}

function UnifiedDiffLine({ line }: { line: DiffLine }) {
  const marker =
    line.oldLine !== undefined && line.newLine !== undefined
      ? line.oldLine + ':' + line.newLine
      : line.oldLine !== undefined
        ? String(line.oldLine)
        : line.newLine !== undefined
          ? String(line.newLine)
          : ''
  if (line.kind === 'add') {
    return (
      <div
        data-diff-line="add"
        className="flex min-w-full w-max items-start gap-2 bg-diff-add-bg px-3 py-1 text-diff-add-fg"
      >
        <span className="w-10 shrink-0 select-none text-right tabular-nums text-diff-add-fg">{marker}</span>
        <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
          +
        </span>{' '}
        <code className="whitespace-pre">{line.text}</code>
      </div>
    )
  }
  if (line.kind === 'remove') {
    return (
      <div
        data-diff-line="remove"
        className="flex min-w-full w-max items-start gap-2 bg-diff-remove-bg px-3 py-1 text-diff-remove-fg"
      >
        <span className="w-10 shrink-0 select-none text-right tabular-nums text-diff-remove-fg">
          {marker}
        </span>
        <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
          -
        </span>{' '}
        <code className="whitespace-pre">{line.text}</code>
      </div>
    )
  }
  return (
    <div
      data-diff-line={line.kind}
      className="flex min-w-full w-max items-start gap-2 bg-background px-3 py-1 text-muted-foreground"
    >
      <span className="w-10 shrink-0 select-none text-right tabular-nums text-muted-foreground">
        {marker}
      </span>
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'meta' ? '' : ' '}
      </span>{' '}
      <code className="whitespace-pre">{line.text}</code>
    </div>
  )
}

function UnifiedHunk({ hunk }: { hunk: DiffHunk }) {
  return (
    <div data-slot="diff-hunk" data-diff-hunk="unified" className="flex flex-col border-t">
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      <div
        tabIndex={0}
        role="region"
        aria-label="代码变更片段"
        className="flex flex-col overflow-x-auto divide-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        {hunk.lines.map((line, index) => (
          <UnifiedDiffLine
            key={line.kind + ':' + (line.oldLine ?? '') + ':' + (line.newLine ?? '') + ':' + index}
            line={line}
          />
        ))}
      </div>
    </div>
  )
}

function SplitCell({ line, side }: { line: DiffLine | null; side: 'before' | 'after' }) {
  if (!line) {
    return (
      <div
        data-diff-side={side}
        data-diff-line="empty"
        className="min-w-0 bg-sidebar px-2 py-1 text-muted-foreground"
      >
        <span aria-hidden="true"> </span>
      </div>
    )
  }
  const num = side === 'before' ? line.oldLine : line.newLine
  if (line.kind === 'add') {
    return (
      <div
        data-diff-side={side}
        data-diff-line="add"
        className="flex min-w-0 items-start gap-1.5 bg-diff-add-bg px-2 py-1 text-diff-add-fg"
      >
        <span className="w-8 shrink-0 select-none text-right tabular-nums text-diff-add-fg">
          {num !== undefined ? num : ''}
        </span>
        <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
          +
        </span>{' '}
        <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word">{line.text}</code>
      </div>
    )
  }
  if (line.kind === 'remove') {
    return (
      <div
        data-diff-side={side}
        data-diff-line="remove"
        className="flex min-w-0 items-start gap-1.5 bg-diff-remove-bg px-2 py-1 text-diff-remove-fg"
      >
        <span className="w-8 shrink-0 select-none text-right tabular-nums text-diff-remove-fg">
          {num !== undefined ? num : ''}
        </span>
        <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
          -
        </span>{' '}
        <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word">{line.text}</code>
      </div>
    )
  }
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.kind}
      className="flex min-w-0 items-start gap-1.5 bg-background px-2 py-1 text-muted-foreground"
    >
      <span className="w-8 shrink-0 select-none text-right tabular-nums text-muted-foreground">
        {num !== undefined ? num : ''}
      </span>
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'meta' ? '' : ' '}
      </span>{' '}
      <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word">{line.text}</code>
    </div>
  )
}

function SplitHunk({ hunk }: { hunk: DiffHunk }) {
  const rows = toSplitDiffRows(hunk.lines)
  return (
    <div data-slot="diff-hunk" data-diff-hunk="split" className="flex flex-col border-t">
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      <div className="grid grid-cols-1 gap-1 border-b bg-sidebar text-xs text-muted-foreground @md:grid-cols-2">
        <span className="px-2 py-1 font-medium">变更前</span>
        <span className="px-2 py-1 font-medium">变更后</span>
      </div>
      <div className="flex flex-col divide-y">
        {rows.map((row, index) => (
          <div
            key={(row.left?.oldLine ?? '') + ':' + (row.right?.newLine ?? '') + ':' + index}
            data-diff-split-row="true"
            className="grid grid-cols-1 gap-1 @md:grid-cols-2"
          >
            <SplitCell line={row.left} side="before" />
            <SplitCell line={row.right} side="after" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function DiffViewPresentation({
  files,
  layout,
  onLayoutChange,
}: {
  files: ParsedDiffFile[]
  layout: DiffView
  onLayoutChange?: (next: DiffView) => void
}) {
  if (!files.length) return null
  const totalAdd = files.reduce((sum, file) => sum + file.additions, 0)
  const totalDel = files.reduce((sum, file) => sum + file.deletions, 0)
  return (
    <section
      aria-label="代码变更"
      data-slot="diff-viewer"
      data-diff-layout={layout}
      className="@container flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FileDiff aria-hidden="true" />
          <h3 className="text-xs font-medium text-foreground">代码变更</h3>
          <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
            <span className="text-diff-add-fg">+{totalAdd}</span>{' '}
            <span className="text-diff-remove-fg">-{totalDel}</span>
          </span>
        </div>
        <SegmentedControl
          label="Diff 视图"
          value={layout}
          onValueChange={(next) => onLayoutChange?.(next === 'split' ? 'split' : 'unified')}
          options={DIFF_LAYOUT_OPTIONS}
        />
      </div>
      <div className="flex flex-col gap-2">
        {files.map((file, fileIdx) => (
          <article
            key={file.path + ':' + fileIdx}
            data-slot="diff-file"
            className="flex flex-col overflow-hidden rounded-lg border bg-card text-xs"
          >
            <Disclosure
              defaultOpen
              trigger={
                <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={file.path}>
                    {file.path}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium tabular-nums">
                    <span className="text-diff-add-fg">+{file.additions}</span>{' '}
                    <span className="text-diff-remove-fg">-{file.deletions}</span>
                  </span>
                </span>
              }
            >
              {file.hunks.map((hunk, hunkIdx) =>
                layout === 'split' ? (
                  <SplitHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
                ) : (
                  <UnifiedHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
                ),
              )}
            </Disclosure>
          </article>
        ))}
      </div>
    </section>
  )
}

export function DiffViewSection({
  files,
  diffView,
  onLayoutChange,
}: {
  files: ParsedDiffFile[]
  diffView?: DiffView
  onLayoutChange?: (next: DiffView) => void
}) {
  const baseLayout = useDiffView(diffView)
  const [localLayout, setLocalLayout] = useState<DiffView | null>(null)
  const [prevBase, setPrevBase] = useState(baseLayout)
  if (baseLayout !== prevBase) {
    setPrevBase(baseLayout)
    setLocalLayout(null)
  }
  const layout = localLayout ?? baseLayout
  const handleLayoutChange = (next: DiffView) => {
    setLocalLayout(next)
    onLayoutChange?.(next)
  }
  return <DiffViewPresentation files={files} layout={layout} onLayoutChange={handleLayoutChange} />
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
  if (stage === 'cancelled' || needsYou === '执行失败') {
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  }
  if (needsYou) {
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  }
  if (working) {
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  }
  if (stage === 'completed') {
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  }
  return (
    <span
      data-slot="inspector-stage-badge"
      className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-foreground"
    >
      {label}
    </span>
  )
}

function FileStatusBadge({ status }: { status: ThreadFileStatus }) {
  const label = threadFileStatusLabel(status)
  if (status === 'added') {
    return (
      <span className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium bg-diff-add-bg text-diff-add-fg">
        {label}
      </span>
    )
  }
  if (status === 'deleted') {
    return (
      <span className="shrink-0 rounded px-1.5 py-0.5 text-xs font-medium bg-diff-remove-bg text-diff-remove-fg">
        {label}
      </span>
    )
  }
  if (status === 'renamed') {
    return (
      <span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-status-working">
        {label}
      </span>
    )
  }
  if (status === 'untracked') {
    return (
      <span className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-status-attention">
        {label}
      </span>
    )
  }
  return (
    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
      {label}
    </span>
  )
}

function MachineStateBadge({ state }: { state: ThreadMachineState }) {
  const label = threadMachineStateLabel(state)
  if (state === 'running' || state === 'online') {
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-success">
        {label}
      </span>
    )
  }
  if (state === 'starting' || state === 'restore') {
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-working">
        {label}
      </span>
    )
  }
  if (state === 'paused') {
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-attention">
        {label}
      </span>
    )
  }
  if (state === 'error') {
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-destructive">
        {label}
      </span>
    )
  }
  return (
    <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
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

  if (!entries.length) {
    return <p className="text-xs text-muted-foreground">暂无阶段流转记录</p>
  }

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
  // The heading browses the directory beside the conversation; only PR rows need the full thread view.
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
  // PR rows need the owning thread's full view, where its merge controls live.
  route: OpenView
  tabs: { id: string; label: string }[]
  summary: boolean
  diffView?: DiffView
  diffs?: ParsedDiffFile[]
}) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [term, setTerm] = useState('')
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
  }

  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const accountQuery = useQuery<Account | null>({ queryKey: ['account'], enabled: false })
  const workspaceId = accountQuery.data?.workspace.id
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })

  const threadRecord = history.data?.thread
  const isThreadInspector = Boolean(summary && threadId && !history.error && history.data)
  const owned = Boolean(threadRecord?.ownedByCurrentUser)
  const latestRunId = threadRecord?.latestRunId
  const directFactoryTaskId = threadRecord?.factoryTaskId ?? undefined
  const directIssueId = threadRecord?.issueId

  const key = [scope, 'pulls', threadId]
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.pulls(threadId!, signal),
    enabled: isThreadInspector && owned,
  })

  const threadIssueQuery = useQuery({
    queryKey: [scope, 'threadIssue', threadId],
    queryFn: ({ signal }) => api.threadIssue(threadId!, signal),
    enabled: isThreadInspector && owned && !directFactoryTaskId && directIssueId === undefined,
    retry: false,
  })
  const issueId = directIssueId ?? (!threadIssueQuery.error ? threadIssueQuery.data : null) ?? undefined

  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', issueId],
    queryFn: ({ signal }) => api.taskPresentationForIssue(workspaceId!, issueId!, signal),
    enabled: isThreadInspector && owned && !directFactoryTaskId && Boolean(issueId && workspaceId),
    retry: false,
  })
  const factoryTaskId = directFactoryTaskId ?? presentation.data?.factoryTaskId ?? undefined

  const factoryFlowQuery = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: isThreadInspector && owned && Boolean(factoryTaskId),
    retry: false,
  })

  const activityQuery = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: isThreadInspector && owned && Boolean(factoryTaskId),
    retry: false,
  })

  const filesKey = [scope, 'threadFiles', latestRunId]
  const filesQuery = useQuery({
    queryKey: filesKey,
    queryFn: ({ signal }) => api.threadFiles(latestRunId!, signal),
    enabled: isThreadInspector && owned && Boolean(latestRunId) && inspectorTab === 'files',
    retry: false,
  })

  const machineKey = [scope, 'threadMachine', latestRunId]
  const machineQuery = useQuery({
    queryKey: machineKey,
    queryFn: ({ signal }) => api.threadMachine(latestRunId!, signal),
    enabled: isThreadInspector && owned && Boolean(latestRunId) && inspectorTab === 'setup',
    retry: false,
  })

  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const intent = 'merge:' + pull.repo + ':' + pull.number + ':' + String(pull.autoMerge)
        const result = await api.setMerge(threadId!, pull, intents.keyFor(intent))
        intents.clear(intent)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled')) return '请核对最新状态'
        if (result.state === 'cancelled') return '已取消自动合并'
        if (result.outcome?.outcome === 'failed') return '合并失败'
        if (result.outcome?.outcome === 'refused') return '合并请求被拒绝'
        if (result.outcome?.outcome === 'merged') return '已合并'
        return '已设置自动合并'
      }
      const intent = 'sync:' + threadId!
      const result = await api.syncMerges(threadId!, intents.keyFor(intent))
      intents.clear(intent)
      if (!result) return '未能同步'
      if (result.some((row) => row.outcome === 'refused')) return '部分合并请求被拒绝'
      if (result.some((row) => row.outcome === 'failed')) return '部分合并失败'
      return result.length ? '已同步' : '暂无待同步项'
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })

  const rerunSetup = useMutation({
    mutationFn: async (runId: string) => {
      const intent = 'setup_rerun:' + runId
      const result = await api.threadMachineAction(runId, { action: 'setup_rerun' }, intents.keyFor(intent))
      intents.clear(intent)
      return result
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineKey }),
  })
  const resetRerunSetup = rerunSetup.reset
  useEffect(() => {
    resetRerunSetup()
  }, [latestRunId, resetRerunSetup])

  const toolCount = history.data
    ? history.data.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
    : 0
  const pullsState: PullsReadState =
    !owned || list.error || list.data === null ? 'unavailable' : list.isPending ? 'loading' : 'ready'
  const serverFlow =
    (!factoryFlowQuery.error ? factoryFlowQuery.data : null) ??
    (!activityQuery.error ? activityQuery.data?.task : null) ??
    null
  const flow = history.data
    ? projectWarpFactory(
        history.data,
        list.error ? null : list.data,
        pullsState,
        serverFlow,
        presentation.error ? null : presentation.data,
      )
    : null
  const threadDiffs = useMemo(
    () => (diffs ? diffs : history.data ? extractThreadDiffs(history.data) : []),
    [diffs, history.data],
  )
  const resolvedStage: FactoryPublicStage | undefined = flow?.stage
  const working = Boolean(
    flow ? flow.working : threadRecord && ACTIVE_THREAD_STATUSES.has(threadRecord.status),
  )

  const overviewContent = history.data && (
    <div data-slot="inspector-overview" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
        <h2 className="font-semibold wrap-anywhere">{history.data.thread.detail.name || '工作线程'}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {resolvedStage && <StageBadge stage={resolvedStage} working={working} needsYou={flow?.needsYou} />}
          {flow?.needsYou && <span>{flow.needsYou}</span>}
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
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2 pb-1">
            <GitPullRequest aria-hidden="true" />
            <h3 className="font-medium">拉取请求</h3>
          </div>
          <Notice error={list.error} retry={list.refetch} />
          {list.isPending && <p role="status">加载中…</p>}
          {!list.error && list.data === null && <p>暂时无法读取拉取请求</p>}
          {!list.error && list.data?.length === 0 && <p className="text-muted-foreground">暂无拉取请求</p>}
          {!list.error &&
            list.data?.map((p, i) => (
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
          {!list.error && list.data?.some((p) => p.autoMerge) && (
            <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
              <RefreshCw aria-hidden="true" />
              同步并尝试合并
            </Button>
          )}
          <Notice error={change.error} />
          {change.isSuccess && <p role="status">{change.data}</p>}
        </section>
      )}
    </div>
  )

  const diffContent = (
    <div data-slot="inspector-diff" className="flex flex-col gap-3">
      {threadDiffs.length > 0 ? (
        <DiffViewSection files={threadDiffs} diffView={diffView} />
      ) : (
        <div
          data-slot="diff-empty"
          className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
        >
          当前线程暂无代码变更
        </div>
      )}
    </div>
  )

  const filesContent = (
    <section data-slot="inspector-files" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <FolderOpen aria-hidden="true" />
          <h3>变更文件</h3>
          {filesQuery.data &&
            (filesQuery.data.source === 'live' ? (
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
          <Icon
            label="刷新文件列表"
            action={() => void filesQuery.refetch()}
            disabled={filesQuery.isFetching}
          >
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
          <Notice error={filesQuery.error} retry={filesQuery.refetch} />
          {filesQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取文件列表…
            </p>
          )}
          {!filesQuery.error && filesQuery.data === null && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              暂时无法读取当前线程的文件列表
            </p>
          )}
          {!filesQuery.error && filesQuery.data && filesQuery.data.files.length === 0 && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              当前线程暂无变更文件
            </p>
          )}
          {!filesQuery.error && filesQuery.data && filesQuery.data.files.length > 0 && (
            <ul data-slot="thread-files-list" className="flex flex-col divide-y rounded-lg border bg-card">
              {filesQuery.data.files.map((file, idx) => (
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

  const machine = machineQuery.data
  const hasSetupCommand = Boolean(machine?.setup?.command?.trim())
  const setupContent = (
    <section data-slot="inspector-setup" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Server aria-hidden="true" />
          <h3>运行环境</h3>
        </div>
        {owned && latestRunId && (
          <Icon
            label="刷新环境状态"
            action={() => void machineQuery.refetch()}
            disabled={machineQuery.isFetching}
          >
            <RefreshCw aria-hidden="true" />
          </Icon>
        )}
      </div>
      {!owned ? (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          非本人线程，暂不支持查看云端环境
        </p>
      ) : (
        <>
          <Notice error={machineQuery.error} retry={machineQuery.refetch} />
          {machineQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取环境状态…
            </p>
          )}
          {!machineQuery.error && machine === null && (
            <div
              data-slot="thread-machine-empty"
              className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
            >
              此线程未挂载云端环境
            </div>
          )}
          {!machineQuery.error && machine && (
            <div
              data-slot="thread-machine-card"
              className="flex flex-col gap-3 rounded-lg border bg-card p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-sm font-medium text-foreground">
                  {machine.environment?.name || MACHINE_KIND_LABELS[machine.kind]}
                </span>
                <MachineStateBadge state={machine.state} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">沙箱 ID</dt>
                  <dd className="truncate font-mono text-foreground">{machine.sandboxId || '—'}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">运行时长</dt>
                  <dd className="tabular-nums text-foreground">{formatUptime(machine.uptimeSeconds)}</dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">快照状态</dt>
                  <dd className="text-foreground">
                    {machine.snapshot?.state
                      ? (SNAPSHOT_STATE_LABELS[machine.snapshot.state] ?? machine.snapshot.state)
                      : '无快照'}
                  </dd>
                </div>
                <div className="flex flex-col gap-0.5">
                  <dt className="text-muted-foreground">环境类型</dt>
                  <dd className="truncate text-foreground">
                    {machine.templateKind || MACHINE_KIND_LABELS[machine.kind]}
                  </dd>
                </div>
              </dl>
              {machine.setup?.command && (
                <div className="flex flex-col gap-1 border-t pt-2 text-xs">
                  <span className="text-muted-foreground">配置脚本</span>
                  <code className="block truncate rounded bg-muted px-2 py-1 text-foreground">
                    {machine.setup.command}
                  </code>
                </div>
              )}
              {latestRunId && (
                <div className="flex flex-col gap-2 border-t pt-2">
                  <Button
                    variant="outline"
                    disabled={rerunSetup.isPending || machine.state !== 'running' || !hasSetupCommand}
                    onClick={() => rerunSetup.mutate(latestRunId)}
                  >
                    <RefreshCw aria-hidden="true" />
                    {rerunSetup.isPending ? '正在重新运行配置…' : '重新运行配置'}
                  </Button>
                  {!hasSetupCommand ? (
                    <p className="text-xs text-muted-foreground">当前环境未配置初始化脚本</p>
                  ) : (
                    machine.state !== 'running' && (
                      <p className="text-xs text-muted-foreground">仅运行中的云端环境支持重新运行配置</p>
                    )
                  )}
                  <Notice error={rerunSetup.error} />
                  {rerunSetup.isSuccess && (
                    <p role="status" className="text-xs text-foreground">
                      {'exitCode' in rerunSetup.data
                        ? rerunSetup.data.exitCode === 0
                          ? '配置重新运行成功'
                          : '配置运行结束（退出码 ' + rerunSetup.data.exitCode + '）'
                        : '已提交环境配置更新'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )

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
            )}
            {isThreadInspector && (
              <SectionTabs
                label="线程检查器"
                activation="manual"
                value={inspectorTab}
                onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
                items={[
                  { value: 'overview', label: '总览', content: overviewContent },
                  { value: 'diff', label: '变更', badge: threadDiffs.length, content: diffContent },
                  {
                    value: 'files',
                    label: '文件',
                    badge: filesQuery.data?.files.length,
                    content: filesContent,
                  },
                  { value: 'setup', label: '沙箱', content: setupContent },
                ]}
              />
            )}
          </>
        )}
      </div>
    </aside>
  )
}
