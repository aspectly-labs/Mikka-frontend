import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type ThreadStart } from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown, Cloud, GitPullRequest, Monitor } from 'lucide-react'
import { accountSuffixes } from './accountLabels'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import type { Draft } from './Composer'
import { Notice, type OpenView } from './controls'
import { ForemanModelPicker, useForemanMenu } from './ModelPicker'

export type StartProps = {
  scope: string
  account: Account
  environments: Environment[]
  activeFactory?: Bot
  editor: {
    draft: Draft
    update: (patch: Partial<Draft>, completedId?: string) => void
    open: OpenView
  }
}

type Choice = { id: string; label: string; disabled?: boolean }
type Selection = { locked: boolean; change: (patch: Partial<Draft>) => void; draft: Draft }

function useMachineOrder(scope: string, workspace: string, enabled: boolean) {
  const { t } = useTranslation('threads')
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    enabled,
    queryFn: ({ signal }) => api.modelOrder(workspace, signal),
  })
  // Local workspaces skip the cloud readiness probe. Explicit Cloud still goes to the server.
  const unavailable = order.data?.location === 'cloud' && !order.data.cloudReady
  return {
    order,
    cloud: {
      id: 'cloud',
      label: unavailable ? t('Mikka Cloud unavailable') : 'Mikka Cloud',
      disabled: unavailable,
    },
  }
}

function DeliveryPicker({ draft, change, locked, repositories }: Selection & { repositories: string[] }) {
  const { t } = useTranslation('threads')
  const options = [
    { id: 'direct', label: t('Automatic') },
    { id: 'pull_request', label: t('Create a pull request') },
    { id: 'plan', label: t('Approve plan first') },
  ]
  return (
    <Picker
      label={t('Delivery')}
      value={draft.delivery ?? 'direct'}
      disabled={locked}
      items={options}
      change={(id) => {
        const delivery = id === 'pull_request' || id === 'plan' ? id : undefined
        change({
          delivery,
          repositoryKey:
            draft.repositoryKey ?? (delivery && repositories.length === 1 ? repositories[0] : undefined),
        })
      }}
    >
      {draft.delivery && <GitPullRequest />}
      <span className="truncate">{options.find((o) => o.id === (draft.delivery ?? 'direct'))?.label}</span>
      <ChevronDown />
    </Picker>
  )
}

// Menus may arrive after the first edit. Pin only the missing fields in a
// single patch, without resetting the draft's reply target or retry identity.
export function useDraftDefaults(
  { draft, update }: Pick<StartProps['editor'], 'draft' | 'update'>,
  model?: Draft['foremanModel'],
  machineId?: string,
) {
  useEffect(() => {
    if (draft.submissionId || draft.pendingStart) return
    const patch: Partial<Draft> = {}
    if ((draft.text || draft.image) && !draft.foremanModel && model) patch.foremanModel = model
    const started = draft.text || draft.foremanModel || draft.repositoryKey || draft.delivery
    if (started && machineId && !draft.machineId) patch.machineId = machineId
    if (patch.foremanModel || patch.machineId) update(patch)
  }, [draft, update, model, machineId])
}

export function useMachineSelection(
  scope: string,
  workspace: string,
  enabled: boolean,
  draft: Draft,
  prior?: string,
) {
  const { t } = useTranslation('threads')
  const { order, cloud } = useMachineOrder(scope, workspace, enabled)
  const devices = order.data?.threadDevices ?? []
  const suffix = accountSuffixes(
    devices,
    (device) => device.name,
    (device) => device.id,
  )
  const requested = draft.machineId ?? prior
  const machineId =
    requested ??
    (order.data?.location === 'local' && devices.length === 1
      ? devices[0].id
      : order.data?.cloudReady && order.data.location === 'cloud'
        ? 'cloud'
        : '')
  const machines: Choice[] = [
    ...devices.map((device) => ({ id: device.id, label: device.name + suffix(device) })),
    ...(order.data?.location === 'cloud' || order.data?.cloudReady || machineId === 'cloud' ? [cloud] : []),
  ]
  const machine = machines.find((item) => item.id === machineId) ?? {
    id: machineId,
    disabled: true,
    label: machineId
      ? t('Device unavailable')
      : cloud.disabled && order.isSuccess && machines.length === 1
        ? t('No machines available')
        : t('Choose machine'),
  }
  const loaded = order.isSuccess && !order.isFetching
  const target: ThreadStart['machine'] =
    !enabled || !loaded || machine.disabled
      ? undefined
      : machineId === 'cloud'
        ? { kind: 'cloud' }
        : { kind: 'device', deviceId: machineId }
  const picker = (locked: boolean, change: Selection['change']) =>
    enabled &&
    (machines.length > 0 || !!requested) && (
      <Picker
        label={t('Machine')}
        value={machine.id}
        items={machines}
        disabled={locked || !loaded}
        change={(machineId) => change({ machineId })}
      >
        {machine.id === 'cloud' ? <Cloud /> : <Monitor />}
        <span className="truncate">{machine.label}</span>
        <ChevronDown />
      </Picker>
    )
  return {
    target,
    machineId: enabled ? machineId : undefined,
    picker,
    ready: !enabled || !machineId || !!target,
    // An unchanged saved machine is inherited by the server on replies.
    override: target && machineId !== prior ? machineId : undefined,
    notice: enabled && <Notice error={order.error} retry={order.refetch} />,
  }
}

export function useThreadPickers(
  props: StartProps,
  locked: boolean,
  change: Selection['change'],
  error: unknown,
) {
  const { t } = useTranslation('threads')
  const {
    activeFactory,
    environments,
    editor: { draft },
  } = props
  const menu = useForemanMenu(props.scope, props.account.workspace.id, activeFactory?.id, {
    choice: draft.foremanModel,
    expectedUnavailableDeviceId: draft.expectedUnavailableDeviceId,
    error,
  })
  const machine = useMachineSelection(
    props.scope,
    props.account.workspace.id,
    menu.models.isSuccess && !menu.local,
    draft,
  )
  useDraftDefaults(props.editor, menu.picked, machine.machineId)
  const deviceId = menu.device?.connectionId
  const env = environments.find((e) => e.id === draft.environmentId)
  const repoMissing = !!draft.repositoryKey && !env?.repositoryKeys.includes(draft.repositoryKey)
  const repositories = env?.repositoryKeys ?? []
  const repositoryKey = draft.repositoryKey
  const needsRepo = !!draft.delivery && !repositoryKey
  return {
    machine: deviceId ? { kind: 'device' as const, deviceId } : machine.target,
    foremanModel: menu.picked,
    repositoryKey,
    ready:
      menu.ready &&
      machine.ready &&
      (!draft.delivery || !!machine.target || !!deviceId) &&
      (!draft.environmentId || !!env) &&
      !repoMissing &&
      !needsRepo,
    context: (
      <>
        {machine.picker(locked, change)}
        {(repositories.length > 0 || draft.delivery || repoMissing) && (
          <>
            <DeliveryPicker draft={draft} locked={locked} change={change} repositories={repositories} />
            <div className="ml-auto max-w-full">
              <Picker
                label={t('Repository')}
                value={repositoryKey ?? 'default'}
                disabled={locked}
                items={[
                  ...(!draft.delivery ? [{ id: 'default', label: t('Default repository') }] : []),
                  ...repositories.map((id) => ({ id, label: formatRepositoryLabel(id) })),
                ]}
                change={(id) => change({ repositoryKey: id === 'default' ? undefined : id })}
              >
                <span className="truncate">
                  {repoMissing
                    ? t('Repository unavailable')
                    : repositoryKey
                      ? formatRepositoryLabel(repositoryKey)
                      : needsRepo
                        ? t('Repository')
                        : t('Default repository')}
                </span>
                <ChevronDown />
              </Picker>
            </div>
          </>
        )}
      </>
    ),
    model: activeFactory && (
      <ForemanModelPicker
        botId={activeFactory.id}
        scope={props.scope}
        menu={menu}
        disabled={locked}
        choice={draft.foremanModel}
        change={(foremanModel, field) =>
          change({
            foremanModel,
            ...(field === 'model' && { expectedUnavailableDeviceId: menu.unavailableDeviceId }),
          })
        }
      />
    ),
    notices: (
      <>
        {menu.notice}
        {needsRepo && <p role="status">{t('Choose a repository for the pull request.')}</p>}
        {draft.environmentId && !env && <p role="status">{t('Environment unavailable')}</p>}
        {repoMissing && env && <p role="status">{t('Choose another repository before sending.')}</p>}
        {machine.notice}
      </>
    ),
  }
}
