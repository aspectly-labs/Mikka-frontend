import { useEffect, useReducer, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type ArtifactDetail,
  type ArtifactShareVisibility,
  type CreatedArtifactShare,
} from '@mikka/client'
import { useIntentKey } from './controls'
import {
  artifactDrawerReducer,
  initialArtifactDrawerState,
  resolveSelectedArtifactVersion,
} from './artifactHelpers'

export type RecordedArtifact = { version: number; title: string }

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
  const activeIdRef = useRef(artifactId)
  useEffect(() => {
    activeIdRef.current = artifactId
  }, [artifactId])

  const invalidateLists = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [scope, 'runArtifacts'] }),
      client.invalidateQueries({ queryKey: [scope, 'chat'] }),
    ])

  const save = useMutation({
    mutationFn: (v: { artifactId: string; title: string; content: string; expectedVersion: number }) =>
      api.saveArtifactVersion(
        v.artifactId,
        { title: v.title.trim(), content: v.content, expectedVersion: v.expectedVersion },
        intents.keyFor(`save:${v.artifactId}:${v.expectedVersion}:${v.title.trim()}:${v.content}`),
      ),
    onSuccess: (saved, v) => {
      intents.clear(`save:${v.artifactId}:${v.expectedVersion}:${v.title.trim()}:${v.content}`)
      const key = [scope, 'artifact', v.artifactId]
      if (saved.artifact) client.setQueryData<ArtifactDetail | null>(key, saved.artifact)
      void client.invalidateQueries({ queryKey: key })
      void client.invalidateQueries({ queryKey: [scope, 'artifactText', v.artifactId] })
      void invalidateLists()
      if (activeIdRef.current === v.artifactId) callbacks.onSaved(saved.version)
    },
  })

  const share = useMutation({
    mutationFn: (v: { artifactId: string; visibility: ArtifactShareVisibility; nonce: number }) =>
      api.shareArtifact(
        v.artifactId,
        v.visibility,
        intents.keyFor(`share:${v.artifactId}:${v.visibility}:${v.nonce}`),
      ),
    onSuccess: (created, v) => {
      intents.clear(`share:${v.artifactId}:${v.visibility}:${v.nonce}`)
      void client.invalidateQueries({ queryKey: [scope, 'artifact', v.artifactId] })
      if (activeIdRef.current === v.artifactId) callbacks.onShared(created)
    },
  })

  const revoke = useMutation({
    mutationFn: (v: { artifactId: string; nonce: number }) =>
      api.stopSharingArtifact(v.artifactId, intents.keyFor(`revoke:${v.artifactId}:${v.nonce}`)),
    onSuccess: (res, v) => {
      intents.clear(`revoke:${v.artifactId}:${v.nonce}`)
      void client.invalidateQueries({ queryKey: [scope, 'artifact', v.artifactId] })
      if (activeIdRef.current === v.artifactId) callbacks.onRevoked(res.revoked)
    },
  })

  const resetSave = save.reset
  const resetShare = share.reset
  const resetRevoke = revoke.reset
  useEffect(() => {
    resetSave()
    resetShare()
    resetRevoke()
  }, [artifactId, resetSave, resetShare, resetRevoke])

  return { save, share, revoke }
}

export function useArtifactEditor(scope: string, artifactId: string) {
  const [ui, dispatch] = useReducer(artifactDrawerReducer, artifactId, initialArtifactDrawerState)
  if (ui.artifactId !== artifactId) dispatch({ type: 'switchArtifact', artifactId })

  const actions = useArtifactDrawerActions(scope, artifactId, {
    onSaved: (version) => dispatch({ type: 'saved', version }),
    onShared: (share) => dispatch({ type: 'shared', share }),
    onRevoked: (revoked) => dispatch({ type: 'revoked', revoked }),
  })

  return { ui, dispatch, actions }
}

export function useArtifactDetailState(
  scope: string,
  editor: ReturnType<typeof useArtifactEditor>,
  recorded?: RecordedArtifact,
) {
  const { ui, dispatch, actions } = editor
  const { artifactId, editBaseVersion, requestedVersion } = ui
  const detailQuery = useQuery({
    queryKey: [scope, 'artifact', artifactId],
    queryFn: ({ signal }) => api.getArtifact(artifactId, signal),
    retry: false,
  })
  const source = detailQuery.isSuccess && detailQuery.isFetchedAfterMount ? detailQuery.data : null
  // Activity links identify immutable evidence. Keep its title and version
  // across refresh and drawer expansion, even if the owner later edits the document.
  const detail =
    source && source.id === artifactId ? (recorded ? { ...source, title: recorded.title } : source) : null
  const selectedVersion = detail
    ? recorded
      ? (detail.versions.find((v) => v.version === recorded.version)?.version ?? null)
      : resolveSelectedArtifactVersion(detail, editBaseVersion ?? requestedVersion)
    : null
  const versionMissing = source != null && selectedVersion === null
  const isLatest = detail !== null && selectedVersion === detail.latestVersion

  const textQuery = useQuery({
    queryKey: [scope, 'artifactText', artifactId, selectedVersion],
    queryFn: ({ signal }) => api.getArtifactText(artifactId, selectedVersion!, signal),
    gcTime: 0,
    enabled: Boolean(detail && detail.kind === 'markdown' && selectedVersion !== null),
    retry: false,
  })

  const reloadLatest = () => {
    actions.save.reset()
    dispatch({ type: 'reloadLatest' })
    void detailQuery.refetch()
    if (selectedVersion !== null && detail?.kind === 'markdown') void textQuery.refetch()
  }

  const text = textQuery.isSuccess && textQuery.isFetchedAfterMount ? textQuery.data : undefined
  return {
    ...editor,
    recorded,
    versionMissing,
    detailQuery,
    textQuery,
    text,
    detail,
    selectedVersion,
    isLatest,
    reloadLatest,
  }
}

export type ArtifactDetailState = ReturnType<typeof useArtifactDetailState>
