import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  api,
  ApiError,
  type FactoryWorker,
  type FactoryWorkerCreateInput,
  type WorkerEffort,
  type WorkerRouting,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { Cloud, Monitor } from 'lucide-react'
import { modelAccountSuffixes, pickerLabels } from '../accountLabels'
import { workerKey } from '../ModelPicker'
import { Notice } from '../controls'
import { AgentBrandMark, agentLabel } from '../ProviderMark'
import { PickerField } from './shared'

type Assignment = FactoryWorkerCreateInput['routing']
type Harness = Assignment['harness']
type Devices = Awaited<ReturnType<typeof api.devices>>
type Agents = Awaited<ReturnType<typeof api.deviceAgents>>
type Order = Awaited<ReturnType<typeof api.modelOrder>>
type Candidate = Omit<Order['candidates'][number], 'source'> & { source: Assignment['source'] }
type Target = { id: string; name: string; harness: Harness; models: Candidate[] }
type MachineOption = {
  id: string
  label: string
  targets: Target[]
  icon: ReturnType<typeof Monitor>
  disabled?: boolean
}

export type OpenSettings = (section: 'computers' | 'models') => void
export type RoutingDraft = Partial<Pick<Assignment, 'harness' | 'model' | 'source' | 'effort' | 'place'>> & {
  deviceId?: string
  agentId?: string
}

const efforts = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Maximum',
} as const

export function editableRoute(route?: WorkerRouting): RoutingDraft {
  return route && route.place !== 'inherit' ? route : {}
}

function workerCandidates(order?: Order) {
  if (!order) return []
  // A worker names its own machine. A missing default device doesn't block a credential.
  const blocked = new Set(
    order.entries
      .filter((item) => item.block && item.block.reason !== 'noDevice')
      .map((item) => item.harness + workerKey(item)),
  )
  return order.candidates.filter((item) => !blocked.has(item.harness + workerKey(item)))
}

function buildDeviceTargets(device: Devices[number], agents: Agents, candidates: Candidate[]) {
  return agents.flatMap<Target>(({ deviceId, harness, id, name }) => {
    if (deviceId !== device.id || (harness !== 'codex' && harness !== 'claude_code' && harness !== 'cursor'))
      return []
    const info = device.harnesses.find((h) => h.harness === harness)
    if (!info?.installed) return []
    const subscriptions = !!info.subscriptionBroker && !info.subscriptionPreflight
    const brand = agentLabel(harness)
    const label = name.toLowerCase().includes(brand.toLowerCase()) ? name : brand + ' · ' + name
    const models: Candidate[] =
      harness === 'cursor'
        ? []
        : candidates.filter(
            (item) => item.harness === harness && (item.source.kind === 'api_key' || subscriptions),
          )
    for (const { model, efforts: modelEfforts, defaultEffort } of info.localModels ?? []) {
      models.push({
        harness,
        model,
        name: model,
        source: { kind: 'local_cli' },
        provider: 'local_cli',
        capabilities: { efforts: modelEfforts, ...(defaultEffort ? { defaultEffort } : {}) },
      })
    }
    return [{ id, harness, name: label, models }]
  })
}

function machineOptions(
  devices: Devices,
  agents: Agents,
  candidates: Candidate[],
  offlineLabel: string,
  disabledLabel: string,
): MachineOption[] {
  const label = pickerLabels(
    devices,
    (item) => item.name,
    (item) => item.id,
  )
  const options: MachineOption[] = devices.flatMap((device) => {
    if (!device.enabled || !device.online) {
      const status = !device.enabled ? disabledLabel : offlineLabel
      return [
        {
          id: device.id,
          label: label(device) + ' · ' + status,
          targets: [],
          icon: <Monitor />,
          disabled: true,
        },
      ]
    }
    const targets = buildDeviceTargets(device, agents, candidates)
    return targets.length ? [{ id: device.id, label: label(device), targets, icon: <Monitor /> }] : []
  })
  const cloud = (['codex', 'claude_code'] as const).filter((harness) =>
    candidates.some((item) => item.harness === harness && item.workerCloudAvailable),
  )
  if (cloud.length) {
    options.push({
      id: 'cloud',
      label: 'Mikka Cloud',
      targets: cloud.map((harness) => ({
        id: harness,
        harness,
        name: agentLabel(harness),
        models: candidates.filter((item) => item.harness === harness && item.workerCloudAvailable),
      })),
      icon: <Cloud />,
    })
  }
  return options
}

function useModelFields(
  target: Target | undefined,
  value: RoutingDraft,
  ready: boolean,
  rejected: boolean,
  change: (route: RoutingDraft) => void,
) {
  const { t } = useTranslation('factory')
  const models = new Map(target?.models.map((item) => [workerKey(item), item]))
  const suffix = modelAccountSuffixes([...models.values()])
  const labels = new Map<string, number>()
  const choices = Array.from(models, ([id, item]) => {
    const type =
      item.source.kind === 'api_key'
        ? t('API key', { ns: 'settings' })
        : t('Subscription', { ns: 'settings' })
    const account =
      item.source.kind === 'local_cli'
        ? t('Device login', { ns: 'threads' })
        : item.accountLabel
          ? item.accountLabel + suffix(item) + ' · ' + type
          : type + suffix(item)
    const label = (item.name || item.model) + ' · ' + account
    labels.set(label, (labels.get(label) ?? 0) + 1)
    return { id, label, model: item.model }
  })
  const items = choices.map(({ id, label, model }) => ({
    id,
    label: labels.get(label) === 1 ? label : label + ' · ' + model,
  }))
  const key = value.model && value.source ? workerKey({ model: value.model, source: value.source }) : ''
  const offered = rejected ? undefined : models.get(key)
  const allowed = offered?.capabilities?.efforts ?? []
  const invalidEffort = !!value.effort && !allowed.includes(value.effort)
  const missingAccount = ready && target && !offered && (value.model || !models.size)
  const fields = (
    <>
      <PickerField
        label={t('Worker model')}
        value={offered ? key : ''}
        placeholder={value.model ?? t('Choose model', { ns: 'threads' })}
        items={items}
        disabled={!models.size}
        change={(id) => {
          const { model, source } = models.get(id)!
          change({ ...value, model, source, effort: null })
        }}
      />
      {!!allowed.length && (
        <PickerField
          label={t('Reasoning effort', { ns: 'threads' })}
          value={value.effort ?? ''}
          placeholder={t('Choose effort')}
          items={allowed
            .filter((id): id is WorkerEffort => Object.hasOwn(efforts, id))
            .map((id) => ({ id, label: t(efforts[id], { ns: 'threads' }) }))}
          change={(effort) => change({ ...value, effort: effort as WorkerEffort })}
        />
      )}
      {(missingAccount || (ready && offered && invalidEffort)) && (
        <p role="alert" className="text-xs text-destructive">
          {missingAccount
            ? target?.harness === 'cursor' && !models.size
              ? t(
                  'Cursor has no local CLI models reported on this device yet. Sign in to Cursor CLI and reconnect the daemon.',
                )
              : t('Execution account unavailable. Reconnect or select an account.', { ns: 'threads' })
            : t('The execution model or effort is unavailable. Choose again.', { ns: 'threads' })}
        </p>
      )}
    </>
  )
  return { offered, fields }
}

function assignmentFor(
  route: RoutingDraft,
  target: Target | undefined,
  model: Candidate | undefined,
): Assignment | undefined {
  if (!target || !model) return
  const allowed = model.capabilities?.efforts ?? []
  const effort = route.effort ?? null
  if (effort ? !allowed.includes(effort) : allowed.length) return
  const choice = { harness: target.harness, model: model.model, source: model.source, provider: null, effort }
  if (route.place === 'cloud')
    return model.source.kind === 'local_cli' || target.harness === 'cursor'
      ? undefined
      : { ...choice, harness: target.harness, source: model.source, place: 'cloud' }
  if (!route.deviceId) return
  if (target.harness === 'cursor')
    return model.source.kind === 'local_cli'
      ? {
          ...choice,
          harness: 'cursor',
          source: model.source,
          place: 'device',
          deviceId: route.deviceId,
          agentId: target.id,
        }
      : undefined
  return { ...choice, harness: target.harness, place: 'device', deviceId: route.deviceId, agentId: target.id }
}

function useWorkerCatalog(
  scope: string,
  workspaceId: string,
  cloud: boolean,
  error: unknown,
  offlineLabel: string,
  disabledLabel: string,
) {
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(workspaceId, signal),
  })
  const devices = useQuery({ queryKey: [scope, 'devices'], queryFn: ({ signal }) => api.devices(signal) })
  const agents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
  })
  const rejected = error instanceof ApiError ? error.code : undefined
  const { refetch } = order
  const { refetch: reloadDevices } = devices
  const { refetch: reloadAgents } = agents
  useEffect(() => {
    if (rejected === 'agentProfileModelUnavailable' || rejected === 'agentHarnessMissing') void refetch()
    if (rejected === 'agentHarnessMissing') {
      void reloadDevices()
      void reloadAgents()
    }
  }, [rejected, refetch, reloadDevices, reloadAgents])
  const candidates = workerCandidates(order.isSuccess ? order.data : undefined)
  const machines = machineOptions(
    devices.isSuccess ? devices.data : [],
    agents.isSuccess ? agents.data : [],
    candidates,
    offlineLabel,
    disabledLabel,
  )
  const ready = (cloud ? [order] : [order, devices, agents]).every(
    (q) => q.isSuccess && q.fetchStatus === 'idle',
  )
  return { queries: [devices, agents, order], machines, rejected, ready }
}

export function useWorkerRouting(
  scope: string,
  workspaceId: string,
  value: RoutingDraft,
  error: unknown,
  change: (route: RoutingDraft) => void,
  openSettings: OpenSettings,
) {
  const { t } = useTranslation('factory')
  const cloud = value.place === 'cloud'
  const { queries, machines, rejected, ready } = useWorkerCatalog(
    scope,
    workspaceId,
    cloud,
    error,
    t('Offline', { ns: 'inspector' }),
    t('Disabled', { ns: 'personal' }),
  )
  const selectableMachines = machines.filter((item) => !item.disabled)
  const machineId = cloud ? 'cloud' : value.deviceId
  const machine = machines.find((item) => item.id === machineId && !item.disabled)
  const targets = machine?.targets ?? []
  const selected =
    rejected === 'agentHarnessMissing'
      ? undefined
      : targets.find(
          (item) => item.id === (cloud ? value.harness : value.agentId) && item.harness === value.harness,
        )
  const model = useModelFields(selected, value, ready, rejected === 'agentProfileModelUnavailable', change)
  const agentName = pickerLabels(
    targets,
    (a) => a.name,
    (a) => a.id,
  )
  const missingMachine = ready && !machine && (machineId || !selectableMachines.length)
  const missingAgent = ready && machine && value.harness && !selected
  const fields = (
    <div data-slot="worker-routing" className="grid min-w-0 grid-cols-1 gap-3 border-t pt-3">
      <PickerField
        label={t('Machine', { ns: 'threads' })}
        value={machine?.id ?? ''}
        placeholder={
          machineId ? t('Device unavailable', { ns: 'threads' }) : t('Choose machine', { ns: 'threads' })
        }
        items={machines}
        disabled={!machines.length}
        change={(id) => {
          const picked = machines.find((item) => item.id === id && !item.disabled)
          if (picked) change(id === 'cloud' ? { place: 'cloud' } : { place: 'device', deviceId: id })
        }}
      />
      <PickerField
        label={t('Agent')}
        value={selected?.id ?? ''}
        placeholder={value.harness ? agentLabel(value.harness) : t('Choose agent')}
        items={targets.map((item) => ({
          id: item.id,
          label: agentName(item),
          icon: <AgentBrandMark brand={item.harness} />,
        }))}
        disabled={!targets.length}
        change={(id) => {
          const target = targets.find((item) => item.id === id)
          if (!target) return
          change(
            value.place === 'cloud'
              ? { place: 'cloud', harness: target.harness }
              : { place: 'device', deviceId: value.deviceId, agentId: id, harness: target.harness },
          )
        }}
      />
      {model.fields}
      {(missingMachine || missingAgent) && (
        <p role="alert" className="text-xs text-destructive">
          {missingAgent
            ? t('The selected agent is unavailable on this machine.')
            : t('Connect an online device with Codex, Claude Code, or Cursor, or choose another machine.')}
        </p>
      )}
      {queries.map((query, index) => (
        <Notice key={index} error={query.error} retry={query.refetch} />
      ))}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => openSettings('computers')}>
          {t('Devices', { ns: 'personal' })}
        </Button>
        <Button variant="outline" onClick={() => openSettings('models')}>
          {t('Open model settings', { ns: 'threads' })}
        </Button>
      </div>
    </div>
  )
  return { fields, assignment: ready ? assignmentFor(value, selected, model.offered) : undefined }
}

export function StageWorkerSettings({
  scope,
  workspaceId,
  worker,
  onSaved,
  openSettings,
}: {
  scope: string
  workspaceId: string
  worker: FactoryWorker
  onSaved: () => void
  openSettings: OpenSettings
}) {
  const { t } = useTranslation('factory')
  const client = useQueryClient()
  const initialRouting = useRef(worker.routing).current
  const [route, setRoute] = useState<RoutingDraft>()
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const invalidateKeys = [
    [scope, 'factoryWorkers', workspaceId],
    [scope, 'factoryBlueprints', workspaceId],
    [scope, 'agentProfiles'],
  ] as const
  const save = useMutation({
    mutationFn: (routing: Assignment) =>
      api.updateFactoryWorker(workspaceId, worker.id, { version: worker.version ?? 1, routing }, intent),
    onSuccess: () => Promise.all(invalidateKeys.map((queryKey) => client.invalidateQueries({ queryKey }))),
    onError: (err) => {
      if (err instanceof ApiError && err.status === 409) {
        void client.invalidateQueries({ queryKey: [scope, 'factoryWorkers', workspaceId] })
      }
    },
  })
  const { fields, assignment } = useWorkerRouting(
    scope,
    workspaceId,
    route ?? editableRoute(initialRouting),
    save.error,
    (next) => {
      setRoute(next)
      setIntent(crypto.randomUUID())
      save.reset()
    },
    openSettings,
  )
  return (
    <div inert={save.isPending} className="grid min-w-0 grid-cols-1 gap-3">
      {fields}
      <Notice error={save.error} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{t('New assignments use these settings.')}</span>
        <Button
          variant="primary"
          disabled={!assignment || save.isPending || !route}
          onClick={() => assignment && save.mutate(assignment, { onSuccess: onSaved })}
        >
          {save.isPending ? t('Saving…') : t('Save')}
        </Button>
      </div>
    </div>
  )
}
