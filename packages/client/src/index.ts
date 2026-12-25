import * as z from 'zod/mini'
import { ApiError, isUpgradeRequired } from './error'
import * as work from './thread'
import * as plan from './planning'
export type { Schedule, NewSchedule, TaskCursor } from './planning'
export {
  prepend,
  threadMessages,
  type Detail,
  type Position,
  type Cursor,
  type Pull,
  type ThreadRow,
} from './thread'
import type { Chat, ThreadStart } from './contracts'
import {
  bot,
  chat,
  commands,
  envelope,
  environments,
  message,
  modelMenu,
  modelOrder,
  switcher,
} from './contracts'
export type * from './contracts'
export { send, follow, pendingTurn, type Submission } from './stream'

export { ApiError, isUpgradeRequired }
export { watchWorkspace, type Connection } from './live'
export function describeError(error: unknown) {
  if (isUpgradeRequired(error)) return '请刷新页面以更新客户端'
  if (error instanceof ApiError) {
    if (error.code === 'threadReplaced') return '线程有新的执行，请确认后再停止'
    if (error.code === 'missingThreadId') return '未找到线程编号，请联系管理员检查数据迁移'
    if (error.code === 'threadMismatch') return '线程编号不匹配，请从线程列表重新打开'
    if (error.code === 'agentNoDevice') return '设备不可用，请重新选择'
    if (error.code === 'agentHarnessMissing') return '设备缺少所选 Agent'
    if (error.code === 'threadModelUnavailable') return '所选模型不可用'
    if (error.code === 'executionAccountUnavailable') return '执行账号不可用'
    if (error.code === 'projectEnvironmentUnavailable') return '环境不可用，请重新选择'
    if (error.code === 'projectRepositoryDenied') return '没有此仓库的访问权限'
    if (error.code === 'submissionConflict') return '提交内容已变更，请核对线程列表'
    if (error.status === 401) return '登录已过期，请重新登录'
    if (error.status === 403) return '没有此工作区的访问权限'
    if (error.status === 429) return '请求过于频繁，请稍后重试'
    if (error.status === 422) return 'Bot 未能完成回复，请检查模型配置'
    if (error.status === 409) return '消息与上次提交冲突，请检查内容'
    if (error.code === 'scheduleVersionConflict') return '自动化已变更，请核对后重试'
    if (error.status === 400) return '操作未被接受，请检查输入后重试'
  }
  if (error instanceof z.core.$ZodError) return '服务版本不匹配，请刷新页面'
  return '连接失败，请重试'
}
async function requestWithMeta(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Mikka-Rpc': '1',
    'X-Mikka-Api-Version': '1',
  }
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  const response = await fetch('/mikka/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(30000)]),
  })
  const requestId = response.headers?.get('x-request-id') ?? ''
  if (!response.ok) {
    const failure = await response.json().catch(() => null)
    const code =
      typeof failure?.error?.code === 'string'
        ? failure.error.code
        : typeof failure?.code === 'string'
          ? failure.code
          : typeof failure?.error === 'string'
            ? failure.error
            : ''
    throw new ApiError(response.status, code, requestId)
  }
  if (noContent) {
    if (response.status !== 204) throw new ApiError(502, '', requestId)
    return { data: undefined as unknown, requestId }
  }
  const data = JSON.parse(await response.text(), (_, value) =>
    value?.$mikka === 'undefined' ? undefined : value,
  ) as unknown
  return { data, requestId }
}
async function request(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
) {
  return (await requestWithMeta(path, body, signal, noContent, idempotencyKey)).data
}
async function rpc<T>(
  schema: z.ZodMiniType<T>,
  action: string,
  args: unknown[],
  signal?: AbortSignal,
  idempotencyKey?: string,
) {
  const { data, requestId } = await requestWithMeta(
    'rpc',
    { version: 1, action, args },
    signal,
    false,
    idempotencyKey,
  )
  const { result } = envelope.parse(data)
  const failure = z
    .object({
      error: z.union([z.string(), z.object({ code: z.string(), requestId: z.optional(z.string()) })]),
    })
    .safeParse(result)
  if (failure.success) {
    const err = failure.data.error
    const code = typeof err === 'string' ? err : err.code
    const rid = (typeof err === 'string' ? '' : (err.requestId ?? '')) || requestId
    if (code === 'authRequired') throw new ApiError(401, code, rid)
    if (['botNotFound', 'workspaceAccessDenied'].includes(code)) throw new ApiError(403, code, rid)
    if (code === 'update_required' || code === 'hosted_api_upgrade_required')
      throw new ApiError(426, code, rid)
    throw new ApiError(400, code, rid)
  }
  return schema.parse(result)
}
function mutateRpc<T>(
  schema: z.ZodMiniType<T>,
  action: string,
  args: unknown[],
  idempotencyKey?: string,
  signal?: AbortSignal,
) {
  return rpc(schema, action, args, signal, idempotencyKey || crypto.randomUUID())
}
export function reconcile(previous: Chat | undefined, next: Chat) {
  if (next.after === undefined) return next
  if (
    !previous?.continuation ||
    previous.botId !== next.botId ||
    previous.continuation.after !== next.after ||
    previous.continuation.cursor !== next.baseCursor
  )
    throw new ApiError(409)
  const through = next.after
  const prefix = previous.items.filter((item) => !item.pending && item.position <= through)
  return {
    ...next,
    historyBefore: previous.historyBefore,
    items: [...prefix, ...next.items],
    artifacts: next.metadataRefresh ? next.artifacts : { ...previous.artifacts, ...next.artifacts },
  }
}

// A start request can identify a model, but cannot select a particular credential.
export function threadModels(order: z.infer<typeof modelOrder>, deviceHarnesses?: string[]) {
  const choices = new Map<string, { id: string; label: string; efforts: string[]; defaultEffort?: string }>()
  for (const candidate of order.candidates) {
    const { model, harness, capabilities } = candidate
    if (choices.has(model) && harness !== order.preferredHarness) continue
    if (deviceHarnesses && !deviceHarnesses.includes(harness)) continue
    const entries = order.entries.filter((entry) => entry.model === model && entry.harness === harness)
    if (entries.length && entries.every((entry) => entry.block)) continue
    if (
      !deviceHarnesses &&
      (!order.cloudReady || !entries.some((entry) => !entry.block && order.cloudModels[entry.id] === 'ready'))
    )
      continue
    const efforts = capabilities?.efforts ?? []
    choices.set(model, {
      id: model,
      label: candidate.name,
      efforts,
      defaultEffort: efforts.includes(order.defaultEffort)
        ? order.defaultEffort
        : capabilities?.defaultEffort,
    })
  }
  return Array.from(choices.values())
}

export const api = {
  modelOrder: (workspace: string, signal: AbortSignal) =>
    rpc(modelOrder, 'model-order.getModelOrder', [workspace], signal),
  devices: (signal: AbortSignal) =>
    rpc(
      z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          enabled: z.boolean(),
          harnesses: z.array(z.object({ harness: z.string(), installed: z.boolean() })),
        }),
      ),
      'agents.listDevices',
      [],
      signal,
    ),
  deviceAgents: (signal: AbortSignal) =>
    rpc(
      z.array(
        z.object({ id: z.uuid(), name: z.string(), deviceId: z.nullable(z.uuid()), harness: z.string() }),
      ),
      'agents.listAgents',
      [],
      signal,
    ),
  startThread: (input: ThreadStart) =>
    mutateRpc(
      z.object({ threadId: z.uuid(), duplicate: z.boolean() }),
      'agents.startThread',
      [input],
      input.requestId,
    ),
  receipt: (workspaceId: string, botId: string, requestId: string) =>
    rpc(plan.dispatchReceipt, 'issues.getDispatchedTaskReceipt', [{ workspaceId, botId, requestId }]),
  tasks: (workspaceId: string, after: plan.TaskCursor, signal: AbortSignal) =>
    rpc(plan.tasks(workspaceId), 'issues.listWorkspaceTaskPage', [{ workspaceId, after }], signal),
  taskDetail: (id: string, signal: AbortSignal) => rpc(plan.taskDetail(id), 'issues.getIssue', [id], signal),
  states: (workspace: string, signal: AbortSignal) =>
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
          content: { type: 'doc', content: [{ type: 'paragraph' }] },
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
  schedules: (workspace: string, cursor: string | null, signal: AbortSignal) =>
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
  timeZone: (signal?: AbortSignal) => rpc(work.zone, 'preferences.getTimeZoneSetting', [], signal),
  reportZone: (zone: string, signal?: AbortSignal) =>
    mutateRpc(work.zone, 'preferences.reportTimeZone', [zone], undefined, signal),
  setZone: (zone: string, idempotencyKey?: string) =>
    mutateRpc(work.zone, 'preferences.setTimeZone', [zone], idempotencyKey),
  async suggestions(signal?: AbortSignal) {
    return work.suggestions.parse(await request('suggestions', undefined, signal))
  },
  async refreshSuggestions(tz: string, locale: string, idempotencyKey?: string) {
    await request(
      'suggestions?' + new URLSearchParams({ tz, locale }),
      {},
      undefined,
      true,
      idempotencyKey || crypto.randomUUID(),
    )
    return api.suggestions()
  },
  directory: (
    cursor: work.Cursor,
    signal?: AbortSignal,
    filters?: { search: string; state: string; pullState: string },
  ) =>
    rpc(work.directory, 'task-runs.listConversations', [{ ...filters, ...(cursor && { cursor }) }], signal),
  setConversationOrganization: (
    directoryId: string,
    field: 'archived' | 'pinned',
    value: boolean,
    idempotencyKey?: string,
  ) =>
    mutateRpc(
      z.nullable(z.object({ archived: z.boolean(), pinned: z.boolean() })),
      'task-runs.setConversationOrganization',
      [
        { kind: 'run', id: directoryId },
        { field, value },
      ],
      idempotencyKey,
    ),
  async resolveThreadId(directoryId: string) {
    // Rows awaiting backfill may only use the directory key for this read.
    const { thread } = await rpc(
      z.object({ thread: z.object({ threadId: z.nullish(z.uuid()) }) }),
      'agents.getIssueThread',
      [null, directoryId],
    )
    if (!thread.threadId) throw new ApiError(409, 'missingThreadId')
    return thread.threadId
  },
  async thread(threadId: string, previous?: work.Detail, signal?: AbortSignal) {
    const page = previous?.historyPage
    const after = page?.latest ? { chain: page.chain, count: page.count, position: page.latest } : undefined
    const read = async (cursor?: typeof after) => {
      const page = await rpc(
        work.detail,
        'agents.getIssueThread',
        [null, threadId, { kind: 'history', after: cursor }],
        signal,
      )
      if (!page.thread.threadId) throw new ApiError(409, 'missingThreadId')
      if (page.thread.threadId !== threadId) throw new ApiError(409, 'threadMismatch')
      return page
    }
    const next = await read(after)
    try {
      return work.mergeHistory(previous, next)
    } catch (error) {
      if (!after || !(error instanceof ApiError) || error.status !== 409) throw error
      const reset = await read()
      return work.mergeHistory(undefined, reset)
    }
  },
  olderThread: (threadId: string, before: work.Position, signal?: AbortSignal) =>
    rpc(work.older, 'agents.getOlderIssueThread', [null, threadId, before], signal),
  async replyToThread(
    threadId: string,
    account: import('./contracts').Account,
    text: string,
    requestId: string,
  ) {
    const data = await mutateRpc(
      z.object({
        sent: z.literal(true),
        runId: z.uuid(),
        continued: z.boolean(),
        blocked: z.optional(z.unknown()),
      }),
      'agents.replyToThread',
      [
        {
          threadId,
          expectedOwnerId: account.currentAccountId,
          expectedWorkspaceId: account.workspace.id,
          text,
          requestId,
        },
      ],
      requestId,
    )
    if (data.blocked) throw new ApiError(400)
    return data
  },
  stopThread: (threadId: string, current: work.Detail, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ stoppedRunIds: z.array(z.string()) }),
      'agents.stopThread',
      [{ threadId, expectedLatestRunId: current.thread.latestRunId }],
      idempotencyKey,
    ),
  pulls: (threadId: string, signal?: AbortSignal) =>
    rpc(work.pulls, 'agents.listThreadPulls', [null, threadId], signal),
  async setMerge(threadId: string, pull: work.Pull, idempotencyKey?: string) {
    const { repo, number, headSha, autoMerge } = pull
    if (!autoMerge && !/^[a-f0-9]{40}$/.test(headSha ?? '')) throw new ApiError(400)
    return mutateRpc(
      work.intent,
      'agents.setThreadPullMergeWhenReady',
      [
        null,
        threadId,
        autoMerge ? { repo, number, enabled: false } : { repo, number, enabled: true, headSha },
      ],
      idempotencyKey,
    )
  },
  syncMerges: (threadId: string, idempotencyKey?: string) =>
    mutateRpc(
      z.nullable(z.array(work.outcome)),
      'agents.syncThreadPullMerges',
      [null, threadId],
      idempotencyKey,
    ),
  image: (message: string, index: number) =>
    '/mikka/api/mobile/chat/image?' + new URLSearchParams({ message, index: String(index) }),
  async account(signal?: AbortSignal) {
    try {
      return switcher.parse(await request('workspace/switcher', undefined, signal))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  },
  async authenticate(email: string, password: string, name?: string, idempotencyKey?: string) {
    const signup = name !== undefined
    if (signup && !name.trim()) throw new ApiError(400)
    const result = await request(
      signup ? 'auth/sign-up/email' : 'auth/sign-in/email',
      { email, password, name },
      undefined,
      false,
      idempotencyKey || crypto.randomUUID(),
    ).catch((error: unknown) => {
      // An invalid password when adding another account does not expire the current one.
      if (error instanceof ApiError && error.status === 401)
        throw new ApiError(400, error.code, error.requestId)
      throw error
    })
    const value = z.object({ user: z.object({ id: z.string() }) }).parse(result)
    return value.user.id
  },
  async signOut(idempotencyKey?: string) {
    await request('auth/sign-out', {}, undefined, false, idempotencyKey || crypto.randomUUID())
  },
  createWorkspace: (name: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ ok: z.literal(true), data: z.object({ workspaceId: z.uuid() }) }),
      'workspace.createWorkspace',
      [name],
      idempotencyKey,
    ),
  switchWorkspace: (id: string, accountId?: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ ok: z.literal(true), data: z.object({ workspaceId: z.literal(id) }) }),
      'workspace.switchWorkspace',
      [accountId ? { workspaceId: id, accountId } : id],
      idempotencyKey,
    ),
  bots: (workspaceId: string, signal?: AbortSignal) =>
    rpc(z.array(bot), 'bots.listBotsForWorkspace', [workspaceId], signal),
  environments: (workspaceId: string, signal?: AbortSignal) =>
    rpc(environments, 'bots.listBotEnvironments', [workspaceId], signal),
  createBot: (workspaceId: string, name: string, environmentId?: string, idempotencyKey?: string) =>
    mutateRpc(
      bot,
      'bots.createBot',
      [{ name, environmentId, shape: 'droid', visibility: 'private' }, workspaceId],
      idempotencyKey,
    ),
  createEnvironment: (workspaceId: string, name: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid() }),
      'project-resources.saveEnvironment',
      [{ workspaceId, name, scope: 'workspace', configuration: { repositoryKeys: [] } }],
      idempotencyKey,
    ),
  async history(id: string, signal?: AbortSignal, previous?: Chat) {
    const artifactIds = Object.keys(previous?.artifacts ?? {})
    const args =
      previous?.continuation && artifactIds.length <= 400
        ? [id, { $mikka: 'undefined' }, { ...previous.continuation, artifactIds }]
        : [id]
    const result = await rpc(
      z.object({ chat: chat.check(z.refine((view) => view.botId === id)) }),
      'coordinator.syncCoordinatorChat',
      args,
      signal,
    )
    return reconcile(previous, result.chat)
  },
  older: (id: string, before: number, signal?: AbortSignal) =>
    rpc(
      z.object({ items: z.array(message), historyBefore: z.nullish(z.number()) }),
      'coordinator.coordinatorHistory',
      [id, before - 1, 100],
      signal,
    ),
  stop: (id: string, idempotencyKey?: string) =>
    mutateRpc(z.object({ stopped: z.boolean() }), 'coordinator.stopCoordinatorTurn', [id], idempotencyKey),
  retry: (id: string, idempotencyKey?: string) =>
    mutateRpc(z.object({ queued: z.boolean() }), 'coordinator.retryCoordinatorTurn', [id], idempotencyKey),
  commands: (id: string, signal?: AbortSignal) => rpc(commands, 'coordinator.getBotCommands', [id], signal),
  models: (id: string, workspaceId: string, signal?: AbortSignal) =>
    rpc(modelMenu, 'execution-settings.getBotModelMenu', [id, workspaceId], signal),
  chooseModel: (id: string, option: string, idempotencyKey?: string) =>
    mutateRpc(modelMenu, 'execution-settings.chooseBotModel', [id, option], idempotencyKey),
}
