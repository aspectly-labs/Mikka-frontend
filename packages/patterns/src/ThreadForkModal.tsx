import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { loadThreadBranch, loadWorkspaceGit } from '@mikka/client'
import { Button, Modal, Textarea } from '@mikka/ui'
import { Notice } from './controls'
import { isImeConfirming } from './shortcutGuards'
import type { BranchTurnTarget, ForkTurnTarget } from './threadTurnTargets'

export type ForkedThreadTarget = { threadId: string } | { runId: string }

function ThreadPromptModal({
  title,
  slot,
  excerptSlot,
  excerpt,
  inputLabel,
  placeholder,
  submitLabel,
  pendingLabel,
  pending,
  error,
  onClose,
  onEdit,
  onSubmit,
}: {
  title: string
  slot: string
  excerptSlot: string
  excerpt: string
  inputLabel: string
  placeholder: string
  submitLabel: string
  pendingLabel: string
  pending: boolean
  error: unknown
  onClose: () => void
  onEdit: () => void
  onSubmit: (value: string) => void
}) {
  const { t } = useTranslation(['common', 'shell'])
  const [prompt, setPrompt] = useState('')
  const trimmed = prompt.trim()
  const submit = () => {
    if (!trimmed || pending) return
    onSubmit(trimmed)
  }

  return (
    <Modal
      title={title}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!pending}
      close={() => {
        if (!pending) onClose()
      }}
    >
      <div data-slot={slot} className="flex flex-col gap-3 text-xs">
        <blockquote
          data-slot={excerptSlot}
          className="truncate rounded-md border bg-sidebar px-2.5 py-1.5 text-muted-foreground"
          title={excerpt}
        >
          {excerpt}
        </blockquote>
        <Textarea
          aria-label={inputLabel}
          placeholder={placeholder}
          rows={3}
          maxLength={4000}
          autoFocus
          disabled={pending}
          value={prompt}
          onChange={(event) => {
            setPrompt(event.target.value)
            onEdit()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              if (isImeConfirming(event)) return
              submit()
            }
          }}
        />
        <Notice error={error} retry={trimmed ? submit : undefined} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" disabled={pending} onClick={onClose}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button variant="primary" disabled={pending || !trimmed} onClick={submit}>
            {pending ? pendingLabel : submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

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
  const { t } = useTranslation('threads')
  const client = useQueryClient()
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

  return (
    <ThreadPromptModal
      title={t('Quote in new thread')}
      slot="fork-thread-modal"
      excerptSlot="fork-thread-excerpt"
      excerpt={target.excerpt}
      inputLabel={t('Question')}
      placeholder={t('Ask about this message…')}
      submitLabel={t('Send')}
      pendingLabel={t('Sending…')}
      pending={fork.isPending}
      error={fork.error}
      onClose={onClose}
      onEdit={() => {
        setIntentKey(crypto.randomUUID())
        if (!fork.isIdle) fork.reset()
      }}
      onSubmit={(question) => fork.mutate(question)}
    />
  )
}

export function BranchThreadModal({
  scope,
  target,
  onClose,
  onBranched,
}: {
  scope: string
  target: BranchTurnTarget
  onClose: () => void
  onBranched: (next: { threadId: string }) => void
}) {
  const { t } = useTranslation('threads')
  const client = useQueryClient()
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())

  const branch = useMutation({
    networkMode: 'always',
    mutationFn: async (message: string) =>
      (await loadThreadBranch()).branchThread(target.threadId, { anchor: target.anchor, message }, intentKey),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: [scope, 'directory'] })
      onClose()
      onBranched({ threadId: result.threadId })
    },
  })

  return (
    <ThreadPromptModal
      title={t('Branch from here')}
      slot="branch-thread-modal"
      excerptSlot="branch-thread-excerpt"
      excerpt={target.excerpt}
      inputLabel={t('Message')}
      placeholder={t('Continue from here…')}
      submitLabel={t('Branch')}
      pendingLabel={t('Branching…')}
      pending={branch.isPending}
      error={branch.error}
      onClose={onClose}
      onEdit={() => {
        setIntentKey(crypto.randomUUID())
        if (!branch.isIdle) branch.reset()
      }}
      onSubmit={(message) => branch.mutate(message)}
    />
  )
}
