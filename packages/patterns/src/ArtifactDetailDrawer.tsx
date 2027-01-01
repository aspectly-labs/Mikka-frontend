import { ArtifactQuoteAction } from './ArtifactQuoteAction'
import { ArtifactHtmlPreview, artifactAction } from './ArtifactHtmlPreview'
import {
  useArtifactEditor,
  useArtifactDetailState,
  type ArtifactDetailState,
  type RecordedArtifact,
} from './useArtifactEditor'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, connectedAssets, ApiError, type ArtifactDetail } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { Check, Pencil, RefreshCw } from 'lucide-react'
import { Icon, Notice, usePersonalPreferences } from './controls'
import {
  artifactDisplayKindLabel,
  formatArtifactStatus,
  formatArtifactTitle,
  isArtifactEditable,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  toArtifactNoticeError,
} from './artifactHelpers'
import {
  ArtifactMarkdownEditor,
  ArtifactMarkdownReader,
  ArtifactShareSection,
  ArtifactVersionSection,
} from './ArtifactDetailSections'

export type ArtifactDetailDrawerProps = {
  scope: string
  artifactId: string
  recorded?: RecordedArtifact
  close: () => void
}

export function ArtifactEditTrigger({ s, detail }: { s: ArtifactDetailState; detail: ArtifactDetail }) {
  const { t } = useTranslation('inspector')
  const { ui, dispatch, text, actions, isLatest } = s
  if (s.recorded || ui.editing || !isArtifactEditable(detail) || typeof text !== 'string') return null
  return (
    <Button
      variant="outline"
      onClick={() => {
        actions.save.reset()
        if (isLatest)
          dispatch({
            type: 'startEdit',
            title: detail.title,
            content: text,
            baseVersion: detail.latestVersion,
          })
        else dispatch({ type: 'selectVersion', version: null })
      }}
    >
      {isLatest && <Pencil aria-hidden="true" />}
      {isLatest ? t('Edit') : t('Switch to latest to edit')}
    </Button>
  )
}

type EditorProps = { s: ArtifactDetailState; editBaseVersion: number; autoFocus?: boolean }

export function ArtifactEditorBinding({ s, editBaseVersion, autoFocus }: EditorProps) {
  const { ui, dispatch, actions } = s
  return (
    <ArtifactMarkdownEditor
      autoFocus={autoFocus}
      baseTitle={ui.editBaseTitle}
      baseContent={ui.editBaseContent}
      draftTitle={ui.draftTitle}
      draftContent={ui.draftContent}
      baseVersion={editBaseVersion}
      saving={actions.save.isPending}
      error={actions.save.error}
      onTitleChange={(title) => {
        actions.save.reset()
        dispatch({ type: 'setDraftTitle', title })
      }}
      onContentChange={(content) => {
        actions.save.reset()
        dispatch({ type: 'setDraftContent', content })
      }}
      onCancel={() => {
        actions.save.reset()
        dispatch({ type: 'cancelEdit' })
      }}
      onSave={() =>
        actions.save.mutate({
          artifactId: ui.artifactId,
          title: ui.draftTitle,
          content: ui.draftContent,
          expectedVersion: editBaseVersion,
        })
      }
      onReloadLatest={s.reloadLatest}
    />
  )
}

function ArtifactMarkdownBody({
  s,
  detail,
  selectedVersion,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
}) {
  const { t } = useTranslation('inspector')
  const { ui, textQuery, text } = s
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)
  const editable = isArtifactEditable(detail)
  return (
    <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground">{t('Document content')}</h3>
        {!ui.editing && (
          <div className="flex flex-wrap items-center gap-2">
            <ArtifactEditTrigger s={s} detail={detail} />
            {downloadUrl && artifactAction(downloadUrl, 'download', connectedAssets())}
          </div>
        )}
      </div>
      {ui.editBaseVersion !== null && editable && typeof text === 'string' ? (
        <ArtifactEditorBinding s={s} editBaseVersion={ui.editBaseVersion} />
      ) : (
        <>
          <Notice error={toArtifactNoticeError(textQuery.error)} retry={() => void textQuery.refetch()} />
          {!textQuery.error && text === undefined && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Loading document…')}
            </p>
          )}
          {text === null && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              {t('No document content available')}
            </p>
          )}
          {typeof text === 'string' && <ArtifactMarkdownReader content={text} />}
        </>
      )}
    </section>
  )
}

export function ArtifactShareBinding({ s, detail }: { s: ArtifactDetailState; detail: ArtifactDetail }) {
  if (s.recorded) return null
  const { ui, dispatch, actions } = s
  return (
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
  )
}

export function ArtifactStatusBanner({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
      <Check aria-hidden="true" />
      {message}
    </p>
  )
}

export function ArtifactLoadBoundary({ s }: { s: ArtifactDetailState }) {
  const { t } = useTranslation('inspector')
  const retry = () => void s.detailQuery.refetch()
  return (
    <>
      <Notice error={toArtifactNoticeError(s.detailQuery.error)} retry={retry} />
      {(s.detailQuery.isPending || (!s.detailQuery.isFetchedAfterMount && s.detailQuery.isFetching)) && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading artifact…')}
        </p>
      )}
      {s.detailQuery.isSuccess && s.detailQuery.data === null && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('Artifact not found or inaccessible.')}
        </p>
      )}
      {s.versionMissing && <RecordedVersionUnavailable retry={retry} />}
    </>
  )
}

function ArtifactDetailBody({
  s,
  detail,
  selectedVersion,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
}) {
  const { t } = useTranslation('inspector')
  const { ui, dispatch, actions } = s
  const statusMessage = formatArtifactStatus(ui.status)
  return (
    <>
      <div data-slot="artifact-meta" className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span
            data-slot="artifact-kind-badge"
            className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground"
          >
            {artifactDisplayKindLabel(detail.title, detail.kind, undefined, t)}
          </span>
          <span className="rounded-md border bg-card px-1.5 py-0.5 tabular-nums text-muted-foreground">
            v{selectedVersion}
          </span>
          {detail.issueKey && (
            <span className="rounded-md border bg-card px-1.5 py-0.5 font-mono text-muted-foreground">
              {detail.issueKey}
            </span>
          )}
        </div>
        <Icon
          label={t('Refresh artifact')}
          action={s.reloadLatest}
          disabled={ui.editing || s.detailQuery.isFetching || s.textQuery.isFetching}
        >
          <RefreshCw aria-hidden="true" />
        </Icon>
      </div>
      <ArtifactStatusBanner message={statusMessage} />
      {s.recorded ? (
        <p className="text-xs text-muted-foreground">{t('Recorded version')}</p>
      ) : (
        <ArtifactVersionSection
          detail={detail}
          selectedVersion={selectedVersion}
          editing={ui.editing}
          onSelectVersion={(next) => {
            actions.save.reset()
            dispatch({ type: 'selectVersion', version: next === detail.latestVersion ? null : next })
          }}
        />
      )}
      {detail.kind === 'markdown' ? (
        <ArtifactMarkdownBody s={s} detail={detail} selectedVersion={selectedVersion} />
      ) : (
        <ArtifactHtmlPreview
          title={detail.title}
          frameUrl={safeArtifactFrameUrl(detail.id, selectedVersion)}
          downloadUrl={safeArtifactDownloadUrl(detail.id, selectedVersion)}
        />
      )}
      <ArtifactShareBinding s={s} detail={detail} />
    </>
  )
}

export function ArtifactDetailDrawer({ scope, artifactId, close, recorded }: ArtifactDetailDrawerProps) {
  const editor = useArtifactEditor(scope, artifactId)
  const s = useArtifactDetailState(scope, editor, recorded)
  return <ArtifactDetailModal s={s} close={close} />
}

export function RecordedVersionUnavailable({ retry }: { retry: () => void }) {
  const { t } = useTranslation('inspector')
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {t('The recorded document version is unavailable.')}
      <Button variant="outline" onClick={retry}>
        {t('Refresh artifact')}
      </Button>
    </div>
  )
}

export function ArtifactDetailModal({ s, close }: { s: ArtifactDetailState; close: () => void }) {
  const { t } = useTranslation('inspector')
  return (
    <Modal
      side="right"
      closeLabel={t('Close', { ns: 'shell' })}
      title={s.detail ? formatArtifactTitle(s.detail.title) : t('Artifact details')}
      close={close}
    >
      <div data-slot="artifact-detail" className="flex flex-col gap-4 wrap-anywhere">
        <ArtifactLoadBoundary s={s} />
        <ArtifactQuoteAction key={s.selectedVersion} s={s} close={close} />
        {s.detail && s.selectedVersion !== null && (
          <ArtifactDetailBody s={s} detail={s.detail} selectedVersion={s.selectedVersion} />
        )}
      </div>
    </Modal>
  )
}

export function SharedArtifact({ token }: { token: string }) {
  const { t } = useTranslation('inspector')
  usePersonalPreferences()
  const { data, error, refetch } = useQuery({
    queryKey: ['sharedArtifact', token],
    queryFn: ({ signal }) => api.sharedArtifact(token, signal),
    gcTime: 0,
    retry: false,
  })
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 p-6">
      {error instanceof ApiError && error.status === 404 ? (
        <p role="alert">{t('Link unavailable or expired.')}</p>
      ) : error ? (
        <Notice error={error} retry={refetch} />
      ) : data ? (
        <>
          <h1 className="text-xl font-semibold">{data.title}</h1>
          {data.markdown !== null ? (
            <article>
              <ArtifactMarkdownReader content={data.markdown} allowInteractive={false} />
            </article>
          ) : (
            <ArtifactHtmlPreview shared title={data.title} frameUrl={data.frameUrl} downloadUrl={null} />
          )}
        </>
      ) : (
        <p role="status">{t('Loading…', { ns: 'common' })}</p>
      )}
    </main>
  )
}

export default ArtifactDetailDrawer
