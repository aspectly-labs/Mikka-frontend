import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, prepend, threadMessages, type Account, type Detail, type Position } from '@mikka/client'
import type { Draft } from './Composer'
import { extractStandaloneDiffChunks } from './ContextPanel'
import { useThreadFactory } from './FactoryFlow'
import { projectWorkerRuns, resolveFactoryHandoff } from './FactoryProjection'
import { useIntentKey } from './controls'

function useThreadScroll(rows: ReturnType<typeof threadMessages>) {
  const pin = useRef(true)
  const [pinned, setPinned] = useState(true)
  const jumping = useRef(false)
  const lastScrollTop = useRef(0)
  const log = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!log.current) return
    if (anchor.current !== null) {
      log.current.scrollTop = log.current.scrollHeight - anchor.current
      anchor.current = null
    } else if (pin.current) log.current.scrollTop = log.current.scrollHeight
  }, [rows])
  const onScroll = (el: HTMLDivElement) => {
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (el.scrollTop < lastScrollTop.current) jumping.current = false
    lastScrollTop.current = el.scrollTop
    if (atBottom) jumping.current = false
    if (!jumping.current) {
      pin.current = atBottom
      setPinned(atBottom)
    }
  }
  const jumpToBottom = () => {
    jumping.current = true
    pin.current = true
    const el = log.current
    if (el) {
      if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      else el.scrollTop = el.scrollHeight
    }
  }
  return [log, anchor, pin, pinned, setPinned, onScroll, jumpToBottom] as const
}

type ThreadScrollTuple = ReturnType<typeof useThreadScroll>

function useThreadRead(scope: string, receipts: Detail['readReceipts'], scroll: ThreadScrollTuple) {
  const [log, , , pinned] = scroll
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
  const pending = pinned && unread !== acknowledged ? unread : undefined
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

export function useWorkThread(
  threadId: string,
  scope: string,
  account: Account,
  update: (patch: Partial<Draft>, completedId?: string) => void,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const key = [scope, 'thread', threadId]
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.thread(threadId, client.getQueryData<Detail>(key), signal),
  })
  const view = history.data
  const rows = useMemo(() => (view ? threadMessages(view) : []), [view])
  const standaloneDiffs = useMemo(() => (view ? extractStandaloneDiffChunks(view) : []), [view])
  const { issueId, factoryTaskId, ...projection } = useThreadFactory(
    scope,
    history.error ? undefined : view?.thread,
    'screen',
  )
  const handoff = resolveFactoryHandoff(projection.serverFlow, view?.thread)
  const activity = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: !!projection.serverFlow && !!factoryTaskId,
    retry: false,
  })
  const workerRuns = useMemo(
    () => projectWorkerRuns(activity.error ? null : activity.data),
    [activity.error, activity.data],
  )
  const refetchActivity = () => void activity.refetch()
  async function invalidateFactory() {
    const tasks: Promise<unknown>[] = [
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({ queryKey: [scope, 'pulls', threadId] }),
      client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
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

  const scroll = useThreadScroll(rows)
  useThreadRead(
    scope,
    history.isFetchedAfterMount && history.isSuccess ? view?.readReceipts : undefined,
    scroll,
  )

  const [log, anchor, pin, , setPinned] = scroll
  const older = useMutation({
    mutationFn: (before: Position) => api.olderThread(threadId, before),
    onSuccess: (page, before) => {
      const current = client.getQueryState<Detail>(key)
      if (current?.status !== 'success' || current.fetchStatus !== 'idle') return
      const next = prepend(current.data!, page, before)
      if (next === current.data) return
      if (log.current) anchor.current = log.current.scrollHeight - log.current.scrollTop
      client.setQueryData(key, next)
    },
  })
  const mutationKey = [scope, 'reply', threadId]
  const sending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: ({ requestId, text }: { requestId: string; text: string }) =>
      api.replyToThread(threadId, account, text, requestId),
    onSuccess: async (_, { requestId }) => {
      update({ text: '', submissionId: undefined }, requestId)
      pin.current = true
      setPinned(true)
      await invalidateFactory()
    },
  })
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: (current: Detail) =>
      api.stopThread(threadId, current, intents.keyFor('stop:' + current.thread.latestRunId)),
    onSuccess: (_, current) => intents.clear('stop:' + current.thread.latestRunId),
    onSettled: async () => {
      await invalidateFactory()
    },
  })
  const submitReply = (draft: Draft) => {
    if (client.isMutating({ mutationKey })) return
    stop.reset()
    const requestId = draft.submissionId ?? crypto.randomUUID()
    update({ submissionId: requestId })
    reply.mutate({ requestId, text: draft.text.trim() })
  }

  return {
    history,
    view,
    rows,
    standaloneDiffs,
    projection,
    handoff,
    workerRuns,
    activityError: activity.error,
    refetchActivity,
    invalidateFactory,
    scroll,
    mutations: [older, sending, reply, stop, submitReply] as const,
  }
}

export type WorkThreadState = ReturnType<typeof useWorkThread>
