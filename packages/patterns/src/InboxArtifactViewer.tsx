import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type ArtifactDetail, type ArtifactListItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { FileCode2, FileText, Image as ImageIcon, ListChecks, PanelRightClose, Table2, X } from 'lucide-react'
import { safeArtifactDownloadUrl, safeArtifactFrameUrl, toArtifactNoticeError } from './artifactHelpers'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import { Notice } from './controls'
import { LazyRichHtmlPreview } from './lazyGenUi'
import { TableViewport } from './TableViewport'
import { formatShortInboxDate } from './FactoryProjection'
import { SafeMarkdown } from './MessageRenderer'
import { fileExtension, inferArtifactPreviewKind } from './workAreaModel'
import { parseCsvPreview } from './workAreaTabular'

const SHEET_EXT_RE = /^(?:csv|tsv|xlsx?)$/
const IMAGE_EXT_RE = /^(?:png|jpe?g|gif|webp|svg|avif)$/

export type InboxArtifact =
  | ArtifactListItem
  | {
      id: string
      title: string
      kind: 'markdown'
      review: { taskId: string; issueId: string; runId: string; candidateId: string; version: number }
    }

export function ArtifactFileIcon({ title, kind }: { title: string; kind: ArtifactListItem['kind'] }) {
  const ext = fileExtension(title)
  if (SHEET_EXT_RE.test(ext)) {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-success">
        <Table2 />
      </span>
    )
  }
  if (IMAGE_EXT_RE.test(ext)) {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-working">
        <ImageIcon />
      </span>
    )
  }
  if (kind === 'html' || ext === 'html' || inferArtifactPreviewKind(title, kind) === 'code') {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-attention">
        <FileCode2 />
      </span>
    )
  }
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 text-status-working">
      <FileText />
    </span>
  )
}

export function ThreadPanelTabBar({
  threadTitle,
  openTabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onClosePanel,
}: {
  threadTitle: string
  openTabs: InboxArtifact[]
  activeTabId: string
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onClosePanel?: () => void
}) {
  const { t } = useTranslation(['factory', 'shell'])
  return (
    <header className="inbox-panel-head flex h-12 shrink-0 items-center gap-1 px-2">
      <div
        role="group"
        aria-label={t('Thread details')}
        className="inbox-ptabs flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto p-0.5"
      >
        <span className="inbox-ptab-wrap" data-active={activeTabId === 'thread' ? 'true' : undefined}>
          <Button
            variant="row"
            aria-pressed={activeTabId === 'thread'}
            title={threadTitle}
            onClick={() => onSelectTab('thread')}
          >
            <ListChecks aria-hidden="true" />
            <span data-slot="inbox-ptab-name" className="min-w-0 truncate" dir="auto">
              {threadTitle}
            </span>
          </Button>
        </span>
        {openTabs.map((art) => {
          const active = activeTabId === art.id
          return (
            <span
              key={art.id}
              className="inbox-ptab-wrap"
              data-active={active ? 'true' : undefined}
              data-closable="true"
            >
              <Button
                variant="row"
                aria-pressed={active}
                title={art.title}
                onClick={() => onSelectTab(art.id)}
              >
                <ArtifactFileIcon title={art.title} kind={art.kind} />
                <span data-slot="inbox-ptab-name" className="min-w-0 truncate" dir="auto">
                  {art.title}
                </span>
              </Button>
              <span className="inbox-ptab-close">
                <Button
                  variant="icon"
                  aria-label={t('Close {{name}}', { ns: 'shell', name: art.title })}
                  onClick={() => onCloseTab(art.id)}
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </span>
          )
        })}
      </div>
      {onClosePanel && (
        <Button
          variant="icon"
          aria-label={t('Close thread panel')}
          title={t('Close thread panel')}
          onClick={onClosePanel}
        >
          <PanelRightClose aria-hidden="true" />
        </Button>
      )}
    </header>
  )
}

function ArtifactCsvTable({ title, rows }: { title: string; rows: string[][] }) {
  return (
    <TableViewport title={title} preview>
      <table className="min-w-full shrink-0 border-collapse text-left text-xs">
        <thead className="border-b bg-muted/50 font-medium text-muted-foreground">
          <tr>
            {rows[0].map((cell, col) => (
              <th key={col} scope="col" className="whitespace-nowrap px-2.5 py-1.5">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.slice(1).map((row, rowIdx) => (
            <tr key={rowIdx}>
              {row.map((cell, col) => (
                <td key={col} className="whitespace-nowrap px-2.5 py-1.5 tabular-nums text-foreground">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </TableViewport>
  )
}

function previewVersion(artifact: InboxArtifact, detail: ArtifactDetail) {
  if (!('review' in artifact)) return { version: detail.latestVersion, createdAt: artifact.updatedAt }
  const { taskId, issueId, runId, version } = artifact.review
  // Factory repairs append versions to the same task's report. The artifact's
  // creator stays on the first producer, while the flow identifies this version's producer.
  const repaired = version > 1 && detail.acceptanceTaskId === taskId
  if (
    detail.id !== artifact.id ||
    (detail.issueId && detail.issueId !== issueId) ||
    (detail.acceptanceTaskId && detail.acceptanceTaskId !== taskId) ||
    (detail.runId !== runId && !repaired)
  )
    return null
  return detail.versions.find((entry) => entry.version === version) ?? null
}

export function InlineArtifactViewer({ scope, artifact }: { scope: string; artifact: InboxArtifact }) {
  const { t, i18n } = useTranslation(['factory', 'inspector', 'common'])
  const detailQuery = useQuery({
    queryKey: [scope, 'artifact', artifact.id],
    queryFn: ({ signal }) => api.getArtifact(artifact.id, signal),
    retry: false,
  })
  const detail = detailQuery.isSuccess && detailQuery.isFetchedAfterMount ? detailQuery.data : undefined
  const preview = detail && previewVersion(artifact, detail)
  const version = detail?.kind === 'markdown' ? (preview?.version ?? null) : null
  const textQuery = useQuery({
    queryKey: [scope, 'artifactText', artifact.id, version],
    queryFn: ({ signal }) => api.getArtifactText(artifact.id, version!, signal),
    enabled: version !== null,
    gcTime: 0,
    retry: false,
  })
  const text = textQuery.isSuccess && textQuery.isFetchedAfterMount ? textQuery.data : undefined
  const read = version === null ? detailQuery : textQuery
  const retry = () => void read.refetch()
  let body
  if (read.error) {
    body = <Notice error={toArtifactNoticeError(read.error)} retry={retry} />
  } else if (preview === null || (version !== null && text === null)) {
    body = (
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-xs text-muted-foreground">
          {detail === null
            ? t('Artifact not found or inaccessible.', { ns: 'inspector' })
            : preview === null
              ? t('The version for review is unavailable.')
              : t('No preview available.')}
        </p>
        <Button disabled={read.isFetching} onClick={retry}>
          {t('Retry', { ns: 'common' })}
        </Button>
      </div>
    )
  } else if (!detail || !preview || (version !== null && text === undefined)) {
    body = (
      <p role="status" className="text-xs text-muted-foreground">
        {t('Loading artifact…')}
      </p>
    )
  } else {
    body = renderArtifact(
      detail,
      text,
      'review' in artifact ? t('Acceptance report') : detail.title,
      preview.version,
      formatShortInboxDate(preview.createdAt, i18n.language),
    )
  }
  return (
    <div data-slot="inbox-artifact-viewer" className="flex flex-col">
      {body}
    </div>
  )
}

function renderArtifact(
  detail: ArtifactDetail,
  text: string | null | undefined,
  artifactTitle: string,
  version: number,
  updatedAt: string,
) {
  const ext = fileExtension(artifactTitle)
  const isSheet = SHEET_EXT_RE.test(ext)
  const isCode = ext === 'html' || inferArtifactPreviewKind(artifactTitle, detail.kind) === 'code'
  const csvRows = isSheet && text ? parseCsvPreview(text, ext === 'tsv' ? '\t' : ',') : []

  return (
    <>
      <header className="mb-4 flex min-w-0 items-center gap-2.5">
        <span className="inbox-art-glyph flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted">
          <ArtifactFileIcon title={artifactTitle} kind={detail.kind} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-foreground" dir="auto" title={artifactTitle}>
            {artifactTitle}
          </span>
          <span className="truncate text-xs tabular-nums text-muted-foreground">
            {'v' + version + ' · ' + updatedAt}
          </span>
        </div>
      </header>
      {detail.kind === 'html' && (
        <ArtifactHtmlPreview
          title={artifactTitle}
          frameUrl={safeArtifactFrameUrl(detail.id, version)}
          downloadUrl={safeArtifactDownloadUrl(detail.id, version)}
        />
      )}
      {detail.kind === 'markdown' && isSheet && csvRows.length > 0 && (
        <ArtifactCsvTable title={artifactTitle} rows={csvRows} />
      )}
      {detail.kind === 'markdown' &&
        typeof text === 'string' &&
        !isSheet &&
        (ext === 'svg' ? (
          <Suspense
            fallback={
              <p role="status" className="text-xs text-muted-foreground">
                …
              </p>
            }
          >
            <LazyRichHtmlPreview kind="svg" source={text} title={artifactTitle} allowInteractive={false} />
          </Suspense>
        ) : isCode ? (
          <div
            tabIndex={0}
            role="region"
            aria-label={artifactTitle}
            className="capy-scroll-x overflow-x-auto rounded-lg border bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <pre className="min-w-full shrink-0 p-3 font-mono text-xs leading-5 text-foreground">
              <code>{text}</code>
            </pre>
          </div>
        ) : (
          <div className="message text-sm">
            <SafeMarkdown>{text}</SafeMarkdown>
          </div>
        ))}
    </>
  )
}
