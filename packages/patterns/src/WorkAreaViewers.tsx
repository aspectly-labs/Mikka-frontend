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
  kindLabel,
  updatedAt,
  downloadUrl,
  actions,
  onOpenDrawer,
}: {
  title: string
  content: string
  kindLabel?: string
  updatedAt?: string | null
  downloadUrl?: string | null
  actions?: ReactNode
  onOpenDrawer?: () => void
}) {
  const { t } = useTranslation('inspector')
  const meta = (
    <>
      {kindLabel && <span className="rounded-md bg-muted px-1.5 py-0.5 text-foreground">{kindLabel}</span>}
      {updatedAt && (
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {t('Updated {{time}}', { time: formatArtifactTimestamp(updatedAt) })}
        </span>
      )}
    </>
  )
  return (
    <section data-slot="work-area-document-viewer" className="flex flex-col gap-2">
      <ViewerHeader
        icon={<FileText aria-hidden="true" />}
        title={title}
        meta={meta}
        copyText={content}
        downloadUrl={downloadUrl}
        actions={actions}
        onOpenDrawer={onOpenDrawer}
      />
      <ArtifactMarkdownReader content={content} />
    </section>
  )
}

export function CodeViewer({
  title,
  content,
  language,
  downloadUrl,
  actions,
  onOpenDrawer,
}: {
  title: string
  content: string
  language?: string | null
  downloadUrl?: string | null
  actions?: ReactNode
  onOpenDrawer?: () => void
}) {
  const { t } = useTranslation('inspector')
  const lines = content ? content.replace(/\r\n/g, '\n').split('\n') : ['']
  const langLabel = language ?? detectLanguageFromPath(title) ?? t('Plain text')
  return (
    <section data-slot="work-area-code-viewer" className="flex flex-col gap-2">
      <ViewerHeader
        icon={<FileCode2 aria-hidden="true" />}
        title={title}
        meta={
          <>
            <span
              data-slot="work-area-code-lang"
              className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-foreground"
            >
              {langLabel}
            </span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {t('{{count, number}} lines', { count: lines.length })}
            </span>
          </>
        }
        copyText={content}
        downloadUrl={downloadUrl}
        actions={actions}
        onOpenDrawer={onOpenDrawer}
      />
      <div
        data-slot="work-area-code-body"
        role="region"
        tabIndex={0}
        aria-label={title}
        className="work-area-code-body capy-scroll overflow-x-auto rounded-lg border bg-card"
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
  onOpenDrawer,
}: {
  title: string
  src: string
  alt?: string
  contentType?: string | null
  size?: number | null
  createdAt?: string | null
  downloadUrl?: string | null
  onOpenDrawer?: () => void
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
    <figure data-slot="work-area-image-viewer" className="flex flex-col gap-2">
      <ViewerHeader
        icon={<Image aria-hidden="true" />}
        title={title}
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
        onOpenDrawer={onOpenDrawer}
      />
      <div className="overflow-hidden rounded-lg border bg-muted/40 p-3">
        <img src={safeSrc} alt={alt || title} loading="lazy" className="work-area-image" />
      </div>
      {(contentType || sizeLabel || createdAt) && (
        <figcaption
          data-slot="work-area-image-meta"
          className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-muted-foreground"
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
