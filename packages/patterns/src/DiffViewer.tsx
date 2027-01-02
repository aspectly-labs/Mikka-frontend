import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Disclosure, SegmentedControl } from '@mikka/ui'
import { FileDiff, MessageSquare } from 'lucide-react'
import type { DiffView } from './controls'
import { DiffFileContent, FileStatusBadge, threadFileStatusLabel } from './DiffFileContent'
import type { ParsedDiffFile } from './diffParsing'

export type { DiffLineKind, DiffLine, DiffHunk, ParsedDiffFile, SplitDiffRow } from './diffParsing'
export type { ExpandUnchangedHandler, LineReview, LineReviewContext } from './DiffHunkView'
export { DiffFileContent, FileStatusBadge, threadFileStatusLabel }

export function DiffFileCard({
  file,
  layout,
  defaultOpen = true,
  open,
  onOpenChange,
  commentCount = 0,
  anchorId,
  children,
}: {
  file: ParsedDiffFile
  layout: DiffView
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  commentCount?: number
  anchorId?: string
  children?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  return (
    <article
      id={anchorId}
      data-slot="diff-file"
      data-diff-file-status={file.status}
      className="flex scroll-mt-3 flex-col overflow-hidden rounded-lg border bg-card text-xs"
    >
      <Disclosure
        defaultOpen={open === undefined ? defaultOpen : undefined}
        open={open}
        onOpenChange={onOpenChange}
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
                  {file.patchUnavailable ? t('Diff unavailable') : t('Binary file')}
                </span>
              )}
            </span>
            <span className="inline-flex shrink-0 items-center gap-2 font-medium tabular-nums">
              {commentCount > 0 && (
                <span
                  data-slot="diff-file-comment-count"
                  className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs text-foreground"
                >
                  <MessageSquare aria-hidden="true" />
                  <span>{commentCount}</span>
                </span>
              )}
              {!file.binary && (
                <span className="inline-flex shrink-0 items-center gap-1">
                  {!!file.additions && <span className="text-diff-add-fg">+{file.additions}</span>}
                  {!!file.deletions && <span className="text-diff-remove-fg">-{file.deletions}</span>}
                </span>
              )}
            </span>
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
  toolbar,
  footer,
  renderFileContent,
  fileOpenState,
  fileCommentCount,
  fileAnchorId,
}: {
  files: ParsedDiffFile[]
  layout: DiffView
  onLayoutChange?: (next: DiffView) => void
  source?: 'checkpoint' | 'pull'
  toolbar?: ReactNode
  footer?: ReactNode
  renderFileContent?: (file: ParsedDiffFile, index: number) => ReactNode
  fileOpenState?: (path: string, index: number) => { open?: boolean; onOpenChange?: (open: boolean) => void }
  fileCommentCount?: (path: string) => number
  fileAnchorId?: (path: string) => string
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
      {toolbar}
      <div className="flex flex-col gap-2">
        {files.map((file, fileIdx) => {
          const control = fileOpenState?.(file.path, fileIdx)
          return (
            <DiffFileCard
              key={file.path + ':' + fileIdx}
              file={file}
              layout={layout}
              open={control?.open}
              onOpenChange={control?.onOpenChange}
              commentCount={fileCommentCount?.(file.path)}
              anchorId={fileAnchorId?.(file.path)}
            >
              {renderFileContent?.(file, fileIdx)}
            </DiffFileCard>
          )
        })}
      </div>
      {footer}
    </section>
  )
}
