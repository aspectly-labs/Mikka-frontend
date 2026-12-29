import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, FileCode2, FileText, Image } from 'lucide-react'
import { ArtifactMarkdownReader } from './ArtifactDetailSections'
import { formatArtifactTimestamp } from './artifactHelpers'
import { CsvTableViewer } from './WorkAreaCsvViewer'
import { FileTreeView } from './WorkAreaFileTree'
import { ViewerHeader } from './WorkAreaViewerHeader'
import { detectLanguageFromPath, formatByteSize, safeWorkAreaImageUrl } from './workAreaModel'

export { CsvTableViewer } from './WorkAreaCsvViewer'
export { FileTreeView } from './WorkAreaFileTree'

export function DocumentViewer({
  title,
  content,
  subtitle,
  downloadUrl,
  actions,
}: {
  title: string
  content: string
  subtitle?: ReactNode
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  return (
    <section
      data-slot="work-area-document-viewer"
      className="work-area-viewer-card flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<FileText aria-hidden="true" />}
        title={title}
        subtitle={subtitle}
        previewKind="document"
        surface="flush"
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
  downloadUrl,
  actions,
}: {
  title: string
  content: string
  language?: string | null
  subtitle?: ReactNode
  downloadUrl?: string | null
  actions?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const lines = content ? content.replace(/\r\n/g, '\n').split('\n') : ['']
  const langLabel = language ?? detectLanguageFromPath(title) ?? t('Plain text')
  return (
    <section
      data-slot="work-area-code-viewer"
      className="work-area-viewer-card flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<FileCode2 aria-hidden="true" />}
        title={title}
        subtitle={subtitle}
        previewKind="code"
        surface="flush"
        meta={
          <>
            <span
              data-slot="work-area-code-lang"
              className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground"
            >
              {langLabel}
            </span>
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
              {t('{{count, number}} lines', { count: lines.length })}
            </span>
          </>
        }
        copyText={content}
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
        <table className="work-area-code-table">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                <td aria-hidden="true" className="work-area-code-ln">
                  {idx + 1}
                </td>
                <td className="work-area-code-text">
                  <code>{line || ' '}</code>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ImageViewer({
  title,
  src,
  alt,
  contentType,
  size,
  createdAt,
  downloadUrl,
}: {
  title: string
  src: string
  alt?: string
  contentType?: string | null
  size?: number | null
  createdAt?: string | null
  downloadUrl?: string | null
}) {
  const { t } = useTranslation('inspector')
  const safeSrc = safeWorkAreaImageUrl(src)
  const sizeLabel = formatByteSize(size)
  if (!safeSrc) {
    return (
      <p
        data-slot="work-area-image-blocked"
        role="alert"
        className="rounded-lg border bg-card p-4 text-xs text-destructive"
      >
        {t('Image URL unavailable or blocked.')}
      </p>
    )
  }
  return (
    <figure
      data-slot="work-area-image-viewer"
      className="work-area-viewer-card flex flex-col overflow-hidden rounded-lg border bg-card"
    >
      <ViewerHeader
        icon={<Image aria-hidden="true" />}
        title={title}
        previewKind="image"
        surface="flush"
        downloadUrl={downloadUrl}
        actions={
          <a
            href={safeSrc}
            target="_blank"
            rel="noopener noreferrer"
            data-slot="button"
            data-variant="outline"
            className="btn text-xs text-foreground"
          >
            <ExternalLink aria-hidden="true" />
            {t('Open image')}
          </a>
        }
      />
      <div className="flex items-center justify-center bg-muted/35 p-4">
        <img
          src={safeSrc}
          alt={alt || title}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="work-area-image"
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
