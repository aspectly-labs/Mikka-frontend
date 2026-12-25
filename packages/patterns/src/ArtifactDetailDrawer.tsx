import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { Button, Modal, Picker } from '@mikka/ui'
import { Check, ChevronDown, Download, Pencil, RefreshCw } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'
import {
  artifactKindLabel,
  formatArtifactTimestamp,
  formatArtifactVersionAuthor,
  formatArtifactVersionOption,
  resolveSelectedArtifactVersion,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  sortArtifactVersions,
  toArtifactNoticeError,
} from './artifactHelpers'
import {
  ArtifactHtmlPreview,
  ArtifactMarkdownEditor,
  ArtifactMarkdownReader,
  ArtifactShareSection,
} from './ArtifactDetailSections'

export {
  ARTIFACT_SHARE_VISIBILITY_OPTIONS,
  artifactKindLabel,
  artifactShareSourceLabel,
  artifactShareVisibilityLabel,
  canSaveArtifactDraft,
  formatArtifactError,
  formatArtifactHarness,
  formatArtifactShareUrl,
  formatArtifactTimestamp,
  formatArtifactVersionAuthor,
  formatArtifactVersionOption,
  isArtifactVersionConflictError,
  resolveSelectedArtifactVersion,
  safeArtifactDownloadUrl,
  safeArtifactFrameUrl,
  sortArtifactVersions,
  toArtifactNoticeError,
} from './artifactHelpers'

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

function ArtifactVersionSection({
  detail,
  selectedVersion,
  editing,
  onSelectVersion,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  editing: boolean
  onSelectVersion: (version: number) => void
}) {
  const sorted = useMemo(() => sortArtifactVersions(detail.versions), [detail.versions])
  const active = sorted.find((v) => v.version === selectedVersion) ?? null
  const isLatest = selectedVersion === detail.latestVersion
  return (
    <section
      data-slot="artifact-versions"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-muted-foreground">版本历史</span>
        {sorted.length > 1 ? (
          <Picker
            label="切换产物版本"
            value={String(selectedVersion)}
            disabled={editing}
            items={sorted.map((v) => ({
              id: String(v.version),
              label: formatArtifactVersionOption(v, detail.latestVersion),
            }))}
            change={(next) => {
              const parsed = Number(next)
              if (Number.isSafeInteger(parsed) && parsed > 0) onSelectVersion(parsed)
            }}
          >
            <span className="truncate tabular-nums">
              v{selectedVersion}
              {isLatest ? '（最新）' : ''}
            </span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        ) : (
          <span className="tabular-nums text-muted-foreground">共 {sorted.length || 1} 个版本</span>
        )}
      </div>
      {active && (
        <div data-slot="artifact-version-meta" className="flex flex-wrap items-center justify-between gap-2">
          <span className="truncate font-medium text-foreground">{formatArtifactVersionAuthor(active)}</span>
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {formatArtifactTimestamp(active.createdAt)}
          </span>
        </div>
      )}
    </section>
  )
}

function ArtifactMarkdownBody({
  detail,
  selectedVersion,
  isLatest,
  text,
  textPending,
  textError,
  refetchText,
  editing,
  draftTitle,
  draftContent,
  saving,
  saveError,
  onStartEdit,
  onSwitchLatest,
  onDraftTitle,
  onDraftContent,
  onCancelEdit,
  onSave,
  onReloadLatest,
}: {
  detail: ArtifactDetail
  selectedVersion: number
  isLatest: boolean
  text: string | null | undefined
  textPending: boolean
  textError: unknown
  refetchText: () => void
  editing: boolean
  draftTitle: string
  draftContent: string
  saving: boolean
  saveError: unknown
  onStartEdit: () => void
  onSwitchLatest: () => void
  onDraftTitle: (next: string) => void
  onDraftContent: (next: string) => void
  onCancelEdit: () => void
  onSave: () => void
  onReloadLatest: () => void
}) {
  const downloadUrl = safeArtifactDownloadUrl(detail.id, selectedVersion)
  return (
    <section data-slot="artifact-markdown-section" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">文档内容</span>
        {!editing && (
          <div className="flex flex-wrap items-center gap-2">
            {isLatest ? (
              <Button variant="outline" disabled={textPending || Boolean(textError)} onClick={onStartEdit}>
                <Pencil aria-hidden="true" />
                编辑
              </Button>
            ) : (
              <Button variant="outline" onClick={onSwitchLatest}>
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
      {editing ? (
        <ArtifactMarkdownEditor
          currentTitle={detail.title}
          currentContent={text ?? ''}
          draftTitle={draftTitle}
          draftContent={draftContent}
          latestVersion={detail.latestVersion}
          saving={saving}
          error={saveError}
          onTitleChange={onDraftTitle}
          onContentChange={onDraftContent}
          onCancel={onCancelEdit}
          onSave={onSave}
          onReloadLatest={onReloadLatest}
        />
      ) : (
        <>
          <Notice error={toArtifactNoticeError(textError)} retry={refetchText} />
          {textPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在加载文档内容…
            </p>
          )}
          {!textError && !textPending && text === null && (
            <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
              暂无可显示的文档内容
            </p>
          )}
          {!textError && !textPending && typeof text === 'string' && <ArtifactMarkdownReader content={text} />}
        </>
      )}
    </section>
  )
}

function useArtifactDetailState(scope: string, artifactId: string) {
  const [prevArtifactId, setPrevArtifactId] = useState(artifactId)
  const [requestedVersion, setRequestedVersion] = useState<number | null>(null)
  const [editing, setEditing] = useState(false)
  const [draftTitle, setDraftTitle] = useState('')
  const [draftContent, setDraftContent] = useState('')
  const [visibility, setVisibility] = useState<ArtifactShareVisibility>('link')
  const [createdShare, setCreatedShare] = useState<CreatedArtifactShare | null>(null)
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [shareNonce, setShareNonce] = useState(0)
  const [revokeNonce, setRevokeNonce] = useState(0)

  if (artifactId !== prevArtifactId) {
    setPrevArtifactId(artifactId)
    setRequestedVersion(null)
    setEditing(false)
    setCreatedShare(null)
    setConfirmRevoke(false)
    setStatusMessage('')
  }

  const detailQuery = useQuery({
    queryKey: [scope, 'artifact', artifactId],
    queryFn: ({ signal }) => api.getArtifact(artifactId, signal),
    retry: false,
  })
  const detail = detailQuery.data ?? null
  const selectedVersion = detail ? resolveSelectedArtifactVersion(detail, requestedVersion) : null
  const isLatest = detail !== null && selectedVersion === detail.latestVersion

  const textQuery = useQuery({
    queryKey: [scope, 'artifactText', artifactId, selectedVersion],
    queryFn: ({ signal }) => api.getArtifactText(artifactId, selectedVersion!, signal),
    enabled: Boolean(detail && detail.kind === 'markdown' && selectedVersion !== null),
    retry: false,
  })

  const actions = useArtifactDrawerActions(scope, artifactId, {
    onSaved: (version) => {
      setEditing(false)
      setRequestedVersion(null)
      setStatusMessage('已保存为 v' + version)
    },
    onShared: (created) => {
      setShareNonce((n) => n + 1)
      setCreatedShare(created)
      setStatusMessage('已创建新分享链接')
    },
    onRevoked: (revoked) => {
      setRevokeNonce((n) => n + 1)
      setCreatedShare(null)
      setConfirmRevoke(false)
      setStatusMessage(revoked > 0 ? '已撤销 ' + revoked + ' 条分享链接' : '已撤销所有分享链接')
    },
  })

  const reloadLatest = () => {
    actions.save.reset()
    setEditing(false)
    setRequestedVersion(null)
    setStatusMessage('')
    void detailQuery.refetch()
    void textQuery.refetch()
  }

  return {
    detailQuery,
    textQuery,
    detail,
    selectedVersion,
    isLatest,
    editing,
    setEditing,
    draftTitle,
    setDraftTitle,
    draftContent,
    setDraftContent,
    visibility,
    setVisibility,
    createdShare,
    confirmRevoke,
    setConfirmRevoke,
    statusMessage,
    setStatusMessage,
    setRequestedVersion,
    shareNonce,
    revokeNonce,
    actions,
    reloadLatest,
  }
}

type ArtifactDetailState = ReturnType<typeof useArtifactDetailState>

function ArtifactDetailBody({
  s,
  detail,
  selectedVersion,
}: {
  s: ArtifactDetailState
  detail: ArtifactDetail
  selectedVersion: number
}) {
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
      {s.statusMessage && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {s.statusMessage}
        </p>
      )}
      <ArtifactVersionSection
        detail={detail}
        selectedVersion={selectedVersion}
        editing={s.editing}
        onSelectVersion={(next) => {
          s.actions.save.reset()
          s.setEditing(false)
          s.setRequestedVersion(next === detail.latestVersion ? null : next)
        }}
      />
      {detail.kind === 'markdown' ? (
        <ArtifactMarkdownBody
          detail={detail}
          selectedVersion={selectedVersion}
          isLatest={s.isLatest}
          text={s.textQuery.data}
          textPending={s.textQuery.isPending}
          textError={s.textQuery.error}
          refetchText={() => void s.textQuery.refetch()}
          editing={s.editing}
          draftTitle={s.draftTitle}
          draftContent={s.draftContent}
          saving={s.actions.save.isPending}
          saveError={s.actions.save.error}
          onStartEdit={() => {
            s.actions.save.reset()
            s.setStatusMessage('')
            s.setDraftTitle(detail.title)
            s.setDraftContent(s.textQuery.data ?? '')
            s.setEditing(true)
          }}
          onSwitchLatest={() => {
            s.actions.save.reset()
            s.setRequestedVersion(null)
          }}
          onDraftTitle={(next) => {
            s.actions.save.reset()
            s.setDraftTitle(next)
          }}
          onDraftContent={(next) => {
            s.actions.save.reset()
            s.setDraftContent(next)
          }}
          onCancelEdit={() => {
            s.actions.save.reset()
            s.setEditing(false)
          }}
          onSave={() =>
            s.actions.save.mutate({
              title: s.draftTitle,
              content: s.draftContent,
              expectedVersion: detail.latestVersion,
            })
          }
          onReloadLatest={s.reloadLatest}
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
        shared={Boolean(detail.shared || s.createdShare)}
        visibility={s.visibility}
        createdShare={s.createdShare}
        sharePending={s.actions.share.isPending}
        shareError={s.actions.share.error}
        revokePending={s.actions.revoke.isPending}
        revokeError={s.actions.revoke.error}
        confirmRevoke={s.confirmRevoke}
        onVisibilityChange={(next) => {
          s.actions.share.reset()
          s.setVisibility(next)
        }}
        onCreateShare={() => {
          s.actions.share.reset()
          s.setStatusMessage('')
          s.actions.share.mutate({ visibility: s.visibility, nonce: s.shareNonce })
        }}
        onOpenRevokeConfirm={() => {
          s.actions.revoke.reset()
          s.setConfirmRevoke(true)
        }}
        onCloseRevokeConfirm={() => {
          s.actions.revoke.reset()
          s.setConfirmRevoke(false)
        }}
        onConfirmRevoke={() => s.actions.revoke.mutate(s.revokeNonce)}
      />
    </>
  )
}

export function ArtifactDetailDrawer({ scope, artifactId, close }: ArtifactDetailDrawerProps) {
  const s = useArtifactDetailState(scope, artifactId)
  return (
    <Modal side="right" title={s.detail?.title || '产物详情'} close={close}>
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
