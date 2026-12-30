import { skipToken, type QueryFunctionContext } from '@tanstack/react-query'
import { api, type Chat, type Detail } from '@mikka/client'

// Passive panes only observe these queries. They share the owner's reader so
// invalidation can still refresh the same history regardless of mount order.
export function threadQuery(scope: string, id?: string | null) {
  const queryKey = [scope, 'thread', id]
  return {
    queryKey,
    queryFn: id
      ? ({ client, signal }: QueryFunctionContext) =>
          api.thread(id, () => client.getQueryData<Detail>(queryKey), signal)
      : skipToken,
  } as const
}

export function taskQuery(scope: string, id?: string) {
  return {
    queryKey: [scope, 'tasks', id],
    queryFn: id ? ({ signal }: QueryFunctionContext) => api.taskDetail(id, signal) : skipToken,
  } as const
}

export function automationQuery(scope: string, workspace: string, id?: string) {
  return {
    queryKey: [scope, 'automationDetail', id],
    queryFn: id
      ? ({ signal }: QueryFunctionContext) => api.automationDetail(id, workspace, signal)
      : skipToken,
    retry: false,
    gcTime: 0,
  } as const
}

export function chatQuery<T extends string | undefined>(scope: string, id: T) {
  const queryKey = [scope, 'chat', id]
  return {
    queryKey,
    queryFn: id
      ? ({ client, signal }: QueryFunctionContext) =>
          api.history(id, signal, client.getQueryData<Chat>(queryKey))
      : skipToken,
  } as const
}
