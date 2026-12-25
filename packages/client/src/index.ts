import * as z from 'zod/mini'
import { ApiError, isUpgradeRequired } from './error'
import * as work from './thread'
import * as plan from './planning'
import * as cfg from './settings'
import * as fac from './factory'
export type { Schedule, NewSchedule, TaskCursor } from './planning'
export type {
  FactoryAcceptanceMedia,
  FactoryActivityAgent,
  FactoryActivityArtifact,
  FactoryActivityAttempt,
  FactoryActivityData,
  FactoryActivityWait,
  FactoryApprovalEvidence,
  FactoryApprovalInput,
  FactoryApprovalInputMap,
  FactoryApprovalOperation,
  FactoryApprovalResult,
  FactoryAttemptRole,
  FactoryBinding,
  FactoryCandidateKind,
  FactoryCompletion,
  FactoryComputerSession,
  FactoryEvidenceArtifact,
  FactoryEvidenceKind,
  FactoryEvidenceRef,
  FactoryFlowAcceptance,
  FactoryFlowApproval,
  FactoryFlowCandidate,
  FactoryFlowData,
  FactoryFlowPullRequest,
  FactoryFlowQuestion,
  FactoryFlowReview,
  FactoryFlowSpec,
  FactoryNeedsYou,
  FactoryNeedsYouKind,
  FactoryPendingQuestion,
  FactoryPendingQuestions,
  FactoryPublicationAction,
  FactoryPublicStage,
  FactoryQuestionAnswerBody,
  FactoryQuestionAnswerResult,
  FactoryQuestionDetail,
  FactoryQuestionKind,
  FactoryQuestionReference,
  FactoryQuestionStatus,
  FactoryReviewSummary,
  FactoryRevisionBinding,
  FactorySpecApprovalInput,
  FactorySpecApprovalResult,
  FactoryTaskEvent,
  FactoryTaskStatus,
  IssueStatus,
  ReviewCheckCounts,
  ReviewVerdict,
  TaskBlockedReason,
  TaskGroup,
  TaskNeedsAction,
  TaskPresentationView,
  TaskReason,
  TaskState,
  ThreadFileStatus,
  ThreadFilesData,
  ThreadIssueLookup,
  ThreadMachineActionBody,
  ThreadMachineActionKind,
  ThreadMachineActionResult,
  ThreadMachineData,
  ThreadMachineKind,
  ThreadMachineMetrics,
  ThreadMachineSandbox,
  ThreadMachineSetup,
  ThreadMachineSnapshot,
  ThreadMachineState,
  ThreadTouchedFile,
  UserWorkStatus,
} from './factory'
export { isTrustedSubscriptionUrl } from './settings'
export type {
  AgentProfile,
  ArchivedBot,
  BillingView,
  BotDetail,
  BotEffort,
  BotUpdate,
  CreditBilling,
  ExecutionAccountKind,
  GitHubConnection,
  InstalledSkill,
  InvitationResult,
  LinearStatus,
  McpConnectionSearchItem,
  McpServer,
  MemberRole,
  PersonalSettings,
  PersonalSettingsPatch,
  SettingValue,
  SkillSearchResult,
  SlackActionInput,
  SlackConnection,
  SubscriptionActionInput,
  SubscriptionAttempt,
  SubscriptionConnection,
  SubscriptionFlow,
  SubscriptionProvider,
  SubscriptionsView,
  WorkspaceDetail,
  WorkspaceMcpList,
  WorkspaceMcpServer,
  WorkspaceUsage,
} from './settings'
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

const ERROR_MESSAGES: Record<string, string> = {
  threadReplaced: '线程有新的执行，请确认后再停止',
  missingThreadId: '未找到线程编号，请联系管理员检查数据迁移',
  threadMismatch: '线程编号不匹配，请从线程列表重新打开',
  agentNoDevice: '设备不可用，请重新选择',
  agentHarnessMissing: '设备缺少所选 Agent',
  threadModelUnavailable: '所选模型不可用',
  executionAccountUnavailable: '执行账号不可用',
  projectEnvironmentUnavailable: '环境不可用，请重新选择',
  projectRepositoryDenied: '没有此仓库的访问权限',
  submissionConflict: '提交内容已变更，请核对线程列表',
  scheduleVersionConflict: '自动化已变更，请核对后重试',
  keyboardShortcutConflict: '快捷键与现有绑定冲突，请更换组合键',
  botAliasTaken: '该 Bot 别名已被占用',
  botDuplicateName: 'Bot 名称已存在',
  botNotFound: '未找到该 Bot',
  botEnvironmentUnavailable: '所选环境不可用',
  botShareUnavailable: '个人工作区不支持共享 Bot',
  botTargetUnavailable: '所选配置档或执行目标不可用',
  workspacePersonal: '个人工作区不支持邀请成员，请切换到团队工作区',
  workspaceLastAdmin: '工作区至少需要保留一位管理员',
  workspaceMemberNotFound: '未找到该成员',
  githubDisconnectTargetChanged: 'GitHub 账号状态已变更，请刷新后重试',
  subscription_unavailable: '订阅连接服务暂不可用，请稍后重试',
  backend_unavailable: '当前环境未启用订阅连接',
  slackUnavailable: 'Slack 集成服务暂不可用，请稍后重试',
  slackProviderUnavailable: 'Slack 服务暂时无法完成操作，请稍后重试',
  skills_search_unavailable: '技能目录暂不可用，请稍后重试',
  skills_search_identity_unavailable: '技能目录未配置访问凭证',
  factoryHumanRequired: '需要登录网页会话后才能确认操作',
  factoryStale: '任务状态已更新，请刷新后重试',
  factoryTransition: '当前阶段不支持此操作，请刷新确认',
  factoryEvidenceRequired: '当前候选版本缺少所需验证证据',
  factory_visual_evidence_required: '缺少运行截图或录屏证据，暂不能交付',
  factory_public_evidence_required: 'PR 缺少可访问的验证证据链接',
  factoryQuestionExpired: '该问题已过期，无法继续提交',
  factoryQuestionStale: '问题状态已变更，请刷新后重试',
  factoryQuestionClosed: '该问题已关闭',
  factoryQuestionAnswerConflict: '回答已被重复提交且内容冲突',
  factoryAcceptanceUnavailable: '当前环境暂不支持确认验收',
  factoryStopped: '该任务已停止，无法继续操作',
  factoryReplayMismatch: '操作请求与已记录内容不一致，请刷新后重试',
  factoryRecoveryBudgetExceeded: '自动修复次数已达上限，请人工处理',
  githubMergeAuthorizationRequired: '请先连接 GitHub 账号后再合并',
  githubMergeForbidden: '没有该仓库的 GitHub 合并权限',
  githubMergeConflict: 'PR 存在合并冲突，请先解决冲突',
  githubMergeBlocked: 'PR 尚未满足合并检查要求',
  githubMergeHeadMoved: 'PR 已有新提交，请刷新后再确认',
  githubMergeClosed: 'PR 已关闭，无法合并',
  githubUnavailable: 'GitHub 服务暂不可用，请稍后重试',
}

export function describeError(error: unknown) {
  if (isUpgradeRequired(error)) return '请刷新页面以更新客户端'
  if (error instanceof ApiError) {
    if (error.code && Object.hasOwn(ERROR_MESSAGES, error.code)) return ERROR_MESSAGES[error.code]
    if (error.code === 'workspaceOperationFailed' && error.serverMessage) return error.serverMessage
    if (error.status === 401) return '登录已过期，请重新登录'
    if (error.status === 403) return '没有此工作区的访问权限'
    if (error.status === 429) return '请求过于频繁，请稍后重试'
    if (error.status === 422) return '请求内容无法处理，请检查配置'
    if (error.status === 409) return '操作与当前状态冲突，请核对后重试'
    if (error.status === 400) return '操作未被接受，请检查输入后重试'
  }
  if (error instanceof z.core.$ZodError) return '服务版本不匹配，请刷新页面'
  return '连接失败，请重试'
}

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

async function requestWithMeta(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
  method?: HttpMethod,
  timeoutMs = 30000,
) {
  const httpMethod: HttpMethod = method ?? (body === undefined ? 'GET' : 'POST')
  const mutating = httpMethod !== 'GET'
  const headers: Record<string, string> = {
    'X-Mikka-Rpc': '1',
    'X-Mikka-Api-Version': '1',
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  else if (mutating && path !== 'rpc') headers['Idempotency-Key'] = crypto.randomUUID()
  const response = await fetch('/mikka/api/' + path, {
    method: httpMethod,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]),
  })
  const headerRequestId = response.headers?.get('x-request-id') ?? ''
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
    const bodyRequestId =
      typeof failure?.error?.requestId === 'string'
        ? failure.error.requestId
        : typeof failure?.requestId === 'string'
          ? failure.requestId
          : ''
    throw new ApiError(response.status, code, headerRequestId || bodyRequestId)
  }
  if (noContent) {
    if (response.status !== 204) throw new ApiError(502, '', headerRequestId)
    return { data: undefined as unknown, requestId: headerRequestId }
  }
  const data = JSON.parse(await response.text(), (_, value) =>
    value?.$mikka === 'undefined' ? undefined : value,
  ) as unknown
  return { data, requestId: headerRequestId }
}
async function request(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
  method?: HttpMethod,
) {
  return (await requestWithMeta(path, body, signal, noContent, idempotencyKey, method)).data
}
async function rest<T>(
  schema: z.ZodMiniType<T>,
  path: string,
  options?: {
    method?: HttpMethod
    body?: unknown
    signal?: AbortSignal
    idempotencyKey?: string
    timeoutMs?: number
  },
) {
  const { data, requestId } = await requestWithMeta(
    path,
    options?.body,
    options?.signal,
    false,
    options?.idempotencyKey,
    options?.method,
    options?.timeoutMs,
  )
  const failed = z
    .object({
      ok: z.literal(false),
      code: z.optional(z.string()),
      error: z.optional(z.string()),
    })
    .safeParse(data)
  if (failed.success) throw new ApiError(400, failed.data.code ?? failed.data.error ?? '', requestId)
  return schema.parse(data)
}
async function restOrNull<T>(
  schema: z.ZodMiniType<T>,
  path: string,
  nullStatuses: readonly number[],
  options?: {
    method?: HttpMethod
    body?: unknown
    signal?: AbortSignal
    idempotencyKey?: string
    timeoutMs?: number
  },
): Promise<T | null> {
  try {
    return await rest(schema, path, options)
  } catch (error) {
    if (error instanceof ApiError && nullStatuses.includes(error.status)) return null
    throw error
  }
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
      code: z.optional(z.string()),
      error: z.union([z.string(), z.object({ code: z.string(), requestId: z.optional(z.string()) })]),
    })
    .safeParse(result)
  if (failure.success) {
    const err = failure.data.error
    const code = failure.data.code || (typeof err === 'string' ? err : err.code)
    const serverMessage = failure.data.code && typeof err === 'string' && err !== code ? err : ''
    const rid = (typeof err === 'string' ? '' : (err.requestId ?? '')) || requestId
    if (code === 'authRequired') throw new ApiError(401, code, rid, serverMessage)
    if (['botNotFound', 'workspaceAccessDenied'].includes(code))
      throw new ApiError(403, code, rid, serverMessage)
    if (code === 'update_required' || code === 'hosted_api_upgrade_required')
      throw new ApiError(426, code, rid, serverMessage)
    throw new ApiError(400, code, rid, serverMessage)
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

  // Wave 2 — Personal Settings, Bot CRUD, Connections, Billing/Usage, Members, Skills & MCP
  personalSettings: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.personalSettings, 'settings/personal?workspaceId=' + encodeURIComponent(workspaceId), {
      signal,
    }),
  patchPersonalSettings: (workspaceId: string, values: cfg.PersonalSettingsPatch, idempotencyKey?: string) =>
    rest(cfg.personalSettings, 'settings/personal?workspaceId=' + encodeURIComponent(workspaceId), {
      method: 'PATCH',
      body: { values },
      idempotencyKey,
    }),
  resetPersonalSettings: (workspaceId: string, group: string, idempotencyKey?: string) =>
    rest(cfg.personalSettings, 'settings/personal/reset?workspaceId=' + encodeURIComponent(workspaceId), {
      method: 'POST',
      body: { group },
      idempotencyKey,
    }),
  botDetail: (botId: string, workspaceId: string, signal?: AbortSignal) =>
    rest(
      cfg.botDetail,
      'bots/' + encodeURIComponent(botId) + '?workspaceId=' + encodeURIComponent(workspaceId),
      { signal },
    ),
  updateBot: (botId: string, workspaceId: string, patch: cfg.BotUpdate, idempotencyKey?: string) =>
    rest(
      cfg.botDetail,
      'bots/' + encodeURIComponent(botId) + '?workspaceId=' + encodeURIComponent(workspaceId),
      { method: 'PATCH', body: patch, idempotencyKey },
    ),
  archiveBot: (workspaceId: string, botId: string, archived: boolean, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid(), archived: z.boolean() }),
      'bots.archiveBot',
      [botId, archived, workspaceId],
      idempotencyKey,
    ),
  deleteBot: (workspaceId: string, botId: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid(), deleted: z.literal(true) }),
      'bots.deleteBot',
      [botId, workspaceId],
      idempotencyKey,
    ),
  archivedBots: (workspaceId: string, signal?: AbortSignal) =>
    rpc(cfg.archivedBots, 'bots.listArchivedOwnBots', [workspaceId], signal),
  agentProfiles: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.agentProfiles, 'factory/agent-profiles?workspaceId=' + encodeURIComponent(workspaceId), {
      signal,
    }),
  botInstructions: (botId: string, workspaceId: string, signal?: AbortSignal) =>
    rest(
      cfg.botInstructions,
      'bots/' + encodeURIComponent(botId) + '/instructions?workspaceId=' + encodeURIComponent(workspaceId),
      { signal },
    ),
  updateBotInstructions: (
    botId: string,
    workspaceId: string,
    instructions: string,
    idempotencyKey?: string,
  ) =>
    rest(
      cfg.botInstructions,
      'bots/' + encodeURIComponent(botId) + '/instructions?workspaceId=' + encodeURIComponent(workspaceId),
      { method: 'PATCH', body: { instructions, workspaceId }, idempotencyKey },
    ),
  subscriptions: (workspace: string, signal?: AbortSignal) =>
    rest(cfg.subscriptions, 'subscriptions?workspace=' + encodeURIComponent(workspace), { signal }),
  subscriptionAction: (input: cfg.SubscriptionActionInput, idempotencyKey?: string) =>
    rest(cfg.subscriptionActionResult, 'subscriptions', { method: 'POST', body: input, idempotencyKey }),
  githubConnection: (signal?: AbortSignal) => rest(cfg.githubConnection, 'integrations/github', { signal }),
  githubConnectUrl: (returnTo: string) =>
    '/mikka/api/integrations/github/connect?returnTo=' + encodeURIComponent(returnTo),
  disconnectGithub: (viewerId: string, githubAccountId: string, idempotencyKey?: string) =>
    rest(z.object({ viewerId: z.string(), githubAccountId: z.string() }), 'integrations/github/connection', {
      method: 'DELETE',
      body: { viewerId, githubAccountId },
      idempotencyKey,
    }),
  slackConnection: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.slackConnection, 'integrations/slack?workspaceId=' + encodeURIComponent(workspaceId), {
      signal,
    }),
  slackAction: (input: cfg.SlackActionInput, idempotencyKey?: string) =>
    rest(cfg.slackActionResult, 'integrations/slack', { method: 'POST', body: input, idempotencyKey }),
  slackConnectUrl: (intent: string) =>
    '/mikka/api/integrations/slack/connect?intent=' + encodeURIComponent(intent) + '&settings=integrations',
  linearStatus: (signal?: AbortSignal) => rest(cfg.linearStatus, 'integrations/linear/status', { signal }),
  connectLinear: (idempotencyKey?: string) =>
    mutateRpc(cfg.urlResult, 'linear-sync.startLinearOAuth', [], idempotencyKey),
  disconnectLinear: (idempotencyKey?: string) =>
    mutateRpc(
      z.object({ success: z.literal(true) }),
      'linear-sync.disconnectLinearAccount',
      [],
      idempotencyKey,
    ),
  billing: (workspaceId: string, signal?: AbortSignal) =>
    rpc(cfg.billingView, 'billing.getBilling', [workspaceId], signal),
  creditBilling: (workspaceId: string, signal?: AbortSignal) =>
    rpc(cfg.creditBilling, 'billing.getCreditBilling', [workspaceId], signal),
  usage: (workspaceId: string, month: string, signal?: AbortSignal) =>
    rpc(cfg.workspaceUsage, 'usage.getUsage', [month, workspaceId], signal),
  openBillingPortal: (workspaceId: string, returnUrl: string, idempotencyKey?: string) =>
    mutateRpc(cfg.urlResult, 'billing.openBillingPortal', [returnUrl, workspaceId], idempotencyKey),
  workspaceDetail: (workspace: string, signal?: AbortSignal) =>
    rest(cfg.workspaceDetail, 'workspace?workspace=' + encodeURIComponent(workspace), { signal }),
  inviteMembers: (workspaceId: string, emails: string[], role: cfg.MemberRole, idempotencyKey?: string) =>
    mutateRpc(
      cfg.invitationResult,
      'workspace.createWorkspaceInvitation',
      [{ workspaceId, emails, role }],
      idempotencyKey,
    ),
  updateMember: (
    workspaceId: string,
    userId: string,
    role: cfg.MemberRole,
    status: 'active' | 'suspended',
    idempotencyKey?: string,
  ) =>
    mutateRpc(
      cfg.okTrue,
      'workspace.updateWorkspaceMember',
      [{ workspaceId, userId, role, status }],
      idempotencyKey,
    ),
  revokeInvitation: (workspaceId: string, invitationId: string, idempotencyKey?: string) =>
    mutateRpc(cfg.okTrue, 'workspace.revokeWorkspaceInvitation', [workspaceId, invitationId], idempotencyKey),
  skills: (signal?: AbortSignal) => rest(cfg.skillsList, 'skills', { signal }),
  searchSkills: (q: string, page = 0, signal?: AbortSignal) =>
    rest(cfg.skillsSearch, 'skills/search?' + new URLSearchParams({ q, page: String(page) }), { signal }),
  installSkill: (
    input: { source: string; slug: string } | { name: string; slug: string; instructions: string },
    idempotencyKey?: string,
  ) => rest(cfg.skillWrap, 'skills', { method: 'POST', body: input, idempotencyKey }),
  toggleSkill: (id: string, enabled: boolean, idempotencyKey?: string) =>
    rest(cfg.skillWrap, 'skills', { method: 'PATCH', body: { id, enabled }, idempotencyKey }),
  deleteSkill: (id: string, idempotencyKey?: string) =>
    rest(cfg.deletedTrue, 'skills', { method: 'DELETE', body: { id }, idempotencyKey }),
  mcpServers: (signal?: AbortSignal) => rest(cfg.mcpList, 'integrations/mcp', { signal }),
  mcpConnections: (signal?: AbortSignal) =>
    rest(cfg.mcpConnectionSearch, 'integrations/mcp/search', { signal }),
  createMcpServer: (
    input: { name: string; url: string; transport: 'http' | 'sse'; enabled: boolean },
    idempotencyKey?: string,
  ) => rest(cfg.mcpWrap, 'integrations/mcp', { method: 'POST', body: input, idempotencyKey }),
  toggleMcpServer: (id: string, enabled: boolean, idempotencyKey?: string) =>
    rest(cfg.mcpWrap, 'integrations/mcp', { method: 'PATCH', body: { id, enabled }, idempotencyKey }),
  deleteMcpServer: (id: string, idempotencyKey?: string) =>
    rest(cfg.deletedTrue, 'integrations/mcp', { method: 'DELETE', body: { id }, idempotencyKey }),
  workspaceMcpServers: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.workspaceMcpList, 'workspaces/' + encodeURIComponent(workspaceId) + '/mcp-servers', { signal }),
  toggleWorkspaceMcpServer: (
    workspaceId: string,
    serverId: string,
    enabled: boolean,
    expectedRevision?: number,
    idempotencyKey?: string,
  ) =>
    rest(
      cfg.workspaceMcpServer,
      'workspaces/' + encodeURIComponent(workspaceId) + '/mcp-servers/' + encodeURIComponent(serverId),
      { method: 'PATCH', body: { enabled, expectedRevision }, idempotencyKey },
    ),
  setMcpEnvironments: (
    serverId: string,
    workspaceId: string,
    environmentIds: string[],
    idempotencyKey?: string,
  ) =>
    rest(cfg.mcpEnvironments, 'integrations/mcp/' + encodeURIComponent(serverId) + '/environments', {
      method: 'PATCH',
      body: { workspaceId, environmentIds },
      idempotencyKey,
    }),

  // Wave 3 — Live Warp Factory, Execution Questions, Thread Files & Thread Machine
  async threadIssue(threadId: string, signal?: AbortSignal): Promise<string | null> {
    const result = await rpc(fac.threadIssueLookup, 'agents.findThreadIssue', [threadId], signal)
    return result?.issueId ?? null
  },
  async taskPresentationForIssue(
    workspaceId: string,
    issueId: string,
    signal?: AbortSignal,
  ): Promise<fac.TaskPresentationView | null> {
    const batch = await rpc(
      fac.taskPresentationsBatch(workspaceId),
      'task-domain.getTaskPresentations',
      [{ workspaceId, issueIds: [issueId], includeFactoryIdentity: true }],
      signal,
    )
    return batch.items[issueId] ?? batch.items[issueId.toLowerCase()] ?? null
  },
  factoryFlow: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryFlowData, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', [404], {
      signal,
    }),
  factoryActivity: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryActivityData, 'factory/tasks/' + encodeURIComponent(taskId) + '/activity', [404], {
      signal,
    }),
  factoryApprovalEvidence: (taskId: string, signal?: AbortSignal) =>
    restOrNull(
      fac.factoryApprovalEvidence,
      'factory/tasks/' + encodeURIComponent(taskId) + '/approval',
      [404],
      { signal },
    ),
  factoryApproveSpec: (taskId: string, input: fac.FactorySpecApprovalInput, idempotencyKey?: string) =>
    rest(fac.factorySpecApprovalResult, 'factory/tasks/' + encodeURIComponent(taskId) + '/flow', {
      method: 'POST',
      body: { operation: 'approve_spec', input },
      idempotencyKey: idempotencyKey ?? input.eventId,
    }),
  factorySubmitApproval: <Op extends fac.FactoryApprovalOperation>(
    taskId: string,
    operation: Op,
    input: fac.FactoryApprovalInput<Op>,
    idempotencyKey?: string,
  ) =>
    rest(fac.factoryApprovalResult, 'factory/tasks/' + encodeURIComponent(taskId) + '/approval', {
      method: 'POST',
      body: { operation, input },
      idempotencyKey: idempotencyKey ?? input.eventId,
    }),
  factoryPendingQuestions: (taskId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryPendingQuestions, 'factory/questions?taskId=' + encodeURIComponent(taskId), [404], {
      signal,
    }),
  factoryQuestion: (questionId: string, signal?: AbortSignal) =>
    restOrNull(fac.factoryQuestionDetail, 'factory/questions/' + encodeURIComponent(questionId), [404], {
      signal,
    }),
  factoryAnswerQuestion: (questionId: string, body: fac.FactoryQuestionAnswerBody, idempotencyKey?: string) =>
    rest(fac.factoryQuestionAnswerResult, 'factory/questions/' + encodeURIComponent(questionId), {
      method: 'POST',
      body,
      idempotencyKey: idempotencyKey ?? body.answerId,
    }),
  threadFiles: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadFilesData, 'threads/' + encodeURIComponent(runId) + '/files', [404], {
      signal,
      timeoutMs: 60_000,
    }),
  threadMachine: (runId: string, signal?: AbortSignal) =>
    restOrNull(fac.threadMachineData, 'threads/' + encodeURIComponent(runId) + '/machine', [404], {
      signal,
    }),
  threadMachineAction: (runId: string, body: fac.ThreadMachineActionBody, idempotencyKey?: string) =>
    rest(fac.threadMachineActionResult, 'threads/' + encodeURIComponent(runId) + '/machine', {
      method: 'POST',
      body,
      idempotencyKey,
      timeoutMs: 300_000,
    }),
}
