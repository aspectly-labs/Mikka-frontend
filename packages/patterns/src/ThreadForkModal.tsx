import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { loadWorkspaceGit } from '@mikka/client'
import { Button, Modal, Textarea } from '@mikka/ui'
import { GitBranch } from 'lucide-react'
import { Notice } from './controls'
import { isImeConfirming } from './shortcutGuards'
import type { ForkTurnTarget } from './threadTurnTargets'

export type ForkedThreadTarget = { threadId: string } | { runId: string }

export function ForkThreadModal({
  scope,
  target,
  onClose,
  onForked,
}: {
  scope: string
  target: ForkTurnTarget
  onClose: () => void
  onForked: (next: ForkedThreadTarget) => void
}) {
  const { t } = useTranslation(['threads', 'common', 'shell'])
  const client = useQueryClient()
  const [prompt, setPrompt] = useState('')
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())

  const fork = useMutation({
    networkMode: 'always',
    mutationFn: async (question: string) =>
      (await loadWorkspaceGit()).workspaceGitApi.forkThread(
        target.runId,
        { question, messageId: target.messageId },
        intentKey,
      ),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: [scope, 'directory'] })
      onClose()
      onForked('threadId' in result ? { threadId: result.threadId } : { runId: result.runId })
    },
  })

  const trimmed = prompt.trim()
  const submit = () => {
    if (!trimmed || fork.isPending) return
    fork.mutate(trimmed)
  }

  return (
    <Modal
      title={t('Fork thread')}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!fork.isPending}
      close={() => {
        if (!fork.isPending) onClose()
      }}
    >
      <div data-slot="fork-thread-modal" className="flex flex-col gap-3 text-xs">
        {target.excerpt && (
          <p
            data-slot="fork-thread-excerpt"
            className="truncate rounded-md border bg-sidebar px-2.5 py-1.5 text-muted-foreground"
            title={target.excerpt}
          >
            {target.excerpt}
          </p>
        )}
        <Textarea
          aria-label={t('Fork prompt')}
          placeholder={t('Continue from here…')}
          rows={3}
          maxLength={4000}
          autoFocus
          disabled={fork.isPending}
          value={prompt}
          onChange={(event) => {
            setPrompt(event.target.value)
            setIntentKey(crypto.randomUUID())
            if (!fork.isIdle) fork.reset()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              if (isImeConfirming(event)) return
              submit()
            }
          }}
        />
        <Notice error={fork.error} retry={trimmed ? submit : undefined} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={fork.isPending} onClick={onClose}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button variant="primary" disabled={fork.isPending || !trimmed} onClick={submit}>
            <GitBranch aria-hidden="true" />
            <span>{fork.isPending ? t('Forking…') : t('Fork thread')}</span>
          </Button>
        </div>
      </div>
    </Modal>
  )
}
