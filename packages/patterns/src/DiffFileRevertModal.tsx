import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ApiError, loadWorkspaceGit, type GitRevertApplied, type GitRevertPreview } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { RotateCcw } from 'lucide-react'
import { Notice } from './controls'
import { WorkspaceGitUndoBanner } from './WorkspaceGitUndoBanner'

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

function needsFreshSnapshot(error: unknown) {
  return (
    error instanceof ApiError &&
    (error.code === 'workspace_version_conflict' ||
      error.code === 'workspace_snapshot_unavailable' ||
      error.code === 'workspace_git_revert_conflict' ||
      error.code === 'workspace_git_operation_conflict')
  )
}

function RevertPreview({ preview }: { preview: GitRevertPreview }) {
  const { t } = useTranslation('inspector')
  if (!preview.patch) return <p role="alert">{t('Revert unavailable without a full preview.')}</p>
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">
          {preview.after.exists ? t('File will be restored') : t('File will be deleted')}
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          {preview.additions > 0 && <span className="text-diff-add-fg">+{preview.additions}</span>}
          {preview.deletions > 0 && <span className="text-diff-remove-fg">-{preview.deletions}</span>}
        </span>
      </div>
      {preview.before.mode && preview.after.mode && preview.before.mode !== preview.after.mode && (
        <code>
          {preview.before.mode} → {preview.after.mode}
        </code>
      )}
      <pre
        role="region"
        aria-label={t('Working tree changes to apply')}
        tabIndex={0}
        className="max-h-64 overflow-auto rounded-md border bg-muted p-2 font-mono text-xs focus-visible:ring-2 focus-visible:ring-ring"
      >
        {preview.patch}
      </pre>
      {preview.undoAvailable && (
        <span className="text-muted-foreground">{t('Undo available after revert')}</span>
      )}
    </div>
  )
}

export function DiffFileRevertModal({
  target,
  onRefresh,
  onClose,
  onApplied,
}: {
  target: FileRevertTarget
  onRefresh: () => void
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
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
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
  const stale = needsFreshSnapshot(preview.error) || needsFreshSnapshot(apply.error)
  const expired = apply.error instanceof ApiError && apply.error.code === 'workspace_git_operation_expired'
  const canApply = !busy && preview.data?.patch && !preview.error && !stale && !expired
  const retryPreview = () => {
    if (stale) {
      onClose()
      onRefresh()
      return
    }
    apply.reset()
    setOperationId(crypto.randomUUID())
  }

  return (
    <Modal
      alert
      title={t('Revert this file, including your edits?')}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!busy}
      close={() => {
        if (!busy) onClose()
      }}
    >
      <div data-slot="diff-file-revert-modal" className="flex flex-col gap-3 text-xs">
        <code className="block wrap-anywhere rounded border bg-sidebar px-2.5 py-1.5 font-mono text-foreground">
          {target.path}
        </code>
        {preview.isPending && (
          <p role="status" className="text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        )}
        <Notice error={preview.error} retry={retryPreview} />
        {preview.data && <RevertPreview preview={preview.data} />}
        <Notice error={apply.error} retry={stale || expired ? retryPreview : undefined} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button variant="destructive" disabled={!canApply} onClick={() => apply.mutate()}>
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
  const { t } = useTranslation('inspector')
  return (
    <WorkspaceGitUndoBanner
      slot="diff-revert-banner"
      runId={applied.runId}
      repoId={applied.repoId}
      workspaceId={applied.workspaceId}
      operationId={applied.receipt.operationId}
      undoAvailable={applied.receipt.undoAvailable}
      message={t('Reverted {{path}}', { path: applied.receipt.file.path })}
      undoneMessage={t('Revert undone')}
      onUndone={onUndone}
      onDismiss={onDismiss}
    />
  )
}
