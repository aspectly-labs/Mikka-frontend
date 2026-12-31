import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from '@tanstack/react-router'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type Schedule } from '@mikka/client'
import { Button, Input, SegmentedControl } from '@mikka/ui'
import { Clock3, Globe, Plus } from 'lucide-react'
import { Notice, useIntentKey, type OpenView } from './controls'
import { AutomationsTable } from './AutomationsTable'
import { AgentBrandMark, type ProviderBrand } from './ProviderMark'
import { StatusPill } from './settings/shared'
import {
  filterAutomations,
  usePlanningSelection,
  type AutomationStatusFilter,
  type useScheduleActions,
} from './schedule'
import { workspaceRoute } from './workspaceRoutes'
import type { AutomationTemplateId } from './AutomationTemplates'

const AutomationEditorView = lazy(() =>
  import('./AutomationEditorView').then((m) => ({ default: m.AutomationEditorView })),
)

type ListFilter = AutomationStatusFilter | 'scheduled'

const QUICK_TEMPLATES: {
  id: AutomationTemplateId
  titleKey:
    | 'PR review'
    | 'CI failure fixer'
    | 'Linear issue to PR'
    | 'Slack triage'
    | 'Incident triage'
    | 'Daily digest'
  badge: string
  brand?: ProviderBrand
  kind?: 'webhook' | 'schedule'
}[] = [
  { id: 'pr_review', titleKey: 'PR review', badge: 'GitHub', brand: 'github' },
  { id: 'ci_fixer', titleKey: 'CI failure fixer', badge: 'GitHub', brand: 'github' },
  { id: 'linear_to_pr', titleKey: 'Linear issue to PR', badge: 'Linear', brand: 'linear' },
  { id: 'slack_triage', titleKey: 'Slack triage', badge: 'Slack', brand: 'slack' },
  { id: 'webhook_triage', titleKey: 'Incident triage', badge: 'Webhook', kind: 'webhook' },
  { id: 'daily_digest', titleKey: 'Daily digest', badge: '09:00', kind: 'schedule' },
]

function AutomationsToolbar(props: {
  search: string
  filter: ListFilter
  totalCount: number
  matchedCount: number
  hasActiveFilter: boolean
  onSearch: (next: string) => void
  onFilter: (next: ListFilter) => void
}) {
  const { t } = useTranslation('planning')
  return (
    <div data-slot="automations-toolbar" className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-40 flex-1 flex-wrap items-center gap-2">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label={t('Filter automations by status')}
            value={props.filter}
            onValueChange={(next) => props.onFilter(next as ListFilter)}
            options={[
              { value: 'all', label: t('All') },
              { value: 'active', label: t('Active') },
              { value: 'paused', label: t('Paused') },
              { value: 'scheduled', label: t('Scheduled') },
            ]}
          />
        </div>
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
      </div>
      <span data-slot="automations-count" className="text-xs tabular-nums text-muted-foreground">
        {props.hasActiveFilter
          ? t('{{matched, number}} / {{total, number}} matched', {
              matched: props.matchedCount,
              total: props.totalCount,
            })
          : t('{{count, number}} total', { count: props.totalCount })}
      </span>
    </div>
  )
}

function AutomationTemplatesGrid({ onPick }: { onPick: (id: AutomationTemplateId) => void }) {
  const { t } = useTranslation('planning')
  return (
    <section data-slot="automation-templates" className="flex flex-col gap-2.5">
      <h2 className="text-xs font-semibold text-muted-foreground">{t('Templates')}</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {QUICK_TEMPLATES.map((tpl) => (
          <div key={tpl.id} className="rounded-xl border bg-card p-3">
            <Button variant="row" onClick={() => onPick(tpl.id)}>
              <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  {tpl.brand ? (
                    <AgentBrandMark brand={tpl.brand} />
                  ) : tpl.kind === 'webhook' ? (
                    <Globe aria-hidden="true" />
                  ) : (
                    <Clock3 aria-hidden="true" />
                  )}
                  <span className="truncate font-medium text-foreground">{t(tpl.titleKey)}</span>
                </span>
                <StatusPill tone="neutral">{tpl.badge}</StatusPill>
              </span>
            </Button>
          </div>
        ))}
      </div>
    </section>
  )
}

function useAutomationPin(scope: string, workspace: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  return useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) =>
      api.pinAutomation(workspace, id, pinned, intents.keyFor('pin:' + id + ':' + String(pinned))),
    onSuccess: (_, { id, pinned }) => intents.clear('pin:' + id + ':' + String(pinned)),
    onSettled: (_, __, { id }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
        client.invalidateQueries({ queryKey: [scope, 'automationDetail', id] }),
      ]),
  })
}

function AutomationsListContent(p: {
  rows: Schedule[]
  currentAccountId: string
  search: string
  filter: ListFilter
  hasNextPage: boolean
  isFetching: boolean
  change: ReturnType<typeof useScheduleActions>
  pin: ReturnType<typeof useAutomationPin>
  onSearch: (next: string) => void
  onFilter: (next: ListFilter) => void
  onSelect: (id: string) => void
  onPickTemplate: (id: AutomationTemplateId) => void
  onFetchNext: () => void
}) {
  const { t } = useTranslation('planning')
  const changedHere = p.rows.some((item) => item.id === p.change.variables?.item.id)
  const hasActiveFilter = Boolean(p.search.trim()) || p.filter !== 'all'
  const baseRows = filterAutomations(p.rows, {
    search: p.search,
    status: p.filter === 'scheduled' ? 'all' : p.filter,
  })
  const filteredRows =
    p.filter === 'scheduled' ? baseRows.filter((item) => item.definition.timing.kind !== 'manual') : baseRows
  const activeRows = filteredRows.filter((item) => item.status === 'active')
  const pausedRows = filteredRows.filter((item) => item.status !== 'active')
  const grouped = p.filter === 'all' && activeRows.length > 0 && pausedRows.length > 0
  const renderTable = (tableRows: Schedule[]) => (
    <AutomationsTable
      rows={tableRows}
      currentAccountId={p.currentAccountId}
      pending={changedHere && p.change.isPending}
      pinPending={p.pin.isPending}
      onSelect={p.onSelect}
      onToggle={(item) => p.change.mutate({ item })}
      onRun={(item) => p.change.run(item)}
      onPin={(item) => p.pin.mutate({ id: item.id, pinned: !item.pinned })}
    />
  )
  return (
    <>
      {(p.rows.length > 0 || hasActiveFilter) && (
        <AutomationsToolbar
          search={p.search}
          filter={p.filter}
          totalCount={p.rows.length}
          matchedCount={filteredRows.length}
          hasActiveFilter={hasActiveFilter}
          onSearch={p.onSearch}
          onFilter={p.onFilter}
        />
      )}
      <Notice error={(changedHere && p.change.error) || p.pin.error} />
      {changedHere && p.change.isSuccess && p.change.variables.requestId && (
        <p role="status" className="text-xs text-status-success">
          {t('Run requested')}
        </p>
      )}
      {grouped ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold text-muted-foreground">
              {t('Active') + ' · ' + activeRows.length}
            </h2>
            {renderTable(activeRows)}
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold text-muted-foreground">
              {t('Paused') + ' · ' + pausedRows.length}
            </h2>
            {renderTable(pausedRows)}
          </div>
        </div>
      ) : filteredRows.length ? (
        renderTable(filteredRows)
      ) : (
        <div
          data-slot="automations-empty"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4"
        >
          <p className="text-sm text-muted-foreground">
            {!p.rows.length
              ? t('No automations')
              : p.hasNextPage
                ? t('No loaded automations match')
                : t('No matching automations')}
          </p>
          {hasActiveFilter && (
            <Button
              variant="outline"
              onClick={() => {
                p.onSearch('')
                p.onFilter('all')
              }}
            >
              {t('Clear filters')}
            </Button>
          )}
        </div>
      )}
      {p.hasNextPage && (
        <div>
          <Button disabled={p.isFetching} onClick={p.onFetchNext}>
            {t('Load more', { ns: 'shell' })}
          </Button>
        </div>
      )}
      <AutomationTemplatesGrid onPick={p.onPickTemplate} />
    </>
  )
}

export function AutomationsPage({
  open,
  factory,
  account,
  scope,
  bots,
  environments,
  change,
}: {
  open: OpenView
  factory?: Bot
  account: Account
  scope: string
  bots: Bot[]
  environments: Environment[]
  change: ReturnType<typeof useScheduleActions>
}) {
  const { t } = useTranslation('planning')
  const navigate = useNavigate()
  const workspace = account.workspace.id
  const [creating, setCreating] = useState<AutomationTemplateId | true | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ListFilter>('all')
  const [selected, setSelected] = usePlanningSelection('automation', factory?.id ?? 'home')
  const list = useInfiniteQuery({
    queryKey: [scope, 'schedules', factory?.id],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.schedules(workspace, pageParam, signal, factory?.id),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  })
  const pin = useAutomationPin(scope, workspace)

  if (creating !== null || selected) {
    return (
      <div data-slot="automations-page" className="flex h-full min-w-0 flex-col">
        <Suspense
          fallback={
            <div className="p-6">
              <p role="status">{t('Loading…')}</p>
            </div>
          }
        >
          <AutomationEditorView
            key={selected ?? (creating === true ? 'create' : 'tpl:' + creating)}
            mode={selected ? 'edit' : 'create'}
            scope={scope}
            account={account}
            factory={factory}
            bots={bots}
            environments={environments}
            scheduleId={selected}
            templateId={typeof creating === 'string' ? creating : undefined}
            open={open}
            change={change}
            onBack={() => {
              if (selected) setSelected()
              else setCreating(null)
            }}
            onCreated={(schedule: Schedule, botId: string) => {
              setCreating(null)
              if (schedule.definition.webhook) {
                void navigate({
                  to: '/',
                  search: workspaceRoute('automations', botId, { automation: schedule.id }),
                })
              } else if (factory && factory.id !== botId) {
                void navigate({ to: '/', search: workspaceRoute('automations', botId) })
              }
            }}
          />
        </Suspense>
      </div>
    )
  }

  return (
    <div data-slot="automations-page" className="capy-scroll flex h-full min-w-0 flex-col overflow-y-auto">
      <div
        data-slot="automations-header"
        className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
      >
        <h1 className="text-lg font-semibold">{t('Automations', { ns: 'threads' })}</h1>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" />
          {t('New automation', { ns: 'threads' })}
        </Button>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-6 p-6">
        {list.error ? (
          <Notice error={list.error} retry={list.refetch} />
        ) : !list.data ? (
          <p role="status">{t('Loading…')}</p>
        ) : (
          <AutomationsListContent
            rows={list.data.pages.flatMap((p) => p.schedules)}
            currentAccountId={account.currentAccountId}
            search={search}
            filter={filter}
            hasNextPage={Boolean(list.hasNextPage)}
            isFetching={list.isFetching}
            change={change}
            pin={pin}
            onSearch={setSearch}
            onFilter={setFilter}
            onSelect={setSelected}
            onPickTemplate={(id) => setCreating(id)}
            onFetchNext={() => void list.fetchNextPage()}
          />
        )}
      </div>
    </div>
  )
}
