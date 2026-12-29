import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Detail } from '@mikka/client'
import { factoryList } from './factoryIdentity'

export function useWorkspaceData(scope: string, account: Account, active: string, tabs: string[]) {
  const workspace = account.workspace.id
  const bots = useQuery({
    queryKey: [scope, 'bots'],
    queryFn: ({ signal }) => api.bots(workspace, signal),
  })
  const environments = useQuery({
    queryKey: [scope, 'environments'],
    queryFn: ({ signal }) => api.environments(workspace, signal),
  })
  const list = useMemo(() => (bots.error ? [] : (bots.data ?? [])), [bots.error, bots.data])
  const factories = useMemo(() => factoryList(list, account.workspace.name), [list, account.workspace.name])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const threadId = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  // Observe the same detail entry as WorkThread. Do not issue a second read
  // or let a previously selected Factory supply a deep link's scope.
  const thread = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const threadFactoryId = thread.isPending
    ? undefined
    : thread.isError
      ? null
      : (thread.data.thread.detail.botId ?? null)
  const homeFactory = factories.find((factory) => factory.id === homeBot?.id)
  const client = useQueryClient()
  // A restored tab may be outside this Factory's recent list. Ask for titles
  // only for cold tabs, never mount their history, live stream or work area.
  const coldThreads = tabs
    .filter((tab) => tab !== active && tab.startsWith('thread:'))
    .map((tab) => tab.slice(7))
    .filter((id) => !client.getQueryData<Detail>([scope, 'thread', id]))
    .sort()
  const titles = useQuery({
    queryKey: [scope, 'threadTitles', coldThreads],
    queryFn: ({ signal }) => api.threadTitles(coldThreads, signal),
    enabled: coldThreads.length > 0,
    staleTime: 30_000,
    retry: false,
  })
  return {
    bots,
    environments,
    list,
    factories,
    envs,
    homeBot,
    homeFactory,
    bot,
    threadId,
    threadFactoryId,
    threadTitles: titles.isSuccess ? titles.data : undefined,
    chatKey,
  }
}
