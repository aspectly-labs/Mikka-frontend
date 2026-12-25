import type { Detail } from '@mikka/client'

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

export function shouldInvalidateWorkspaceQuery({
  queryKey,
  scope,
  workspace,
  events,
  getThreadDetail,
  findThreadDetailByRun,
}: {
  queryKey: readonly unknown[]
  scope: string
  workspace: string
  events: readonly WorkspaceLiveEvent[]
  getThreadDetail: (id: unknown) => Detail | undefined
  findThreadDetailByRun: (id: unknown) => Detail | undefined
}): boolean {
  const [owner, key, id] = queryKey
  if (owner !== scope || typeof key !== 'string') return false
  if (!events.length) return true
  if (key === 'devices') return events.some((e) => e.kind === 'device_list')
  if (key === 'tasks' && id && events.some((e) => e.id === id && ISSUE_DETAIL_KINDS.has(e.kind))) return true
  if (key === 'tasks' || key === 'states')
    return events.some((e) => e.kind === 'issue_list' || e.kind === 'workspace_settings')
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
    return events.some((e) => ['thread', 'thread_list', 'run', 'task_run_list'].includes(e.kind))
  if (key === 'bots' || key === 'environments' || key === 'archivedBots' || key === 'botDetail')
    return events.some((e) => e.kind === 'bot_list' || e.kind === 'workspace_settings')
  if (key === 'chat') return events.some((e) => e.kind === 'bot_chat' || e.kind === 'coordinator_session')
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
  if (key === 'threadIssue')
    return events.some(
      (e) =>
        (e.kind === 'thread' && (!id || !e.id || e.id === id)) ||
        e.kind === 'issue_list' ||
        e.kind === 'factory_issue' ||
        ISSUE_DETAIL_KINDS.has(e.kind),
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
      matchesThreadEvent(e, id, workspace, detail) &&
      (key !== 'thread' || !e.rev || (detail?.live?.revisions?.[e.kind + ':' + e.id] ?? 0) < e.rev),
  )
}
