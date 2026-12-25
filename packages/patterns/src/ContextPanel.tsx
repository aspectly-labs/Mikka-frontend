import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  threadMessages,
  type Bot,
  type Pull,
  type Detail,
  type Environment,
  type Chat,
} from '@mikka/client'
import { useEffect, useMemo, useState } from 'react'
import { Button, Input } from '@mikka/ui'
import { GitPullRequest, RefreshCw, ExternalLink, ChevronRight, MessagesSquare, FileDiff } from 'lucide-react'
import { Notice, ThreadLink, useDirectory, useIntentKey, type DiffView, type OpenView } from './controls'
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
      <div data-diff-line="add" className="flex items-center gap-2 bg-muted px-3 py-1 text-foreground">
        {marker && <span className="shrink-0 select-none text-muted-foreground">{marker}</span>}
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">+ {line.text}</code>
      </div>
    )
  }
  if (line.kind === 'remove') {
    return (
      <div data-diff-line="remove" className="flex items-center gap-2 bg-card px-3 py-1 text-destructive">
        {marker && <span className="shrink-0 select-none text-muted-foreground">{marker}</span>}
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">- {line.text}</code>
      </div>
    )
  }
  return (
    <div
      data-diff-line={line.kind}
      className="flex items-center gap-2 bg-background px-3 py-1 text-muted-foreground"
    >
      {marker && <span className="shrink-0 select-none text-muted-foreground">{marker}</span>}
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">
        {line.kind === 'meta' ? line.text : '  ' + line.text}
      </code>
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
      <div className="flex flex-col overflow-auto divide-y">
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
        className="flex min-w-0 items-center gap-2 bg-muted px-2 py-1 text-foreground"
      >
        {num !== undefined && <span className="shrink-0 select-none text-muted-foreground">{num}</span>}
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">+ {line.text}</code>
      </div>
    )
  }
  if (line.kind === 'remove') {
    return (
      <div
        data-diff-side={side}
        data-diff-line="remove"
        className="flex min-w-0 items-center gap-2 bg-card px-2 py-1 text-destructive"
      >
        {num !== undefined && <span className="shrink-0 select-none text-muted-foreground">{num}</span>}
        <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">- {line.text}</code>
      </div>
    )
  }
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.kind}
      className="flex min-w-0 items-center gap-2 bg-background px-2 py-1 text-muted-foreground"
    >
      {num !== undefined && <span className="shrink-0 select-none text-muted-foreground">{num}</span>}
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all">{line.text}</code>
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
      <div className="grid grid-cols-1 gap-1 border-b bg-sidebar text-xs text-muted-foreground sm:grid-cols-2">
        <span className="px-2 py-1 font-medium">变更前</span>
        <span className="px-2 py-1 font-medium">变更后</span>
      </div>
      <div className="flex flex-col divide-y">
        {rows.map((row, index) => (
          <div
            key={(row.left?.oldLine ?? '') + ':' + (row.right?.newLine ?? '') + ':' + index}
            data-diff-split-row="true"
            className="grid grid-cols-1 gap-1 sm:grid-cols-2"
          >
            <SplitCell line={row.left} side="before" />
            <SplitCell line={row.right} side="after" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function DiffViewPresentation({ files, layout }: { files: ParsedDiffFile[]; layout: DiffView }) {
  if (!files.length) return null
  const totalAdd = files.reduce((sum, file) => sum + file.additions, 0)
  const totalDel = files.reduce((sum, file) => sum + file.deletions, 0)
  return (
    <section
      aria-label="代码变更"
      data-slot="diff-viewer"
      data-diff-layout={layout}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FileDiff aria-hidden="true" />
          <h3 className="text-xs font-medium text-foreground">代码变更</h3>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>
            +{totalAdd} -{totalDel}
          </span>
          <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
            {layout === 'split' ? '分栏对比' : '统一视图'}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {files.map((file, fileIdx) => (
          <article
            key={file.path + ':' + fileIdx}
            data-slot="diff-file"
            className="flex flex-col overflow-hidden rounded-lg border bg-card text-xs"
          >
            <header className="flex items-center justify-between gap-2 border-b bg-muted px-3 py-2">
              <h4 className="min-w-0 flex-1 truncate font-medium text-foreground" title={file.path}>
                {file.path}
              </h4>
              <span className="shrink-0 text-muted-foreground">
                +{file.additions} -{file.deletions}
              </span>
            </header>
            {file.hunks.map((hunk, hunkIdx) =>
              layout === 'split' ? (
                <SplitHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
              ) : (
                <UnifiedHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
              ),
            )}
          </article>
        ))}
      </div>
    </section>
  )
}

export function DiffViewSection({ files, diffView }: { files: ParsedDiffFile[]; diffView?: DiffView }) {
  const layout = useDiffView(diffView)
  return <DiffViewPresentation files={files} layout={layout} />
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
  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const key = [scope, 'pulls', threadId]
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.pulls(threadId!, signal),
    enabled: summary && !!threadId && !!history.data?.thread.ownedByCurrentUser && !history.error,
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
  const toolCount = history.data
    ? history.data.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
    : 0
  const pullsState: PullsReadState =
    !history.data?.thread.ownedByCurrentUser || list.error || list.data === null
      ? 'unavailable'
      : list.isPending
        ? 'loading'
        : 'ready'
  const flow = history.data
    ? projectWarpFactory(history.data, list.error ? null : list.data, pullsState)
    : null
  const threadDiffs = useMemo(
    () => (diffs ? diffs : history.data ? extractThreadDiffs(history.data) : []),
    [diffs, history.data],
  )
  return (
    <aside
      aria-label="上下文"
      data-slot="context-panel"
      className="workspace-nav flex h-full flex-col gap-4 overflow-y-auto p-3"
    >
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
          <h3 className="rounded-md bg-muted px-2 py-1 text-xs font-medium">已打开</h3>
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
          {summary && threadId && !history.error && history.data && (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="font-semibold wrap-anywhere">
                  {history.data.thread.detail.name || '工作线程'}
                </h2>
                {flow && (
                  <p className="text-xs text-muted-foreground">
                    {factoryStageLabel(flow.stage)}
                    {flow.needsYou ? ' · ' + flow.needsYou : ''}
                    {toolCount > 0 ? ' · 工具调用 ' + toolCount + ' 次' : ''}
                  </p>
                )}
              </div>
              {threadDiffs.length > 0 && <DiffViewSection files={threadDiffs} diffView={diffView} />}
              {history.data.thread.ownedByCurrentUser && (
                <section className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 pb-1">
                    <GitPullRequest aria-hidden="true" />
                    <h3 className="font-medium">拉取请求</h3>
                  </div>
                  <Notice error={list.error} retry={list.refetch} />
                  {list.isPending && <p role="status">加载中…</p>}
                  {!list.error && list.data === null && <p>暂时无法读取拉取请求</p>}
                  {!list.error && list.data?.length === 0 && (
                    <p className="text-muted-foreground">暂无拉取请求</p>
                  )}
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
                          <Button
                            variant="outline"
                            disabled={change.isPending}
                            onClick={() => change.mutate(p)}
                          >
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
            </>
          )}
        </>
      )}
    </aside>
  )
}
