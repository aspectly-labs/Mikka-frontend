import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { Button, Picker } from '@mikka/ui'
import { api, type ThreadStart, type ModelChoice, type Detail } from '@mikka/client'
import { Notice, useIntentKey } from './controls'
import { AgentBrandMark, modelBrand, providerBrand, type ProviderBrand } from './ProviderMark'

export function ModelSettingsLink() {
  const { t } = useTranslation('threads')
  return (
    <Link to="/" search={{ view: 'settings', section: 'models' }}>
      <span className="font-medium underline underline-offset-4">{t('Open model settings')}</span>
    </Link>
  )
}

export function ModelPicker({
  value,
  label,
  brand,
  items,
  disabled,
  change,
}: {
  value: string
  label: string
  brand?: ProviderBrand
  items: { id: string; label: string; brand?: ProviderBrand; disabled?: boolean }[]
  disabled: boolean
  change: (id: string) => void
}) {
  const { t } = useTranslation('threads')
  return (
    <Picker
      label={t('Choose model')}
      value={value}
      selectedIcon={brand && <AgentBrandMark brand={brand} />}
      items={items.map(({ brand, ...item }) => ({
        ...item,
        icon: brand && <AgentBrandMark brand={brand} />,
      }))}
      disabled={disabled}
      change={change}
    >
      <span className="truncate">{label}</span>
      <ChevronDown />
    </Picker>
  )
}

type Choice = NonNullable<ThreadStart['foremanModel']>
type ModelTarget = {
  botId: string
  menu: ReturnType<typeof useForemanMenu>
  scope: string
  disabled: boolean
}

export function EffortPicker({
  capabilities,
  value,
  disabled,
  change,
}: {
  capabilities?: { efforts: string[]; defaultEffort?: string | null }
  value?: string | null
  disabled: boolean
  change: (effort?: string) => void
}) {
  const { t } = useTranslation('threads')
  if (!capabilities?.efforts.length) return null
  const names: Record<string, string> = {
    low: t('Low'),
    medium: t('Medium'),
    high: t('High'),
    xhigh: t('Extra high'),
    max: t('Maximum'),
  }
  const selected = value ?? capabilities.defaultEffort
  return (
    <Picker
      label={t('Reasoning effort')}
      value={value ?? 'default'}
      disabled={disabled}
      items={[
        { id: 'default', label: t('Default effort') },
        ...capabilities.efforts.map((id) => ({ id, label: names[id] ?? id })),
      ]}
      change={(effort) => change(effort === 'default' ? undefined : effort)}
    >
      <span className="truncate">{selected ? (names[selected] ?? selected) : t('Default effort')}</span>
      <ChevronDown />
    </Picker>
  )
}

/** Share one query between the composer and its picker. A stale or offline
 * device route may be displayed, but never submitted as a hosted request. */
export function useForemanMenu(
  scope: string,
  workspace: string,
  botId?: string,
  choice?: Choice | null,
  pinnedDevice?: string,
) {
  const queryKey = [scope, 'models', botId]
  const models = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.models(botId!, workspace, signal),
    enabled: !!botId,
  })
  const data = models.data
  const current = data && 'name' in data.current && data.current.id ? data.current : undefined
  const all = data?.groups.flatMap((group) => group.options) ?? []
  const options = pinnedDevice
    ? all.filter((item) => item.route?.source !== 'device' || item.route.connectionId === pinnedDevice)
    : all
  const selected =
    choice && current?.id !== choice.id ? options.find((option) => option.id === choice.id) : current
  const device = selected?.route?.source === 'device' ? selected.route : undefined
  const local = !!device || all.some((item) => item.route?.source === 'device')
  const ready =
    models.isSuccess &&
    !!selected &&
    !selected.unavailable &&
    selected.available !== false &&
    (!local || (!!device?.connectionId && (!pinnedDevice || pinnedDevice === device.connectionId))) &&
    (!choice?.effort || !!selected.capabilities?.efforts.includes(choice.effort))
  return { models, queryKey, options, selected, device, local, ready }
}

type Preference = { model: string } | { effort: string | null }

// Bot preferences are shared. A draft or an isolated thread carries its own
// immutable pick and must never overwrite the Bot's next turn.
export function ForemanModelPicker({
  botId,
  menu,
  scope,
  disabled,
  choice,
  change,
}: ModelTarget & {
  choice?: Choice | null
  change?: (choice: Choice) => void
}) {
  const { t } = useTranslation('threads')
  const client = useQueryClient()
  const intents = useIntentKey()
  const { models, queryKey, options, selected, device } = menu
  const intent = (value: Preference) => 'model:' + botId + ':' + JSON.stringify(value)
  const pick = useMutation({
    mutationKey: [scope, 'modelPreference', botId],
    mutationFn: (value: Preference) =>
      'model' in value
        ? api.chooseModel(botId, value.model, intents.keyFor(intent(value)))
        : api.chooseEffort(botId, value.effort, intents.keyFor(intent(value))),
    onSuccess: async (menu, value) => {
      await client.cancelQueries({ queryKey })
      intents.clear(intent(value))
      client.setQueryData(queryKey, menu)
    },
  })
  if (models.isError) return <Button onClick={() => void models.refetch()}>{t('Reload models')}</Button>
  const data = models.data
  if (!data) return <LoaderCircle aria-label={t('Loading models…')} />
  const value = choice?.id ?? selected?.id ?? ''
  const locked = disabled || pick.isPending
  return (
    <>
      <ModelPicker
        label={
          selected
            ? selected.unavailable || selected.available === false
              ? device
                ? t('Device unavailable')
                : t('Model unavailable')
              : [selected.name, device?.label].filter(Boolean).join(' · ')
            : choice
              ? t('Model unavailable')
              : t('No model selected')
        }
        brand={selected && !device ? modelBrand(selected) : undefined}
        value={value}
        items={options.map((option) => ({
          id: option.id,
          label: [option.name, option.route?.label].filter(Boolean).join(' · '),
          brand: option.route?.source === 'device' ? undefined : modelBrand(option),
          disabled: !!option.unavailable || option.available === false,
        }))}
        disabled={locked || !options.length}
        change={(id) => {
          if (change) return change({ id })
          pick.mutate({ model: options.find((option) => option.id === id)?.entryId ?? id })
        }}
      />
      {selected && (!data.chat?.modes?.pro || choice) && (
        <EffortPicker
          capabilities={selected.capabilities}
          disabled={locked}
          value={choice ? choice.effort : data.chat?.effort}
          change={(effort) =>
            change ? change({ id: selected.id, effort }) : pick.mutate({ effort: effort ?? null })
          }
        />
      )}
      <Notice error={pick.error} />
    </>
  )
}

function workerKey(model: string, source: ModelChoice['source'] | null) {
  return JSON.stringify([
    model,
    source?.kind,
    source?.kind === 'api_key' ? source.keyId : source?.connectionId,
  ])
}

export function WorkerModelPicker({
  thread,
  scope,
  choice,
  change,
  disabled,
}: {
  thread: Detail['thread']
  scope: string
  choice?: ModelChoice
  change: (value: ModelChoice) => void
  disabled: boolean
}) {
  const { t } = useTranslation('threads')
  const { threadId, latestRunId } = thread
  const menu = useQuery({
    queryKey: [scope, 'threadModels', threadId, latestRunId],
    queryFn: ({ signal }) => api.threadModelMenu(threadId, latestRunId!, signal),
    enabled: !!latestRunId && !thread.question,
  })
  if (menu.isError) return <Button onClick={() => void menu.refetch()}>{t('Reload models')}</Button>
  if (!menu.data?.options.length) return null
  const { current, options } = menu.data
  const target = choice ?? current
  const key = workerKey(target.model, target.source)
  const byKey = new Map(options.map((option) => [workerKey(option.model, option.source), option]))
  const selected = byKey.get(key)
  return (
    <>
      <ModelPicker
        label={selected?.label ?? (choice ? t('Model unavailable') : current.model)}
        value={key}
        disabled={disabled}
        brand={selected ? providerBrand(selected.provider) : undefined}
        items={Array.from(byKey, ([id, option]) => ({
          id,
          label: option.label,
          brand: providerBrand(option.provider),
        }))}
        change={(id) => {
          const option = byKey.get(id)
          if (option) change({ model: option.model, source: option.source })
        }}
      />
      {selected && (
        <EffortPicker
          disabled={disabled}
          capabilities={selected}
          value={target.effort}
          change={(effort) => change({ model: selected.model, source: selected.source, effort })}
        />
      )}
    </>
  )
}
