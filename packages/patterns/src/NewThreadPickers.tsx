import { useQuery } from '@tanstack/react-query'
import { api, threadModels, type Account, type Environment } from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown, Cloud, Folder, Monitor, Terminal } from 'lucide-react'
import type { Draft } from './Composer'
import { Notice, type OpenView } from './controls'
import { ModelPicker } from './ModelPicker'

export type StartProps = {
  scope: string
  account: Account
  environments: Environment[]
  editor: {
    draft: Draft
    update: (patch: Partial<Draft>, completedId?: string) => void
    createEnvironment: () => void
    open: OpenView
  }
}

type Choice = { id: string; label: string; disabled?: boolean }
type Selection = { locked: boolean; change: (patch: Partial<Draft>) => void; draft: Draft }

export function useMachineOrder(scope: string, workspace: string) {
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(workspace, signal),
  })
  // Local workspaces skip the cloud readiness probe. Explicit Cloud still goes to the server.
  const unavailable = order.data?.location === 'cloud' && !order.data.cloudReady
  return {
    order,
    cloud: {
      id: 'cloud',
      label: unavailable ? 'Mikka Cloud 不可用' : 'Mikka Cloud',
      disabled: !order.isSuccess || unavailable,
    },
  }
}

type ExecutionProps = {
  selection: Selection
  environments: Environment[]
  create: () => void
  env?: Environment
  machine: Choice
  machines: Choice[]
}

export function ExecutionPickers(props: ExecutionProps) {
  const { selection, env, machine, machines, environments, create } = props
  const { draft, change, locked } = selection
  return (
    <>
      <Picker
        label="执行机器"
        value={machine.id}
        items={machines}
        disabled={locked}
        change={(machineId) => change({ model: undefined, agentId: undefined, machineId })}
      >
        {machine.id === 'cloud' ? <Cloud /> : <Monitor />}
        <span className="truncate">{machine.label}</span>
        <ChevronDown />
      </Picker>
      <Picker
        label="环境"
        value={draft.environmentId ?? 'default'}
        disabled={locked}
        items={[
          { id: 'default', label: '默认环境' },
          ...environments.map((e) => ({ id: e.id, label: e.name })),
          { id: 'create', label: '新建环境' },
        ]}
        change={(id) =>
          id === 'create'
            ? create()
            : change({ repositoryKey: undefined, environmentId: id === 'default' ? undefined : id })
        }
      >
        <Folder />
        <span className="truncate">{env?.name ?? (draft.environmentId ? '环境不可用' : '默认环境')}</span>
        <ChevronDown />
      </Picker>
    </>
  )
}

type Models = ReturnType<typeof threadModels>
type ModelProps = { selection: Selection; models: Models; model?: Models[number] }

function ModelChoices({ selection, models, model }: ModelProps) {
  const { draft, change, locked } = selection
  return (
    <>
      <ModelPicker
        value={draft.model?.id ?? 'default'}
        label={draft.model ? (model?.label ?? '模型不可用') : '默认模型'}
        items={[{ id: 'default', label: '默认模型' }, ...models]}
        disabled={locked || (!models.length && !draft.model)}
        change={(id) => change({ model: id === 'default' ? undefined : { id } })}
      />
      {model && model.efforts.length > 0 && (
        <Picker
          label="推理强度"
          value={draft.model?.effort ?? 'default'}
          disabled={locked}
          items={[{ id: 'default', label: '默认强度' }, ...model.efforts.map((id) => ({ id, label: id }))]}
          change={(effort) =>
            change({ model: { id: model.id, effort: effort === 'default' ? undefined : effort } })
          }
        >
          <span className="truncate">{draft.model?.effort ?? model.defaultEffort ?? '默认强度'}</span>
          <ChevronDown />
        </Picker>
      )}
    </>
  )
}

export function useThreadPickers(props: StartProps, locked: boolean, change: Selection['change']) {
  const { scope, account, environments, editor } = props
  const { draft, createEnvironment } = editor
  const { order, cloud } = useMachineOrder(scope, account.workspace.id)
  const devices = useQuery({ queryKey: [scope, 'devices'], queryFn: ({ signal }) => api.devices(signal) })
  const deviceId = draft.machineId !== 'cloud' ? draft.machineId : undefined
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
    enabled: !!deviceId,
  })
  const device = devices.data?.find((d) => d.id === deviceId)
  const installed = device?.harnesses.filter((h) => h.installed).map((h) => h.harness) ?? []
  const available = (deviceAgents.data ?? []).filter(
    (a) =>
      a.deviceId === deviceId &&
      ['codex', 'claude_code'].includes(a.harness) &&
      installed.includes(a.harness),
  )
  const agents = [
    { id: 'default', label: '设备默认 Agent' },
    ...available.map(({ id, name }) => ({ id, label: name })),
  ]
  const agent = agents.find((a) => a.id === (draft.agentId ?? 'default'))
  const harnesses = available.filter((a) => !draft.agentId || a.id === draft.agentId).map((a) => a.harness)
  const machines: Choice[] = [
    cloud,
    ...(devices.data ?? [])
      .filter((item) => item.enabled && order.data?.readyDeviceIds.includes(item.id))
      .map((item) => ({ id: item.id, label: item.name })),
  ]
  const machineId = draft.machineId ?? (order.data?.cloudReady ? 'cloud' : '')
  const machine = machines.find((item) => item.id === machineId) ?? {
    id: machineId,
    disabled: true,
    label: machineId
      ? '设备不可用'
      : cloud.disabled && order.isSuccess && machines.length === 1 && devices.isSuccess
        ? '暂无可用机器'
        : '选择机器',
  }
  const models = order.data && machineId ? threadModels(order.data, deviceId ? harnesses : undefined) : []
  const model = models.find((m) => m.id === draft.model?.id)
  const env = environments.find((e) => e.id === draft.environmentId)
  const selection = { draft, locked, change }
  return {
    deviceId,
    ready:
      order.isSuccess &&
      !machine.disabled &&
      !!agent &&
      (!draft.model || !!model) &&
      (!draft.environmentId || !!env),
    context: (
      <>
        {deviceId && (
          <Picker
            label="设备 Agent"
            value={draft.agentId ?? 'default'}
            disabled={locked}
            items={agents}
            change={(id) => change({ model: undefined, agentId: id === 'default' ? undefined : id })}
          >
            <Terminal />
            <span className="truncate">{agent?.label ?? 'Agent 不可用'}</span>
            <ChevronDown />
          </Picker>
        )}
        <ExecutionPickers
          selection={selection}
          env={env}
          environments={environments}
          create={createEnvironment}
          machine={machine}
          machines={machines}
        />
        {!!env?.repositoryKeys.length && (
          <div className="ml-auto max-w-full">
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
          </div>
        )}
      </>
    ),
    model: <ModelChoices selection={selection} models={models} model={model} />,
    notices: (
      <>
        <Notice error={devices.error} retry={devices.refetch} />
        <Notice error={order.error} retry={order.refetch} />
        {deviceId && <Notice error={deviceAgents.error} retry={deviceAgents.refetch} />}
      </>
    ),
  }
}
