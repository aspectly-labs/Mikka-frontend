import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type ThreadStart } from '@mikka/client'
import { Picker } from '@mikka/ui'
import { ChevronDown, Cloud, GitPullRequest, Monitor } from 'lucide-react'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import type { Draft } from './Composer'
import { Notice, type OpenView } from './controls'
import { ForemanModelPicker, ModelSettingsLink, useForemanMenu } from './ModelPicker'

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
      disabled: !order.isSuccess || unavailable,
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

export function useMachineSelection(scope: string, workspace: string, enabled: boolean, requested?: string) {
  const { t } = useTranslation('threads')
  const { order, cloud } = useMachineOrder(scope, workspace, enabled)
  const devices = order.data?.threadDevices ?? []
  const machineId =
    requested ??
    (order.data?.location === 'local' && devices.length === 1
      ? devices[0].id
      : order.data?.cloudReady && order.data.location === 'cloud'
        ? 'cloud'
        : '')
  const deviceId = machineId && machineId !== 'cloud' ? machineId : undefined
  const machines: Choice[] = [
    ...devices.map(({ id, name }) => ({ id, label: name })),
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
  const target: ThreadStart['machine'] = machine.disabled
    ? undefined
    : deviceId
      ? { kind: 'device', deviceId }
      : machineId === 'cloud'
        ? { kind: 'cloud' }
        : undefined
  const picker = (locked: boolean, change: Selection['change']) =>
    enabled &&
    (machines.length > 0 || !!requested) && (
      <Picker
        label={t('Machine')}
        value={machine.id}
        items={machines}
        disabled={locked}
        change={(machineId) => change({ machineId })}
      >
        {machine.id === 'cloud' ? <Cloud /> : <Monitor />}
        <span className="truncate">{machine.label}</span>
        <ChevronDown />
      </Picker>
    )
  return { order, picker, target }
}

export function useThreadPickers(props: StartProps, locked: boolean, change: Selection['change']) {
  const { t } = useTranslation('threads')
  const {
    activeFactory,
    environments,
    editor: { draft },
  } = props
  const menu = useForemanMenu(props.scope, props.account.workspace.id, activeFactory?.id, draft.foremanModel)
  const { order, picker, target } = useMachineSelection(
    props.scope,
    props.account.workspace.id,
    menu.models.isSuccess && !menu.local,
    draft.machineId,
  )
  const deviceId = menu.device?.connectionId
  const env = environments.find((e) => e.id === draft.environmentId)
  const repoMissing = !!draft.repositoryKey && !env?.repositoryKeys.includes(draft.repositoryKey)
  const repositories = env?.repositoryKeys ?? []
  const repositoryKey = draft.repositoryKey
  const needsRepo = !!draft.delivery && !repositoryKey
  return {
    machine: deviceId ? { kind: 'device' as const, deviceId } : target,
    foremanModel: deviceId && menu.selected ? { id: menu.selected.id } : draft.foremanModel,
    repositoryKey,
    ready:
      menu.ready &&
      (menu.local || !draft.machineId || !!target) &&
      (!draft.delivery || !!target || !!deviceId) &&
      (!draft.environmentId || !!env) &&
      !repoMissing &&
      !needsRepo,
    context: (
      <>
        {picker(locked, change)}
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
        change={(foremanModel) => change({ foremanModel })}
      />
    ),
    notices: (
      <>
        {!menu.ready && !menu.local && menu.models.isSuccess && (
          <p role="status">
            {menu.selected?.unavailable?.reason === 'gatewayNotConfigured' &&
              t(
                'The model gateway is not configured. Choose a subscription or contact your administrator.',
              )}{' '}
            <ModelSettingsLink />
          </p>
        )}
        {needsRepo && <p role="status">{t('Choose a repository for the pull request.')}</p>}
        {draft.environmentId && !env && <p role="status">{t('Environment unavailable')}</p>}
        {repoMissing && env && <p role="status">{t('Choose another repository before sending.')}</p>}
        {!menu.local && <Notice error={order.error} retry={order.refetch} />}
      </>
    ),
  }
}
