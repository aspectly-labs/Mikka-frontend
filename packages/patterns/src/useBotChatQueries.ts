import { useQuery, useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import { api, ApiError, type Chat } from '@mikka/client'

function earlierMetadata<T>(held: Record<string, T>, current: Record<string, T>, page?: Record<string, T>) {
  const merged = { ...current }
  // A refresh can revoke a grant by omitting it. Only add IDs the refresh didn't check.
  for (const id in page) if (!(id in held) && !(id in current)) merged[id] = page[id]
  return merged
}

export function useBotChatQueries(scope: string, botId: string) {
  const client = useQueryClient()
  const queryKey = [scope, 'chat', botId]
  const history = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.history(botId, signal, client.getQueryData<Chat>(queryKey)),
    refetchInterval: (query) => (query.state.data?.deviceTurn ? 1200 : false),
  })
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
      // Join any poll that started without this page's IDs before adding them to future access checks.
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
