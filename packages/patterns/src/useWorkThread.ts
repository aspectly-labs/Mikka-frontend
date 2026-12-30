import { useEffect, useMemo, useRef } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, prepend, threadMessages, type Account, type Detail, type Position } from '@mikka/client'
import type { Draft } from './Composer'
import { useFactoryActivity, useThreadFactory } from './FactoryFlow'
import { projectWorkerRuns, resolveFactoryHandoff } from './FactoryProjection'
import { useIntentKey } from './controls'

import { useMessageScroller, useMessageScrollerScrollable } from './ai-elements/chat'

function useThreadRead(
  scope: string,
  receipts: Detail['readReceipts'],
  log: React.RefObject<HTMLDivElement | null>,
) {
  const { end } = useMessageScrollerScrollable()
  const client = useQueryClient()
  const unread = useMemo(() => receipts?.filter((r) => r.unread) ?? [], [receipts])
  const { mutate, data: acknowledged } = useMutation({
    networkMode: 'always',
    mutationFn: async (signal: AbortSignal) => {
      await Promise.all(unread.map((receipt) => api.readThread(receipt, signal)))
      return unread
    },
    onSuccess: (_, signal) => {
      if (!signal.aborted) return client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
  })
  const pending = !end && unread !== acknowledged ? unread : undefined
  useEffect(() => {
    if (!pending?.length) return
    const controller = new AbortController()
    const { signal } = controller
    const acknowledge = () => {
      if (document.hidden || !document.hasFocus() || !log.current?.clientHeight) return
      window.removeEventListener('focus', acknowledge)
      document.removeEventListener('visibilitychange', acknowledge)
      mutate(signal)
    }
    window.addEventListener('focus', acknowledge, { signal })
    document.addEventListener('visibilitychange', acknowledge, { signal })
    acknowledge()
    return () => controller.abort()
  }, [scope, pending, log, mutate])
}

function useThreadHistory(scope: string, threadId: string) {
  const client = useQueryClient()
  const key = [scope, 'thread', threadId]
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.thread(threadId, client.getQueryData<Detail>(key), signal),
    refetchInterval: (query) => (query.state.data?.foreman?.turns.at(-1)?.outcome === null ? 1200 : false),
  })
  const view = history.data
  const settled = view?.foreman?.turns.at(-1)?.finishedAt
  useEffect(() => {
    if (!settled) return
    for (const section of ['directory', 'inbox'])
      void client.invalidateQueries({ queryKey: [scope, section] })
  }, [client, scope, settled])
  return history
}

function replyChoices(current: Detail, draft: Draft): Parameters<typeof api.replyToThread>[5] {
  return current.foreman?.target === 'foreman'
    ? {
        expectedTurnId: current.foreman.turnId,
        foremanModel: draft.foremanModel,
        machine:
          !current.thread.latestRunId && draft.machineId
            ? draft.machineId === 'cloud'
              ? { kind: 'cloud' }
              : { kind: 'device', deviceId: draft.machineId }
            : undefined,
      }
    : draft.modelChoice
      ? { modelChoice: draft.modelChoice }
      : undefined
}

export function useWorkThread(
  threadId: string,
  scope: string,
  account: Account,
  update: (patch: Partial<Draft>, completedId?: string) => void,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const key = [scope, 'thread', threadId]
  const history = useThreadHistory(scope, threadId)
  const view = history.data
  const rows = useMemo(() => (view ? threadMessages(view) : []), [view])
  const { issueId, factoryTaskId, ...projection } = useThreadFactory(
    scope,
    history.error ? undefined : view?.thread,
    'screen',
  )
  const handoff = resolveFactoryHandoff(projection.serverFlow, view?.thread)
  const activity = useFactoryActivity(scope, projection.serverFlow)
  const workerRuns = useMemo(() => projectWorkerRuns(activity.data), [activity.data])
  const refetchActivity = () => void activity.refetch()
  async function invalidateFactory() {
    const tasks: Promise<unknown>[] = [
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({ queryKey: [scope, 'pulls', threadId] }),
      client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
      client.invalidateQueries({ queryKey: [scope, 'directory'] }),
    ]
    if (factoryTaskId) {
      tasks.push(
        client.invalidateQueries({ queryKey: [scope, 'factoryFlow', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryActivity', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryApproval', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryQuestions', factoryTaskId] }),
      )
    }
    if (issueId) tasks.push(client.invalidateQueries({ queryKey: [scope, 'taskPresentation', issueId] }))
    await Promise.all(tasks)
  }

  const log = useRef<HTMLDivElement>(null)
  const { scrollToEnd } = useMessageScroller()
  useThreadRead(scope, history.isFetchedAfterMount && history.isSuccess ? view?.readReceipts : undefined, log)

  const older = useMutation({
    mutationFn: (before: Position) => api.olderThread(threadId, before),
    onSuccess: (page, before) => {
      const current = client.getQueryState<Detail>(key)
      if (current?.status !== 'success' || current.fetchStatus !== 'idle') return
      const next = prepend(current.data!, page, before)
      if (next === current.data) return
      client.setQueryData(key, next)
    },
  })
  const mutationKey = [scope, 'reply', threadId]
  const sending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: ({ requestId, draft, current }: { requestId: string; draft: Draft; current: Detail }) =>
      api.replyToThread(
        threadId,
        account,
        draft.text.trim(),
        requestId,
        current.thread.latestRunId ?? undefined,
        replyChoices(current, draft),
      ),
    onSuccess: async (_, { requestId }) => {
      update(
        {
          text: '',
          submissionId: undefined,
          foremanModel: undefined,
          machineId: undefined,
          modelChoice: undefined,
        },
        requestId,
      )
      scrollToEnd()
      await invalidateFactory()
    },
  })
  const stopKey = (current: Detail) =>
    'stop:' + (current.foreman?.target === 'foreman' ? current.foreman.turnId : current.thread.latestRunId)
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: (current: Detail) => api.stopThread(threadId, current, intents.keyFor(stopKey(current))),
    onSuccess: (_, current) => intents.clear(stopKey(current)),
    onSettled: async () => {
      await invalidateFactory()
    },
  })
  const submitReply = (draft: Draft) => {
    if (!view?.thread.replyAvailable || !view.thread.ownedByCurrentUser || client.isMutating({ mutationKey }))
      return
    stop.reset()
    const requestId = draft.submissionId ?? crypto.randomUUID()
    update({ submissionId: requestId })
    reply.mutate({ requestId, draft, current: view })
  }

  return {
    history,
    view,
    rows,
    projection,
    handoff,
    workerRuns,
    activityError: activity.error,
    refetchActivity,
    invalidateFactory,
    log,
    mutations: [older, sending, reply, stop, submitReply] as const,
  }
}

export type WorkThreadState = ReturnType<typeof useWorkThread>
