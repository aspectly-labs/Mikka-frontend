import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ApiError,
  loadWorkspaceGit,
  type GitCheckpointRestorePreview,
  type GitRestoreConflict,
} from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { AlertTriangle, History } from 'lucide-react'
import { Notice } from './controls'
import { FileStatusBadge } from './DiffFileContent'
import { BranchThreadModal, ForkThreadModal, type ForkedThreadTarget } from './ThreadForkModal'
import type {
  BranchTurnTarget,
  CheckpointRestoreTarget,
  RestoredCheckpointReceipt,
  useThreadTurnActions,
} from './threadTurnTargets'
import { WorkspaceGitUndoBanner } from './WorkspaceGitUndoBanner'

function branchTargetKey({ threadId, anchor }: BranchTurnTarget) {
  const id =
    anchor.kind === 'foreman_turn'
      ? anchor.attemptId
      : anchor.kind === 'worker_message'
        ? anchor.messageId
        : anchor.runId
  return `${threadId}:${anchor.kind}:${id}`
}

function needsFreshRestorePreview(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'workspace_git_operation_expired' ||
      error.code === 'workspace_git_restore_conflict' ||
      error.code === 'workspace_git_operation_conflict')
  )
}

const CONFLICT_REASON_LABEL = {
  content: { ns: 'threads', key: 'Content conflict' },
  delete_modify: { ns: 'threads', key: 'Delete/modify conflict' },
  rename: { ns: 'threads', key: 'Rename conflict' },
  mode: { ns: 'threads', key: 'File mode conflict' },
  submodule: { ns: 'threads', key: 'Submodule conflict' },
  binary: { ns: 'inspector', key: 'Binary file' },
  unavailable: { ns: 'threads', key: 'Unavailable' },
} as const satisfies Record<GitRestoreConflict['reason'], { ns: 'threads' | 'inspector'; key: string }>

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
            {preview.conflicts.map((conflict) => {
              const label = CONFLICT_REASON_LABEL[conflict.reason]
              return (
                <span key={conflict.path + ':' + conflict.reason} className="truncate">
                  {conflict.path} · {t(label.key, { ns: label.ns })}
                </span>
              )
            })}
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
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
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

export default function ThreadTurnOverlays({
  scope,
  actions,
  invalidateFactory,
  onForked,
}: {
  scope: string
  actions: ReturnType<typeof useThreadTurnActions>
  invalidateFactory: () => Promise<void>
  onForked: (target: ForkedThreadTarget) => void
}) {
  const { t } = useTranslation('threads')
  const client = useQueryClient()
  const refreshAfterRestore = () => {
    void invalidateFactory()
    void client.invalidateQueries({ queryKey: [scope, 'threadChanges'] })
    void client.invalidateQueries({ queryKey: [scope, 'threadTurnChanges'] })
    void client.invalidateQueries({ queryKey: [scope, 'workspaceWorkingDiff'] })
    void client.invalidateQueries({ queryKey: [scope, 'threadGitStatus', actions.latestRunId] })
    void client.invalidateQueries({ queryKey: [scope, 'threadFiles', actions.latestRunId] })
  }
  return (
    <>
      {actions.restored && (
        <div className="mx-4 mt-2">
          <WorkspaceGitUndoBanner
            slot="checkpoint-undo-banner"
            runId={actions.restored.runId}
            repoId={actions.restored.repoId}
            workspaceId={actions.restored.workspaceId}
            operationId={actions.restored.receipt.operationId}
            undoAvailable={actions.restored.receipt.undoAvailable}
            message={t('Checkpoint restored')}
            undoneMessage={t('Restore undone')}
            onUndone={refreshAfterRestore}
            onDismiss={() => actions.setRestored(null)}
          />
        </div>
      )}
      {actions.forkTarget && (
        <ForkThreadModal
          key={actions.forkTarget.runId + ':' + actions.forkTarget.messageId}
          scope={scope}
          target={actions.forkTarget}
          onClose={() => actions.setForkTarget(null)}
          onForked={onForked}
        />
      )}
      {actions.branchTarget && (
        <BranchThreadModal
          key={branchTargetKey(actions.branchTarget)}
          scope={scope}
          target={actions.branchTarget}
          onClose={() => actions.setBranchTarget(null)}
          onBranched={onForked}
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
