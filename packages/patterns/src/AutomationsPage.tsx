import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment } from '@mikka/client'
import { Button, Input, SegmentedControl } from '@mikka/ui'
import { Plus } from 'lucide-react'
import { Notice, useIntentKey, type OpenView } from './controls'
import { AutomationDetailDrawer } from './AutomationDetailDrawer'
import { AutomationsTable } from './AutomationsTable'
import { CreateAutomationModal } from './CreateAutomationModal'
import {
  AUTOMATION_STATUS_FILTER_OPTIONS,
  filterAutomations,
  type AutomationStatusFilter,
  usePlanningSelection,
  type useScheduleActions,
} from './schedule'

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
    <div data-slot="automations-toolbar" className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-40 flex-1 flex-wrap items-center gap-2">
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

function AutomationsEmptyState({
  hasRows,
  hasNextPage,
  onClear,
}: {
  hasRows: boolean
  hasNextPage: boolean
  onClear: () => void
}) {
  const { t } = useTranslation('planning')
  if (!hasRows)
    return (
      <div
        data-slot="automations-empty"
        className="rounded-xl border bg-card p-4 text-sm text-muted-foreground"
      >
        {t('No automations')}
      </div>
    )
  return (
    <div
      data-slot="automations-empty"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4"
    >
      <p className="text-sm text-muted-foreground">
        {hasNextPage ? t('No loaded automations match') : t('No matching automations')}
      </p>
      <Button variant="outline" onClick={onClear}>
        {t('Clear filters')}
      </Button>
    </div>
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

type AutomationsPageProps = {
  open: OpenView
  factory?: Bot
  account: Account
  scope: string
  bots: Bot[]
  environments: Environment[]
  change: ReturnType<typeof useScheduleActions>
}

export function AutomationsPage({
  open,
  factory,
  account,
  scope,
  bots,
  environments,
  change,
}: AutomationsPageProps) {
  const { t } = useTranslation('planning')
  const workspace = account.workspace.id
  const [create, setCreate] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<AutomationStatusFilter>('all')
  const [selected, setSelected] = usePlanningSelection('automation', factory?.id ?? 'home')
  const list = useInfiniteQuery({
    queryKey: [scope, 'schedules', factory?.id],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.schedules(workspace, pageParam, signal, factory?.id),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  })
  const pin = useAutomationPin(scope, workspace)
  const rows = list.data ? list.data.pages.flatMap((p) => p.schedules) : []
  const changedHere = rows.some((item) => item.id === change.variables?.item.id)
  const hasActiveFilter = Boolean(search.trim()) || statusFilter !== 'all'
  const filteredRows = filterAutomations(rows, { search, status: statusFilter })
  const clearFilters = () => {
    setSearch('')
    setStatusFilter('all')
  }
  return (
    <div data-slot="automations-page" className="capy-scroll flex h-full min-w-0 flex-col overflow-y-auto">
      <div
        data-slot="automations-header"
        className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
      >
        <h1 className="text-lg font-semibold">{t('Automations', { ns: 'threads' })}</h1>
        <Button variant="primary" onClick={() => setCreate(true)}>
          <Plus aria-hidden="true" />
          {t('New automation', { ns: 'threads' })}
        </Button>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-6">
        {selected && (
          <AutomationDetailDrawer
            open={open}
            key={selected}
            scope={scope}
            account={account}
            bots={bots}
            environments={environments}
            scheduleId={selected}
            change={change}
            close={() => setSelected()}
          />
        )}
        {create && (
          <CreateAutomationModal
            factory={factory}
            scope={scope}
            workspace={workspace}
            bots={bots}
            environments={environments}
            close={() => setCreate(false)}
          />
        )}
        {list.error ? (
          <Notice error={list.error} retry={list.refetch} />
        ) : !list.data ? (
          <p role="status">{t('Loading…')}</p>
        ) : (
          <>
            {(rows.length > 5 || hasActiveFilter) && (
              <AutomationsToolbar
                search={search}
                statusFilter={statusFilter}
                totalCount={rows.length}
                matchedCount={filteredRows.length}
                hasActiveFilter={hasActiveFilter}
                onSearch={setSearch}
                onStatus={setStatusFilter}
              />
            )}
            <Notice error={(changedHere && change.error) || pin.error} />
            {changedHere && change.isSuccess && change.variables.requestId && (
              <p role="status" className="text-xs text-status-success">
                {t('Run requested')}
              </p>
            )}
            {filteredRows.length ? (
              <AutomationsTable
                rows={filteredRows}
                currentAccountId={account.currentAccountId}
                pending={changedHere && change.isPending}
                pinPending={pin.isPending}
                onSelect={setSelected}
                onToggle={(item) => change.mutate({ item })}
                onRun={(item) => change.run(item)}
                onPin={(item) => pin.mutate({ id: item.id, pinned: !item.pinned })}
              />
            ) : (
              <AutomationsEmptyState
                hasRows={rows.length > 0}
                hasNextPage={Boolean(list.hasNextPage)}
                onClear={clearFilters}
              />
            )}
            {list.hasNextPage && (
              <div>
                <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
                  {t('Load more', { ns: 'shell' })}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
