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
  formatGithubRepository,
  toGithubRepositoryKey,
  type TimingKind,
  type TriggerDraft,
  type TriggerEventDraft,
} from './AutomationTriggerModel'

function useTriggerSourceMetadata(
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

  const activeAccounts = (composioAccounts.data?.accounts ?? []).filter((a) => a.enabled)
  const toolkits = [
    ...new Set([
      ...activeAccounts.map((a) => a.toolkit.toLowerCase()),
      ...events.filter((e) => e.source === 'composio' && e.toolkit).map((e) => e.toolkit.toLowerCase()),
    ]),
  ].sort()

  const composioTriggers = useQuery({
    queryKey: [scope, 'composioTriggers', toolkits.join(',')],
    queryFn: async ({ signal }) =>
      (await loadAutomationsApi()).automationsApi.composioTriggers(toolkits, signal),
    enabled: hasComposio && toolkits.length > 0,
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

function ScheduleTriggerCard(p: {
  timezone: string
  draft: TriggerDraft
  disabled?: boolean
  patch: (diff: Partial<TriggerDraft>) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, disabled, patch } = p
  const items: TriggerChoice[] = [
    { id: 'daily', label: t('Daily') },
    { id: 'interval', label: t('Interval') },
    { id: 'cron', label: t('Cron schedule') },
    { id: 'once', label: t('Once') },
  ]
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
          change={(kind) => patch({ timingKind: kind as TimingKind })}
        >
          <span className="truncate">{items.find((i) => i.id === draft.timingKind)?.label}</span>
          <ChevronDown />
        </Picker>
        {draft.timingKind === 'daily' && (
          <div className="w-36">
            <Input
              type="time"
              aria-label={t('Daily')}
              value={draft.time}
              disabled={disabled}
              required
              onChange={(e) => patch({ time: e.currentTarget.value })}
            />
          </div>
        )}
        {draft.timingKind === 'interval' && (
          <div className="flex items-center gap-1.5">
            <div className="w-24">
              <Input
                type="number"
                aria-label={t('Interval')}
                value={draft.minutes}
                disabled={disabled}
                required
                onChange={(e) => patch({ minutes: e.currentTarget.value })}
              />
            </div>
            <span className="text-xs text-muted-foreground">{t('min')}</span>
          </div>
        )}
        {draft.timingKind === 'cron' && (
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
        )}
        {draft.timingKind === 'once' && (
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
        )}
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

export function AutomationTriggerSection(p: {
  scope: string
  workspace: string
  item?: Schedule
  environments: Environment[]
  environmentId?: string
  timezone: string
  draft: TriggerDraft
  disabled?: boolean
  canManageKey?: boolean
  allowExternalTriggers?: boolean
  onChange: (next: TriggerDraft) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, disabled, allowExternalTriggers = true, onChange } = p
  const meta = useTriggerSourceMetadata(p.scope, p.workspace, p.environments, p.environmentId, draft.events)
  const patch = (diff: Partial<TriggerDraft>) => onChange({ ...draft, ...diff })
  const hasSchedule = draft.timingKind !== 'manual'
  const canAddEvent = allowExternalTriggers && draft.events.length < MAX_EVENT_TRIGGERS
  const addItems = [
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
            action: () => patch({ events: [...draft.events, createEventDraft('github')] }),
          },
          {
            id: 'slack',
            label: 'Slack',
            icon: <AgentBrandMark brand="slack" />,
            disabled: !canAddEvent,
            action: () => patch({ events: [...draft.events, createEventDraft('slack')] }),
          },
          {
            id: 'linear',
            label: 'Linear',
            icon: <AgentBrandMark brand="linear" />,
            disabled: !canAddEvent,
            action: () => patch({ events: [...draft.events, createEventDraft('linear')] }),
          },
          {
            id: 'composio',
            label: t('Connected apps'),
            icon: <Blocks aria-hidden="true" />,
            disabled: !canAddEvent,
            action: () => patch({ events: [...draft.events, createEventDraft('composio')] }),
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
        <ScheduleTriggerCard timezone={p.timezone} draft={draft} disabled={disabled} patch={patch} />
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
