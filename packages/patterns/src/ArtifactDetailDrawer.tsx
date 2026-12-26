import { useReducer } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { Check, Download, Pencil, RefreshCw } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'
import {
  artifactDrawerReducer,
  artifactKindLabel,
  formatArtifactTitle,
  initialArtifactDrawerState,
  resolveSelectedArtifactVersion,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  toArtifactNoticeError,
} from './artifactHelpers'
import {
  ArtifactHtmlPreview,
  ArtifactMarkdownEditor,
  ArtifactMarkdownReader,
  ArtifactShareSection,
  ArtifactVersionSection,
} from './ArtifactDetailSections'

export type ArtifactDetailDrawerProps = {
  scope: string
  artifactId: string
  close: () => void
}

function useArtifactDrawerActions(
  scope: string,
  artifactId: string,
  callbacks: {
    onSaved: (version: number) => void
    onShared: (share: CreatedArtifactShare) => void
    onRevoked: (revoked: number) => void
  },
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const detailKey = [scope, 'artifact', artifactId]

  const invalidateLists = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [scope, 'runArtifacts'] }),
      client.invalidateQueries({ queryKey: [scope, 'chat'] }),
    ])

  const save = useMutation({
    mutationFn: (v: { title: string; content: string; expectedVersion: number }) =>
      api.saveArtifactVersion(
        artifactId,
        { title: v.title.trim(), content: v.content, expectedVersion: v.expectedVersion },
        intents.keyFor(`save:${artifactId}:${v.expectedVersion}:${v.title.trim()}:${v.content}`),
      ),
    onSuccess: (saved, v) => {
      intents.clear(`save:${artifactId}:${v.expectedVersion}:${v.title.trim()}:${v.content}`)
      if (saved.artifact) client.setQueryData<ArtifactDetail | null>(detailKey, saved.artifact)
      void client.invalidateQueries({ queryKey: detailKey })
      void client.invalidateQueries({ queryKey: [scope, 'artifactText', artifactId] })
      void invalidateLists()
      callbacks.onSaved(saved.version)
    },
  })

  const share = useMutation({
    mutationFn: (v: { visibility: ArtifactShareVisibility; nonce: number }) =>
      api.shareArtifact(
        artifactId,
        v.visibility,
        intents.keyFor(`share:${artifactId}:${v.visibility}:${v.nonce}`),
      ),
    onSuccess: (created, v) => {
      intents.clear(`share:${artifactId}:${v.visibility}:${v.nonce}`)
      void client.invalidateQueries({ queryKey: detailKey })
      callbacks.onShared(created)
    },
  })

  const revoke = useMutation({
    mutationFn: (nonce: number) =>
      api.stopSharingArtifact(artifactId, intents.keyFor(`revoke:${artifactId}:${nonce}`)),
    onSuccess: (res, nonce) => {
      intents.clear(`revoke:${artifactId}:${nonce}`)
      void client.invalidateQueries({ queryKey: detailKey })
      callbacks.onRevoked(res.revoked)
    },
  })

  return { save, share, revoke }
}

function useArtifactDetailState(scope: string, artifactId: string) {
  const [ui, dispatch] = useReducer(artifactDrawerReducer, artifactId, initialArtifactDrawerState)
  if (ui.artifactId !== artifactId) dispatch({ type: 'switchArtifact', artifactId })

  const detailQuery = useQuery({
    queryKey: [scope, 'artifact', artifactId],
    queryFn: ({ signal }) => api.getArtifact(artifactId, signal),
    retry: false,
  })
  const detail = detailQuery.data ?? null
  const selectedVersion = detail ? resolveSelectedArtifactVersion(detail, ui.requestedVersion) : null
  const isLatest = detail !== null && selectedVersion === detail.latestVersion

  const textQuery = useQuery({
    queryKey: [scope, 'artifactText', artifactId, selectedVersion],
    queryFn: ({ signal }) => api.getArtifactText(artifactId, selectedVersion!, signal),
    enabled: Boolean(detail && detail.kind === 'markdown' && selectedVersion !== null),
    retry: false,
  })

  const actions = useArtifactDrawerActions(scope, artifactId, {
    onSaved: (version) => dispatch({ type: 'saved', version }),
    onShared: (share) => dispatch({ type: 'shared', share }),
    onRevoked: (revoked) => dispatch({ type: 'revoked', revoked }),
  })

  const reloadLatest = () => {
    actions.save.reset()
    dispatch({ type: 'reloadLatest' })
    void detailQuery.refetch()
    void textQuery.refetch()
  }

  return { ui, dispatch, detailQuery, textQuery, detail, selectedVersion, isLatest, actions, reloadLatest }
}

type ArtifactDetailState = ReturnType<typeof useArtifactDetailState>

function ArtifactMarkdownBody({
  s,
  detail,
  selectedVersion,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
}) {
  const { ui, dispatch, textQuery, actions } = s
  const text = textQuery.data
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)
  return (
    <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground">文档内容</h3>
        {!ui.editing && (
          <div className="flex flex-wrap items-center gap-2">
            {s.isLatest ? (
              <Button
                variant="outline"
                disabled={textQuery.isPending || Boolean(textQuery.error)}
                onClick={() => {
                  actions.save.reset()
                  dispatch({ type: 'startEdit', title: detail.title, content: text ?? '' })
                }}
              >
                <Pencil aria-hidden="true" />
                编辑
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  actions.save.reset()
                  dispatch({ type: 'selectVersion', version: null })
                }}
              >
                切换至最新版编辑
              </Button>
            )}
            {downloadUrl && (
              <a
                href={downloadUrl}
                download
                className="btn border border-border bg-background text-xs text-foreground hover:bg-muted"
              >
                <Download aria-hidden="true" />
                下载
              </a>
            )}
          </div>
        )}
      </div>
      {ui.editing ? (
        <ArtifactMarkdownEditor
          currentTitle={detail.title}
          currentContent={text ?? ''}
          draftTitle={ui.draftTitle}
          draftContent={ui.draftContent}
          latestVersion={detail.latestVersion}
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
              title: ui.draftTitle,
              content: ui.draftContent,
              expectedVersion: detail.latestVersion,
            })
          }
          onReloadLatest={s.reloadLatest}
        />
      ) : (
        <>
          <Notice error={toArtifactNoticeError(textQuery.error)} retry={() => void textQuery.refetch()} />
          {textQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在加载文档内容…
            </p>
          )}
          {!textQuery.error && !textQuery.isPending && text === null && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              暂无可显示的文档内容
            </p>
          )}
          {!textQuery.error && !textQuery.isPending && typeof text === 'string' && (
            <ArtifactMarkdownReader content={text} />
          )}
        </>
      )}
    </section>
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
  const { ui, dispatch, actions } = s
  return (
    <>
      <div data-slot="artifact-meta" className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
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
        <Icon
          label="刷新产物"
          action={s.reloadLatest}
          disabled={s.detailQuery.isFetching || s.textQuery.isFetching}
        >
          <RefreshCw aria-hidden="true" />
        </Icon>
      </div>
      {ui.statusMessage && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {ui.statusMessage}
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
        <ArtifactMarkdownBody s={s} detail={detail} selectedVersion={selectedVersion} />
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
          actions.share.mutate({ visibility: ui.visibility, nonce: ui.shareNonce })
        }}
        onOpenRevokeConfirm={() => {
          actions.revoke.reset()
          dispatch({ type: 'setConfirmRevoke', open: true })
        }}
        onCloseRevokeConfirm={() => {
          actions.revoke.reset()
          dispatch({ type: 'setConfirmRevoke', open: false })
        }}
        onConfirmRevoke={() => actions.revoke.mutate(ui.revokeNonce)}
      />
    </>
  )
}

export function ArtifactDetailDrawer({ scope, artifactId, close }: ArtifactDetailDrawerProps) {
  const s = useArtifactDetailState(scope, artifactId)
  return (
    <Modal side="right" title={s.detail ? formatArtifactTitle(s.detail.title) : '产物详情'} close={close}>
      <div data-slot="artifact-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice
          error={toArtifactNoticeError(s.detailQuery.error)}
          retry={() => void s.detailQuery.refetch()}
        />
        {s.detailQuery.isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            正在加载产物详情…
          </p>
        )}
        {s.detailQuery.isSuccess && s.detail === null && (
          <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
            未找到该产物，可能已被删除或无权访问
          </p>
        )}
        {s.detail && s.selectedVersion !== null && (
          <ArtifactDetailBody s={s} detail={s.detail} selectedVersion={s.selectedVersion} />
        )}
      </div>
    </Modal>
  )
}

export default ArtifactDetailDrawer
