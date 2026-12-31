import { Fragment, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadFileStatus } from '@mikka/client'
import { Disclosure, SegmentedControl } from '@mikka/ui'
import { ExternalLink, FileDiff } from 'lucide-react'
import type { DiffView } from './controls'
import { AgentBrandMark } from './ProviderMark'

import { toSplitDiffRows, type DiffLine, type DiffHunk, type ParsedDiffFile } from './diffParsing'
export type { DiffLineKind, DiffLine, DiffHunk, ParsedDiffFile, SplitDiffRow } from './diffParsing'
const THREAD_FILE_STATUS_KEYS = {
  added: 'Added',
  modified: 'Modified',
  deleted: 'Deleted',
  renamed: 'Renamed',
  untracked: 'Untracked',
} as const satisfies Record<ThreadFileStatus, string>

export const threadFileStatusLabel = (status: ThreadFileStatus): string =>
  i18n.t(THREAD_FILE_STATUS_KEYS[status], { ns: 'inspector' })

export function FileStatusBadge({ status, slot }: { status: ThreadFileStatus; slot?: string }) {
  const { t } = useTranslation('inspector')
  const label = t(THREAD_FILE_STATUS_KEYS[status])
  return (
    <span className="work-area-tree-status" data-slot={slot} data-status={status}>
      {label}
    </span>
  )
}

function DiffUnchangedDivider({ count, edge }: { count: number; edge: 'before' | 'after' }) {
  const { t } = useTranslation('inspector')
  const label = t('{{count, number}} unchanged lines', { count })
  if (edge === 'after')
    return (
      <div
        data-slot="diff-unchanged-divider"
        data-unchanged-count={count}
        className="flex items-center justify-center border-t bg-sidebar px-3 py-1 text-xs tabular-nums text-muted-foreground"
      >
        <span>{label}</span>
      </div>
    )
  return (
    <div
      data-slot="diff-unchanged-divider"
      data-unchanged-count={count}
      className="flex items-center justify-center border-b bg-sidebar px-3 py-1 text-xs tabular-nums text-muted-foreground"
    >
      <span>{label}</span>
    </div>
  )
}

type LineReview = (
  line: number,
  side: 'old' | 'new',
  label: string,
) => { trigger: ReactNode; inline: ReactNode }
type HunkProps = { hunk: DiffHunk; review?: LineReview }

function UnifiedDiffLine({ line, action }: { line: DiffLine; action?: ReactNode }) {
  const body = (
    <>
      {action}
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>
      <code className="whitespace-pre">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-line="add"
        className="flex min-w-full w-max items-start gap-2 bg-diff-add-bg px-3 py-0.5 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-line="remove"
        className="flex min-w-full w-max items-start gap-2 bg-diff-remove-bg px-3 py-0.5 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-line={line.kind}
      className="flex min-w-full w-max items-start gap-2 bg-background px-3 py-0.5 text-muted-foreground"
    >
      {body}
    </div>
  )
}

function UnifiedHunk({ hunk, review }: HunkProps) {
  const { t } = useTranslation('inspector')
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
          aria-label={t('Diff hunk')}
          className="flex flex-col overflow-x-auto py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {hunk.lines.map((line, index) => {
            const label =
              line.oldLine && line.newLine
                ? line.oldLine + ':' + line.newLine
                : String(line.oldLine ?? line.newLine ?? '')
            const num = line.newLine ?? line.oldLine
            const action = num ? review?.(num, line.newLine ? 'new' : 'old', label) : null
            return (
              <Fragment key={line.kind + ':' + label + ':' + index}>
                <UnifiedDiffLine
                  line={line}
                  action={
                    action?.trigger ?? (
                      <span className="min-w-14 shrink-0 select-none text-right tabular-nums">{label}</span>
                    )
                  }
                />
                {action?.inline}
              </Fragment>
            )
          })}
        </div>
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedAfter!} edge="after" />
      )}
    </div>
  )
}

function SplitCell({
  line,
  side,
  action,
}: {
  line: DiffLine | null
  side: 'before' | 'after'
  action?: ReactNode
}) {
  if (!line)
    return (
      <div
        data-diff-side={side}
        data-diff-line="empty"
        className="min-w-0 bg-sidebar px-2 py-0.5 text-muted-foreground"
      >
        <span aria-hidden="true"> </span>
      </div>
    )
  const num = side === 'before' ? line.oldLine : line.newLine
  const body = (
    <>
      {action ?? <span className="min-w-11 shrink-0 select-none text-right tabular-nums">{num ?? ''}</span>}
      <span aria-hidden="true" className="w-3 shrink-0 select-none text-center">
        {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : line.kind === 'meta' ? '' : ' '}
      </span>
      <code className="whitespace-pre">{line.text}</code>
    </>
  )
  if (line.kind === 'add')
    return (
      <div
        data-diff-side={side}
        data-diff-line="add"
        className="flex min-w-0 items-start gap-1.5 bg-diff-add-bg px-2 py-0.5 text-diff-add-fg"
      >
        {body}
      </div>
    )
  if (line.kind === 'remove')
    return (
      <div
        data-diff-side={side}
        data-diff-line="remove"
        className="flex min-w-0 items-start gap-1.5 bg-diff-remove-bg px-2 py-0.5 text-diff-remove-fg"
      >
        {body}
      </div>
    )
  return (
    <div
      data-diff-side={side}
      data-diff-line={line.kind}
      className="flex min-w-0 items-start gap-1.5 bg-background px-2 py-0.5 text-muted-foreground"
    >
      {body}
    </div>
  )
}

function SplitHunk({ hunk, review }: HunkProps) {
  const { t } = useTranslation(['personal', 'inspector'])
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
        <div
          tabIndex={0}
          role="region"
          aria-label={t('Diff hunk', { ns: 'inspector' })}
          className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          <div className="flex min-w-full w-max flex-col">
            <div className="grid grid-cols-2 gap-1 border-b bg-sidebar text-xs text-muted-foreground">
              <span className="px-2 py-1 font-medium">{t('Before')}</span>
              <span className="px-2 py-1 font-medium">{t('After')}</span>
            </div>
            <div className="flex flex-col py-0.5">
              {rows.map((row, index) => {
                const before = row.left?.kind === 'remove' && row.left.oldLine
                const after = row.right?.newLine
                const left = before ? review?.(before, 'old', String(before)) : null
                const right = after ? review?.(after, 'new', String(after)) : null
                return (
                  <Fragment key={(row.left?.oldLine ?? '') + ':' + (after ?? '') + ':' + index}>
                    <div data-diff-split-row="true" className="grid grid-cols-2 gap-1">
                      <SplitCell line={row.left} side="before" action={left?.trigger} />
                      <SplitCell line={row.right} side="after" action={right?.trigger} />
                    </div>
                    {left?.inline}
                    {right?.inline}
                  </Fragment>
                )
              })}
            </div>
          </div>
        </div>
      )}
      {Boolean(hunk.unchangedAfter && hunk.unchangedAfter > 0) && (
        <DiffUnchangedDivider count={hunk.unchangedAfter!} edge="after" />
      )}
    </div>
  )
}

export function DiffFileContent({
  file,
  layout,
  review,
}: {
  file: ParsedDiffFile
  layout: DiffView
  review?: LineReview
}) {
  const { t } = useTranslation('inspector')
  return (
    <>
      {(file.previousPath || file.url) && (
        <div
          data-slot="diff-file-meta"
          className="flex flex-wrap items-center justify-between gap-2 border-t bg-sidebar px-3 py-1.5 text-xs text-muted-foreground"
        >
          {file.previousPath ? (
            <span data-slot="diff-file-rename" className="min-w-0 truncate">
              {t('Renamed from')} <code className="text-foreground">{file.previousPath}</code>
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
              <AgentBrandMark brand="github" />
              <span>{t('View on GitHub')}</span>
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
          {t('No line diff for binary files')}
        </div>
      ) : file.hunks.length === 0 ? (
        <div
          data-slot="diff-rename-notice"
          className="border-t bg-sidebar px-3 py-2 text-xs text-muted-foreground"
        >
          {file.status === 'renamed' ? t('Renamed with no changes') : t('No text changes in this file')}
        </div>
      ) : (
        file.hunks.map((hunk, hunkIdx) =>
          layout === 'split' ? (
            <SplitHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} review={review} />
          ) : (
            <UnifiedHunk key={hunk.header + ':' + hunkIdx} hunk={hunk} review={review} />
          ),
        )
      )}
    </>
  )
}

export function DiffFileCard({
  file,
  layout,
  defaultOpen = true,
  children,
}: {
  file: ParsedDiffFile
  layout: DiffView
  defaultOpen?: boolean
  children?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  return (
    <article
      data-slot="diff-file"
      data-diff-file-status={file.status}
      className="flex flex-col overflow-hidden rounded-lg border bg-card text-xs"
    >
      <Disclosure
        defaultOpen={defaultOpen}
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
                  {t('Binary file')}
                </span>
              )}
            </span>
            {!file.binary && (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium tabular-nums">
                {!!file.additions && <span className="text-diff-add-fg">+{file.additions}</span>}
                {!!file.deletions && <span className="text-diff-remove-fg">-{file.deletions}</span>}
              </span>
            )}
          </span>
        }
      >
        {children ?? <DiffFileContent file={file} layout={layout} />}
      </Disclosure>
    </article>
  )
}

export function DiffViewSwitch({
  value,
  onChange,
}: {
  value: DiffView
  onChange?: (next: DiffView) => void
}) {
  const { t } = useTranslation('personal')
  return (
    <SegmentedControl
      label={t('Diff view')}
      value={value}
      onValueChange={(next) => onChange?.(next === 'split' ? 'split' : 'unified')}
      options={[
        { value: 'unified', label: t('Unified') },
        { value: 'split', label: t('Side by side') },
      ]}
    />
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
  source?: 'checkpoint' | 'discussion'
}) {
  const { t } = useTranslation('inspector')
  if (!files.length) return null
  const totalAdd = files.reduce((sum, file) => sum + file.additions, 0)
  const totalDel = files.reduce((sum, file) => sum + file.deletions, 0)
  return (
    <section
      aria-label={t('Code changes')}
      data-slot="diff-viewer"
      data-diff-layout={layout}
      data-diff-source={source}
      className="@container flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <FileDiff aria-hidden="true" />
          <h3 className="text-xs font-medium text-foreground">{t('Code changes')}</h3>
          <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
            {!!totalAdd && <span className="text-diff-add-fg">+{totalAdd}</span>}
            {!!totalDel && <span className="text-diff-remove-fg">-{totalDel}</span>}
          </span>
        </div>
        <DiffViewSwitch value={layout} onChange={onLayoutChange} />
      </div>
      <div className="flex flex-col gap-2">
        {files.map((file, fileIdx) => (
          <DiffFileCard key={file.path + ':' + fileIdx} file={file} layout={layout} />
        ))}
      </div>
    </section>
  )
}
