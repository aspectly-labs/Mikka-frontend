import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type Schedule } from '@mikka/client'
import { Button, Input, Modal, Picker, SegmentedControl, Textarea } from '@mikka/ui'
import { ChevronDown, Pause, Pin, Play } from 'lucide-react'
import { Notice } from './controls'
import { AutomationDetailDrawer } from './AutomationDetailDrawer'
import {
  agents,
  AUTOMATION_STATUS_FILTER_OPTIONS,
  automationRowSubtitle,
  filterAutomations,
  type AutomationStatusFilter,
  usePlanningSelection,
  type useScheduleActions,
} from './schedule'

function CreateAutomationFields(props: {
  agent: string
  env: string
  time: string
  timezone: string
  environments: Environment[]
  disabled: boolean
  onAgent: (next: string) => void
  onEnv: (next: string) => void
  onTime: (next: string) => void
}) {
  const { t } = useTranslation('planning')
  const defaultEnv = t('Default environment', { ns: 'threads' })
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Picker
          label={t('Execution agent', { ns: 'threads' })}
          disabled={props.disabled}
          value={props.agent}
          items={agents}
          change={props.onAgent}
        >
          {agents.find((a) => a.id === props.agent)?.label}
          <ChevronDown aria-hidden="true" />
        </Picker>
        <Picker
          label={t('Environment', { ns: 'shell' })}
          value={props.env}
          disabled={props.disabled}
          items={[
            { id: 'default', label: defaultEnv },
            ...props.environments.map((e) => ({ id: e.id, label: e.name })),
          ]}
          change={props.onEnv}
        >
          <span className="truncate">
            {props.environments.find((e) => e.id === props.env)?.name ?? defaultEnv}
          </span>
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      <label className="grid gap-1.5">
        {t('Daily run time · {{zone}}', { zone: props.timezone })}
        <Input
          type="time"
          value={props.time}
          disabled={props.disabled}
          onChange={(e) => props.onTime(e.currentTarget.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {props.time ? t('Creates a new task daily') : t('Manual, new task per run')}
      </p>
    </>
  )
}

export function CreateAutomationModal({
  scope,
  workspace,
  bots,
  environments,
  close,
}: {
  scope: string
  workspace: string
  bots: Bot[]
  environments: Environment[]
  close: () => void
}) {
  const { t } = useTranslation('planning')
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [bot, setBot] = useState('none')
  const [env, setEnv] = useState('default')
  const [agent, setAgent] = useState('codex')
  const [time, setTime] = useState('')
  const [requestId, reset] = useState(() => crypto.randomUUID())
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const create = useMutation({
    mutationFn: () =>
      api.createSchedule(workspace, requestId, {
        title: title.trim(),
        prompt: prompt.trim(),
        botId: bot === 'none' ? null : bot,
        agent: agent === 'codex' ? 'codex' : 'claude_code',
        environmentId: env === 'default' ? undefined : env,
        time,
        timezone,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  const edit = (value: string, set: (v: string) => void) => {
    set(value)
    reset(crypto.randomUUID())
    create.reset()
  }
  const defaultBot = t('Default bot')
  return (
    <Modal
      title={t('New automation', { ns: 'threads' })}
      closeLabel={t('Close', { ns: 'shell' })}
      close={close}
    >
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!create.isPending && title.trim() && prompt.trim())
            create.mutate(undefined, { onSuccess: close })
        }}
      >
        <label className="grid gap-1.5">
          {t('Title', { ns: 'threads' })}
          <Input
            value={title}
            disabled={create.isPending}
            required
            maxLength={200}
            onChange={(e) => edit(e.currentTarget.value, setTitle)}
          />
        </label>
        <label className="grid gap-1.5">
          {t('Instructions')}
          <Textarea
            rows={3}
            value={prompt}
            disabled={create.isPending}
            required
            maxLength={8000}
            onChange={(e) => edit(e.currentTarget.value, setPrompt)}
          />
        </label>
        <div className="flex items-center justify-between gap-3">
          {t('Assign to bot', { ns: 'threads' })}
          <Picker
            label={t('Assign to bot', { ns: 'threads' })}
            disabled={create.isPending}
            value={bot}
            items={[{ id: 'none', label: defaultBot }, ...bots.map((b) => ({ id: b.id, label: b.name }))]}
            change={(id) => edit(id, setBot)}
          >
            <span className="truncate">{bots.find((b) => b.id === bot)?.name ?? defaultBot}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <CreateAutomationFields
          agent={agent}
          env={env}
          time={time}
          timezone={timezone}
          environments={environments}
          disabled={create.isPending}
          onAgent={(v) => edit(v, setAgent)}
          onEnv={(v) => edit(v, setEnv)}
          onTime={(v) => edit(v, setTime)}
        />
        <Notice error={create.error} />
        <Button
          variant="primary"
          type="submit"
          disabled={create.isPending || !title.trim() || !prompt.trim()}
        >
          {create.isPending ? t('Creating…', { ns: 'threads' }) : t('Create', { ns: 'threads' })}
        </Button>
      </form>
    </Modal>
  )
}

function AutomationsToolbar(props: {
  search: string
  statusFilter: AutomationStatusFilter
  totalCount: number
  matchedCount: number
  hasActiveFilter: boolean
  onSearch: (next: string) => void
  onStatus: (next: AutomationStatusFilter) => void
}) {
  const { t } = useTranslation('planning')
  return (
    <div data-slot="automations-toolbar" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1">
          <Input
            type="search"
            aria-label={t('Search automations')}
            placeholder={t('Search title or instructions')}
            maxLength={120}
            value={props.search}
            onChange={(e) => props.onSearch(e.currentTarget.value)}
          />
        </div>
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label={t('Filter automations by status')}
            value={props.statusFilter}
            onValueChange={(next) => props.onStatus(next as AutomationStatusFilter)}
            options={AUTOMATION_STATUS_FILTER_OPTIONS.map(({ value, label }) => ({ value, label }))}
          />
        </div>
      </div>
      <div className="flex items-center justify-end">
        <span data-slot="automations-count" className="text-xs text-muted-foreground">
          {props.hasActiveFilter
            ? t('{{matched, number}} / {{total, number}} matched', {
                matched: props.matchedCount,
                total: props.totalCount,
              })
            : t('{{count, number}} total', { count: props.totalCount })}
        </span>
      </div>
    </div>
  )
}

function AutomationRow({
  item,
  currentAccountId,
  change,
  onSelect,
}: {
  item: Schedule
  currentAccountId: string
  change: ReturnType<typeof useScheduleActions>
  onSelect: () => void
}) {
  const { t } = useTranslation('planning')
  const active = item.status === 'active'
  return (
    <div data-slot="automation-row" className="flex flex-wrap items-center gap-2 border-b pb-2">
      <div className="min-w-36 flex-1 wrap-anywhere">
        <Button variant="row" onClick={onSelect}>
          <span className="min-w-0 flex-1 whitespace-normal">
            <span className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
              {item.pinned && (
                <span
                  data-slot="automation-pinned-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground"
                >
                  <Pin aria-hidden="true" />
                  {t('Pinned', { ns: 'shell' })}
                </span>
              )}
              <span>{item.definition.title}</span>
            </span>
            <span className="block text-xs text-muted-foreground">{automationRowSubtitle(item)}</span>
          </span>
        </Button>
      </div>
      {item.owner_id === currentAccountId && (active || item.status === 'paused') && (
        <div className="flex shrink-0 items-center gap-2">
          {active && (
            <Button disabled={change.isPending} onClick={() => change.run(item)}>
              <Play aria-hidden="true" />
              {t('Run now')}
            </Button>
          )}
          <Button disabled={change.isPending} onClick={() => change.mutate({ item })}>
            {active ? (
              <>
                <Pause aria-hidden="true" />
                {t('Pause')}
              </>
            ) : (
              t('Resume')
            )}
          </Button>
        </div>
      )}
    </div>
  )
}

export function AutomationsPage({
  account,
  scope,
  bots,
  environments,
  change,
}: {
  account: Account
  scope: string
  bots: Bot[]
  environments: Environment[]
  change: ReturnType<typeof useScheduleActions>
}) {
  const { t } = useTranslation('planning')
  const workspace = account.workspace.id
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<AutomationStatusFilter>('all')
  const [selected, setSelected] = usePlanningSelection('automation')
  const list = useInfiniteQuery({
    queryKey: [scope, 'schedules'],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.schedules(workspace, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  })
  const drawer = selected && (
    <AutomationDetailDrawer
      key={selected}
      scope={scope}
      account={account}
      bots={bots}
      environments={environments}
      scheduleId={selected}
      change={change}
      close={() => setSelected()}
    />
  )
  if (list.error || !list.data)
    return (
      <>
        {drawer}
        {list.error ? (
          <Notice error={list.error} retry={list.refetch} />
        ) : (
          <p role="status">{t('Loading…')}</p>
        )}
      </>
    )
  const rows = list.data.pages.flatMap((p) => p.schedules)
  const hasActiveFilter = Boolean(search.trim()) || statusFilter !== 'all'
  const filteredRows = filterAutomations(rows, { search, status: statusFilter })
  return (
    <>
      {drawer}
      <AutomationsToolbar
        search={search}
        statusFilter={statusFilter}
        totalCount={rows.length}
        matchedCount={filteredRows.length}
        hasActiveFilter={hasActiveFilter}
        onSearch={setSearch}
        onStatus={setStatusFilter}
      />
      <Notice error={change.error} />
      {change.isSuccess && change.variables.requestId && <p role="status">{t('Run requested')}</p>}
      {!rows.length ? (
        <div
          data-slot="automations-empty"
          className="rounded-lg border bg-card p-4 text-sm text-muted-foreground"
        >
          {t('No automations')}
        </div>
      ) : !filteredRows.length ? (
        <div
          data-slot="automations-empty"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4"
        >
          <p className="text-sm text-muted-foreground">
            {list.hasNextPage ? t('No loaded automations match') : t('No matching automations')}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setSearch('')
              setStatusFilter('all')
            }}
          >
            {t('Clear filters')}
          </Button>
        </div>
      ) : null}
      {filteredRows.map((s) => (
        <AutomationRow
          key={s.id}
          item={s}
          currentAccountId={account.currentAccountId}
          change={change}
          onSelect={() => setSelected(s.id)}
        />
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          {t('Load more', { ns: 'shell' })}
        </Button>
      )}
    </>
  )
}
