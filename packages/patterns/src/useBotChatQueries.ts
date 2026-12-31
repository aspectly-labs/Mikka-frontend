import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient, useInfiniteQuery, useMutation } from '@tanstack/react-query'
import {
  api,
  ApiError,
  EMPTY_STREAM,
  follow,
  send,
  type Chat,
  type StreamSnapshot,
  type Submission,
} from '@mikka/client'
import { useMessageScroller } from './ai-elements/chat'
import type { Draft } from './Composer'
import { useIntentKey } from './controls'
import { chatQuery } from './conversationQueries'
import { clearedReply } from './replyDraft'

export type ChatTurn = Submission & { local: boolean }

function earlierMetadata<T>(held: Record<string, T>, current: Record<string, T>, page?: Record<string, T>) {
  const merged = { ...current }
  // A refresh can revoke a grant by omitting it. Only add IDs the refresh didn't check.
  for (const id in page) if (!(id in held) && !(id in current)) merged[id] = page[id]
  return merged
}

export function useBotChatQueries(scope: string, botId: string) {
  const client = useQueryClient()
  const query = chatQuery(scope, botId)
  const { queryKey } = query
  const history = useQuery(query)
  const denied = history.error instanceof ApiError && [401, 403].includes(history.error.status)
  const chat = denied ? undefined : history.data
  const before = chat?.historyBefore
  const older = useInfiniteQuery({
    queryKey: [scope, 'older', botId, before],
    initialPageParam: before ?? 0,
    enabled: false,
    queryFn: async ({ pageParam, signal, queryKey: olderKey }) => {
      const held = client.getQueryData<Chat>(queryKey)
      const { sources, artifacts, ...page } = await api.older(botId, pageParam, signal)
      // Join any refresh that started without this page's IDs before adding them to future access checks.
      while (!signal.aborted && client.isFetching({ queryKey, exact: true }))
        await history.refetch({ cancelRefetch: false })
      signal.throwIfAborted()
      const current = client.getQueryState<Chat>(queryKey)
      if (!held || current?.status !== 'success' || !current.data || current.data.historyBefore !== before) {
        // History owns its error. Discard the page so retry doesn't restore it or a stale denial.
        await client.cancelQueries({ queryKey: olderKey, exact: true })
        return page
      }
      client.setQueryData(queryKey, {
        ...current.data,
        sources: earlierMetadata(held.sources, current.data.sources, sources),
        artifacts: earlierMetadata(held.artifacts, current.data.artifacts, artifacts),
      })
      return page
    },
    getNextPageParam: (page) => page.historyBefore ?? undefined,
  })
  const commands = useQuery({
    queryKey: [scope, 'commands', botId],
    queryFn: ({ signal }) => api.commands(botId, signal),
  })
  return [queryKey, history, chat, before, older, commands] as const
}

export function useBotChatTurn(
  botId: string,
  queryKey: string[],
  refetchHistory: () => Promise<unknown>,
  active: Chat['deviceTurn'],
  update: (patch: Partial<Draft>, completedId?: string) => void,
) {
  const { scrollToEnd } = useMessageScroller()
  const client = useQueryClient()
  const intents = useIntentKey()
  const [stream, setStream] = useState<StreamSnapshot>(EMPTY_STREAM)
  const [pending, setPending] = useState<ChatTurn>()
  const [failed, setFailed] = useState<ChatTurn>()
  const [admitting, setAdmitting] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const turn = useMutation({
    networkMode: 'always',
    mutationFn: async (input: ChatTurn) => {
      const session = new AbortController()
      controller.current = session
      let accepted = false
      try {
        const delivery = input.local
          ? await api
              .startThread({
                surface: 'bot',
                botId: input.botId,
                requestId: input.id,
                expectedOwnerId: input.owner,
                expectedWorkspaceId: input.workspace,
                expectedQuestionId: input.expectedQuestionId,
                message: input.text,
                foremanModel: { id: input.expectedModelId },
              })
              .then(() => null)
          : await send(input, AbortSignal.any([session.signal, AbortSignal.timeout(45000)]))
        accepted = true
        // Admission can finish after the tab closes. Clear only the submitted draft.
        update(clearedReply, input.id)
        // Device Stop needs the attempt ID from the first history refresh.
        if (delivery && !session.signal.aborted) {
          setAdmitting(false)
          await follow(delivery, session.signal, setStream)
        }
      } catch (error) {
        if (!accepted && !session.signal.aborted) setFailed(input)
        if (!session.signal.aborted) throw error
      } finally {
        controller.current = null
        await client.invalidateQueries({ queryKey })
      }
    },
    onSettled: () => {
      setAdmitting(false)
      setPending(undefined)
      setStream(EMPTY_STREAM)
    },
  })
  function submit(input: ChatTurn) {
    if (turn.isPending || controller.current) return
    setFailed(undefined)
    scrollToEnd()
    setAdmitting(true)
    update({ submissionId: input.id, foremanModel: { id: input.expectedModelId } })
    setPending(input)
    turn.mutate(input)
  }
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: () =>
      active
        ? api.stopDeviceTurn(active, intents.keyFor('stop:' + active.attemptId))
        : api.stop(botId, intents.keyFor('stop:' + botId)),
    onSuccess: async (result) => {
      intents.clear('stop:' + (active?.attemptId ?? botId))
      if (result.stopped) controller.current?.abort()
      await refetchHistory()
    },
  })
  const retry = useMutation({
    networkMode: 'always',
    mutationFn: () => api.retry(botId, intents.keyFor('retry:' + botId)),
    onSuccess: async () => {
      intents.clear('retry:' + botId)
      turn.reset()
      await refetchHistory()
    },
  })
  return [stream, pending, failed, setFailed, admitting, turn, submit, stop, retry] as const
}
