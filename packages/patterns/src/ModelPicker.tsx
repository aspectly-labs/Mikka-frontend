import { useEffect } from 'react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LoaderCircle } from 'lucide-react'
import { Button, Picker, Popover } from '@mikka/ui'
import { api, ApiError, type ThreadStart, type ModelChoice, type Detail } from '@mikka/client'
import { Notice, useIntentKey } from './controls'
import { pickerLabels, workerAccount } from './accountLabels'
import { blocked, foremanLabels, foremanSelection, modelRejected } from './foremanSelection'
import { AgentBrandMark, modelBrand, providerBrand, type ProviderBrand } from './ProviderMark'
import type { Draft } from './Composer'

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

function useEffortNames(): Record<string, string> {
  const { t } = useTranslation('threads')
  return {
    low: t('Low'),
    medium: t('Medium'),
    high: t('High'),
    xhigh: t('Extra high'),
    max: t('Maximum'),
  }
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
  const names = useEffortNames()
  if (!capabilities?.efforts.length) return null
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
  botId: string | undefined,
  {
    choice,
    threadId,
    expectedUnavailableDeviceId,
    sharedId,
    error,
  }: {
    choice?: NonNullable<Detail['foreman']>['choice']
    threadId?: string
    expectedUnavailableDeviceId?: string
    sharedId?: string
    error: unknown
  },
) {
  const { t } = useTranslation('threads')
  const queryKey = [scope, 'models', botId, threadId]
  const models = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.models(botId!, workspace, threadId, signal),
    enabled: !!botId,
  })
  const { refetch } = models
  useEffect(() => {
    if (botId && modelRejected(error)) void refetch()
  }, [botId, error, refetch])
  const changed = sharedId && models.data?.current.id && sharedId !== models.data.current.id
  const selection = foremanSelection(models.data, changed ? null : choice, expectedUnavailableDeviceId)
  const loaded = models.isSuccess && models.fetchStatus === 'idle'
  const ready = loaded && selection.available
  const canPick = selection.options.some((option) => !blocked(option))
  const issue = changed
    ? 'The chat account changed. Choose an account to send this draft.'
    : selection.problem
  const prompt = canPick
    ? 'Choose a model to send your message.'
    : selection.local
      ? 'Device unavailable'
      : 'No models available.'
  const notice = loaded && !selection.available && (
    <p role="status" className="text-sm text-muted-foreground">
      {t(issue ?? prompt)} {!selection.local && !canPick && <ModelSettingsLink />}
    </p>
  )
  return {
    models,
    queryKey,
    ...selection,
    picked: models.isSuccess ? selection.picked : undefined,
    ready,
    notice,
  }
}

type Preference = { model: string; entryId?: string } | { effort: string | null }

// Bot preferences are shared. A draft or an isolated thread carries its own
// immutable pick and must never overwrite the Bot's next turn.
export function ForemanModelPicker({
  botId,
  menu,
  scope,
  disabled,
  choice,
  change,
  saved,
}: ModelTarget & {
  choice?: Choice | null
  change?: (choice: Choice, field: 'model' | 'effort') => void
  saved?: (id: string) => void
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
        ? api.chooseModel(botId, value.entryId ?? value.model, intents.keyFor(intent(value)))
        : api.chooseEffort(botId, value.effort, intents.keyFor(intent(value))),
    onSuccess: async (menu, value) => {
      await client.cancelQueries({ queryKey })
      intents.clear(intent(value))
      client.setQueryData(queryKey, menu)
      // An effort change never authorizes switching to another tab's account.
      const id = 'model' in value ? value.model : selected?.id
      if (id) saved?.(id)
    },
    onError: (error) => {
      if (modelRejected(error)) void models.refetch()
    },
  })
  if (models.isError) return <Button onClick={() => void models.refetch()}>{t('Reload models')}</Button>
  const data = models.data
  if (!data) return <LoaderCircle aria-label={t('Loading models…')} />
  const value = selected?.id ?? ''
  const label = foremanLabels(options, selected)
  const locked = disabled || pick.isPending
  return (
    <>
      <ModelPicker
        label={
          selected
            ? device && blocked(selected)
              ? t('Device unavailable')
              : label(selected)
            : menu.deviceChanged
              ? t('Choose model')
              : menu.problem
                ? t('Model unavailable')
                : t('No model selected')
        }
        brand={selected && !device ? modelBrand(selected) : undefined}
        value={value}
        items={options.map((option) => ({
          id: option.id,
          label: label(option),
          brand: option.route?.source === 'device' ? undefined : modelBrand(option),
          disabled: blocked(option) || (selected?.id === option.id && blocked(selected)),
        }))}
        disabled={locked || !options.length}
        change={(id) => {
          if (change) return change({ id }, 'model')
          pick.mutate({ model: id, entryId: options.find((option) => option.id === id)?.entryId })
        }}
      />
      {selected && !blocked(selected) && (!data.chat?.modes?.pro || selected.id !== data.current.id) && (
        <EffortPicker
          capabilities={selected.capabilities}
          disabled={locked}
          value={choice ? choice.effort : data.chat?.effort}
          change={(effort) =>
            change ? change({ id: selected.id, effort }, 'effort') : pick.mutate({ effort: effort ?? null })
          }
        />
      )}
      <Notice error={pick.error} />
    </>
  )
}

export function workerKey({ model, source }: Pick<ModelChoice, 'model' | 'source'>) {
  return JSON.stringify([model, workerAccount(source)])
}

type WorkerMenu = NonNullable<Awaited<ReturnType<typeof api.threadModelMenu>>>
type WorkerOption = WorkerMenu['options'][number]

function WorkerModelFields({
  menu,
  label,
  choice,
  selected,
  change,
  disabled,
}: {
  menu: WorkerMenu
  label: (option: WorkerOption) => string
  choice?: ModelChoice
  selected?: WorkerOption
  change: (value: ModelChoice) => void
  disabled: boolean
}) {
  const { t } = useTranslation('threads')
  const { current, options } = menu
  const target = choice ?? current
  const byKey = new Map(options.map((option) => [workerKey(option), option]))
  return (
    <>
      <ModelPicker
        label={selected ? label(selected) : t('Choose model')}
        value={selected ? workerKey(selected) : ''}
        disabled={disabled || !options.length}
        brand={selected ? providerBrand(selected.provider) : undefined}
        items={Array.from(byKey, ([id, option]) => ({
          id,
          label: label(option),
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

function workerOffer(menu: WorkerMenu, choice: ModelChoice | undefined, rejection: string | undefined) {
  const target = choice ?? menu.current
  const account = target.source && workerAccount(target.source)
  const bound = menu.options.filter((option) => workerAccount(option.source) === account)
  if (!bound.length || rejection === 'executionAccountUnavailable')
    return { problem: 'Execution account unavailable. Reconnect or select an account.' as const }
  const selected = bound.find((option) => option.model === target.model)
  if (
    !selected ||
    rejection === 'threadModelUnavailable' ||
    (target.effort && !selected.efforts.includes(target.effort))
  )
    return { problem: 'The execution model or effort is unavailable. Choose again.' as const }
  return { selected }
}

// A Worker offer belongs to this exact continuation. Eve's own turn and
// the Bot's preferred model must remain independent of that offer.
export function useWorkerPicker(
  scope: string,
  view: Detail,
  working: boolean,
  draft: Draft,
  update: (patch: Partial<Draft>) => void,
  disabled: boolean,
  error: unknown,
) {
  const { t } = useTranslation('threads')
  const efforts = useEffortNames()
  const { thread, foreman } = view
  const { threadId, latestRunId, issueId } = thread
  const eligible = !working && !!latestRunId && !thread.question && (!foreman || foreman.target === 'foreman')
  const queryKey = [scope, 'threadModels', threadId, issueId, latestRunId, foreman?.target, foreman?.turnId]
  const menu = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.threadModelMenu(threadId, latestRunId!, signal),
    enabled: eligible,
  })
  const anchor = JSON.stringify(queryKey)
  const choice = draft.modelChoiceScope === anchor ? draft.modelChoice : undefined
  const rejected =
    (!foreman || choice) &&
    error instanceof ApiError &&
    (error.code === 'executionAccountUnavailable' || error.code === 'threadModelUnavailable')
      ? error.code
      : undefined
  const { refetch } = menu
  useEffect(() => {
    if (eligible && rejected) void refetch()
  }, [eligible, rejected, refetch])
  if (!eligible) return { ready: true, picker: null, choice: undefined }
  const change = (modelChoice?: ModelChoice) =>
    update({ modelChoice, modelChoiceScope: modelChoice ? anchor : undefined })
  const available = menu.isSuccess ? menu.data : undefined
  // A cached null also needs confirmation before sending without a Worker.
  const settled = menu.fetchStatus === 'idle'
  const clear = choice && (
    <Button disabled={disabled} variant="ghost" onClick={() => change()}>
      {t('Clear worker selection')}
    </Button>
  )
  if (!available)
    return {
      ready: settled && available === null && !choice,
      choice,
      picker: (
        <>
          {menu.isError && <Notice error={menu.error} retry={menu.refetch} />}
          {choice && settled && !menu.isPending && (
            <>
              <span role="alert" className="text-xs text-destructive">
                {t('Execution account unavailable. Reconnect or select an account.')}
              </span>
              {clear}
            </>
          )}
        </>
      ),
    }
  const { selected, problem } = workerOffer(available, choice, rejected)
  const label = pickerLabels(
    available.options,
    (option) =>
      option.model + ' · ' + (option.source.kind === 'local_cli' ? t('Device login') : option.label),
    (option) => workerAccount(option.source),
  )
  const ready = settled && !problem
  const notice = settled && problem && (
    <div className="flex flex-wrap items-center gap-1 text-xs">
      <span role="alert" className="text-destructive">
        {t(problem)}
      </span>
      {!available.options.length && <ModelSettingsLink />}
    </div>
  )
  const fields = (
    <WorkerModelFields
      menu={available}
      label={label}
      selected={selected}
      choice={choice}
      change={change}
      disabled={disabled}
    />
  )
  if (!foreman) return { ready, choice, notice, picker: fields }
  const title = t('Worker model', { ns: 'factory' })
  const model = selected ? label(selected) : t('Model unavailable')
  const value = selected && ((choice ?? available.current).effort ?? selected.defaultEffort)
  const effort = value && (efforts[value] ?? value)
  const picker = (
    <Popover
      title={title}
      triggerLabel={[title, model, effort].filter(Boolean).join(' · ')}
      triggerVariant="ghost"
      description={t('Only applies if this message starts work.')}
      closeLabel={t('Close', { ns: 'shell' })}
      disabled={disabled}
      align="end"
      side="top"
      trigger={
        <>
          <span className="truncate">
            {title} · {model}
          </span>
          {effort && <span className="shrink-0 text-xs">{effort}</span>}
          <ChevronDown />
        </>
      }
    >
      {fields}
      {clear}
    </Popover>
  )
  return { ready, picker, choice, notice }
}
