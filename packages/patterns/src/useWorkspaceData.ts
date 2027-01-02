import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Bot } from '@mikka/client'
import { automationQuery, taskQuery, threadQuery } from './conversationQueries'
import { factoryList } from './factoryIdentity'
import { resolveActiveFactory, taskFactory } from './desktopMenuCommands'
import { carriesFactory, selectedScope } from './workspaceRoutes'
import { linkId } from './viewNavigation'
import type { Draft } from './Composer'

// Resolve the URL against the server before reading a tab group, browsing
// the directory or saving the selected Factory. The thread pane owns the
// history read. Deep links share their one detail query with the drawer.
export function useWorkspaceTarget(
  scope: string,
  workspace: string,
  view: string,
  search: Record<string, unknown>,
  stored: string | null,
  bots: Bot[],
  ready: boolean,
  homeBot?: Bot,
  draft?: Draft,
) {
  const threadId = view.startsWith('thread:') ? view.slice(7) : undefined
  const thread = useQuery({ ...threadQuery(scope, threadId), enabled: false })
  const issue = view === 'tasks' ? linkId(search.issue) : undefined
  const task = useQuery({ ...taskQuery(scope, issue), enabled: !!issue && ready })
  const automation = view === 'automations' ? linkId(search.automation) : undefined
  const detail = useQuery({
    ...automationQuery(scope, workspace, automation),
    enabled: !!automation && ready,
  })
  const requested = carriesFactory(view) ? selectedScope(search.factory) : undefined
  let entry = issue && task.isSuccess ? taskFactory(task.data.issue.botIds, requested) : requested
  if (automation && detail.isSuccess && detail.data.automation) {
    const target = detail.data.automation.definition.task
    const bot = target?.kind === 'dispatch_task' ? linkId(target.botId) : undefined
    // Shared automations can point at someone else's Bot. Open those
    // and unassigned personal schedules in workspace Home.
    entry = bots.find((b) => b.id === bot)?.id ?? 'home'
  }
  const bound = threadId
    ? thread.isSuccess
      ? (thread.data.thread.detail.botId ?? null)
      : undefined
    : (draft?.pendingStart?.botId ?? draft?.factoryId)
  const resolved = resolveActiveFactory(entry ?? stored, bots, !ready, homeBot, view, bound)
  const resolvingDetail = !!(issue && !task.isSuccess) || !!(automation && detail.isPending)
  const missing = view.startsWith('bot:')
    ? !resolved.activeFactoryBot
    : !threadId && bound === undefined && !!entry && entry !== 'home' && entry !== resolved.activeFactoryId
  const transientFactory = Boolean(threadId && thread.isSuccess && !thread.data.thread.ownedByCurrentUser)
  return {
    ...resolved,
    factoryResolving: !ready || resolved.factoryResolving || resolvingDetail || missing,
    factoryMissing: ready && !resolvingDetail && missing,
    transientFactory,
    issue,
    automation,
    task,
  }
}

export function environmentsQuery(scope: string, workspace: string) {
  return {
    queryKey: [scope, 'environments'] as const,
    queryFn: ({ signal }: { signal: AbortSignal }) => api.environments(workspace, signal),
  }
}

export function useWorkspaceData(scope: string, account: Account, active: string) {
  const workspace = account.workspace.id
  const bots = useQuery({
    queryKey: [scope, 'bots'],
    queryFn: ({ signal }) => api.bots(workspace, signal),
  })
  const environments = useQuery(environmentsQuery(scope, workspace))
  const list = useMemo(() => (bots.error ? [] : (bots.data ?? [])), [bots.error, bots.data])
  const factories = useMemo(() => factoryList(list, account.workspace.name), [list, account.workspace.name])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const threadId = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  const homeFactory = factories.find((factory) => factory.id === homeBot?.id)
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
    chatKey,
  }
}
