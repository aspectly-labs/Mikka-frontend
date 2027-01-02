import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadFileStatus } from '@mikka/client'
import { ExternalLink } from 'lucide-react'
import type { DiffView } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { SplitHunk, UnifiedHunk, type ExpandUnchangedHandler, type LineReview } from './DiffHunkView'
import type { ParsedDiffFile } from './diffParsing'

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

export function DiffFileContent({
  file,
  layout,
  review,
  fileActions,
  onExpandUnchanged,
  expandingGapKey,
}: {
  file: ParsedDiffFile
  layout: DiffView
  review?: LineReview
  fileActions?: ReactNode
  onExpandUnchanged?: ExpandUnchangedHandler
  expandingGapKey?: string | null
}) {
  const { t } = useTranslation('inspector')
  const hasMeta = Boolean(file.previousPath || file.url || fileActions)
  return (
    <>
      {hasMeta && (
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
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {fileActions}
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
        </div>
      )}
      {file.binary ? (
        <div
          data-slot="diff-binary-notice"
          className="border-t bg-sidebar px-3 py-2 text-xs text-muted-foreground"
        >
          {file.patchUnavailable
            ? t('GitHub did not provide a patch for this file.')
            : t('No line diff for binary files')}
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
            <SplitHunk
              key={hunk.header + ':' + hunkIdx}
              hunk={hunk}
              hunkIndex={hunkIdx}
              review={review}
              onExpandUnchanged={onExpandUnchanged}
              expandingGapKey={expandingGapKey}
            />
          ) : (
            <UnifiedHunk
              key={hunk.header + ':' + hunkIdx}
              hunk={hunk}
              hunkIndex={hunkIdx}
              review={review}
              onExpandUnchanged={onExpandUnchanged}
              expandingGapKey={expandingGapKey}
            />
          ),
        )
      )}
    </>
  )
}
