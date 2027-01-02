import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { usePageState } from './workspaceRoutes'
import { useTranslation } from 'react-i18next'
import type { Bot, UserWorkStatus } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { GitPullRequest, X } from 'lucide-react'
import { threadContexts } from './directoryProjection'
import { DirectoryRow, type PullFilter, type PullState } from './DirectoryRow'
import { pullStateLabels, workStatusLabels } from './SidebarHeader'
import { useDirectoryMutation } from './NavigationSidebar'
import { Notice, useDirectory, useViewLink, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

type StatusFilter = 'all' | UserWorkStatus

const STATUS_PILLS: readonly UserWorkStatus[] = [
  'working',
  'needs_you',
  'waiting',
  'done',
  'blocked',
  'archived',
]
const PULL_STATE_PILLS: readonly PullState[] = ['open', 'draft', 'merged', 'closed']

function useActivityTime() {
  const { t, i18n } = useTranslation('shell')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const format = useMemo(() => {
    const unit = (unit: string) =>
      new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'narrow' })
    return {
      minutes: unit('minute'),
      hours: unit('hour'),
      day: new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }),
      full: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }),
    }
  }, [i18n.language])
  return (at: string) => {
    const date = Date.parse(at)
    const minutes = Math.floor((now - date) / 60000)
    const label =
      minutes < 1
        ? t('Now')
        : minutes < 60
          ? format.minutes.format(minutes)
          : minutes < 1440
            ? format.hours.format(Math.floor(minutes / 60))
            : format.day.format(date)
    return (
      <time
        className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground"
        dateTime={at}
        title={format.full.format(date)}
      >
        {label}
      </time>
    )
  }
}

function DirectoryFilterBar({
  statusFilter,
  pullsOnly,
  pullFilter,
  hasActiveFilter,
  activeFactory,
  onSelectAll,
  onToggleStatus,
  onTogglePulls,
  onTogglePullState,
  onClearAllFilters,
  onClearFactory,
}: {
  statusFilter: StatusFilter
  pullsOnly: boolean
  pullFilter: PullFilter
  hasActiveFilter: boolean
  activeFactory?: Bot
  onSelectAll: () => void
  onToggleStatus: (status: UserWorkStatus) => void
  onTogglePulls: () => void
  onTogglePullState: (state: PullState) => void
  onClearAllFilters: () => void
  onClearFactory?: () => void
}) {
  const { t } = useTranslation('shell')
  const statusLabels = workStatusLabels()
  const pullLabels = pullStateLabels()
  return (
    <div
      role="group"
      aria-label={t('Filter by status')}
      data-slot="directory-filters"
      className="directory-filters flex flex-wrap items-center gap-1.5"
    >
      {hasActiveFilter && (
        <Button variant="icon" aria-label={t('Clear')} title={t('Clear')} onClick={onClearAllFilters}>
          <X aria-hidden="true" />
        </Button>
      )}
      {activeFactory && (
        <span
          data-slot="directory-factory-pill"
          className="directory-factory-pill inline-flex max-w-full shrink-0 items-stretch overflow-hidden rounded-full bg-background text-xs font-medium text-primary-foreground"
        >
          <span className="inline-flex shrink-0 items-center bg-primary px-2.5 py-1">{t('Threads')}</span>
          <span className="inline-flex min-w-0 items-center gap-1 bg-primary/80 px-2.5 py-1">
            <span data-slot="directory-factory-scope" className="truncate">
              {activeFactory.name}
            </span>
            {onClearFactory && (
              <Button
                variant="icon"
                aria-label={t('All factories')}
                title={t('All factories')}
                onClick={onClearFactory}
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </span>
        </span>
      )}
      <Button aria-pressed={statusFilter === 'all' && !pullsOnly} onClick={onSelectAll}>
        {t('All')}
      </Button>
      {STATUS_PILLS.map((status) => (
        <Button key={status} aria-pressed={statusFilter === status} onClick={() => onToggleStatus(status)}>
          {statusLabels[status]}
        </Button>
      ))}
      <Button aria-pressed={pullsOnly} onClick={onTogglePulls}>
        <GitPullRequest aria-hidden="true" />
        {t('Pull requests')}
      </Button>
      {pullsOnly && (
        <div role="group" aria-label={t('Pull requests')} className="flex flex-wrap items-center gap-1.5">
          {PULL_STATE_PILLS.map((state) => (
            <Button key={state} aria-pressed={pullFilter === state} onClick={() => onTogglePullState(state)}>
              {pullLabels[state]}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}

function DirectoryHeader({
  pullsOnly,
  search,
  searchWrapRef,
  countText,
  statusText,
  statusFailed,
  onSearch,
}: {
  pullsOnly: boolean
  search: string
  searchWrapRef: RefObject<HTMLDivElement | null>
  countText: string
  statusText: string
  statusFailed: boolean
  onSearch: (next: string) => void
}) {
  const { t } = useTranslation('shell')
  const searchLabel = pullsOnly ? t('Search pull requests') : t('Search threads')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold">{t('Threads')}</h1>
        {countText && (
          <span data-slot="directory-count" className="text-xs tabular-nums text-muted-foreground">
            {countText}
          </span>
        )}
        <span
          role="status"
          data-slot="directory-status"
          data-failed={statusFailed ? '' : undefined}
          className="text-xs text-muted-foreground data-failed:text-destructive"
        >
          {statusText}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div ref={searchWrapRef} className="w-60 max-w-full">
          <Input
            aria-label={searchLabel}
            placeholder={searchLabel}
            type="search"
            maxLength={120}
            value={search}
            onChange={(e) => onSearch(e.currentTarget.value)}
          />
        </div>
      </div>
    </div>
  )
}

type DirectoryProps = {
  scope: string
  pulls: boolean
  open: OpenView
  activeFactory?: Bot
  bots?: Bot[]
  focusSearchSeq?: number
  onSearchFocused?: () => void
  ready?: boolean
  onClearFactory?: () => void
}

function useDirectoryFilterState(scope: string, pulls: boolean, activeFactory?: Bot) {
  const [page, update] = usePageState([scope, activeFactory?.id, pulls ? 'pulls' : 'threads'].join(':'))
  const pullsOnly = typeof page.pulls === 'boolean' ? page.pulls : pulls
  const search = typeof page.search === 'string' ? page.search : ''
  const statusFilter: StatusFilter = STATUS_PILLS.find((id) => id === page.status) ?? 'all'
  const pullFilter: PullFilter = PULL_STATE_PILLS.find((id) => id === page.pull) ?? 'linked'
  const filters = {
    search: search.trim(),
    ...(statusFilter === 'archived' ? { workStatus: 'archived' as const } : {}),
    ...(pullsOnly ? { state: 'all', pullState: pullFilter } : { pullState: 'all' }),
    ...(activeFactory ? { botId: activeFactory.id } : {}),
  }

  const all = { status: 'all', pulls: false, pull: 'linked' }
  return {
    search,
    setSearch: (value: string) => update({ search: value }),
    statusFilter,
    pullsOnly,
    pullFilter,
    filters,
    hasActiveFilter: Boolean(search.trim()) || statusFilter !== 'all' || pullsOnly,
    selectAll: () => update(all),
    toggleStatus: (id: UserWorkStatus) => update({ status: statusFilter === id ? 'all' : id }),
    togglePulls: () => update({ pulls: !pullsOnly, pull: 'linked' }),
    togglePullState: (state: PullState) => update({ pull: pullFilter === state ? 'linked' : state }),
    clearAllFilters: () => update({ ...all, search: '' }),
    clearEmptyFilters: () =>
      update({
        ...all,
        search: '',
        pulls: pullsOnly && (pullFilter !== 'linked' || Boolean(search.trim()) || statusFilter !== 'all'),
      }),
  }
}

export function Directory({
  scope,
  pulls,
  open,
  activeFactory,
  bots,
  focusSearchSeq = 0,
  onSearchFocused,
  ready = true,
  onClearFactory,
}: DirectoryProps) {
  const { t, i18n } = useTranslation('shell')
  const viewLink = useViewLink()
  const time = useActivityTime()
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const { statusText, state, announce, copy } = useCopyFeedback('link')
  const view = useDirectoryFilterState(scope, pulls, activeFactory)

  useEffect(() => {
    if (!focusSearchSeq) return
    searchWrapRef.current?.querySelector('input')?.focus()
    onSearchFocused?.()
  }, [focusSearchSeq, onSearchFocused])

  const organize = useDirectoryMutation(scope, announce)
  const { query: list, rows } = useDirectory(scope, view.filters, ready)
  const visibleRows =
    view.statusFilter !== 'all' ? rows.filter((item) => item.workStatus === view.statusFilter) : rows
  const contexts = threadContexts(visibleRows, bots)
  const botNames = useMemo(() => new Map(bots?.map((b) => [b.id, b.name])), [bots])

  return (
    <div
      data-slot="directory"
      tabIndex={0}
      role="region"
      aria-label={t('Threads')}
      data-scroll-restoration-id="directory"
      className="capy-scroll h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="flex flex-col gap-3 px-6 pt-5 pb-4">
        <DirectoryHeader
          pullsOnly={view.pullsOnly}
          search={view.search}
          searchWrapRef={searchWrapRef}
          countText={
            !list.isSuccess
              ? ''
              : list.hasNextPage
                ? t('Showing {{count, number}}', { count: visibleRows.length })
                : visibleRows.length.toLocaleString(i18n.language)
          }
          statusText={statusText}
          statusFailed={state === 'failed'}
          onSearch={view.setSearch}
        />
        <DirectoryFilterBar
          statusFilter={view.statusFilter}
          pullsOnly={view.pullsOnly}
          pullFilter={view.pullFilter}
          hasActiveFilter={view.hasActiveFilter}
          activeFactory={activeFactory}
          onSelectAll={view.selectAll}
          onToggleStatus={view.toggleStatus}
          onTogglePulls={view.togglePulls}
          onTogglePullState={view.togglePullState}
          onClearAllFilters={view.clearAllFilters}
          onClearFactory={onClearFactory}
        />
        <Notice error={organize.error} />
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
        {list.isSuccess && !visibleRows.length && !list.hasNextPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <p className="text-muted-foreground">
              {view.pullsOnly ? t('No linked pull requests') : t('No threads found')}
            </p>
            {view.hasActiveFilter && (
              <Button variant="outline" onClick={view.clearEmptyFilters}>
                {t('Clear filters')}
              </Button>
            )}
          </div>
        )}
        {visibleRows.length > 0 && (
          <div className="divide-y divide-border border-t border-b">
            {visibleRows.map((item) => (
              <DirectoryRow
                key={item.directoryId}
                item={item}
                context={contexts.get(item.threadId)}
                pulls={view.pullsOnly}
                pullFilter={view.pullFilter}
                botName={!activeFactory && item.botId ? botNames.get(item.botId) : undefined}
                time={time}
                open={open}
                organize={organize}
                onCopyLink={(target) => void copy(viewLink(target))}
              />
            ))}
          </div>
        )}
        {list.hasNextPage && (
          <div>
            <Button variant="outline" disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
              {t('Load more')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
