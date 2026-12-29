import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, threadModels, type Account, type Bot, type Environment } from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown, Cloud, Folder, Monitor } from 'lucide-react'
import type { Draft } from './Composer'
import { Notice, type OpenView } from './controls'
import { ModelPicker, ModelSettingsLink } from './ModelPicker'
import { AgentBrandMark, harnessBrand, providerBrand } from './ProviderMark'

export type StartProps = {
  scope: string
  account: Account
  environments: Environment[]
  activeFactory?: Bot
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
  const { t } = useTranslation('threads')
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
      label: unavailable ? t('Mikka Cloud unavailable') : 'Mikka Cloud',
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
  const { t } = useTranslation('threads')
  const { selection, env, machine, machines, environments, create } = props
  const { draft, change, locked } = selection
  return (
    <>
      <Picker
        label={t('Machine')}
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
        label={t('Environment')}
        value={draft.environmentId ?? 'default'}
        disabled={locked}
        items={[
          { id: 'default', label: t('Default environment') },
          ...environments.map((e) => ({ id: e.id, label: e.name })),
          { id: 'create', label: t('New environment') },
        ]}
        change={(id) =>
          id === 'create'
            ? create()
            : change({ repositoryKey: undefined, environmentId: id === 'default' ? undefined : id })
        }
      >
        <Folder />
        <span className="truncate">
          {env?.name ?? (draft.environmentId ? t('Environment unavailable') : t('Default environment'))}
        </span>
        <ChevronDown />
      </Picker>
    </>
  )
}

type Models = ReturnType<typeof threadModels>
type ModelProps = { selection: Selection; models: Models; model?: Models[number] }

function ModelChoices({ selection, models, model }: ModelProps) {
  const { t } = useTranslation('threads')
  const { draft, change, locked } = selection
  return (
    <>
      <ModelPicker
        value={draft.model?.id ?? 'default'}
        label={draft.model ? (model?.label ?? t('Model unavailable')) : t('Default model')}
        items={[
          { id: 'default', label: t('Default model') },
          ...models.map(({ id, label, provider }) => ({ id, label, brand: providerBrand(provider) })),
        ]}
        disabled={locked || (!models.length && !draft.model)}
        change={(id) => change({ model: id === 'default' ? undefined : { id } })}
      />
      {model && model.efforts.length > 0 && (
        <Picker
          label={t('Reasoning effort')}
          value={draft.model?.effort ?? 'default'}
          disabled={locked}
          items={[
            { id: 'default', label: t('Default effort') },
            ...model.efforts.map((id) => ({ id, label: id })),
          ]}
          change={(effort) =>
            change({ model: { id: model.id, effort: effort === 'default' ? undefined : effort } })
          }
        >
          <span className="truncate">
            {draft.model?.effort ?? model.defaultEffort ?? t('Default effort')}
          </span>
          <ChevronDown />
        </Picker>
      )}
    </>
  )
}

export function useThreadPickers(props: StartProps, locked: boolean, change: Selection['change']) {
  const { t } = useTranslation('threads')
  const { scope, account, environments, editor } = props
  const { draft, createEnvironment } = editor
  const { order, cloud } = useMachineOrder(scope, account.workspace.id)
  const devices = order.data?.threadDevices ?? []
  const deviceId = draft.machineId !== 'cloud' ? draft.machineId : undefined
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
    enabled: !!deviceId,
  })
  const device = devices.find((d) => d.id === deviceId)
  const installed = new Set<string>(device?.harnesses)
  const available = (deviceAgents.data ?? []).filter(
    (a) => a.deviceId === deviceId && installed.has(a.harness),
  )
  const agent = draft.agentId
    ? available.find((a) => a.id === draft.agentId)
    : (available.find((a) => a.harness === order.data?.preferredHarness) ?? available[0])
  const agents = available.map(({ id, name, harness }) => ({
    id,
    label: name,
    icon: <AgentBrandMark brand={harnessBrand(harness)} />,
  }))
  const gatewayMissing =
    !!order.data?.entries.length &&
    order.data.entries.every((entry) => entry.block?.reason === 'gatewayNotConfigured')
  const machines: Choice[] = [cloud, ...devices.map(({ id, name }) => ({ id, label: name }))]
  const machineId = draft.machineId ?? (order.data?.cloudReady ? 'cloud' : '')
  const machine = machines.find((item) => item.id === machineId) ?? {
    id: machineId,
    disabled: true,
    label: machineId
      ? t('Device unavailable')
      : cloud.disabled && order.isSuccess && machines.length === 1
        ? t('No machines available')
        : t('Choose machine'),
  }
  const models =
    order.data && machineId
      ? threadModels(order.data, deviceId ? (agent ? [agent.harness] : []) : undefined)
      : []
  const model = models.find((m) => m.id === draft.model?.id)
  const env = environments.find((e) => e.id === draft.environmentId)
  const repoMissing = !!draft.repositoryKey && !env?.repositoryKeys.includes(draft.repositoryKey)
  const selection = { draft, locked, change }
  return {
    deviceId,
    agentId: agent?.id,
    ready:
      order.isSuccess &&
      !machine.disabled &&
      !gatewayMissing &&
      (!deviceId || (!!agent && deviceAgents.isSuccess)) &&
      (!draft.model || !!model) &&
      (!draft.environmentId || !!env) &&
      !repoMissing,
    context: (
      <>
        {deviceId && (
          <Picker
            label={t('Device agent')}
            value={agent?.id ?? ''}
            disabled={locked || !agents.length}
            items={agents}
            change={(agentId) => change({ model: undefined, agentId })}
          >
            <span className="truncate">
              {agent?.name ?? t(deviceAgents.isPending ? 'Loading agents…' : 'Agent unavailable')}
            </span>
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
        {env && (env.repositoryKeys.length > 0 || repoMissing) && (
          <div className="ml-auto max-w-full">
            <Picker
              label={t('Repository')}
              value={draft.repositoryKey ?? 'default'}
              disabled={locked}
              items={[
                { id: 'default', label: t('Default repository') },
                ...env.repositoryKeys.map((id) => ({ id, label: id })),
              ]}
              change={(id) => change({ repositoryKey: id === 'default' ? undefined : id })}
            >
              <span className="truncate">
                {repoMissing ? t('Repository unavailable') : (draft.repositoryKey ?? t('Default repository'))}
              </span>
              <ChevronDown />
            </Picker>
          </div>
        )}
      </>
    ),
    model: <ModelChoices selection={selection} models={models} model={model} />,
    notices: (
      <>
        {gatewayMissing && (
          <p role="status" className="text-muted-foreground text-xs">
            {t('The model gateway is not configured. Choose a subscription or contact your administrator.')}{' '}
            <ModelSettingsLink />
          </p>
        )}
        {repoMissing && env && <p role="status">{t('Choose another repository before sending.')}</p>}
        <Notice error={order.error} retry={order.refetch} />
        {deviceId && <Notice error={deviceAgents.error} retry={deviceAgents.refetch} />}
      </>
    ),
  }
}
