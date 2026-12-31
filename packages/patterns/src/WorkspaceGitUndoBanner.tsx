import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { loadWorkspaceGit } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, RotateCcw, X } from 'lucide-react'
import { Notice } from './controls'

export function WorkspaceGitUndoBanner({
  slot,
  runId,
  repoId,
  workspaceId,
  operationId,
  undoAvailable,
  message,
  undoneMessage,
  onUndone,
  onDismiss,
}: {
  slot: string
  runId: string
  repoId: string
  workspaceId: string
  operationId: string
  undoAvailable: boolean
  message: string
  undoneMessage: string
  onUndone: () => void
  onDismiss: () => void
}) {
  const { t } = useTranslation(['common', 'shell'])
  const [undoOpId, setUndoOpId] = useState(() => crypto.randomUUID())
  const [undone, setUndone] = useState(false)

  useEffect(() => {
    setUndoOpId(crypto.randomUUID())
    setUndone(false)
  }, [operationId])

  const undo = useMutation({
    networkMode: 'always',
    mutationFn: async () =>
      (await loadWorkspaceGit()).workspaceGitApi.undoWorkspaceGitOperation(
        runId,
        repoId,
        workspaceId,
        { operationId: undoOpId, undoOf: operationId },
        undoOpId,
      ),
    onSuccess: () => {
      setUndone(true)
      onUndone()
    },
  })

  return (
    <div
      data-slot={slot}
      role="status"
      className="flex flex-col gap-2 rounded-lg border bg-card px-3 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-foreground">
          <Check aria-hidden="true" />
          <span className="truncate">{undone ? undoneMessage : message}</span>
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {!undone && undoAvailable && (
            <Button variant="outline" disabled={undo.isPending} onClick={() => undo.mutate()}>
              <RotateCcw aria-hidden="true" />
              <span>{undo.isPending ? t('Loading…') : t('Undo')}</span>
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
