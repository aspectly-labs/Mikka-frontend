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
import { Button, Picker, Tabs } from '@mikka/ui'
import {
  Cloud,
  ChevronDown,
  CodeXml,
  Folder,
  GitPullRequest,
  Monitor,
  Terminal,
  FlaskConical,
} from 'lucide-react'
import { Composer, type Draft } from './Composer'
import { Notice } from './controls'
import { ModelPicker } from './ModelPicker'

const examples = [
  ['分析代码', CodeXml, '分析当前仓库的目录结构和主要模块，梳理一次请求的完整调用链。'],
  ['审查改动', GitPullRequest, '审查当前分支相对默认分支的改动，按影响列出可能的回归和对应代码位置。'],
  ['补充测试', FlaskConical, '为最近一次提交中变更的逻辑补充边界测试，运行相关测试并报告结果。'],
] as const
export const agents = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude_code', label: 'Claude Code' },
]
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
  const client = useQueryClient()
  const dispatch = draft.dispatch ?? { agent: 'codex', cloud: false }
  const env = environments.find((e) => e.id === dispatch.environmentId)
  const outcome = draft.outcome ?? 'delivery'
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
          .filter((device) => device.enabled && order.data?.readyDeviceIds.includes(device.id))
          .map((device) => ({ id: device.id, label: device.name })),
      ]
  const machine = machines.find((item) => item.id === machineId)
  const machineUnavailable =
    !machine || (machineId !== 'auto' && !order.isSuccess) || (machineId === 'cloud' && cloudUnavailable)
  const key = [scope, 'dispatch']
  const busy = useIsMutating({ mutationKey: key }) > 0
  const pendingDispatch = draft.pendingDispatch
  const locked = busy || !!pendingDispatch || !!draft.pendingStart
  const launch = useMutation({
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
    if (pendingDispatch) {
      submit.mutate(pendingDispatch)
      return
    }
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
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-178 flex-col justify-center gap-3 px-4 py-8 sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">新建线程</h1>
          <Tabs
            label="Warp Factory 模式"
            value={outcome}
            change={(next) =>
              change({
                outcome: next === 'answer' ? 'answer' : 'delivery',
                ...(next === 'answer' ? { withTask: false } : {}),
              })
            }
            items={[
              { id: 'delivery', label: '代码与交付', disabled: locked },
              { id: 'answer', label: '快速问答', disabled: locked },
            ]}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {outcome === 'answer'
            ? 'Warp Factory · 快速问答：分诊 → 完成（跳过方案与实现）'
            : 'Warp Factory · 代码与交付：分诊 → 实现 → 审阅 → 交给你 → 完成'}
        </p>
        <div className="flex flex-wrap items-center text-muted-foreground">
          <Picker
            label="环境"
            value={dispatch.environmentId ?? 'default'}
            disabled={locked}
            items={[
              { id: 'default', label: '默认环境' },
              ...environments.map((e) => ({ id: e.id, label: e.name })),
              { id: 'create', label: '新建环境' },
            ]}
            change={(id) =>
              id === 'create'
                ? create()
                : change({
                    repositoryKey: undefined,
                    dispatch: { ...dispatch, environmentId: id === 'default' ? undefined : id },
                  })
            }
          >
            <Folder />
            <span className="truncate">
              {env?.name ?? (dispatch.environmentId ? '环境不可用' : '默认环境')}
            </span>
            <ChevronDown />
          </Picker>
          <Picker
            label="执行机器"
            value={machineId}
            disabled={locked}
            items={machines}
            change={(id) =>
              withTask
                ? change({ dispatch: { ...dispatch, cloud: id === 'cloud' } })
                : change({ model: undefined, agentId: undefined, machineId: id })
            }
          >
            {machineId === 'cloud' ? <Cloud /> : <Monitor />}
            <span className="truncate">
              {machine?.label ??
                (machineId
                  ? '设备不可用'
                  : cloudUnavailable && machines.length === 1 && devices.isSuccess
                    ? '暂无可用机器'
                    : '选择机器')}
            </span>
            <ChevronDown />
          </Picker>
          {local && (
            <Picker
              label="设备 Agent"
              value={draft.agentId ?? 'default'}
              disabled={locked}
              items={agentOptions}
              change={(id) => change({ model: undefined, agentId: id === 'default' ? undefined : id })}
            >
              <Terminal />
              <span className="truncate">{agent?.label ?? 'Agent 不可用'}</span>
              <ChevronDown />
            </Picker>
          )}
          {!withTask && !!env?.repositoryKeys.length && (
            <Picker
              label="仓库"
              value={draft.repositoryKey ?? 'default'}
              disabled={locked}
              items={[
                { id: 'default', label: '默认仓库' },
                ...env.repositoryKeys.map((id) => ({ id, label: id })),
              ]}
              change={(id) => change({ repositoryKey: id === 'default' ? undefined : id })}
            >
              <span className="truncate">{draft.repositoryKey ?? '默认仓库'}</span>
              <ChevronDown />
            </Picker>
          )}
          {!withTask && model && model.efforts.length > 0 && (
            <Picker
              label="推理强度"
              value={draft.model?.effort ?? 'default'}
              disabled={locked}
              items={[
                { id: 'default', label: '默认强度' },
                ...model.efforts.map((id) => ({ id, label: id })),
              ]}
              change={(effort) =>
                change({ model: { id: model.id, effort: effort === 'default' ? undefined : effort } })
              }
            >
              <span className="truncate">{draft.model?.effort ?? model.defaultEffort ?? '默认强度'}</span>
              <ChevronDown />
            </Picker>
          )}
        </div>
        {withTask && env && (
          <p className="px-3 text-muted-foreground wrap-anywhere">{env.repositoryKeys.join(' · ')}</p>
        )}
        <Composer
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
          model={
            withTask ? (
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
            ) : (
              <ModelPicker
                value={draft.model?.id ?? 'default'}
                label={draft.model ? (model?.label ?? '模型不可用') : '默认模型'}
                items={[{ id: 'default', label: '默认模型' }, ...models]}
                disabled={locked || (!models.length && !draft.model)}
                change={(id) => change({ model: id === 'default' ? undefined : { id } })}
              />
            )
          }
        />
        {withTask && !bot && !pendingDispatch && <p role="status">等待可用的 Bot</p>}
        {!withTask && <Notice error={devices.error} retry={devices.refetch} />}
        <Notice error={order.error} retry={order.refetch} />
        {local && <Notice error={deviceAgents.error} retry={deviceAgents.refetch} />}
        <Notice error={launch.error} />
        {draft.pendingStart && !busy && (
          <div role="status" className="flex flex-wrap items-center gap-2 py-5">
            线程创建结果待确认<Button onClick={start}>重试创建</Button>
            <Button onClick={() => open('threads')}>查看线程</Button>
          </div>
        )}
        {draft.createdThreadId && (
          <Button onClick={() => open('thread:' + draft.createdThreadId)}>查看已创建的线程</Button>
        )}
        <Notice error={submit.error} />
        {pendingDispatch && !busy && (
          <div role="status" className="flex flex-wrap items-center gap-2 py-5">
            派发结果待确认
            <Button variant="outline" onClick={start}>
              {draft.awaitingReceipt ? '查询回执' : '重试派发'}
            </Button>
            <Button onClick={() => change({})}>作为新任务编辑</Button>
          </div>
        )}
        {submit.data && (
          <div role="status" className="flex items-center gap-2 py-5">
            已提交{submit.data.identifier}
            <Button variant="outline" onClick={() => open('home')}>
              查看 Bot 回复
            </Button>
            <Button onClick={() => open('threads')}>查看线程</Button>
          </div>
        )}
      </div>
    </div>
  )
}
