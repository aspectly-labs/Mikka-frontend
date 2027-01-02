import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { useTranslation } from 'react-i18next'
import { Button, Modal } from '@mikka/ui'
import { FileCode2, FileText, Image, Maximize2 } from 'lucide-react'
import { Notice } from './controls'
import { ArtifactMarkdownReader } from './ArtifactDetailSections'
import { formatArtifactTimestamp } from './artifactHelpers'
import { CsvTableViewer } from './WorkAreaCsvViewer'
import { FileTreeView } from './WorkAreaFileTree'
import { ViewerHeader } from './WorkAreaViewerHeader'
import {
  detectLanguageFromPath,
  formatByteSize,
  type WorkAreaTab,
  type CodeExcerptRow,
} from './workAreaModel'

export { CsvTableViewer } from './WorkAreaCsvViewer'
export { FileTreeView } from './WorkAreaFileTree'

export function DocumentViewer({
  title,
  content,
  subtitle,
  meta,
  downloadUrl,
  actions,
}: {
  title: string
  content: string
  subtitle?: ReactNode
  meta?: ReactNode
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  return (
    <section
      data-slot="work-area-document-viewer"
      className="flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<FileText aria-hidden="true" />}
        title={title}
        subtitle={subtitle}
        meta={meta}
        previewKind="document"
        copyText={content}
        downloadUrl={downloadUrl}
        actions={actions}
      />
      <div data-slot="work-area-doc-body" className="work-area-doc-body px-5 py-5">
        <ArtifactMarkdownReader content={content} />
      </div>
    </section>
  )
}

export function CodeViewer({
  title,
  content,
  language,
  subtitle,
  meta,
  downloadUrl,
  actions,
}: {
  title: string
  content: string | CodeExcerptRow[]
  language?: string | null
  subtitle?: ReactNode
  meta?: ReactNode
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const lines: CodeExcerptRow[] =
    typeof content === 'string'
      ? content
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((text, index) => ({ newLine: index + 1, text }))
      : content
  const langLabel = language ?? detectLanguageFromPath(title) ?? t('Plain text')
  return (
    <section
      data-slot="work-area-code-viewer"
      className="flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<FileCode2 aria-hidden="true" />}
        title={title}
        subtitle={subtitle}
        previewKind="code"
        meta={
          <>
            <span
              data-slot="work-area-code-lang"
              className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
            >
              {langLabel}
            </span>
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
              {typeof content === 'string'
                ? t('{{count, number}} lines', { count: lines.length })
                : t('Only lines from the diff are shown.')}
            </span>
            {meta}
          </>
        }
        copyText={typeof content === 'string' ? content : undefined}
        downloadUrl={downloadUrl}
        actions={actions}
      />
      <div
        data-slot="work-area-code-body"
        role="region"
        tabIndex={0}
        aria-label={title}
        className="work-area-code-body capy-scroll overflow-x-auto bg-card"
      >
        <table className="work-area-code-table w-full border-collapse font-mono text-xs">
          <tbody>
            {lines.map((line, idx) =>
              'omitted' in line ? (
                <tr key={idx} data-slot="work-area-code-gap">
                  <td colSpan={2} className="bg-muted px-3 py-1 text-center text-xs text-muted-foreground">
                    {t('Lines omitted ({{count, number}})', { count: line.omitted })}
                  </td>
                </tr>
              ) : (
                <tr key={idx}>
                  <td aria-hidden="true" className="work-area-code-ln">
                    {line.newLine}
                  </td>
                  <td className="work-area-code-text px-3.5 align-top whitespace-pre text-foreground">
                    <code>{line.text || ' '}</code>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ImageViewer({ scope, tab }: { scope: string; tab: Extract<WorkAreaTab, { kind: 'image' }> }) {
  const { t } = useTranslation('inspector')
  const { taskId, captureId, title, alt, contentType, size, createdAt } = tab
  // Only the session transport can resolve the selected installation and its path.
  const { data, error, refetch } = useQuery({
    queryKey: [scope, 'factoryTaskImage', taskId, captureId],
    queryFn: ({ signal }) => api.factoryTaskImage(taskId, captureId, signal),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  })
  const [original, setOriginal] = useState(false)
  const [preview, setPreview] = useState<{ image: Blob; url: string }>()
  useEffect(() => {
    if (!data) return
    const url = URL.createObjectURL(data)
    setPreview({ image: data, url })
    return () => URL.revokeObjectURL(url)
  }, [data])
  if (error) return <Notice error={error} retry={refetch} />
  if (!preview || preview.image !== data) {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('Loading file preview…')}
      </p>
    )
  }
  const sizeLabel = formatByteSize(size)
  return (
    <figure
      data-slot="work-area-image-viewer"
      className="flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<Image aria-hidden="true" />}
        title={title}
        previewKind="image"
        actions={
          <Button variant="outline" onClick={() => setOriginal(true)}>
            <Maximize2 aria-hidden="true" />
            {t('Open image')}
          </Button>
        }
      />
      {original && (
        <Modal title={title} closeLabel={t('Close', { ns: 'shell' })} close={() => setOriginal(false)}>
          <div data-slot="work-area-original" className="overflow-auto">
            <img src={preview.url} alt={alt || title} className="max-w-none" />
          </div>
        </Modal>
      )}
      <div className="flex items-center justify-center bg-muted/35 p-4">
        <img
          src={preview.url}
          alt={alt || title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="mx-auto block max-h-96 max-w-full rounded-md border bg-background object-contain"
        />
      </div>
      {(contentType || sizeLabel || createdAt) && (
        <figcaption
          data-slot="work-area-image-meta"
          className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-3 py-2 text-xs text-muted-foreground"
        >
          {contentType && <span className="font-mono text-foreground">{contentType}</span>}
          {sizeLabel && <span className="tabular-nums">{sizeLabel}</span>}
          {createdAt && <span className="tabular-nums">{formatArtifactTimestamp(createdAt)}</span>}
        </figcaption>
      )}
    </figure>
  )
}

export const WorkAreaViewers = {
  DocumentViewer,
  CsvTableViewer,
  FileTreeView,
  CodeViewer,
  ImageViewer,
} as const
