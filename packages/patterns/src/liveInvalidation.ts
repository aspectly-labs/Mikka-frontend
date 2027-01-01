import { useEffect } from 'react'
import {
  watchWorkspace,
  type Account,
  type Connection,
  type Chat,
  type Detail,
  type ThreadRow,
  type TaskPage,
} from '@mikka/client'
import type { InfiniteData, Query, QueryClient } from '@tanstack/react-query'

export type WorkspaceLiveEvent = { kind: string; id: string; rev?: number }

const ISSUE_DETAIL_KINDS = new Set(['issue_document', 'issue_members', 'issue_relations', 'issue_threads'])
const MODEL_QUERY_KEYS = [
  'modelOrder',
  'models',
  'threadModels',
  'subscriptions',
  'factoryWorkers',
  'agentProfiles',
  'modelApiKeys',
]
const SETTINGS_QUERY_KEYS = new Set([
  ...MODEL_QUERY_KEYS,
  'personalSettings',
  'workspaceDetail',
  'skills',
  'mcp',
  'workspaceMcp',
  'serviceIdentities',
  'billing',
])
const INTEGRATION_SETTINGS_KEYS = new Set([
  'github',
  'githubIntent',
  'linear',
  'linearTeams',
  'composio',
  'composioCatalog',
  'composioTriggers',
  'telegram',
  'mcp',
  'mcpDetail',
  'mcpCatalog',
])
const FACTORY_TASK_KEYS = new Set(['factoryFlow', 'factoryActivity', 'factoryApproval', 'factoryQuestions'])
const BLUEPRINT_EVENT_KINDS = new Set([
  'factory_task',
  'factory_issue',
  'run',
  'task_run_list',
  'issue_list',
  'pending_actions',
  'bot_list',
  'workspace_settings',
  'device_list',
  'model_settings',
])
const THREAD_RESOURCE_KEYS = new Set([
  'threadFiles',
  'threadMachine',
  'threadMachineDetail',
  'threadChanges',
  'threadGitStatus',
  'threadSummary',
  'threadCost',
])

function matchesThreadEvent(
  event: WorkspaceLiveEvent,
  id: unknown,
  workspace: string,
  detail: Detail | undefined,
) {
  return (
    (event.kind === 'thread' || event.kind === 'run') &&
    (event.id === id ||
      detail?.thread.id === event.id ||
      detail?.thread.threadId === event.id ||
      detail?.thread.latestRunId === event.id ||
      Boolean(detail?.live?.runs.some((r) => r.workspaceId === workspace && r.id === event.id)))
  )
}

function matchesIssueOrFactoryEvent(event: WorkspaceLiveEvent) {
  return (
    event.kind === 'factory_issue' ||
    event.kind === 'run' ||
    event.kind === 'issue_list' ||
    ISSUE_DETAIL_KINDS.has(event.kind)
  )
}

type Directory = InfiniteData<{ items: ThreadRow[] }>
export type TaskList = InfiniteData<Pick<TaskPage, 'workspaceId' | 'live' | 'reset'>>

function covers(live: TaskPage['live'], event: WorkspaceLiveEvent) {
  const held = live?.revisions?.[event.kind + ':' + event.id] ?? 0
  return !!event.rev && Number.isSafeInteger(held) && held >= event.rev
}

function affectsChat(chat: Chat | undefined, events: readonly WorkspaceLiveEvent[]) {
  return events.some((e) => {
    if (e.kind === 'bot_chat' || e.kind === 'coordinator_session') return true
    if (e.kind === 'run' || e.kind === 'thread') {
      const source = chat?.sources[e.id]
      return source === null || source?.kind === 'run'
    }
    if (e.kind === 'factory_issue' && chat) {
      const source = chat.sources[e.id]
      return (
        source === null ||
        source?.kind === 'issue' ||
        Object.values(chat.sources).some((s) => s?.kind === 'run' && s.issue?.id === e.id)
      )
    }
    if (e.kind === 'artifact') return chat?.artifacts[e.id]?.id === e.id
    if (!['issue_document', 'issue_members', 'issue_relations'].includes(e.kind)) return false
    const source = chat?.sources[e.id]
    return source === null || source?.kind === 'issue'
  })
}

function affectsSettings(key: string, workspace: string, events: readonly WorkspaceLiveEvent[]) {
  return events.some(
    (e) =>
      (e.kind === 'device_list' &&
        (MODEL_QUERY_KEYS.includes(key) ||
          key === 'devices' ||
          key === 'factoryWorkers' ||
          key === 'agentProfiles')) ||
      (e.kind === 'workspace_settings' && (!e.id || e.id === workspace)) ||
      (e.kind === 'model_settings' && e.id === workspace && MODEL_QUERY_KEYS.includes(key)) ||
      (e.kind === 'integration_settings' && e.id === workspace && (key === 'mcp' || key === 'skills')) ||
      (key === 'billing' && e.kind === 'hosted_billing' && (!e.id || e.id === workspace)),
  )
}

function affectsTasksQuery(
  client: QueryClient,
  queryKey: readonly unknown[],
  workspace: string,
  events: readonly WorkspaceLiveEvent[],
) {
  const [, key, id] = queryKey
  if (key === 'tasks' && id && events.some((e) => e.id === id && ISSUE_DETAIL_KINDS.has(e.kind))) return true
  if (key === 'tasks' && events.some((event) => event.kind === 'factory_task')) return true
  const list = key === 'tasks' && id === 'list' ? client.getQueryData<TaskList>(queryKey) : undefined
  return events.some((event) => {
    if (event.kind !== 'issue_list') return event.kind === 'workspace_settings'
    if (!list?.pages.length || list.pages.length !== list.pageParams.length) return true
    return list.pages.some(
      (page) => page?.workspaceId !== workspace || page.reset || !covers(page.live, event),
    )
  })
}

function affectsThreadOrResource(
  client: QueryClient,
  queryKey: readonly unknown[],
  workspace: string,
  events: readonly WorkspaceLiveEvent[],
) {
  const [scope, key, id] = queryKey
  const thread = client.getQueryData<Detail>([scope, 'thread', id])
  if (typeof key === 'string' && THREAD_RESOURCE_KEYS.has(key)) {
    const detail =
      thread ??
      client
        .getQueriesData<Detail>({ queryKey: [scope, 'thread'] })
        .find(
          ([, d]) =>
            d?.thread.latestRunId === id ||
            d?.live?.runs.some((r) => r.workspaceId === workspace && r.id === id),
        )?.[1]
    return events.some(
      (e) =>
        matchesThreadEvent(e, id, workspace, detail) ||
        ((key === 'threadChanges' || key === 'threadGitStatus') && e.kind === 'pull_request_status'),
    )
  }
  const issue =
    thread?.thread.issueId ??
    client
      .getQueriesData<Directory>({ queryKey: [scope, 'directory'] })
      .flatMap(([, list]) => list?.pages ?? [])
      .flatMap((page) => page.items)
      .find((row) => row.threadId === id)?.issueId
  const taskId = thread?.thread.factoryTaskId
  return events.some(
    (e) =>
      (key === 'pulls' && e.kind === 'pull_request_status') ||
      (key === 'thread' &&
        thread?.thread.quota?.paused &&
        e.kind === 'model_settings' &&
        e.id === workspace) ||
      (key === 'thread' && e.kind === 'factory_task' && Boolean(taskId && e.id === taskId)) ||
      (key === 'thread' &&
        (!issue || e.id === issue) &&
        (e.kind === 'factory_issue' || ISSUE_DETAIL_KINDS.has(e.kind))) ||
      (matchesThreadEvent(e, id, workspace, thread) && (key !== 'thread' || !covers(thread?.live, e))),
  )
}

function affectsArtifactOrBilling(
  key: string,
  id: unknown,
  workspace: string,
  events: readonly WorkspaceLiveEvent[],
) {
  if (key === 'usage')
    return events.some(
      (e) =>
        (e.kind === 'hosted_billing' || e.kind === 'workspace_settings') && (!e.id || e.id === workspace),
    )
  if (key === 'artifact' || key === 'artifactText')
    return events.some((e) => e.kind === 'artifact' && (!id || !e.id || e.id === id))
  if (key === 'runArtifacts')
    return events.some((e) => e.kind === 'artifact' || (e.kind === 'run' && (!id || !e.id || e.id === id)))
  if (key === 'pullDetail')
    return events.some((e) => e.kind === 'pull_request_status' || e.kind === 'run' || e.kind === 'thread')
  return undefined
}

function affectsDirectory(
  client: QueryClient,
  queryKey: readonly unknown[],
  events: readonly WorkspaceLiveEvent[],
) {
  const [scope] = queryKey
  const rows = client.getQueryData<Directory>(queryKey)
  const open = client.getQueriesData<Detail>({ queryKey: [scope, 'thread'], type: 'active' })
  return events.some(
    (e) =>
      // Directory rows have no Factory task ID. A Thread without an issue
      // receives only factory_task, and a status change can move it into a filtered list.
      [
        'thread_list',
        'run',
        'task_run_list',
        'factory_task',
        'factory_issue',
        'pull_request_status',
      ].includes(e.kind) ||
      (e.kind === 'issue_document' &&
        (open.some(([, d]) => d?.thread.issueId === e.id) ||
          rows?.pages.some((page) => page.items.some((row) => row.issueId === e.id)))),
  )
}

function affectsQuery(
  client: QueryClient,
  queryKey: readonly unknown[],
  workspace: string,
  events: readonly WorkspaceLiveEvent[],
) {
  const [, key, id] = queryKey
  if (typeof key !== 'string') return false
  if (!events.length) return true
  const direct = affectsArtifactOrBilling(key, id, workspace, events)
  if (direct !== undefined) return direct
  if (key === 'inbox')
    return events.some((e) =>
      [
        'issue_list',
        'pending_actions',
        'thread_list',
        'task_run_list',
        'bot_chat_list',
        'bot_chat',
        'factory_task',
      ].includes(e.kind),
    )
  if (key === 'suggestions')
    return events.some(
      (e) => e.kind === 'pending_actions' || (e.kind === 'integration_settings' && e.id === workspace),
    )
  if (key === 'devices') return events.some((e) => e.kind === 'device_list')
  if (key === 'tasks' || key === 'states') return affectsTasksQuery(client, queryKey, workspace, events)
  if (key === 'schedules' || key === 'automationDetail' || key === 'automationBatches')
    return events.some((e) => e.kind === 'schedule_list')
  if (key === 'automationHistory')
    return events.some((e) => ['schedule_list', 'task_run_list', 'issue_list'].includes(e.kind))
  if (key === 'issueThreads')
    return events.some(
      (e) =>
        (e.kind === 'issue_threads' && (!id || !e.id || e.id === id)) ||
        ['issue_list', 'run', 'thread_list', 'task_run_list'].includes(e.kind),
    )
  if (key === 'environmentSnapshot' || key === 'environmentInstructions')
    return events.some(
      (e) =>
        e.kind === 'workspace_settings' || (key === 'environmentSnapshot' && e.kind === 'computer_state'),
    )
  if (INTEGRATION_SETTINGS_KEYS.has(key))
    return (
      events.some((e) => e.kind === 'integration_settings' && e.id === workspace) ||
      ((key === 'mcp' || key === 'mcpDetail') && affectsSettings('mcp', workspace, events))
    )
  if (key === 'slack' || key === 'slackChannels')
    return events.some((e) => e.kind === 'workspace_settings' && e.id === workspace)
  if (SETTINGS_QUERY_KEYS.has(key)) return affectsSettings(key, workspace, events)
  if (key === 'directory') return affectsDirectory(client, queryKey, events)
  if (key === 'environments')
    return events.some(
      (e) =>
        e.kind === 'bot_list' ||
        e.kind === 'workspace_settings' ||
        (e.kind === 'integration_settings' && e.id === workspace),
    )
  if (key === 'bots' || key === 'archivedBots' || key === 'botDetail')
    return events.some((e) => e.kind === 'bot_list' || e.kind === 'workspace_settings')
  // The server returns Bot availability with history, separately from the model menu.
  if (key === 'chat')
    return (
      affectsSettings('models', workspace, events) || affectsChat(client.getQueryData<Chat>(queryKey), events)
    )
  if (key === 'factoryBlueprints') return events.some((e) => BLUEPRINT_EVENT_KINDS.has(e.kind))
  if (FACTORY_TASK_KEYS.has(key))
    return events.some(
      (e) => (e.kind === 'factory_task' && (!id || !e.id || e.id === id)) || matchesIssueOrFactoryEvent(e),
    )
  if (key === 'taskPresentation')
    return events.some(
      (e) =>
        ((e.kind === 'factory_issue' || ISSUE_DETAIL_KINDS.has(e.kind)) && (!id || !e.id || e.id === id)) ||
        ['factory_task', 'run', 'issue_list'].includes(e.kind),
    )
  if (key !== 'thread' && key !== 'pulls' && !THREAD_RESOURCE_KEYS.has(key)) return false
  return affectsThreadOrResource(client, queryKey, workspace, events)
}

export function refreshWorkspaceQueries(
  client: QueryClient,
  scope: string,
  workspace: string,
  events: readonly WorkspaceLiveEvent[],
) {
  const restart = new Set<Query>()
  const refresh = new Set<Query>()
  for (const query of client.getQueryCache().findAll({ queryKey: [scope] })) {
    if (!affectsQuery(client, query.queryKey, workspace, events)) continue
    // Invalidation reuses an in-flight first read. Hidden threads must also drop stale titles.
    if (query.state.data === undefined || (query.queryKey[1] === 'thread' && !query.isActive()))
      restart.add(query)
    else refresh.add(query)
  }
  return Promise.all([
    client.resetQueries({ predicate: (q) => restart.has(q) }),
    client.invalidateQueries({ predicate: (q) => refresh.has(q) }),
  ])
}

export function useWorkspaceLiveSync(
  scope: string,
  account: Account,
  client: QueryClient,
  connect: (status: Connection) => void,
) {
  const workspace = account.workspace.id
  const home = account.accounts[0].choices.find((choice) => choice.kind === 'personal')?.id
  useEffect(() => {
    let liveStatus: Connection = 'connecting'
    const refreshAccount = () => void client.invalidateQueries({ queryKey: ['account'] })
    function membership(events: WorkspaceLiveEvent[]) {
      if (events.some((e) => e.kind === 'workspace_settings' && e.id === home)) refreshAccount()
    }
    const stop = watchWorkspace(
      workspace,
      (events) => {
        if (workspace === home) membership(events)
        return refreshWorkspaceQueries(client, scope, workspace, events)
      },
      (status) => {
        liveStatus = status
        connect(status)
      },
    )
    // Suspended members only get the personal notification, and local devices live on the personal channel.
    let missedDevices = false
    const stopHome =
      home && home !== workspace
        ? watchWorkspace(
            home,
            (events) => {
              membership(events)
              const deviceEvents = events.filter((e) => e.kind === 'device_list')
              if (deviceEvents.length) return refreshWorkspaceQueries(client, scope, workspace, deviceEvents)
            },
            (status) => {
              if (status === 'connected' || status === 'unavailable') refreshAccount()
              if (status === 'offline') missedDevices = true
              if (status === 'connected' && missedDevices) {
                missedDevices = false
                void refreshWorkspaceQueries(client, scope, workspace, [{ kind: 'device_list', id: home }])
              }
            },
          )
        : undefined
    // Refetch on window focus only when live push is unavailable (never poll).
    const onFocus = () => {
      if (liveStatus === 'unavailable' && globalThis.document?.visibilityState !== 'hidden') {
        void refreshWorkspaceQueries(client, scope, workspace, [])
      }
    }
    globalThis.window?.addEventListener('focus', onFocus)
    return () => {
      globalThis.window?.removeEventListener('focus', onFocus)
      stop()
      stopHome?.()
    }
  }, [workspace, home, scope, client, connect])
}
