import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type ArtifactListItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { FileCode2, FileText, Image as ImageIcon, ListChecks, PanelRightClose, Table2, X } from 'lucide-react'
import { safeArtifactDownloadUrl, safeArtifactFrameUrl } from './artifactHelpers'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import { Notice } from './controls'
import { formatShortInboxDate, parseCsvPreview } from './FactoryProjection'
import { SafeMarkdown } from './MessageRenderer'

const CODE_EXTENSIONS = new Set([
  'json',
  'yaml',
  'yml',
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'sh',
  'toml',
  'sql',
  'css',
  'html',
])
const SHEET_EXTENSIONS = new Set(['csv', 'tsv', 'xls', 'xlsx'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif'])

function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function ArtifactFileIcon({ title, kind }: { title: string; kind: ArtifactListItem['kind'] }) {
  const ext = fileExtension(title)
  if (SHEET_EXTENSIONS.has(ext)) {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-success">
        <Table2 />
      </span>
    )
  }
  if (IMAGE_EXTENSIONS.has(ext)) {
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-working">
        <ImageIcon />
      </span>
    )
  }
  if (kind === 'html' || CODE_EXTENSIONS.has(ext)) {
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
  openTabs: ArtifactListItem[]
  activeTabId: string
  onSelectTab: (id: string) => void
  onCloseTab: (id: string) => void
  onClosePanel?: () => void
}) {
  const { t } = useTranslation(['factory', 'shell'])
  return (
    <header className="inbox-panel-head">
      <div role="group" aria-label={t('Thread details')} className="inbox-ptabs">
        <span className="inbox-ptab-wrap" data-active={activeTabId === 'thread' ? 'true' : undefined}>
          <Button
            variant="row"
            aria-pressed={activeTabId === 'thread'}
            title={threadTitle}
            onClick={() => onSelectTab('thread')}
          >
            <ListChecks aria-hidden="true" />
            <span className="inbox-ptab-name" dir="auto">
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
                <span className="inbox-ptab-name" dir="auto">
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
    <div
      tabIndex={0}
      role="region"
      aria-label={title}
      data-slot="inbox-csv-preview"
      className="capy-scroll-x overflow-x-auto rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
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
    </div>
  )
}

export function InlineArtifactViewer({ scope, artifact }: { scope: string; artifact: ArtifactListItem }) {
  const { t, i18n } = useTranslation('factory')
  const detailQuery = useQuery({
    queryKey: [scope, 'artifact', artifact.id],
    queryFn: ({ signal }) => api.getArtifact(artifact.id, signal),
    retry: false,
  })
  const detail = detailQuery.data ?? null
  const version = detail?.latestVersion ?? artifact.latestVersion
  const textQuery = useQuery({
    queryKey: [scope, 'artifactText', artifact.id, version],
    queryFn: ({ signal }) => api.getArtifactText(artifact.id, version, signal),
    enabled: Boolean(detail && detail.kind === 'markdown'),
    retry: false,
  })

  const artifactTitle = detail?.title ?? artifact.title
  const ext = fileExtension(artifactTitle)
  const isSheet = SHEET_EXTENSIONS.has(ext)
  const isCode = CODE_EXTENSIONS.has(ext)
  const text = textQuery.data ?? null
  const csvRows = isSheet && text ? parseCsvPreview(text, ext === 'tsv' ? '\t' : ',') : []

  return (
    <div data-slot="inbox-artifact-viewer" className="flex flex-col">
      <header className="inbox-art-head">
        <span className="inbox-art-glyph">
          <ArtifactFileIcon title={artifact.title} kind={artifact.kind} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-foreground" dir="auto" title={artifact.title}>
            {artifact.title}
          </span>
          <span className="truncate text-xs tabular-nums text-muted-foreground">
            {'v' + version + ' · ' + formatShortInboxDate(artifact.updatedAt, i18n.language)}
          </span>
        </div>
      </header>
      <Notice error={detailQuery.error} retry={() => void detailQuery.refetch()} />
      <Notice error={textQuery.error} retry={() => void textQuery.refetch()} />
      {(detailQuery.isPending || textQuery.isLoading) && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading artifact…')}
        </p>
      )}
      {detail?.kind === 'html' && (
        <ArtifactHtmlPreview
          title={detail.title}
          frameUrl={safeArtifactFrameUrl(detail.id, version)}
          downloadUrl={safeArtifactDownloadUrl(detail.id, version)}
        />
      )}
      {detail?.kind === 'markdown' && !textQuery.isPending && !textQuery.error && text === null && (
        <p className="text-xs text-muted-foreground">{t('No preview available.')}</p>
      )}
      {detail?.kind === 'markdown' && typeof text === 'string' && isSheet && csvRows.length > 0 && (
        <ArtifactCsvTable title={artifactTitle} rows={csvRows} />
      )}
      {detail?.kind === 'markdown' && typeof text === 'string' && !isSheet && isCode && (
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
      )}
      {detail?.kind === 'markdown' && typeof text === 'string' && !isSheet && !isCode && (
        <div className="message text-sm">
          <SafeMarkdown>{text}</SafeMarkdown>
        </div>
      )}
    </div>
  )
}
