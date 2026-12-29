import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ArtifactDetail } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, Maximize2, Pencil, RefreshCw } from 'lucide-react'
import {
  ArtifactDetailDrawer,
  ArtifactShareBinding,
  isArtifactEditable,
  useArtifactDetailState,
  type ArtifactDetailState,
} from './ArtifactDetailDrawer'
import { ArtifactMarkdownEditor, renderArtifactVersionPicker } from './ArtifactDetailSections'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import {
  artifactDisplayKindLabel,
  formatArtifactStatus,
  formatArtifactTitle,
  formatArtifactVersionSubtitle,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  toArtifactNoticeError,
} from './artifactHelpers'
import { Icon, Notice } from './controls'
import type { ParsedDiffFile } from './DiffViewer'
import { WorkAreaFilePreview } from './WorkAreaFilePreview'
import { CodeViewer, CsvTableViewer, DocumentViewer, ImageViewer } from './WorkAreaViewers'
import {
  detectLanguageFromPath,
  fileExtension,
  inferArtifactPreviewKind,
  type WorkAreaTab,
} from './workAreaModel'

function ArtifactEditTrigger({
  s,
  detail,
  text,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  text: string | null | undefined
}) {
  const { t } = useTranslation('inspector')
  const { ui, dispatch, textQuery, actions } = s
  if (ui.editing || !isArtifactEditable(detail)) return null
  if (!s.isLatest) {
    return (
      <Button
        variant="outline"
        onClick={() => {
          actions.save.reset()
          dispatch({ type: 'selectVersion', version: null })
        }}
      >
        {t('Switch to latest to edit')}
      </Button>
    )
  }
  return (
    <Button
      variant="outline"
      disabled={textQuery.isPending || Boolean(textQuery.error)}
      onClick={() => {
        actions.save.reset()
        dispatch({
          type: 'startEdit',
          title: detail.title,
          content: text ?? '',
          baseVersion: detail.latestVersion,
        })
      }}
    >
      <Pencil aria-hidden="true" />
      {t('Edit')}
    </Button>
  )
}

function renderArtifactTextViewer({
  detail,
  selectedVersion,
  text,
  format,
  downloadUrl,
  kindLabel,
  issueChip,
  headerActions,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  text: string
  format?: string
  downloadUrl: string | null
  kindLabel: string
  issueChip: ReactNode
  headerActions: ReactNode
}) {
  const title = formatArtifactTitle(detail.title)
  const previewKind = inferArtifactPreviewKind(title, detail.kind, format)
  const subtitle = formatArtifactVersionSubtitle(detail, selectedVersion, {
    includeVersion: detail.versions.length <= 1,
  })
  if (previewKind === 'csv') {
    return (
      <CsvTableViewer
        key={selectedVersion}
        title={title}
        content={text}
        subtitle={subtitle}
        meta={issueChip}
        delimiter={fileExtension(title) === 'tsv' ? '\t' : ','}
        downloadUrl={downloadUrl}
        actions={headerActions}
      />
    )
  }
  if (previewKind === 'code') {
    return (
      <CodeViewer
        title={title}
        content={text}
        subtitle={subtitle}
        meta={issueChip}
        language={detectLanguageFromPath(title)}
        downloadUrl={downloadUrl}
        actions={headerActions}
      />
    )
  }
  return (
    <DocumentViewer
      title={title}
      content={text}
      subtitle={subtitle}
      meta={
        <>
          <span
            data-slot="artifact-kind-badge"
            className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
          >
            {kindLabel}
          </span>
          {issueChip}
        </>
      }
      downloadUrl={downloadUrl}
      actions={headerActions}
    />
  )
}

function WorkAreaArtifactTextSection({
  s,
  detail,
  selectedVersion,
  format,
  kindLabel,
  issueChip,
  versionPicker,
  utilityIcons,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
  format?: string
  kindLabel: string
  issueChip: ReactNode
  versionPicker: ReactNode
  utilityIcons: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const { ui, dispatch, textQuery, actions } = s
  const text = textQuery.data
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)
  const editBaseVersion = ui.editBaseVersion ?? detail.latestVersion

  if (ui.editing) {
    return (
      <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
        <ArtifactMarkdownEditor
          baseTitle={ui.editBaseTitle}
          baseContent={ui.editBaseContent}
          draftTitle={ui.draftTitle}
          draftContent={ui.draftContent}
          baseVersion={editBaseVersion}
          saving={actions.save.isPending}
          error={actions.save.error}
          onTitleChange={(next) => {
            actions.save.reset()
            dispatch({ type: 'setDraftTitle', title: next })
          }}
          onContentChange={(next) => {
            actions.save.reset()
            dispatch({ type: 'setDraftContent', content: next })
          }}
          onCancel={() => {
            actions.save.reset()
            dispatch({ type: 'cancelEdit' })
          }}
          onSave={() =>
            actions.save.mutate({
              artifactId: detail.id,
              title: ui.draftTitle,
              content: ui.draftContent,
              expectedVersion: editBaseVersion,
            })
          }
          onReloadLatest={s.reloadLatest}
        />
      </section>
    )
  }

  return (
    <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
      <Notice error={toArtifactNoticeError(textQuery.error)} retry={() => void textQuery.refetch()} />
      {textQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading document…')}
        </p>
      )}
      {!textQuery.error && !textQuery.isPending && text === null && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('No document content available')}
        </p>
      )}
      {!textQuery.error &&
        !textQuery.isPending &&
        typeof text === 'string' &&
        renderArtifactTextViewer({
          detail,
          selectedVersion,
          text,
          format,
          downloadUrl,
          kindLabel,
          issueChip,
          headerActions: (
            <>
              <ArtifactEditTrigger s={s} detail={detail} text={text} />
              {versionPicker}
              {utilityIcons}
            </>
          ),
        })}
    </section>
  )
}

function ArtifactMetaBar({
  kindLabel,
  versionNode,
  issueChip,
  utilityIcons,
}: {
  kindLabel: string
  versionNode: ReactNode
  issueChip: ReactNode
  utilityIcons: ReactNode
}) {
  return (
    <div
      data-slot="artifact-meta"
      className="work-area-meta-bar flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          data-slot="artifact-kind-badge"
          className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
        >
          {kindLabel}
        </span>
        {versionNode}
        {issueChip}
      </div>
      <div className="flex shrink-0 items-center gap-1">{utilityIcons}</div>
    </div>
  )
}

function WorkAreaArtifactBody({
  scope,
  tab,
}: {
  scope: string
  tab: Extract<WorkAreaTab, { kind: 'artifact' }>
}) {
  const { t } = useTranslation('inspector')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const s = useArtifactDetailState(scope, tab.artifactId)
  const { ui, dispatch, detail, selectedVersion, actions } = s
  const statusMessage = formatArtifactStatus(ui.status)
  const fetching = s.detailQuery.isFetching || s.textQuery.isFetching
  const hasRichViewer =
    detail?.kind === 'markdown' &&
    selectedVersion !== null &&
    !ui.editing &&
    !s.textQuery.error &&
    !s.textQuery.isPending &&
    typeof s.textQuery.data === 'string'
  const kindLabel = detail ? artifactDisplayKindLabel(detail.title, detail.kind, tab.format, t) : ''
  const issueChip = detail?.issueKey ? (
    <span className="rounded-md border bg-card px-1.5 py-0.5 font-mono text-muted-foreground">
      {detail.issueKey}
    </span>
  ) : null
  const versionPicker =
    detail && selectedVersion !== null
      ? renderArtifactVersionPicker({
          detail,
          selectedVersion,
          editing: ui.editing,
          onSelectVersion: (next) => {
            actions.save.reset()
            dispatch({ type: 'selectVersion', version: next === detail.latestVersion ? null : next })
          },
          t,
        })
      : null
  const utilityIcons = (
    <>
      <Icon label={t('Open in drawer')} action={() => setDrawerOpen(true)}>
        <Maximize2 aria-hidden="true" />
      </Icon>
      <Icon label={t('Refresh artifact')} action={s.reloadLatest} disabled={fetching}>
        <RefreshCw aria-hidden="true" />
      </Icon>
    </>
  )

  return (
    <div data-slot="artifact-detail" className="flex flex-col gap-3 wrap-anywhere">
      <Notice error={toArtifactNoticeError(s.detailQuery.error)} retry={() => void s.detailQuery.refetch()} />
      {s.detailQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading artifact…')}
        </p>
      )}
      {s.detailQuery.isSuccess && detail === null && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('Artifact not found or inaccessible.')}
        </p>
      )}
      {detail && selectedVersion !== null && (
        <>
          {!hasRichViewer && (
            <ArtifactMetaBar
              kindLabel={kindLabel}
              versionNode={
                detail.versions.length > 1 ? (
                  versionPicker
                ) : (
                  <span className="rounded-md border bg-card px-1.5 py-0.5 tabular-nums text-muted-foreground">
                    v{selectedVersion}
                  </span>
                )
              }
              issueChip={issueChip}
              utilityIcons={utilityIcons}
            />
          )}
          {statusMessage && (
            <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
              <Check aria-hidden="true" />
              {statusMessage}
            </p>
          )}
          {detail.kind === 'markdown' ? (
            <WorkAreaArtifactTextSection
              s={s}
              detail={detail}
              selectedVersion={selectedVersion}
              format={tab.format}
              kindLabel={kindLabel}
              issueChip={issueChip}
              versionPicker={versionPicker}
              utilityIcons={utilityIcons}
            />
          ) : (
            <ArtifactHtmlPreview
              title={detail.title}
              frameUrl={safeArtifactFrameUrl(detail.id, selectedVersion)}
              downloadUrl={safeArtifactDownloadUrl(detail.id, selectedVersion)}
            />
          )}
          <ArtifactShareBinding s={s} detail={detail} />
        </>
      )}
      {drawerOpen && (
        <ArtifactDetailDrawer scope={scope} artifactId={tab.artifactId} close={() => setDrawerOpen(false)} />
      )}
    </div>
  )
}

export function WorkAreaArtifactPane({
  scope,
  tab,
  diffFiles,
  changesLoading,
  changesError,
  refetchChanges,
  onOpenDiffTab,
}: {
  scope: string
  tab: WorkAreaTab
  diffFiles?: readonly ParsedDiffFile[]
  changesLoading?: boolean
  changesError?: unknown
  refetchChanges?: () => void
  onOpenDiffTab?: () => void
}) {
  if (tab.kind === 'artifact') {
    return <WorkAreaArtifactBody key={tab.artifactId} scope={scope} tab={tab} />
  }
  if (tab.kind === 'image') {
    return (
      <ImageViewer
        key={tab.id}
        title={tab.title}
        src={tab.src}
        alt={tab.alt}
        contentType={tab.contentType}
        size={tab.size}
        createdAt={tab.createdAt}
      />
    )
  }
  const matchedDiff = diffFiles?.find((file) => file.path === tab.path)
  return (
    <WorkAreaFilePreview
      key={tab.path}
      tab={tab}
      diffFile={matchedDiff}
      changesLoading={changesLoading}
      changesError={changesError}
      refetchChanges={refetchChanges}
      onOpenDiffTab={onOpenDiffTab}
    />
  )
}

export default WorkAreaArtifactPane
