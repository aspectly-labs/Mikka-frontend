import type { Environment, Submission } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown, Cloud, Folder, Monitor, Terminal } from 'lucide-react'
import type { Draft } from './Composer'
import { Notice } from './controls'

export type PickerChoice = { id: string; label: string; disabled?: boolean }
export type ResolvedModel = { id: string; label: string; efforts: string[]; defaultEffort?: string }

export type NewThreadOptionsTuple = readonly [
  dispatch: NonNullable<Draft['dispatch']>,
  env: Environment | undefined,
  withTask: boolean,
  deviceId: string | undefined,
  local: boolean,
  order: { isSuccess: boolean; error: unknown; refetch: () => Promise<unknown> },
  devices: { isSuccess: boolean; error: unknown; refetch: () => Promise<unknown> },
  deviceAgents: { error: unknown; refetch: () => Promise<unknown> },
  agentOptions: PickerChoice[],
  agent: PickerChoice | undefined,
  cloudUnavailable: boolean,
  machineId: string,
  models: ResolvedModel[],
  model: ResolvedModel | undefined,
  machines: PickerChoice[],
  machine: PickerChoice | undefined,
  machineUnavailable: boolean,
]

export type NewThreadActionsTuple = readonly [
  busy: boolean,
  pendingDispatch: Submission | undefined,
  locked: boolean,
  launch: { error: unknown },
  submit: { isSuccess: boolean; error: unknown; data?: { identifier: string } | null },
  change: (patch: Partial<Draft>) => void,
  start: () => void,
]

function renderSecondaryPickers(
  opts: NewThreadOptionsTuple,
  draft: Draft,
  locked: boolean,
  change: (patch: Partial<Draft>) => void,
) {
  const [, env, withTask, , local, , , , agentOptions, agent, , , , model] = opts
  return (
    <>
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

export function renderNewThreadPickers(
  opts: NewThreadOptionsTuple,
  draft: Draft,
  environments: Environment[],
  locked: boolean,
  create: () => void,
  change: (patch: Partial<Draft>) => void,
) {
  const [dispatch, env, withTask, , , , devices, , , , cloudUnavailable, machineId, , , machines, machine] =
    opts
  return (
    <>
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
        {renderSecondaryPickers(opts, draft, locked, change)}
      </div>
      {withTask && env && (
        <p className="px-3 text-muted-foreground wrap-anywhere">{env.repositoryKeys.join(' · ')}</p>
      )}
    </>
  )
}

export function renderNewThreadStatus(
  opts: NewThreadOptionsTuple,
  actions: NewThreadActionsTuple,
  draft: Draft,
  hasBot: boolean,
  open: (view: string) => void,
  online: boolean,
) {
  const [, , withTask, , local, order, devices, deviceAgents] = opts
  const [busy, pendingDispatch, , launch, submit, change, start] = actions
  return (
    <>
      {withTask && !hasBot && !pendingDispatch && <p role="status">等待可用的 Bot</p>}
      {!withTask && <Notice error={devices.error} retry={devices.refetch} />}
      <Notice error={order.error} retry={order.refetch} />
      {local && <Notice error={deviceAgents.error} retry={deviceAgents.refetch} />}
      <Notice error={launch.error} />
      {draft.pendingStart && !busy && (
        <div role="status" className="flex flex-wrap items-center gap-2 py-5">
          线程创建结果待确认
          <Button disabled={!online} onClick={start}>
            重试创建
          </Button>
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
          <Button variant="outline" disabled={!online} onClick={start}>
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
    </>
  )
}
