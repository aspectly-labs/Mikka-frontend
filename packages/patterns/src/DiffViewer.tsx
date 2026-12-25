import type { ChangedFile, ThreadFileStatus } from '@mikka/client'
import { Disclosure, SegmentedControl } from '@mikka/ui'
import { ExternalLink, FileDiff } from 'lucide-react'
import type { DiffView } from './controls'

export type DiffLineKind = 'context' | 'add' | 'remove' | 'meta'
export type DiffLine = { kind: DiffLineKind; text: string; oldLine?: number; newLine?: number }
export type DiffHunk = {
  header: string
  lines: DiffLine[]
  unchangedBefore?: number
  unchangedAfter?: number
}
export type ParsedDiffFile = {
  path: string
  previousPath?: string | null
  status?: ChangedFile['status']
  binary?: boolean
  url?: string
  additions: number
  deletions: number
  hunks: DiffHunk[]
}
export type SplitDiffRow = { left: DiffLine | null; right: DiffLine | null }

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

export function threadFileStatusLabel(status: ThreadFileStatus): string {
  return THREAD_FILE_STATUS_LABELS[status]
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
    while (index < lines.length && lines[index].kind === 'remove') removals.push(lines[index++])
    const additions: DiffLine[] = []
    while (index < lines.length && lines[index].kind === 'add') additions.push(lines[index++])
    const count = Math.max(removals.length, additions.length)
    for (let i = 0; i < count; i++) rows.push({ left: removals[i] ?? null, right: additions[i] ?? null })
  }
  return rows
}

export function FileStatusBadge({ status, slot }: { status: ThreadFileStatus; slot?: string }) {
  const label = threadFileStatusLabel(status)
  if (status === 'added')
    return (
      <span
        data-slot={slot}
        className="shrink-0 rounded bg-diff-add-bg px-1.5 py-0.5 text-xs font-medium text-diff-add-fg"
      >
        {label}
      </span>
    )
  if (status === 'deleted')
    return (
      <span
        data-slot={slot}
        className="shrink-0 rounded bg-diff-remove-bg px-1.5 py-0.5 text-xs font-medium text-diff-remove-fg"
      >
        {label}
      </span>
    )
  if (status === 'renamed')
    return (
      <span
        data-slot={slot}
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  if (status === 'untracked')
    return (
      <span
        data-slot={slot}
        className="shrink-0 rounded border bg-background px-1.5 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  return (
    <span
      data-slot={slot}
      className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground"
    >
      {label}
    </span>
  )
}

function DiffUnchangedDivider({ count, edge }: { count: number; edge: 'before' | 'after' }) {
  if (edge === 'after')
    return (
      <div
        data-slot="diff-unchanged-divider"
        data-unchanged-count={count}
        className="flex items-center justify-center border-t bg-sidebar px-3 py-1 text-xs tabular-nums text-muted-foreground"
      >
        <span>{count} 行未修改</span>
      </div>
    )
  return (
    <div
      data-slot="diff-unchanged-divider"
      data-unchanged-count={count}
      className="flex items-center justify-center border-b bg-sidebar px-3 py-1 text-xs tabular-nums text-muted-foreground"
    >
      <span>{count} 行未修改</span>
    </div>
  )
}

function UnifiedDiffLine({ line }: { line: DiffLine }) {
  const marker =
    line.oldLine !== undefined && line.newLine !== undefined
      ? line.oldLine + ':' + line.newLine
      : String(line.oldLine ?? line.newLine ?? '')
  const body = (
    <>
      <span className="w-10 shrink-0 select-none text-right tabular-nums">{marker}</span>
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>{' '}
      <code className="whitespace-pre">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-line="add"
        className="flex min-w-full w-max items-start gap-2 bg-diff-add-bg px-3 py-1 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-line="remove"
        className="flex min-w-full w-max items-start gap-2 bg-diff-remove-bg px-3 py-1 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-line={line.kind}
      className="flex min-w-full w-max items-start gap-2 bg-background px-3 py-1 text-muted-foreground"
    >
      {body}
    </div>
  )
}

function UnifiedHunk({ hunk }: { hunk: DiffHunk }) {
  return (
    <div data-slot="diff-hunk" data-diff-hunk="unified" className="flex flex-col border-t">
      {Boolean(hunk.unchangedBefore && hunk.unchangedBefore > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedBefore!} edge="before" />
      )}
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      {hunk.lines.length > 0 && (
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
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedAfter!} edge="after" />
      )}
    </div>
  )
}

function SplitCell({ line, side }: { line: DiffLine | null; side: 'before' | 'after' }) {
  if (!line)
    return (
      <div
        data-diff-side={side}
        data-diff-line="empty"
        className="min-w-0 bg-sidebar px-2 py-1 text-muted-foreground"
      >
        <span aria-hidden="true"> </span>
      </div>
    )
  const num = side === 'before' ? line.oldLine : line.newLine
  const body = (
    <>
      <span className="w-8 shrink-0 select-none text-right tabular-nums">{num !== undefined ? num : ''}</span>
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>{' '}
      <code className="min-w-0 flex-1 whitespace-pre-wrap wrap-break-word">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-side={side}
        data-diff-line="add"
        className="flex min-w-0 items-start gap-1.5 bg-diff-add-bg px-2 py-1 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-side={side}
        data-diff-line="remove"
        className="flex min-w-0 items-start gap-1.5 bg-diff-remove-bg px-2 py-1 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.kind}
      className="flex min-w-0 items-start gap-1.5 bg-background px-2 py-1 text-muted-foreground"
    >
      {body}
    </div>
  )
}

function SplitHunk({ hunk }: { hunk: DiffHunk }) {
  const rows = toSplitDiffRows(hunk.lines)
  return (
    <div data-slot="diff-hunk" data-diff-hunk="split" className="flex flex-col border-t">
      {Boolean(hunk.unchangedBefore && hunk.unchangedBefore > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedBefore!} edge="before" />
      )}
      {hunk.header && (
        <div className="border-b bg-sidebar px-3 py-1 text-xs text-muted-foreground">
          <code className="block truncate">{hunk.header}</code>
        </div>
      )}
      {rows.length > 0 && (
        <div className="grid grid-cols-1 gap-1 border-b bg-sidebar text-xs text-muted-foreground @md:grid-cols-2">
          <span className="px-2 py-1 font-medium">变更前</span>
          <span className="px-2 py-1 font-medium">变更后</span>
        </div>
      )}
      {rows.length > 0 && (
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
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedAfter!} edge="after" />
      )}
    </div>
  )
}

function DiffFileCard({ file, layout }: { file: ParsedDiffFile; layout: DiffView }) {
  return (
    <article
      data-slot="diff-file"
      data-diff-file-status={file.status}
      className="flex flex-col overflow-hidden rounded-lg border bg-card text-xs"
    >
      <Disclosure
        defaultOpen
        trigger={
          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              {file.status && <FileStatusBadge status={file.status} slot="diff-file-status" />}
              <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={file.path}>
                {file.path}
              </span>
              {file.binary && (
                <span
                  data-slot="diff-file-binary"
                  className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground"
                >
                  二进制文件
                </span>
              )}
            </span>
            {!file.binary && (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium tabular-nums">
                <span className="text-diff-add-fg">+{file.additions}</span>{' '}
                <span className="text-diff-remove-fg">-{file.deletions}</span>
              </span>
            )}
          </span>
        }
      >
        {(file.previousPath || file.url) && (
          <div
            data-slot="diff-file-meta"
            className="flex flex-wrap items-center justify-between gap-2 border-t bg-sidebar px-3 py-1.5 text-xs text-muted-foreground"
          >
            {file.previousPath ? (
              <span data-slot="diff-file-rename" className="min-w-0 truncate">
                重命名自 <code className="text-foreground">{file.previousPath}</code>
              </span>
            ) : (
              <span aria-hidden="true" />
            )}
            {file.url && (
              <a
                data-slot="diff-file-github-link"
                href={file.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground hover:underline"
              >
                <span>在 GitHub 查看</span>
                <ExternalLink aria-hidden="true" />
              </a>
            )}
          </div>
        )}
        {file.binary ? (
          <div
            data-slot="diff-binary-notice"
            className="border-t bg-sidebar px-3 py-2 text-xs text-muted-foreground"
          >
            二进制文件暂不支持行级对比
          </div>
        ) : file.hunks.length === 0 ? (
          <div
            data-slot="diff-rename-notice"
            className="border-t bg-sidebar px-3 py-2 text-xs text-muted-foreground"
          >
            {file.status === 'renamed' ? '文件已重命名，内容无变更' : '此文件无行级文本变更'}
          </div>
        ) : (
          file.hunks.map((hunk, hunkIdx) =>
            layout === 'split' ? (
              <SplitHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
            ) : (
              <UnifiedHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} />
            ),
          )
        )}
      </Disclosure>
    </article>
  )
}

export function DiffViewPresentation({
  files,
  layout,
  onLayoutChange,
  source,
}: {
  files: ParsedDiffFile[]
  layout: DiffView
  onLayoutChange?: (next: DiffView) => void
  source?: 'checkpoint' | 'prose'
}) {
  if (!files.length) return null
  const totalAdd = files.reduce((sum, file) => sum + file.additions, 0)
  const totalDel = files.reduce((sum, file) => sum + file.deletions, 0)
  return (
    <section
      aria-label="代码变更"
      data-slot="diff-viewer"
      data-diff-layout={layout}
      data-diff-source={source}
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
          <DiffFileCard key={file.path + ':' + fileIdx} file={file} layout={layout} />
        ))}
      </div>
    </section>
  )
}
