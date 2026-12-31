import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, loadAutomationsApi, loadPluginsApi, type Environment, type Schedule } from '@mikka/client'
import { Button, DropdownMenu, Input, Picker } from '@mikka/ui'
import { Blocks, ChevronDown, Clock3, Globe, Plus, X } from 'lucide-react'
import { AgentBrandMark } from './ProviderMark'
import {
  AutomationEventTriggerRow,
  type TriggerChoice,
  type TriggerSourceMetadata,
} from './AutomationEventTriggerRow'
import { AutomationWebhookCard } from './AutomationWebhookCard'
import {
  MAX_EVENT_TRIGGERS,
  createEventDraft,
  extractTriggerConfigFields,
  formatGithubRepository,
  resolveIntervalStart,
  toGithubRepositoryKey,
  type TimingKind,
  type TriggerDraft,
  type TriggerEventDraft,
} from './AutomationTriggerModel'

export function useTriggerSourceMetadata(
  scope: string,
  workspace: string,
  environments: Environment[],
  environmentId: string | undefined,
  events: TriggerEventDraft[],
): TriggerSourceMetadata {
  const hasGithub = events.some((e) => e.source === 'github')
  const hasLinear = events.some((e) => e.source === 'linear')
  const hasSlack = events.some((e) => e.source === 'slack')
  const hasComposio = events.some((e) => e.source === 'composio')

  const github = useQuery({
    queryKey: [scope, 'github'],
    queryFn: ({ signal }) => api.githubConnection(signal),
    enabled: hasGithub,
  })
  const linear = useQuery({
    queryKey: [scope, 'linearTeams'],
    queryFn: async ({ signal }) => (await loadAutomationsApi()).automationsApi.linearTeams(signal),
    enabled: hasLinear,
  })
  const slack = useQuery({
    queryKey: [scope, 'slackChannels', workspace],
    queryFn: ({ signal }) => api.slackConnection(workspace, signal, true),
    enabled: hasSlack,
  })
  const composioAccounts = useQuery({
    queryKey: [scope, 'composio'],
    queryFn: async ({ signal }) => (await loadPluginsApi()).pluginsApi.composioAccounts(signal),
    enabled: hasComposio,
  })

  const activeAccounts = (composioAccounts.data?.accounts ?? []).filter(
    (a) => a.status === 'ACTIVE' && a.enabled,
  )
  const hasConfiguredApp =
    activeAccounts.length > 0 || events.some((e) => e.source === 'composio' && Boolean(e.toolkit))

  const composioTriggers = useQuery({
    queryKey: [scope, 'composioTriggers'],
    queryFn: async ({ signal }) =>
      (await loadAutomationsApi()).automationsApi.composioTriggers(undefined, signal),
    enabled: hasComposio && hasConfiguredApp,
  })

  const envList = environmentId
    ? [
        ...environments.filter((e) => e.id === environmentId),
        ...environments.filter((e) => e.id !== environmentId),
      ]
    : environments
  const repoSet = new Set<string>()
  for (const raw of [
    ...envList.flatMap((e) => e.repositoryKeys),
    ...(github.data?.repositories ?? []).map((r) => r.fullName ?? ''),
  ]) {
    const key = toGithubRepositoryKey(raw)
    if (key) repoSet.add(key)
  }
  const repoOptions: TriggerChoice[] = [...repoSet].map((id) => ({ id, label: formatGithubRepository(id) }))

  return {
    github: {
      options: repoOptions,
      connected: Boolean(github.data?.connected),
      loading: github.isPending,
      error: github.error,
      retry: () => void github.refetch(),
    },
    linear: {
      options: (linear.data?.teams ?? []).map((tm) => ({
        id: tm.id,
        label: tm.key ? tm.key + ' · ' + tm.name : tm.name,
      })),
      connected: Boolean(linear.data?.connected),
      loading: linear.isPending,
      error: linear.error,
      retry: () => void linear.refetch(),
    },
    slack: {
      options: (slack.data?.channels ?? []).map((ch) => ({ id: ch.id, label: '#' + ch.name })),
      connected: Boolean(slack.data?.installation?.connected),
      loading: slack.isPending,
      error: slack.error,
      retry: () => void slack.refetch(),
    },
    composio: {
      accounts: activeAccounts,
      triggers: composioTriggers.data?.triggers ?? [],
      configured: composioAccounts.data?.configured ?? true,
      webhookConfigured:
        (composioAccounts.data?.webhookConfigured ?? true) &&
        (composioTriggers.data?.webhookConfigured ?? true),
      loading: composioAccounts.isPending || (composioTriggers.isEnabled && composioTriggers.isPending),
      error: composioAccounts.error || composioTriggers.error,
      retry: () => {
        void composioAccounts.refetch()
        void composioTriggers.refetch()
      },
    },
  }
}

export function buildRequiredConfigMap(meta: TriggerSourceMetadata): Map<string, string[]> {
  const map = new Map<string, string[]>()
  for (const tr of meta.composio.triggers) {
    const req = extractTriggerConfigFields(tr.config)
      .filter((f) => f.required)
      .map((f) => f.key)
    if (req.length) map.set(tr.slug, req)
  }
  return map
}

function ScheduleTimingInput(p: {
  draft: TriggerDraft
  preservedStart?: string
  disabled?: boolean
  patch: (diff: Partial<TriggerDraft>) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, preservedStart, disabled, patch } = p
  if (draft.timingKind === 'daily')
    return (
      <>
        <span className="text-xs text-muted-foreground">{t('at')}</span>
        <div className="w-20">
          <Input
            aria-label={t('Daily')}
            value={draft.time}
            placeholder="09:00"
            maxLength={5}
            pattern="^([01]\d|2[0-3]):[0-5]\d$"
            disabled={disabled}
            required
            onChange={(e) => patch({ time: e.currentTarget.value })}
          />
        </div>
      </>
    )
  if (draft.timingKind === 'interval')
    return (
      <div className="flex items-center gap-1.5">
        <div className="w-20">
          <Input
            type="number"
            aria-label={t('Interval')}
            value={draft.minutes}
            disabled={disabled}
            required
            onChange={(e) => {
              const minutes = e.currentTarget.value
              const start = resolveIntervalStart(draft.intervalStart, Number(minutes), preservedStart, true)
              patch({ minutes, intervalStart: start })
            }}
          />
        </div>
        <span className="text-xs text-muted-foreground">{t('min')}</span>
      </div>
    )
  if (draft.timingKind === 'cron')
    return (
      <div className="w-40">
        <Input
          aria-label={t('Cron schedule')}
          value={draft.expression}
          placeholder="0 9 * * 1-5"
          maxLength={100}
          disabled={disabled}
          required
          onChange={(e) => patch({ expression: e.currentTarget.value })}
        />
      </div>
    )
  if (draft.timingKind === 'once')
    return (
      <div className="w-52">
        <Input
          type="datetime-local"
          aria-label={t('Once')}
          value={draft.at}
          disabled={disabled}
          required
          onChange={(e) => patch({ at: e.currentTarget.value })}
        />
      </div>
    )
  return null
}

function ScheduleTriggerCard(p: {
  timezone: string
  draft: TriggerDraft
  preservedStart?: string
  disabled?: boolean
  patch: (diff: Partial<TriggerDraft>) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, preservedStart, disabled, patch } = p
  const items: TriggerChoice[] = [
    { id: 'daily', label: t('Daily') },
    { id: 'interval', label: t('Interval') },
    { id: 'cron', label: t('Cron schedule') },
    { id: 'once', label: t('Once') },
  ]
  const selectKind = (kind: TimingKind) => {
    if (kind === 'interval') {
      const start = resolveIntervalStart(draft.intervalStart, Number(draft.minutes), preservedStart)
      patch({ timingKind: kind, intervalStart: start })
      return
    }
    patch({ timingKind: kind })
  }
  return (
    <div
      data-slot="trigger-card-schedule"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <Clock3 aria-hidden="true" />
        <span className="text-sm font-medium text-foreground">{t('On a schedule')}</span>
        <Picker
          label={t('Schedule')}
          value={draft.timingKind}
          disabled={disabled}
          items={items}
          change={(kind) => selectKind(kind as TimingKind)}
        >
          <span className="truncate">{items.find((i) => i.id === draft.timingKind)?.label}</span>
          <ChevronDown />
        </Picker>
        <ScheduleTimingInput
          draft={draft}
          preservedStart={preservedStart}
          disabled={disabled}
          patch={patch}
        />
        <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">{p.timezone}</span>
      </div>
      <Button
        variant="icon"
        aria-label={t('Remove trigger')}
        disabled={disabled}
        onClick={() => patch({ timingKind: 'manual' })}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}

function buildAddTriggerItems(p: {
  t: ReturnType<typeof useTranslation<'planning'>>['t']
  draft: TriggerDraft
  allowExternalTriggers: boolean
  patch: (diff: Partial<TriggerDraft>) => void
}) {
  const { t, draft, allowExternalTriggers, patch } = p
  const hasSchedule = draft.timingKind !== 'manual'
  const canAddEvent = allowExternalTriggers && draft.events.length < MAX_EVENT_TRIGGERS
  const addEvent = (source: 'github' | 'slack' | 'linear' | 'composio') => () =>
    patch({ events: [...draft.events, createEventDraft(source)] })
  return [
    {
      id: 'schedule',
      label: t('On a schedule'),
      icon: <Clock3 aria-hidden="true" />,
      disabled: hasSchedule,
      action: () => patch({ timingKind: 'daily' }),
    },
    ...(allowExternalTriggers
      ? [
          {
            id: 'github',
            label: 'GitHub',
            icon: <AgentBrandMark brand="github" />,
            disabled: !canAddEvent,
            action: addEvent('github'),
          },
          {
            id: 'slack',
            label: 'Slack',
            icon: <AgentBrandMark brand="slack" />,
            disabled: !canAddEvent,
            action: addEvent('slack'),
          },
          {
            id: 'linear',
            label: 'Linear',
            icon: <AgentBrandMark brand="linear" />,
            disabled: !canAddEvent,
            action: addEvent('linear'),
          },
          {
            id: 'composio',
            label: t('Connected apps'),
            icon: <Blocks aria-hidden="true" />,
            disabled: !canAddEvent,
            action: addEvent('composio'),
          },
          {
            id: 'webhook',
            label: t('Webhook'),
            icon: <Globe aria-hidden="true" />,
            disabled: draft.webhook.enabled,
            action: () => patch({ webhook: { ...draft.webhook, enabled: true } }),
          },
        ]
      : []),
  ]
}

export function AutomationTriggerSection(p: {
  scope: string
  workspace: string
  item?: Schedule
  meta: TriggerSourceMetadata
  timezone: string
  draft: TriggerDraft
  disabled?: boolean
  canManageKey?: boolean
  allowExternalTriggers?: boolean
  onChange: (next: TriggerDraft) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, meta, disabled, allowExternalTriggers = true, onChange } = p
  const patch = (diff: Partial<TriggerDraft>) => onChange({ ...draft, ...diff })
  const hasSchedule = draft.timingKind !== 'manual'
  const addItems = buildAddTriggerItems({ t, draft, allowExternalTriggers, patch })
  const preservedStart =
    p.item?.definition.timing.kind === 'interval' ? p.item.definition.timing.start : undefined
  const empty = !hasSchedule && !draft.webhook.enabled && !draft.events.length
  return (
    <section data-slot="automation-trigger-fields" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{t('Triggers')}</h2>
        <DropdownMenu
          label={t('Add trigger')}
          variant="outline"
          align="end"
          disabled={disabled}
          items={addItems}
        >
          <Plus aria-hidden="true" />
          {t('Add trigger')}
        </DropdownMenu>
      </div>
      {empty && (
        <div className="rounded-xl border bg-card px-4 py-3 text-xs text-muted-foreground">{t('Manual')}</div>
      )}
      {hasSchedule && (
        <ScheduleTriggerCard
          timezone={p.timezone}
          draft={draft}
          preservedStart={preservedStart}
          disabled={disabled}
          patch={patch}
        />
      )}
      {draft.events.map((row) => (
        <AutomationEventTriggerRow
          key={row.key}
          row={row}
          meta={meta}
          disabled={disabled}
          onUpdate={(next) => patch({ events: draft.events.map((e) => (e.key === row.key ? next : e)) })}
          onRemove={() => patch({ events: draft.events.filter((e) => e.key !== row.key) })}
        />
      ))}
      {allowExternalTriggers && draft.webhook.enabled && (
        <AutomationWebhookCard
          key={p.item?.id ?? 'new'}
          scope={p.scope}
          workspace={p.workspace}
          item={p.item}
          webhook={draft.webhook}
          disabled={disabled}
          canManageKey={p.canManageKey}
          onChange={(webhook) => patch({ webhook })}
          onRemove={() => patch({ webhook: { enabled: false, batchMinutes: '0', runWhen: '' } })}
        />
      )}
    </section>
  )
}
