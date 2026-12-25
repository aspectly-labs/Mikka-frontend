import * as z from 'zod/mini'
import * as plan from './plan'
import * as ws from './workspace'

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

export type ClientTransport = {
  rpc: <T>(
    schema: z.ZodMiniType<T>,
    action: string,
    args: unknown[],
    signal?: AbortSignal,
    idempotencyKey?: string,
    timeoutMs?: number,
  ) => Promise<T>
  mutateRpc: <T>(
    schema: z.ZodMiniType<T>,
    action: string,
    args: unknown[],
    idempotencyKey?: string,
    signal?: AbortSignal,
    timeoutMs?: number,
  ) => Promise<T>
  rest: <T>(
    schema: z.ZodMiniType<T>,
    path: string,
    options?: {
      method?: HttpMethod
      body?: unknown
      signal?: AbortSignal
      idempotencyKey?: string
      timeoutMs?: number
    },
  ) => Promise<T>
}

export const WORKSPACE_ERROR_MESSAGES: Record<string, string> = {
  issueStale: '任务内容已被更新，请刷新后重试',
  issueNotFound: '未找到该任务',
  issueRevisionInvalid: '任务版本无效，请刷新后重试',
  issuePriorityInvalid: '任务优先级无效',
  issueSaveFailed: '保存任务失败，请稍后重试',
  validationTitleRequired: '请输入任务标题',
  validationDocument: '任务描述内容无效或超出长度限制',
  scheduleNotFound: '未找到该自动化',
  scheduleAccessDenied: '没有该自动化的操作权限',
  scheduleDeleted: '该自动化已删除',
  projectArchived: '该环境已归档，无法修改',
  projectResourceConflict: '环境配置已变更，请刷新后重试',
  personalInstructionsTooLong: '指令内容超出 2000 字符上限',
  SESSION_NOT_FRESH: '请重新验证登录后再保存修改',
}

function createThreadWorkspaceApi({ rpc, mutateRpc }: ClientTransport) {
  return {
    threadChanges: (threadId: string, signal?: AbortSignal) =>
      rpc(ws.threadChangesResult, 'agents.getThreadChanges', [null, threadId], signal),
    threadMachineDetail: (runId: string, signal?: AbortSignal) =>
      rpc(ws.threadMachineDetail, 'agents.getThreadMachineDetail', [null, runId], signal),
    threadMachineLifecycle: (
      runId: string,
      action: ws.ThreadMachineLifecycleAction,
      idempotencyKey?: string,
    ) =>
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
  }
}

function createTaskApi({ rpc, mutateRpc }: ClientTransport) {
  return {
    receipt: (workspaceId: string, botId: string, requestId: string) =>
      rpc(plan.dispatchReceipt, 'issues.getDispatchedTaskReceipt', [{ workspaceId, botId, requestId }]),
    tasks: (workspaceId: string, after: plan.TaskCursor, signal?: AbortSignal) =>
      rpc(plan.tasks(workspaceId), 'issues.listWorkspaceTaskPage', [{ workspaceId, after }], signal),
    taskDetail: (id: string, signal?: AbortSignal) =>
      rpc(plan.taskDetail(id), 'issues.getIssue', [id], signal),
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
    changeTaskPriority: (
      id: string,
      priority: plan.IssuePriority,
      revision: number,
      idempotencyKey?: string,
    ) =>
      mutateRpc(
        plan.priorityChangedTask(id, priority),
        'issues.changeIssuePriority',
        [{ id, priority, revision }],
        idempotencyKey,
      ),
    issueThreads: (issueId: string, signal?: AbortSignal) =>
      rpc(plan.issueThreads, 'agents.pollIssueThreads', [issueId], signal),
  }
}

function createAutomationApi({ rpc, mutateRpc }: ClientTransport) {
  return {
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
      const action = requestId
        ? 'runAutomationNow'
        : item.status === 'active'
          ? 'pauseAutomation'
          : 'resumeAutomation'
      return mutateRpc(
        z.object({ schedule: plan.schedule }),
        'automations.' + action,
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
  }
}

function createEnvironmentApi({ rpc, mutateRpc, rest }: ClientTransport) {
  const instructionsPath = (workspaceId: string, environmentId: string) =>
    'workspaces/' +
    encodeURIComponent(workspaceId) +
    '/environments/' +
    encodeURIComponent(environmentId) +
    '/instructions'
  return {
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
}

export function createWorkspaceApi(transport: ClientTransport) {
  return {
    ...createThreadWorkspaceApi(transport),
    ...createTaskApi(transport),
    ...createAutomationApi(transport),
    ...createEnvironmentApi(transport),
  }
}
