import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, loadWorkspaceGit, type GitCheckpointRestorePreview } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { AlertTriangle, Check, History, RotateCcw, X } from 'lucide-react'
import { Notice } from './controls'
import { FileStatusBadge } from './DiffViewer'
import { ForkThreadModal } from './ThreadForkModal'
import type {
  CheckpointRestoreTarget,
  RestoredCheckpointReceipt,
  useThreadTurnActions,
} from './threadTurnTargets'

function needsFreshRestorePreview(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'workspace_git_operation_expired' ||
      error.code === 'workspace_git_restore_conflict' ||
      error.code === 'workspace_git_operation_conflict')
  )
}

function CheckpointPreviewBody({ preview }: { preview: GitCheckpointRestorePreview }) {
  const { t } = useTranslation(['threads', 'inspector'])
  return (
    <div data-slot="checkpoint-restore-preview" className="flex flex-col gap-2">
      {!preview.clean && (
        <div
          role="alert"
          data-slot="checkpoint-restore-conflicts"
          className="flex flex-col gap-1.5 rounded-lg border border-destructive bg-card p-2.5 text-destructive"
        >
          <div className="flex items-center gap-1.5 font-medium">
            <AlertTriangle aria-hidden="true" />
            <span>
              {t('Conflicts prevent restore')} ·{' '}
              {t('{{count, number}} conflicts', { count: preview.conflicts.length })}
            </span>
          </div>
          <div className="flex max-h-28 flex-col gap-1 overflow-y-auto font-mono">
            {preview.conflicts.map((conflict) => (
              <span key={conflict.path + ':' + conflict.reason} className="truncate">
                {conflict.path} ({conflict.reason})
              </span>
            ))}
          </div>
        </div>
      )}
      {preview.files.length === 0 ? (
        <p className="rounded-lg border bg-card p-2.5 text-muted-foreground">
          {t('No file changes to restore')}
        </p>
      ) : (
        <div className="flex max-h-44 flex-col gap-1 overflow-y-auto rounded-lg border bg-card p-2">
          {preview.files.map((file) => (
            <div key={file.path} className="flex items-center justify-between gap-2 px-1 py-0.5">
              <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={file.path}>
                {file.path}
              </span>
              <FileStatusBadge status={file.action} slot="checkpoint-file-status" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function useCheckpointRestoreFlow(
  target: CheckpointRestoreTarget,
  onClose: () => void,
  onRestored: (restored: RestoredCheckpointReceipt) => void,
) {
  const [operationId, setOperationId] = useState(() => crypto.randomUUID())

  const checkpoints = useQuery({
    queryKey: ['runCheckpoints', target.runId, target.repoId],
    queryFn: async ({ signal }) =>
      (await loadWorkspaceGit()).workspaceGitApi.listRunCheckpoints(
        target.runId,
        target.repoId,
        target.workspaceId,
        signal,
      ),
    enabled: !target.checkpointId,
    retry: false,
    staleTime: 0,
  })

  const checkpointId =
    target.checkpointId ??
    checkpoints.data?.checkpoints.find((entry) => entry.restorable)?.checkpointId ??
    null

  const preview = useQuery({
    queryKey: ['checkpointRestorePreview', target.runId, target.repoId, checkpointId, operationId],
    queryFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.previewCheckpointRestore(
        target.runId,
        target.repoId,
        target.workspaceId,
        { operationId, checkpointId: checkpointId! },
      ),
    enabled: Boolean(checkpointId),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

  const apply = useMutation({
    networkMode: 'always',
    mutationFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.applyCheckpointRestore(
        target.runId,
        target.repoId,
        target.workspaceId,
        operationId,
        operationId,
      ),
    onSuccess: (receipt) => {
      onRestored({
        runId: target.runId,
        repoId: target.repoId,
        workspaceId: target.workspaceId,
        receipt,
      })
      onClose()
    },
  })

  const retryPreview = () => {
    apply.reset()
    setOperationId(crypto.randomUUID())
  }

  return { checkpoints, checkpointId, preview, apply, retryPreview }
}

export function CheckpointRestoreModal({
  target,
  onClose,
  onRestored,
}: {
  target: CheckpointRestoreTarget
  onClose: () => void
  onRestored: (restored: RestoredCheckpointReceipt) => void
}) {
  const { t } = useTranslation(['threads', 'common', 'shell'])
  const { checkpoints, checkpointId, preview, apply, retryPreview } = useCheckpointRestoreFlow(
    target,
    onClose,
    onRestored,
  )
  const busy = apply.isPending

  return (
    <Modal
      alert
      title={t('Restore checkpoint')}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!busy}
      close={() => {
        if (!busy) onClose()
      }}
    >
      <div data-slot="checkpoint-restore-modal" className="flex flex-col gap-3 text-xs">
        {((!target.checkpointId && checkpoints.isPending) ||
          (Boolean(checkpointId) && preview.isPending)) && (
          <p role="status" className="text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        )}
        <Notice error={checkpoints.error} retry={() => void checkpoints.refetch()} />
        {!target.checkpointId && checkpoints.isSuccess && !checkpointId && (
          <p role="status" className="rounded-lg border bg-card p-3 text-muted-foreground">
            {t('No restorable checkpoint')}
          </p>
        )}
        <Notice error={preview.error} retry={retryPreview} />
        {preview.data && <CheckpointPreviewBody preview={preview.data} />}
        <Notice
          error={apply.error}
          retry={needsFreshRestorePreview(apply.error) ? retryPreview : () => apply.mutate()}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button
            variant="primary"
            disabled={busy || !preview.data || !preview.data.clean}
            onClick={() => apply.mutate()}
          >
            <History aria-hidden="true" />
            <span>{busy ? t('Restoring…') : t('Restore checkpoint')}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function CheckpointUndoBanner({
  restored,
  onUndone,
  onDismiss,
}: {
  restored: RestoredCheckpointReceipt
  onUndone: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation(['threads', 'common', 'shell'])
  const [undoOpId, setUndoOpId] = useState(() => crypto.randomUUID())
  const [undone, setUndone] = useState(false)

  useEffect(() => {
    setUndoOpId(crypto.randomUUID())
    setUndone(false)
  }, [restored.receipt.operationId])

  const undo = useMutation({
    networkMode: 'always',
    mutationFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.undoWorkspaceGitOperation(
        restored.runId,
        restored.repoId,
        restored.workspaceId,
        { operationId: undoOpId, undoOf: restored.receipt.operationId },
        undoOpId,
      ),
    onSuccess: () => {
      setUndone(true)
      onUndone()
    },
  })

  return (
    <div
      data-slot="checkpoint-undo-banner"
      role="status"
      className="mx-4 mt-2 flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-foreground">
          <Check aria-hidden="true" />
          <span className="truncate">{undone ? t('Restore undone') : t('Checkpoint restored')}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!undone && restored.receipt.undoAvailable && (
            <Button variant="outline" disabled={undo.isPending} onClick={() => undo.mutate()}>
              <RotateCcw aria-hidden="true" />
              <span>{undo.isPending ? t('Loading…', { ns: 'common' }) : t('Undo', { ns: 'common' })}</span>
            </Button>
          )}
          <Button
            variant="icon"
            aria-label={t('Close', { ns: 'shell' })}
            disabled={undo.isPending}
            onClick={onDismiss}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
      <Notice error={undo.error} retry={() => undo.mutate()} />
    </div>
  )
}

export default function ThreadTurnOverlays({
  scope,
  actions,
  invalidateFactory,
  onForked,
}: {
  scope: string
  actions: ReturnType<typeof useThreadTurnActions>
  invalidateFactory: () => Promise<void>
  onForked: (threadId: string) => void
}) {
  const client = useQueryClient()
  const refreshAfterRestore = () => {
    void invalidateFactory()
    void client.invalidateQueries({ queryKey: [scope, 'threadChanges'] })
    void client.invalidateQueries({ queryKey: [scope, 'threadGitStatus', actions.latestRunId] })
    void client.invalidateQueries({ queryKey: [scope, 'threadFiles', actions.latestRunId] })
  }
  return (
    <>
      {actions.restored && (
        <CheckpointUndoBanner
          restored={actions.restored}
          onUndone={refreshAfterRestore}
          onDismiss={() => actions.setRestored(null)}
        />
      )}
      {actions.forkTarget && (
        <ForkThreadModal
          key={actions.forkTarget.runId + ':' + (actions.forkTarget.messageId ?? '')}
          scope={scope}
          target={actions.forkTarget}
          onClose={() => actions.setForkTarget(null)}
          onForked={onForked}
        />
      )}
      {actions.restoreTarget && (
        <CheckpointRestoreModal
          key={actions.restoreTarget.runId + ':' + (actions.restoreTarget.checkpointId ?? '')}
          target={actions.restoreTarget}
          onClose={() => actions.setRestoreTarget(null)}
          onRestored={(receipt) => {
            actions.setRestored(receipt)
            refreshAfterRestore()
          }}
        />
      )}
    </>
  )
}
