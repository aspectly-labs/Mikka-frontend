import { useEffect, useMemo, useRef } from 'react'
import { threadQuery } from './conversationQueries'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  prepend,
  threadMessages,
  type Account,
  type Detail,
  type Position,
} from '@mikka/client'
import type { Draft } from './Composer'
import { clearedReply } from './replyDraft'
import { useFactoryActivity, useThreadFactory } from './FactoryFlow'
import { ACTIVE_THREAD_STATUSES, projectWorkerRuns, resolveFactoryHandoff } from './FactoryProjection'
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

function nativeInputs(thread: Detail['thread'] | undefined, scope: string, account: Account) {
  if (!thread?.ownedByCurrentUser || !thread.latestRunId || !thread.inputRequests?.length) return
  return {
    scope,
    account,
    threadId: thread.threadId,
    runId: thread.latestRunId,
    requests: thread.inputRequests,
  }
}

function replyAction({ thread, foreman, delivery }: Detail): 'send' | 'steer' | 'queue' | undefined {
  if (!thread.ownedByCurrentUser || !thread.replyAvailable || thread.stopping) return
  const working = ACTIVE_THREAD_STATUSES.has(thread.status)
  if (!foreman) return working ? 'steer' : 'send'
  if (foreman.target === 'foreman') return !working && thread.detail.botId ? 'send' : undefined
  if (!thread.latestRunId || thread.question === 'resuming') return
  if (thread.question === 'waiting' || thread.status === 'waiting_input') return 'send'
  if (working && delivery?.modes.includes('queue')) return 'queue'
}

function quotaForAccount(view: Detail | undefined, account: Account) {
  if (!view) return
  const { thread, live } = view
  const paused = thread.quota?.paused
  if (
    paused &&
    thread.ownedByCurrentUser &&
    thread.status === 'paused' &&
    !thread.stopRequestedAt &&
    thread.latestRunId === paused.runId &&
    live?.viewerId === account.currentAccountId &&
    live.runs.some((run) => run.id === paused.runId && run.workspaceId === account.workspace.id)
  )
    return paused
}

export function threadFailure(t: (key: string, opts?: { ns?: string }) => string, thread: Detail['thread']) {
  switch (thread.error) {
    case 'executionAccountUnavailable':
      return t('Execution account unavailable. Reconnect or select an account.')
    case 'threadModelUnavailable':
      return t('Model unavailable')
    case 'agentHarnessMissing':
      return t('The selected agent is not installed on this device.', { ns: 'common' })
    case 'agentNoDevice':
    case 'executionPlaceInvalid':
      return t('Device unavailable')
    case 'coordinatorUnavailable':
      return t('This bot cannot send messages right now.')
    case 'modelRouteDenied':
      return t(
        'This workspace cannot use the selected model. Check your model settings or choose another model in a new thread.',
      )
    case 'modelPolicyRevoked':
    case 'modelPrincipalUnavailable':
      return t('Model access was withdrawn. Ask a workspace admin to restore access before retrying.')
    case 'modelRegionUnverified':
      return t('The model’s data region could not be verified. Choose a model approved for this workspace.')
    case 'modelPolicyInvalid':
      return t('A workspace admin needs to check the model policy before this thread can run.')
    default:
      return thread.failureDetails?.providerMessage?.trim() || thread.error?.trim()
  }
}

type StopTarget = Parameters<typeof api.stopThread>[1]
export function stopTarget(view?: Detail): StopTarget | undefined {
  if (!view?.thread.ownedByCurrentUser) return
  if (view.thread.inputRequests?.length && view.thread.latestRunId)
    return { expectedLatestRunId: view.thread.latestRunId }
  if (!ACTIVE_THREAD_STATUSES.has(view.thread.status)) return
  if (view.foreman?.target === 'foreman') {
    if (view.foreman.turnId) return { expectedTurnId: view.foreman.turnId }
  } else if (view.thread.latestRunId) return { expectedLatestRunId: view.thread.latestRunId }
}

function useStopThread(threadId: string, reset: () => void, refresh: () => Promise<void>) {
  const intents = useIntentKey()
  const key = (target: StopTarget) => 'stop:' + JSON.stringify(target)
  return useMutation({
    networkMode: 'always',
    onMutate: reset,
    mutationFn: (target: StopTarget) => api.stopThread(threadId, target, intents.keyFor(key(target))),
    onSuccess: (_, target) => intents.clear(key(target)),
    onSettled: refresh,
  })
}

function replyChoices(current: Detail, draft: Draft): Parameters<typeof api.replyToThread>[5] {
  if (current.foreman?.target === 'worker')
    return replyAction(current) === 'queue' ? { delivery: 'queue' } : undefined
  return current.foreman?.target === 'foreman'
    ? {
        expectedTurnId: current.foreman.turnId,
        foremanModel: draft.foremanModel,
        workerModel: draft.modelChoice,
      }
    : draft.modelChoice
      ? { modelChoice: draft.modelChoice }
      : undefined
}

function useThreadQueue(
  account: Account,
  current: Detail | undefined,
  mutationKey: string[],
  refresh: () => Promise<void>,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  type Change = Parameters<typeof api.changeQueuedThreadReply>[1]
  const intent = ({ action, runId, messageId }: Change) => [action, runId, messageId].join(':')
  const change = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: (input: Change) => api.changeQueuedThreadReply(account, input, intents.keyFor(intent(input))),
    onSuccess: (_, input) => intents.clear(intent(input)),
    onSettled: refresh,
  })
  const apply = (messageId: string, action: Change['action']) => {
    const runId = current?.thread.latestRunId
    const item = current?.delivery?.queued.find((m) => m.id === messageId)
    if (!runId || item?.status !== 'queued' || client.isMutating({ mutationKey })) return
    if (action === 'sendNow' && (!current.delivery?.modes.includes('steer') || !item.canSendNow)) return
    change.mutate({ issueId: current.thread.issueId, runId, messageId, action })
  }
  return {
    change,
    items: current?.delivery?.queued ?? [],
    onCancel: (id: string) => apply(id, 'cancel'),
    onSteerNow: current?.delivery?.modes.includes('steer') ? (id: string) => apply(id, 'sendNow') : undefined,
  }
}

export function useWorkThread(
  threadId: string,
  scope: string,
  account: Account,
  update: (patch: Partial<Draft>, completedId?: string) => void,
) {
  const client = useQueryClient()
  const key = [scope, 'thread', threadId]
  const history = useQuery(threadQuery(scope, threadId))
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
    onMutate: () => client.getQueryCache().find<Detail>({ queryKey: key }),
    mutationFn: (before: Position | string) => api.olderThread(threadId, before),
    onSuccess: (page, before, held) => {
      const current = held?.state
      if (current?.status !== 'success' || current !== client.getQueryState(key)) return
      const next = prepend(current.data!, page, before)
      if (next !== current.data) client.setQueryData(key, next)
    },
  })
  const mutationKey = [scope, 'reply', threadId]
  const sending = useIsMutating({ mutationKey }) > 0
  const action = view && replyAction(view)
  const queue = useThreadQueue(account, action === 'queue' ? view : undefined, mutationKey, invalidateFactory)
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
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'threadReplaced') return invalidateFactory()
    },
    onSuccess: async (_, { requestId }) => {
      update(clearedReply, requestId)
      scrollToEnd()
      await invalidateFactory()
    },
  })
  const stop = useStopThread(
    threadId,
    () => {
      reply.reset()
      queue.change.reset()
    },
    invalidateFactory,
  )
  const submitReply = (draft: Draft) => {
    if (!view || !action || client.isMutating({ mutationKey })) return
    queue.change.reset()
    stop.reset()
    const requestId = draft.submissionId ?? crypto.randomUUID()
    update({ submissionId: requestId })
    reply.mutate({ requestId, draft, current: view })
  }

  const paused = quotaForAccount(view, account)
  return {
    history,
    quota: paused && { paused, scope, refresh: invalidateFactory, waiting: history.isFetching },
    action,
    stopTarget: stopTarget(view),
    native: nativeInputs(view?.thread, scope, account),
    queue,
    view,
    rows,
    projection,
    handoff,
    workerRuns,
    activityError: activity.error,
    refetchActivity: () => void activity.refetch(),
    invalidateFactory,
    log,
    mutations: [older, sending, reply, stop, submitReply] as const,
  }
}

export type WorkThreadState = ReturnType<typeof useWorkThread>
