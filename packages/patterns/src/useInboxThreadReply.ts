import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, ApiError, type Account } from '@mikka/client'
import type { DecisionScope } from './factoryDecision'

export function useInboxThreadReply(
  { intents, mutationKey }: DecisionScope,
  threadId: string | null | undefined,
  account: Account,
  busy: boolean,
  refreshThread: (label?: string) => Promise<void>,
  expectedLatestRunId?: string,
  expectedTurnId?: string,
) {
  const [draft, setDraft] = useState('')
  const reply = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: ({ text, intent }: { text: string; intent: string }) =>
      api.replyToThread(
        threadId!,
        account,
        text,
        intents.keyFor(intent),
        expectedLatestRunId,
        expectedTurnId ? { expectedTurnId } : undefined,
      ),
    onSuccess: async (_, { text, intent }) => {
      intents.clear(intent)
      setDraft('')
      await refreshThread(text)
    },
  })
  const stale = reply.error instanceof ApiError && reply.error.code === 'threadReplaced'
  const disabled = busy || reply.isPending || stale
  const retry = busy || reply.isPending ? undefined : stale ? () => void refreshThread() : submit
  function submit() {
    const text = draft.trim()
    if (!threadId || (!expectedLatestRunId && !expectedTurnId) || !text || disabled) return
    reply.mutate({
      text,
      intent: JSON.stringify([mutationKey, 'reply', expectedLatestRunId, expectedTurnId, text]),
    })
  }
  function edit(text: string) {
    setDraft(text)
    if (reply.variables) intents.clear(reply.variables.intent)
    if (reply.error) reply.reset()
  }
  return { draft, edit, submit, retry, disabled, error: reply.error, pending: reply.isPending }
}
