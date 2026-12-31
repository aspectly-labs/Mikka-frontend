import { useEffect, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, loadWorkspaceGit, type GitRevertApplied } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { Check, RotateCcw, X } from 'lucide-react'
import { Notice } from './controls'

export type FileRevertTarget = {
  runId: string
  repoId: string
  workspaceId: string
  snapshotId: string
  path: string
}

export type AppliedFileRevert = {
  runId: string
  repoId: string
  workspaceId: string
  receipt: GitRevertApplied
}

function needsFreshPreview(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'workspace_git_operation_expired' ||
      error.code === 'workspace_git_revert_conflict' ||
      error.code === 'workspace_git_operation_conflict')
  )
}

export function DiffFileRevertModal({
  target,
  onClose,
  onApplied,
}: {
  target: FileRevertTarget
  onClose: () => void
  onApplied: (applied: AppliedFileRevert) => void
}) {
  const { t } = useTranslation(['inspector', 'common'])
  const [operationId, setOperationId] = useState(() => crypto.randomUUID())

  const preview = useQuery({
    queryKey: ['fileRevertPreview', target.runId, target.repoId, target.snapshotId, target.path, operationId],
    queryFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.previewFileRevert(
        target.runId,
        target.repoId,
        target.workspaceId,
        {
          operationId,
          snapshotId: target.snapshotId,
          path: target.path,
        },
      ),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })

  const apply = useMutation({
    networkMode: 'always',
    mutationFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.applyFileRevert(
        target.runId,
        target.repoId,
        target.workspaceId,
        operationId,
        operationId,
      ),
    onSuccess: (receipt) => {
      onApplied({
        runId: target.runId,
        repoId: target.repoId,
        workspaceId: target.workspaceId,
        receipt,
      })
      onClose()
    },
  })

  const busy = apply.isPending
  const retryPreview = () => {
    apply.reset()
    setOperationId(crypto.randomUUID())
  }

  return (
    <Modal
      alert
      title={t('Revert file')}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!busy}
      close={() => {
        if (!busy) onClose()
      }}
    >
      <div data-slot="diff-file-revert-modal" className="flex flex-col gap-3 text-xs">
        <code className="block truncate rounded border bg-sidebar px-2.5 py-1.5 font-mono text-foreground">
          {target.path}
        </code>
        {preview.isPending && (
          <p role="status" className="text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        )}
        <Notice error={preview.error} retry={retryPreview} />
        {preview.data && (
          <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">
                {preview.data.after.exists ? t('File will be restored') : t('File will be deleted')}
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                {preview.data.additions > 0 && (
                  <span className="text-diff-add-fg">+{preview.data.additions}</span>
                )}
                {preview.data.deletions > 0 && (
                  <span className="text-diff-remove-fg">-{preview.data.deletions}</span>
                )}
              </span>
            </div>
            {preview.data.undoAvailable && (
              <span className="text-muted-foreground">{t('Undo available after revert')}</span>
            )}
          </div>
        )}
        <Notice
          error={apply.error}
          retry={needsFreshPreview(apply.error) ? retryPreview : () => apply.mutate()}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button variant="destructive" disabled={busy || !preview.data} onClick={() => apply.mutate()}>
            <RotateCcw aria-hidden="true" />
            <span>{busy ? t('Reverting…') : t('Revert file')}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function FileRevertUndoBanner({
  applied,
  onUndone,
  onDismiss,
}: {
  applied: AppliedFileRevert
  onUndone: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation(['inspector', 'common', 'shell'])
  const [undoOpId, setUndoOpId] = useState(() => crypto.randomUUID())
  const [undone, setUndone] = useState(false)

  useEffect(() => {
    setUndoOpId(crypto.randomUUID())
    setUndone(false)
  }, [applied.receipt.operationId])

  const undo = useMutation({
    networkMode: 'always',
    mutationFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.undoWorkspaceGitOperation(
        applied.runId,
        applied.repoId,
        applied.workspaceId,
        { operationId: undoOpId, undoOf: applied.receipt.operationId },
        undoOpId,
      ),
    onSuccess: () => {
      setUndone(true)
      onUndone()
    },
  })

  return (
    <div
      data-slot="diff-revert-banner"
      role="status"
      className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-foreground">
          <Check aria-hidden="true" />
          <span className="truncate">
            {undone ? t('Revert undone') : t('Reverted {{path}}', { path: applied.receipt.file.path })}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!undone && applied.receipt.undoAvailable && (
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
