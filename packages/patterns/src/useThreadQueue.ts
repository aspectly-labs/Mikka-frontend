import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, loadComposerApi, type Account, type Detail } from '@mikka/client'
import type { ComposerSlashAction } from './Composer'
import { useIntentKey } from './controls'
import { useScheduleActions } from './schedule'

export { alternateReplyAction, formatReplyPayload, replyAction, replyChoices } from './threadDelivery'

export function useThreadQueue(
  account: Account,
  current: Detail | undefined,
  mutationKey: string[],
  refresh: () => Promise<void>,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [steeringId, setSteeringId] = useState<string | null>(null)
  type Change = Parameters<typeof api.changeQueuedThreadReply>[1]
  const intent = (input: Change) => {
    const key = [input.action, input.runId, input.messageId]
    if (input.action === 'edit') key.push(input.text)
    if ('neighborToken' in input) key.push(input.neighborToken)
    return key.join(':')
  }
  const change = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: (input: Change) => api.changeQueuedThreadReply(account, input, intents.keyFor(intent(input))),
    onMutate: (input) => {
      if (input.action === 'sendNow') setSteeringId(input.messageId)
    },
    onSuccess: (_, input) => intents.clear(intent(input)),
    onSettled: async () => {
      setSteeringId(null)
      await refresh()
    },
  })
  const clearAll = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: async (items: { issueId: string | null; runId: string; messageId: string }[]) => {
      for (const item of items) {
        const key = ['cancel', item.runId, item.messageId].join(':')
        await api.changeQueuedThreadReply(account, { ...item, action: 'cancel' }, intents.keyFor(key))
        intents.clear(key)
      }
    },
    onSettled: refresh,
  })
  const apply = (messageId: string, action: 'cancel' | 'sendNow' | 'moveUp' | 'moveDown') => {
    const runId = current?.thread.latestRunId
    const item = current?.delivery?.queued.find((m) => m.id === messageId)
    if (!runId || item?.status !== 'queued' || client.isMutating({ mutationKey })) return
    if (action === 'sendNow' && (!current.delivery?.modes.includes('steer') || !item.canSendNow)) return
    const target = { issueId: current.thread.issueId, runId, messageId }
    if (action === 'moveUp' || action === 'moveDown') {
      const neighborToken = action === 'moveUp' ? item.moveUpToken : item.moveDownToken
      if (neighborToken) change.mutate({ ...target, action, neighborToken })
      return
    }
    change.mutate({ ...target, action })
  }
  const applyEdit = async (messageId: string, text: string): Promise<boolean> => {
    const runId = current?.thread.latestRunId
    const trimmed = text.trim()
    const item = current?.delivery?.queued.find((m) => m.id === messageId)
    if (!runId || !trimmed || item?.status !== 'queued' || client.isMutating({ mutationKey })) return false
    try {
      const result = await change.mutateAsync({
        issueId: current.thread.issueId,
        runId,
        messageId,
        action: 'edit',
        text: trimmed,
      })
      return result.status === 'edited'
    } catch {
      // boundary-fallback: mutation error surfaces in WorkComposerDock Notice; keep inline edit open for retry
      return false
    }
  }
  const queuedItems = (current?.delivery?.queued ?? []).map((item) =>
    item.id === steeringId ? { ...item, steering: true } : item,
  )
  const cancelable = queuedItems.filter((item) => item.status === 'queued')
  return {
    change,
    clearError: clearAll.error,
    items: queuedItems,
    onMove: (id: string, action: 'moveUp' | 'moveDown') => apply(id, action),
    onCancel: (id: string) => apply(id, 'cancel'),
    onEdit: (id: string, text: string) => applyEdit(id, text),
    onSteerNow: current?.delivery?.modes.includes('steer') ? (id: string) => apply(id, 'sendNow') : undefined,
    onClearAll:
      cancelable.length > 1 && current?.thread.latestRunId
        ? () => {
            if (client.isMutating({ mutationKey })) return
            const runId = current.thread.latestRunId!
            clearAll.mutate(
              cancelable.map((item) => ({ issueId: current.thread.issueId, runId, messageId: item.id })),
            )
          }
        : undefined,
  }
}

type SlashStatusKey = 'Automation started.' | 'Context compaction requested.' | 'Side question sent.'

export function useThreadSlashActions(
  scope: string,
  account: Account,
  view: Detail | undefined,
  refresh: () => Promise<void>,
) {
  const intents = useIntentKey()
  const schedules = useScheduleActions(scope, account.workspace.id)
  const [statusKey, setStatusKey] = useState<SlashStatusKey | null>(null)
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async (action: ComposerSlashAction): Promise<SlashStatusKey | null> => {
      const runId = view?.thread.latestRunId
      if (!runId) return null
      const { composerApi } = await loadComposerApi()
      if (action.kind === 'compact') {
        const key = intents.keyFor('compact:' + runId + ':' + (action.instructions ?? ''))
        await composerApi.compactThread(view.thread.issueId, runId, action.instructions, key)
        intents.clear('compact:' + runId + ':' + (action.instructions ?? ''))
        return 'Context compaction requested.'
      }
      if (action.kind === 'side') {
        const key = intents.keyFor('side:' + runId + ':' + action.question)
        await composerApi.btwThreadMessage(view.thread.issueId, runId, action.question, key)
        intents.clear('side:' + runId + ':' + action.question)
        return 'Side question sent.'
      }
      return null
    },
    onSuccess: async (key) => {
      setStatusKey(key)
      await refresh()
    },
  })
  return {
    run: (action: ComposerSlashAction) => {
      setStatusKey(null)
      schedules.reset()
      if (action.kind === 'automation') {
        schedules.run(action.schedule)
        return
      }
      mutation.mutate(action)
    },
    error: mutation.error ?? schedules.error,
    statusKey: schedules.isSuccess && !statusKey ? ('Automation started.' as const) : statusKey,
    clearStatus: () => {
      setStatusKey(null)
      mutation.reset()
      schedules.reset()
    },
  }
}
