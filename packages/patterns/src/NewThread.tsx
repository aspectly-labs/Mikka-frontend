import { useMutation, useQuery, useQueryClient, useIsMutating } from '@tanstack/react-query'
import {
  api,
  ApiError,
  send,
  threadModels,
  type Account,
  type Bot,
  type Environment,
  type Submission,
  type ThreadStart,
} from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown, CodeXml, GitPullRequest, Terminal, FlaskConical } from 'lucide-react'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { ModelPicker } from './ModelPicker'
import {
  renderNewThreadPickers,
  renderNewThreadStatus,
  type NewThreadActionsTuple,
  type NewThreadOptionsTuple,
} from './NewThreadPickers'

const examples = [
  ['分析代码', CodeXml, '分析当前仓库的目录结构和主要模块，梳理一次请求的完整调用链。'],
  ['审查改动', GitPullRequest, '审查当前分支相对默认分支的改动，按影响列出可能的回归和对应代码位置。'],
  ['补充测试', FlaskConical, '为最近一次提交中变更的逻辑补充边界测试，运行相关测试并报告结果。'],
] as const

export const agents = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude_code', label: 'Claude Code' },
]

function useNewThreadOptions(
  scope: string,
  account: Account,
  draft: Draft,
  environments: Environment[],
): NewThreadOptionsTuple {
  const dispatch = draft.dispatch ?? { agent: 'codex', cloud: false }
  const env = environments.find((e) => e.id === dispatch.environmentId)
  const withTask = !!draft.withTask
  const deviceId = !withTask && draft.machineId !== 'cloud' ? draft.machineId : undefined
  const local = !!deviceId
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(account.workspace.id, signal),
  })
  const devices = useQuery({
    queryKey: [scope, 'devices'],
    queryFn: ({ signal }) => api.devices(signal),
    enabled: !withTask,
  })
  const device = devices.data?.find((d) => d.id === deviceId)
  const installed = device?.harnesses.filter((h) => h.installed).map((h) => h.harness) ?? []
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
    enabled: local,
  })
  const availableAgents = (deviceAgents.data ?? []).filter(
    (a) =>
      a.deviceId === deviceId &&
      ['codex', 'claude_code'].includes(a.harness) &&
      installed.includes(a.harness),
  )
  const agentOptions = [
    { id: 'default', label: '设备默认 Agent' },
    ...availableAgents.map(({ id, name }) => ({ id, label: name })),
  ]
  const agent = agentOptions.find((a) => a.id === (draft.agentId ?? 'default'))
  const harnesses = availableAgents
    .filter((a) => !draft.agentId || a.id === draft.agentId)
    .map((a) => a.harness)
  // Local workspaces skip the cloud readiness probe. Explicit Cloud still goes to startThread.
  const cloudUnavailable = order.data?.location === 'cloud' && !order.data.cloudReady
  const defaultMachine = order.data?.cloudReady ? 'cloud' : ''
  const machineId = withTask ? (dispatch.cloud ? 'cloud' : 'auto') : (draft.machineId ?? defaultMachine)
  const models = order.data && machineId ? threadModels(order.data, local ? harnesses : undefined) : []
  const model = models.find((m) => m.id === draft.model?.id)
  const cloud = {
    id: 'cloud',
    label: cloudUnavailable ? 'Mikka Cloud 不可用' : 'Mikka Cloud',
    disabled: !order.isSuccess || cloudUnavailable,
  }
  const machines = withTask
    ? [{ id: 'auto', label: '按工作区设置' }, cloud]
    : [
        cloud,
        ...(devices.data ?? [])
          .filter((item) => item.enabled && order.data?.readyDeviceIds.includes(item.id))
          .map((item) => ({ id: item.id, label: item.name })),
      ]
  const machine = machines.find((item) => item.id === machineId)
  const machineUnavailable =
    !machine || (machineId !== 'auto' && !order.isSuccess) || (machineId === 'cloud' && cloudUnavailable)
  return [
    dispatch,
    env,
    withTask,
    deviceId,
    local,
    order,
    devices,
    deviceAgents,
    agentOptions,
    agent,
    cloudUnavailable,
    machineId,
    models,
    model,
    machines,
    machine,
    machineUnavailable,
  ] as const
}

function useNewThreadActions(
  scope: string,
  account: Account,
  bot: Bot | undefined,
  draft: Draft,
  opts: NewThreadOptionsTuple,
  update: (patch: Partial<Draft>, completedId?: string) => void,
  open: (view: string) => void,
): NewThreadActionsTuple {
  const [dispatch, , withTask, deviceId] = opts
  const client = useQueryClient()
  const key = [scope, 'dispatch']
  const busy = useIsMutating({ mutationKey: key }) > 0
  const pendingDispatch = draft.pendingDispatch
  const locked = busy || !!pendingDispatch || !!draft.pendingStart
  const launch = useMutation({
    networkMode: 'always',
    mutationKey: key,
    mutationFn: ({ input }: { input: ThreadStart; replay: boolean }) => api.startThread(input),
    onSuccess: ({ threadId }, { input }) => {
      update(
        { text: '', submissionId: undefined, pendingStart: undefined, createdThreadId: threadId },
        input.requestId,
      )
      void client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
    onError: (error, { input, replay }) => {
      // A rejection of a replay cannot rule out a previously accepted request.
      if (replay) return
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        ![408, 429].includes(error.status)
      )
        update({ submissionId: undefined, pendingStart: undefined }, input.requestId)
    },
  })
  const submit = useMutation({
    networkMode: 'always',
    mutationKey: key,
    mutationFn: async (input: Submission) => {
      if (!draft.awaitingReceipt) {
        await send(input, AbortSignal.timeout(45000))
        update({ awaitingReceipt: true }, input.id)
      }
      const receipt = await api.receipt(input.workspace, input.botId, input.id)
      if (!receipt) return null
      update(
        { text: '', submissionId: undefined, pendingDispatch: undefined, awaitingReceipt: undefined },
        input.id,
      )
      await Promise.all(
        ['directory', 'tasks', 'chat'].map((k) => client.invalidateQueries({ queryKey: [scope, k] })),
      )
      return receipt
    },
  })
  function change(patch: Partial<Draft>) {
    submit.reset()
    launch.reset()
    update({
      ...patch,
      submissionId: undefined,
      pendingDispatch: undefined,
      awaitingReceipt: undefined,
      createdThreadId: undefined,
    })
  }
  function start() {
    if (client.isMutating({ mutationKey: key })) return
    if (!withTask) {
      const input: ThreadStart = draft.pendingStart ?? {
        requestId: crypto.randomUUID(),
        expectedOwnerId: account.currentAccountId,
        expectedWorkspaceId: account.workspace.id,
        message: draft.text.trim(),
        environmentId: dispatch.environmentId,
        machine: deviceId ? { kind: 'device', deviceId, agentId: draft.agentId } : { kind: 'cloud' },
        repositoryKey: draft.repositoryKey,
        model: draft.model,
      }
      update({ submissionId: input.requestId, pendingStart: input })
      launch.mutate(
        { input, replay: !!draft.pendingStart },
        { onSuccess: ({ threadId }) => open('thread:' + threadId) },
      )
      return
    }
    if (pendingDispatch) return submit.mutate(pendingDispatch)
    if (!bot) return
    const input = {
      id: crypto.randomUUID(),
      text: draft.text.trim(),
      dispatch,
      botId: bot.id,
      owner: account.currentAccountId,
      workspace: account.workspace.id,
    }
    update({ submissionId: input.id, pendingDispatch: input })
    submit.mutate(input)
  }
  return [busy, pendingDispatch, locked, launch, submit, change, start] as const
}

function renderModelControl(
  opts: NewThreadOptionsTuple,
  draft: Draft,
  locked: boolean,
  change: (patch: Partial<Draft>) => void,
) {
  const [dispatch, , withTask, , , , , , , , , , models, model] = opts
  if (withTask) {
    return (
      <Picker
        label="执行 Agent"
        value={dispatch.agent}
        items={agents}
        disabled={locked}
        change={(id) =>
          change({ dispatch: { ...dispatch, agent: id === 'codex' ? 'codex' : 'claude_code' } })
        }
      >
        <Terminal />
        {agents.find((a) => a.id === dispatch.agent)?.label}
        <ChevronDown />
      </Picker>
    )
  }
  return (
    <ModelPicker
      value={draft.model?.id ?? 'default'}
      label={draft.model ? (model?.label ?? '模型不可用') : '默认模型'}
      items={[{ id: 'default', label: '默认模型' }, ...models]}
      disabled={locked || (!models.length && !draft.model)}
      change={(id) => change({ model: id === 'default' ? undefined : { id } })}
    />
  )
}

export function NewThread({
  account,
  scope,
  bot,
  draft,
  update,
  environments,
  create,
  open,
}: {
  account: Account
  scope: string
  bot?: Bot
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  environments: Environment[]
  create: () => void
  open: (view: string) => void
}) {
  const online = useComposerOnline()
  const opts = useNewThreadOptions(scope, account, draft, environments)
  const actions = useNewThreadActions(scope, account, bot, draft, opts, update, open)
  const [dispatch, env, withTask, , local, , , , , agent, , , , model, , , machineUnavailable] = opts
  const [, , locked, , submit, change, start] = actions
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-178 flex-col justify-center gap-3 px-4 py-8 sm:px-7">
        <h1 className="text-xl font-semibold">新建线程</h1>
        {renderNewThreadPickers(opts, draft, environments, locked, create, change)}
        <Composer
          online={online}
          draft={draft}
          update={change}
          welcome={false}
          submit={start}
          placeholder="描述要完成的工作…"
          examples={submit.isSuccess ? undefined : examples}
          disabled={locked}
          sendDisabled={
            (withTask && !bot) ||
            machineUnavailable ||
            (local && !agent) ||
            (!withTask && !!draft.model && !model) ||
            (!!dispatch.environmentId && !env)
          }
          tools={
            <Picker
              label="创建方式"
              value={withTask ? 'task' : 'thread'}
              disabled={locked}
              items={[
                { id: 'thread', label: '独立线程' },
                { id: 'task', label: '同时创建任务' },
              ]}
              change={(id) => change({ withTask: id === 'task' })}
            >
              {withTask ? '同时创建任务' : '独立线程'}
              <ChevronDown />
            </Picker>
          }
          model={renderModelControl(opts, draft, locked, change)}
        />
        {renderNewThreadStatus(opts, actions, draft, Boolean(bot), open, online)}
      </div>
    </div>
  )
}
