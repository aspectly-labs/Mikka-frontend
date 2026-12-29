import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ArtifactDetail } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, Maximize2, Pencil, RefreshCw } from 'lucide-react'
import {
  ArtifactDetailDrawer,
  isArtifactEditable,
  useArtifactDetailState,
  type ArtifactDetailState,
} from './ArtifactDetailDrawer'
import {
  ArtifactMarkdownEditor,
  ArtifactShareSection,
  ArtifactVersionSection,
} from './ArtifactDetailSections'
import { ArtifactHtmlPreview } from './ArtifactHtmlPreview'
import {
  artifactKindLabel,
  formatArtifactStatus,
  formatArtifactTitle,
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
  text,
  format,
  updatedAt,
  downloadUrl,
  editAction,
  onOpenDrawer,
}: {
  detail: ArtifactDetail
  text: string
  format?: string
  updatedAt?: string
  downloadUrl: string | null
  editAction: ReactNode
  onOpenDrawer: () => void
}) {
  const title = formatArtifactTitle(detail.title)
  const previewKind = inferArtifactPreviewKind(title, detail.kind, format)
  if (previewKind === 'csv') {
    return (
      <CsvTableViewer
        title={title}
        content={text}
        delimiter={fileExtension(title) === 'tsv' ? '\t' : ','}
        updatedAt={updatedAt}
        downloadUrl={downloadUrl}
        actions={editAction}
        onOpenDrawer={onOpenDrawer}
      />
    )
  }
  if (previewKind === 'code') {
    return (
      <CodeViewer
        title={title}
        content={text}
        language={detectLanguageFromPath(title)}
        downloadUrl={downloadUrl}
        actions={editAction}
        onOpenDrawer={onOpenDrawer}
      />
    )
  }
  return (
    <DocumentViewer
      title={title}
      content={text}
      kindLabel={artifactKindLabel(detail.kind)}
      updatedAt={updatedAt}
      downloadUrl={downloadUrl}
      actions={editAction}
      onOpenDrawer={onOpenDrawer}
    />
  )
}

function WorkAreaArtifactTextSection({
  s,
  detail,
  selectedVersion,
  format,
  onOpenDrawer,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
  format?: string
  onOpenDrawer: () => void
}) {
  const { t } = useTranslation('inspector')
  const { ui, dispatch, textQuery, actions } = s
  const text = textQuery.data
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)
  const editBaseVersion = ui.editBaseVersion ?? detail.latestVersion
  const activeVersionMeta = detail.versions.find((v) => v.version === selectedVersion)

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
          text,
          format,
          updatedAt: activeVersionMeta?.createdAt,
          downloadUrl,
          editAction: <ArtifactEditTrigger s={s} detail={detail} text={text} />,
          onOpenDrawer,
        })}
    </section>
  )
}

function ArtifactMetaBar({
  detail,
  fetching,
  onOpenDrawer,
  onRefresh,
}: {
  detail: ArtifactDetail
  fetching: boolean
  onOpenDrawer: () => void
  onRefresh: () => void
}) {
  const { t } = useTranslation('inspector')
  return (
    <div data-slot="artifact-meta" className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground">
          {artifactKindLabel(detail.kind)}
        </span>
        <span className="rounded-md border bg-card px-1.5 py-0.5 tabular-nums text-muted-foreground">
          v{detail.latestVersion}
        </span>
        {detail.issueKey && (
          <span className="rounded-md border bg-card px-1.5 py-0.5 font-mono text-muted-foreground">
            {detail.issueKey}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Icon label={t('Open in drawer')} action={onOpenDrawer}>
          <Maximize2 aria-hidden="true" />
        </Icon>
        <Icon label={t('Refresh artifact')} action={onRefresh} disabled={fetching}>
          <RefreshCw aria-hidden="true" />
        </Icon>
      </div>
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
          <ArtifactMetaBar
            detail={detail}
            fetching={s.detailQuery.isFetching || s.textQuery.isFetching}
            onOpenDrawer={() => setDrawerOpen(true)}
            onRefresh={s.reloadLatest}
          />
          {statusMessage && (
            <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
              <Check aria-hidden="true" />
              {statusMessage}
            </p>
          )}
          <ArtifactVersionSection
            detail={detail}
            selectedVersion={selectedVersion}
            editing={ui.editing}
            onSelectVersion={(next) => {
              actions.save.reset()
              dispatch({ type: 'selectVersion', version: next === detail.latestVersion ? null : next })
            }}
          />
          {detail.kind === 'markdown' ? (
            <WorkAreaArtifactTextSection
              s={s}
              detail={detail}
              selectedVersion={selectedVersion}
              format={tab.format}
              onOpenDrawer={() => setDrawerOpen(true)}
            />
          ) : (
            <ArtifactHtmlPreview
              title={detail.title}
              frameUrl={safeArtifactFrameUrl(detail.id, selectedVersion)}
              downloadUrl={safeArtifactDownloadUrl(detail.id, selectedVersion)}
            />
          )}
          <ArtifactShareSection
            title={detail.title}
            shared={Boolean(detail.shared || ui.createdShare)}
            visibility={ui.visibility}
            createdShare={ui.createdShare}
            sharePending={actions.share.isPending}
            shareError={actions.share.error}
            revokePending={actions.revoke.isPending}
            revokeError={actions.revoke.error}
            confirmRevoke={ui.confirmRevoke}
            onVisibilityChange={(visibility) => {
              actions.share.reset()
              dispatch({ type: 'setVisibility', visibility })
            }}
            onCreateShare={() => {
              actions.share.reset()
              dispatch({ type: 'startShare' })
              actions.share.mutate({ artifactId: detail.id, visibility: ui.visibility, nonce: ui.shareNonce })
            }}
            onOpenRevokeConfirm={() => {
              actions.revoke.reset()
              dispatch({ type: 'setConfirmRevoke', open: true })
            }}
            onCloseRevokeConfirm={() => {
              actions.revoke.reset()
              dispatch({ type: 'setConfirmRevoke', open: false })
            }}
            onConfirmRevoke={() => actions.revoke.mutate({ artifactId: detail.id, nonce: ui.revokeNonce })}
          />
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
