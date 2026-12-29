import * as z from 'zod/mini'
import * as plan from './plan'
import * as ws from './workspace'
import { mutateRpc, rest, rpc } from './transport'

export const WORKSPACE_ERROR_MESSAGES = {
  issueStale: 'Task changed. Refresh and try again.',
  issueNotFound: 'Task not found.',
  issueRevisionInvalid: 'Invalid task revision. Refresh and try again.',
  issuePriorityInvalid: 'Invalid task priority.',
  issueSaveFailed: 'Could not save task. Try again later.',
  validationTitleRequired: 'Enter a task title.',
  validationDocument: 'Task description is invalid or too long.',
  scheduleNotFound: 'Automation not found.',
  scheduleAccessDenied: 'You do not have permission for this automation.',
  scheduleDeleted: 'This automation was deleted.',
  projectArchived: 'Archived environments cannot be modified.',
  projectResourceConflict: 'Environment configuration changed. Refresh and try again.',
  personalInstructionsTooLong: 'Instructions exceed the 2,000-character limit.',
  SESSION_NOT_FRESH: 'Re-authenticate before saving changes.',
} as const

const instructionsPath = (workspaceId: string, environmentId: string) =>
  'workspaces/' +
  encodeURIComponent(workspaceId) +
  '/environments/' +
  encodeURIComponent(environmentId) +
  '/instructions'

export const workspaceApi = {
  async threadTitles(ids: string[], signal?: AbortSignal) {
    const labels = z.array(z.object({ threadId: z.uuid(), title: z.string() }))
    const titles = new Map<string, string>()
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100)
      const result = await rpc(labels, 'task-runs.readThreadTitles', [batch], signal)
      for (const row of result) if (batch.includes(row.threadId)) titles.set(row.threadId, row.title)
    }
    return Object.fromEntries(titles)
  },
  threadTurnChanges: (threadId: string, turnRunId: string, signal?: AbortSignal) =>
    rpc(ws.threadChangesResult, 'agents.getThreadTurnChanges', [null, threadId, turnRunId], signal),
  threadChanges: (threadId: string, signal?: AbortSignal) =>
    rpc(ws.threadChangesResult, 'agents.getThreadChanges', [null, threadId], signal),
  threadMachineDetail: (runId: string, signal?: AbortSignal) =>
    rpc(ws.threadMachineDetail, 'agents.getThreadMachineDetail', [null, runId], signal),
  threadMachineLifecycle: (runId: string, action: ws.ThreadMachineLifecycleAction, idempotencyKey?: string) =>
    mutateRpc(
      ws.threadMachineLifecycleResult,
      'agents.pauseOrResumeThreadMachine',
      [null, runId, action],
      idempotencyKey,
      undefined,
      120_000,
    ),
  threadMachineKeepAwake: (runId: string, keepAwake: boolean, idempotencyKey?: string) =>
    mutateRpc(
      ws.threadMachineKeepAwakeResult,
      'agents.setThreadMachineKeepAwake',
      [null, runId, keepAwake],
      idempotencyKey,
    ),
  threadGitStatus: (runId: string, signal?: AbortSignal) =>
    rpc(ws.threadGitStatus, 'agents.getThreadGitStatus', [null, runId], signal),

  receipt: (workspaceId: string, botId: string, requestId: string) =>
    rpc(plan.dispatchReceipt, 'issues.getDispatchedTaskReceipt', [{ workspaceId, botId, requestId }]),
  searchTasks(workspaceId: string, q: string, cursor: string | null, signal: AbortSignal) {
    const params = new URLSearchParams({ source: 'tasks', workspaceId, q })
    if (cursor) params.set('cursor', cursor)
    return rest(plan.taskSearch, 'search?' + params, { signal })
  },
  tasks: (workspaceId: string, after: plan.TaskCursor, signal?: AbortSignal) =>
    rpc(plan.tasks(workspaceId), 'issues.listWorkspaceTaskPage', [{ workspaceId, after }], signal),
  taskDetail: (id: string, signal?: AbortSignal) => rpc(plan.taskDetail(id), 'issues.getIssue', [id], signal),
  states: (workspace: string, signal?: AbortSignal) =>
    rpc(plan.states, 'issue-states.getIssueStates', [workspace], signal),
  createTask: (workspaceId: string, requestId: string, title: string, botId?: string) =>
    mutateRpc(
      z.extend(plan.receipt, { dispatch: z.null() }),
      'issues.createTaskOnly',
      [
        {
          version: 1,
          intent: 'create_only',
          workspaceId,
          requestId,
          title,
          content: plan.EMPTY_TASK_DOCUMENT,
          status: 'todo',
          priority: 'normal',
          ...(botId && { assignee: { kind: 'bot', id: botId } }),
        },
      ],
      requestId,
    ),
  moveTask: (id: string, revision: number, stateId: string, status: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ issue: z.object({ id: z.literal(id), status: z.literal(status) }) }),
      'issues.moveIssue',
      [{ id, revision, stateId, status }],
      idempotencyKey,
    ),
  saveTask: (input: plan.SaveTaskInput, idempotencyKey?: string) => {
    const content =
      input.content === undefined
        ? plan.EMPTY_TASK_DOCUMENT
        : typeof input.content === 'string'
          ? plan.plainTextToTaskDocument(input.content)
          : input.content
    return mutateRpc(
      plan.savedTask(input.id),
      'issues.saveIssue',
      [
        {
          ...(input.id !== undefined && { id: input.id }),
          ...(input.revision !== undefined && { revision: input.revision }),
          ...(input.workspaceId !== undefined && { workspaceId: input.workspaceId }),
          title: input.title,
          content,
          status: input.status,
          ...(input.stateId !== undefined && { stateId: input.stateId }),
          priority: input.priority,
        },
      ],
      idempotencyKey,
    )
  },
  changeTaskPriority: (id: string, priority: plan.IssuePriority, revision: number, idempotencyKey?: string) =>
    mutateRpc(
      plan.priorityChangedTask(id, priority),
      'issues.changeIssuePriority',
      [{ id, priority, revision }],
      idempotencyKey,
    ),
  issueThreads: (issueId: string, signal?: AbortSignal) =>
    rpc(plan.issueThreads, 'agents.pollIssueThreads', [issueId], signal),

  schedules: (workspace: string, cursor: string | null, signal?: AbortSignal) =>
    rpc(plan.schedules, 'automations.listAutomations', [cursor ? { cursor } : {}, workspace], signal),
  createSchedule: (workspace: string, requestId: string, input: plan.NewSchedule) =>
    mutateRpc(
      z.object({ schedule: plan.schedule, replayed: z.boolean() }),
      'automations.createAutomation',
      [
        {
          requestId,
          definition: {
            title: input.title,
            timezone: input.timezone,
            timing: input.time
              ? { kind: 'daily', time: input.time, fold: 'earlier', gap: 'skip' }
              : { kind: 'manual' },
            task: { kind: 'dispatch_task', agent: input.agent, botId: input.botId, prompt: input.prompt },
            ...(input.environmentId && { environmentId: input.environmentId }),
            eachRun: 'new_task',
            misfire: 'skip',
            maxLatenessMinutes: 60,
          },
        },
        workspace,
      ],
      requestId,
    ),
  changeSchedule: (workspace: string, item: plan.Schedule, requestId?: string, idempotencyKey?: string) => {
    return mutateRpc(
      z.object({ schedule: plan.schedule }),
      requestId
        ? 'automations.runAutomationNow'
        : item.status === 'active'
          ? 'automations.pauseAutomation'
          : 'automations.resumeAutomation',
      [{ scheduleId: item.id, version: item.version, requestId }, workspace],
      idempotencyKey ?? requestId,
    )
  },
  automationDetail: (scheduleId: string, workspaceId: string, signal?: AbortSignal) =>
    rpc(plan.automationDetail, 'automations.getAutomation', [scheduleId, workspaceId], signal),
  automationHistory: (scheduleId: string, workspaceId: string, signal?: AbortSignal) =>
    rpc(plan.automationHistory, 'automations.automationHistory', [scheduleId, workspaceId], signal),
  updateAutomation: (workspaceId: string, input: plan.UpdateAutomationInput, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ schedule: plan.schedule }),
      'automations.updateAutomation',
      [input, workspaceId],
      idempotencyKey,
    ),
  deleteAutomation: (workspaceId: string, scheduleId: string, version: number, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ schedule: plan.schedule }),
      'automations.deleteAutomation',
      [{ scheduleId, version }, workspaceId],
      idempotencyKey,
    ),
  pinAutomation: (workspaceId: string, scheduleId: string, pinned: boolean, idempotencyKey?: string) =>
    mutateRpc(
      plan.automationPinResult,
      'automations.pinAutomation',
      [{ scheduleId, pinned }, workspaceId],
      idempotencyKey,
    ),

  environmentSnapshot: (
    workspaceId: string,
    environmentId: string,
    signal?: AbortSignal,
    templateKind: ws.EnvironmentSnapshotTemplateKind = 'claude',
    provider?: ws.EnvironmentSnapshotProvider,
  ) =>
    rpc(
      ws.environmentSnapshotResult,
      'environments.getSnapshot',
      [{ workspaceId, environmentId, templateKind, ...(provider && { provider }) }],
      signal,
    ),
  buildEnvironmentSnapshot: (
    workspaceId: string,
    environmentId: string,
    idempotencyKey?: string,
    templateKind: ws.EnvironmentSnapshotTemplateKind = 'claude',
    provider?: ws.EnvironmentSnapshotProvider,
  ) =>
    mutateRpc(
      ws.environmentSnapshotBuildResult,
      'environments.buildSnapshot',
      [{ workspaceId, environmentId, templateKind, ...(provider && { provider }) }],
      idempotencyKey,
      undefined,
      180_000,
    ),
  environmentInstructions: (workspaceId: string, environmentId: string, signal?: AbortSignal) =>
    rest(
      ws.environmentInstructions(workspaceId, environmentId),
      instructionsPath(workspaceId, environmentId),
      {
        signal,
      },
    ),
  saveEnvironmentInstructions: (
    workspaceId: string,
    environmentId: string,
    instructions: string,
    idempotencyKey?: string,
    revision?: number,
  ) =>
    rest(
      ws.environmentInstructions(workspaceId, environmentId),
      instructionsPath(workspaceId, environmentId),
      {
        method: 'PATCH',
        body: { instructions, ...(revision !== undefined && { revision }) },
        idempotencyKey,
      },
    ),
}
