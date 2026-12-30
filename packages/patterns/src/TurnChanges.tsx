import { useLayoutEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Files, FileText } from 'lucide-react'
import { api, type ReportedDelivery } from '@mikka/client'
import { Disclosure } from '@mikka/ui'
import { Notice, type DiffView } from './controls'
import { changedFilesToDiffFiles } from './diffParsing'
import { DiffFileCard, DiffFileContent } from './DiffViewer'

type Props = {
  scope: string
  threadId: string
  delivery: ReportedDelivery
  owned: boolean
  layout: DiffView
}

function FileName({ path }: { path: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <FileText aria-hidden />
      <bdi className="truncate font-medium text-foreground" title={path}>
        {path}
      </bdi>
    </span>
  )
}

function ReportedFiles({ delivery }: Pick<Props, 'delivery'>) {
  const { t } = useTranslation('threads')
  const more = delivery.fileCount - delivery.files.length
  return (
    <div className="flex min-w-0 flex-col gap-1.5 px-3 py-2 text-xs text-muted-foreground">
      {delivery.files.map((path) => (
        <FileName key={path} path={path} />
      ))}
      {more > 0 && <span>{t('and {{count, number}} more', { count: more })}</span>}
      {delivery.state === 'tooLarge' && <span>{t('These changes are too large to preview.')}</span>}
    </div>
  )
}

/** The receipt, including totals, is immutable. Opening it fetches only
 * this turn's saved lines. Never infer a write from a Markdown example. */
export function TurnChanges({ scope, threadId, delivery, owned, layout }: Props) {
  const { t } = useTranslation('threads')
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const { turnRunId, fileCount } = delivery
  const saved = owned && delivery.state === 'ready'
  const changes = useQuery({
    queryKey: [scope, 'threadTurnChanges', threadId, turnRunId],
    queryFn: ({ signal }) => api.threadTurnChanges(threadId, turnRunId, signal),
    enabled: saved && open,
    retry: false,
    staleTime: Infinity,
  })
  const patch = changes.data?.state === 'ready' ? changes.data.changes : null
  const single = fileCount === 1
  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el || !el.contains(document.activeElement)) return
    const box = el.getBoundingClientRect()
    const log = el.closest('[data-slot="message-viewport"]')?.getBoundingClientRect()
    if (log && box.top >= log.top && box.top < log.bottom && box.bottom > log.bottom)
      el.scrollIntoView({ block: box.height > log.height ? 'start' : 'nearest' })
  }, [open, changes.isPending])
  const patchPaths = patch ? new Set(patch.files.map((file) => file.path)) : null
  const files =
    open &&
    saved &&
    patch &&
    patchPaths &&
    patch.files.length === fileCount &&
    patch.additions === delivery.additions &&
    patch.deletions === delivery.deletions &&
    delivery.files.every((path) => patchPaths.has(path))
      ? changedFilesToDiffFiles(patch.files)
      : null
  return (
    <div
      data-slot="turn-changes"
      ref={panel}
      className="min-w-0 scroll-mt-3 overflow-hidden rounded-lg border bg-card text-xs"
    >
      {saved ? (
        <Disclosure
          open={open}
          onOpenChange={setOpen}
          trigger={
            <>
              {single ? (
                <FileName path={delivery.files[0]} />
              ) : (
                <span className="inline-flex items-center gap-2 font-medium text-foreground">
                  <Files aria-hidden />
                  {t('{{count, number}} files', { count: fileCount })}
                </span>
              )}
              <span className="ml-auto flex shrink-0 gap-1.5 tabular-nums">
                {!!delivery.additions && <span className="text-diff-add-fg">+{delivery.additions}</span>}
                {!!delivery.deletions && <span className="text-diff-remove-fg">-{delivery.deletions}</span>}
              </span>
            </>
          }
        >
          {open &&
            (changes.error ? (
              <Notice error={changes.error} retry={() => void changes.refetch()} />
            ) : !files ? (
              <p role="status" className="px-3 py-2 text-muted-foreground">
                {changes.isPending
                  ? t('Loading changes…', { ns: 'inspector' })
                  : changes.data?.state === 'tooLarge'
                    ? t('These changes are too large to preview.')
                    : t('No saved changes for this reply.')}
              </p>
            ) : single ? (
              <DiffFileContent file={files[0]} layout={layout} />
            ) : (
              <div className="flex min-w-0 flex-col gap-1 px-2 py-1.5">
                {files.map((file) => (
                  <DiffFileCard key={file.path} file={file} layout={layout} defaultOpen={false} />
                ))}
              </div>
            ))}
        </Disclosure>
      ) : (
        <ReportedFiles delivery={delivery} />
      )}
    </div>
  )
}
