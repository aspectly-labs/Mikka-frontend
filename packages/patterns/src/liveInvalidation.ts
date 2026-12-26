import { useEffect } from 'react'
import {
  watchWorkspace,
  type Connection,
  type Chat,
  type Detail,
  type ThreadRow,
  type TaskPage,
} from '@mikka/client'
import type { InfiniteData, QueryClient } from '@tanstack/react-query'

export type WorkspaceLiveEvent = { kind: string; id: string; rev?: number }

const ISSUE_DETAIL_KINDS = new Set(['issue_document', 'issue_members', 'issue_relations', 'issue_threads'])
const SETTINGS_QUERY_KEYS = new Set([
  'modelOrder',
  'personalSettings',
  'subscriptions',
  'workspaceDetail',
  'skills',
  'mcp',
  'billing',
])
const FACTORY_TASK_KEYS = new Set(['factoryFlow', 'factoryActivity', 'factoryApproval', 'factoryQuestions'])
const THREAD_RESOURCE_KEYS = new Set([
  'threadFiles',
  'threadMachine',
  'threadMachineDetail',
  'threadChanges',
  'threadGitStatus',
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
    event.kind === 'thread' ||
    event.kind === 'run' ||
    event.kind === 'issue_list' ||
    ISSUE_DETAIL_KINDS.has(event.kind)
  )
}

export type TaskList = InfiniteData<Pick<TaskPage, 'workspaceId' | 'live' | 'reset'>>

function covers(live: TaskPage['live'], event: WorkspaceLiveEvent) {
  const held = live?.revisions?.[event.kind + ':' + event.id] ?? 0
  return !!event.rev && Number.isSafeInteger(held) && held >= event.rev
}

export function shouldInvalidateWorkspaceQuery({
  queryKey,
  scope,
  workspace,
  events,
  getChat,
  getTaskList,
  holdsIssue,
  getThreadDetail,
  findThreadDetailByRun,
}: {
  queryKey: readonly unknown[]
  scope: string
  workspace: string
  events: readonly WorkspaceLiveEvent[]
  getChat: () => Pick<Chat, 'artifacts' | 'sources'> | undefined
  getTaskList: () => TaskList | undefined
  holdsIssue: (id: string) => boolean
  getThreadDetail: (id: unknown) => Detail | undefined
  findThreadDetailByRun: (id: unknown) => Detail | undefined
}): boolean {
  const [owner, key, id] = queryKey
  if (owner !== scope || typeof key !== 'string') return false
  if (!events.length) return true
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
  if (key === 'suggestions') return events.some((e) => e.kind === 'pending_actions')
  if (key === 'devices') return events.some((e) => e.kind === 'device_list')
  if (key === 'tasks' && id && events.some((e) => e.id === id && ISSUE_DETAIL_KINDS.has(e.kind))) return true
  if (key === 'tasks' || key === 'states') {
    const list = key === 'tasks' && queryKey.length === 2 ? getTaskList() : undefined
    return events.some((event) => {
      if (event.kind !== 'issue_list') return event.kind === 'workspace_settings'
      if (!list?.pages.length || list.pages.length !== list.pageParams.length) return true
      for (const page of list.pages) {
        if (page?.workspaceId !== workspace || page.reset || !covers(page.live, event)) return true
      }
      return false
    })
  }
  if (key === 'schedules' || key === 'automationDetail') return events.some((e) => e.kind === 'schedule_list')
  if (key === 'automationHistory')
    return events.some((e) => ['schedule_list', 'task_run_list', 'issue_list'].includes(e.kind))
  if (key === 'issueThreads')
    return events.some(
      (e) =>
        (e.kind === 'issue_threads' && (!id || !e.id || e.id === id)) ||
        ['issue_list', 'thread', 'run', 'thread_list', 'task_run_list'].includes(e.kind),
    )
  if (key === 'environmentSnapshot' || key === 'environmentInstructions')
    return events.some(
      (e) =>
        e.kind === 'workspace_settings' || (key === 'environmentSnapshot' && e.kind === 'computer_state'),
    )
  if (SETTINGS_QUERY_KEYS.has(key))
    return events.some((e) => ['device_list', 'workspace_settings', 'owner_settings'].includes(e.kind))
  if (key === 'directory')
    return events.some(
      (e) =>
        ['thread', 'thread_list', 'run', 'task_run_list'].includes(e.kind) ||
        (e.kind === 'issue_document' && holdsIssue(e.id)),
    )
  if (key === 'bots' || key === 'environments' || key === 'archivedBots' || key === 'botDetail')
    return events.some((e) => e.kind === 'bot_list' || e.kind === 'workspace_settings')
  if (key === 'chat')
    return events.some((e) => {
      if (e.kind === 'bot_chat' || e.kind === 'coordinator_session') return true
      if (e.kind === 'artifact') return getChat()?.artifacts[e.id]?.id === e.id
      if (!['issue_document', 'issue_members', 'issue_relations'].includes(e.kind)) return false
      const source = getChat()?.sources[e.id]
      return source === null || source?.kind === 'issue'
    })
  if (FACTORY_TASK_KEYS.has(key))
    return events.some(
      (e) => (e.kind === 'factory_task' && (!id || !e.id || e.id === id)) || matchesIssueOrFactoryEvent(e),
    )
  if (key === 'factoryQuestion')
    return events.some((e) => e.kind === 'factory_task' || matchesIssueOrFactoryEvent(e))
  if (key === 'taskPresentation')
    return events.some(
      (e) =>
        ((e.kind === 'factory_issue' || ISSUE_DETAIL_KINDS.has(e.kind)) && (!id || !e.id || e.id === id)) ||
        ['factory_task', 'thread', 'run', 'issue_list'].includes(e.kind),
    )
  if (THREAD_RESOURCE_KEYS.has(key)) {
    const detail = getThreadDetail(id) ?? findThreadDetailByRun(id)
    return events.some(
      (e) =>
        matchesThreadEvent(e, id, workspace, detail) ||
        ((key === 'threadChanges' || key === 'threadGitStatus') && e.kind === 'pull_request_status'),
    )
  }
  if (key !== 'thread' && key !== 'pulls') return false
  const detail = getThreadDetail(id)
  return events.some(
    (e) =>
      (key === 'thread' &&
        e.id === detail?.thread.issueId &&
        (e.kind === 'factory_issue' || ISSUE_DETAIL_KINDS.has(e.kind))) ||
      (matchesThreadEvent(e, id, workspace, detail) && (key !== 'thread' || !covers(detail?.live, e))),
  )
}

export function useWorkspaceLiveSync(
  scope: string,
  workspace: string,
  client: QueryClient,
  connect: (status: Connection) => void,
) {
  useEffect(() => {
    return watchWorkspace(
      workspace,
      (events) => {
        void client.invalidateQueries({
          predicate: (query) =>
            shouldInvalidateWorkspaceQuery({
              queryKey: query.queryKey,
              scope,
              workspace,
              events,
              getChat: () => client.getQueryData(query.queryKey),
              getTaskList: () => client.getQueryData([scope, 'tasks']),
              // An open thread still identifies the issue when a grant restores a removed row.
              holdsIssue: (id) =>
                client
                  .getQueryData<InfiniteData<{ items: ThreadRow[] }>>(query.queryKey)
                  ?.pages.some((page) => page.items.some((row) => row.issueId === id)) ||
                client
                  .getQueriesData<Detail>({ queryKey: [scope, 'thread'], type: 'active' })
                  .some(([, d]) => d?.thread.issueId === id),
              getThreadDetail: (id) => client.getQueryData<Detail>([scope, 'thread', id]),
              findThreadDetailByRun: (id) =>
                client
                  .getQueriesData<Detail>({ queryKey: [scope, 'thread'] })
                  .map(([, data]) => data)
                  .find(
                    (data) =>
                      data?.thread.latestRunId === id ||
                      data?.live?.runs.some((r) => r.workspaceId === workspace && r.id === id),
                  ),
            }),
        })
      },
      connect,
    )
  }, [workspace, scope, client, connect])
}
