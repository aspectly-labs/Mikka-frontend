import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot } from '@mikka/client'
import { Button, Input, Picker, SegmentedControl } from '@mikka/ui'
import { Bot as BotIcon, ChevronDown, Plus } from 'lucide-react'
import { DirectoryRow } from './DirectoryRow'
import { pullStateLabels, workStatusLabels } from './SidebarHeader'
import { useDirectoryMutation } from './NavigationSidebar'
import { Notice, useDirectory, useViewLink, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

type DirectoryTab = 'all' | 'pulls'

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
      <time className="shrink-0 text-xs text-muted-foreground" dateTime={at} title={format.full.format(date)}>
        {label}
      </time>
    )
  }
}

function DirectoryToolbar({
  tab,
  search,
  filter,
  options,
  activeFactory,
  searchWrapRef,
  countText,
  statusText,
  statusFailed,
  onTab,
  onSearch,
  onFilter,
  onClearFactory,
  onNewThread,
}: {
  tab: DirectoryTab
  search: string
  filter: string
  options: Record<string, string>
  activeFactory?: Bot
  searchWrapRef: RefObject<HTMLDivElement | null>
  countText: string
  statusText: string
  statusFailed: boolean
  onTab: (next: DirectoryTab) => void
  onSearch: (next: string) => void
  onFilter: (next: string) => void
  onClearFactory?: () => void
  onNewThread: () => void
}) {
  const { t } = useTranslation('shell')
  const showingPulls = tab === 'pulls'
  const searchLabel = showingPulls ? t('Search pull requests') : t('Search threads')
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{t('Threads')}</h1>
          {activeFactory && (
            <span
              data-slot="directory-factory-scope"
              className="inline-flex items-center gap-1.5 rounded-md border bg-muted px-2 py-0.5 text-xs text-foreground"
            >
              <BotIcon aria-hidden="true" />
              <span className="truncate">{activeFactory.name}</span>
            </span>
          )}
          {activeFactory && onClearFactory && (
            <Button variant="outline" onClick={onClearFactory}>
              {t('All factories')}
            </Button>
          )}
        </div>
        <Button variant="outline" onClick={onNewThread}>
          <Plus aria-hidden="true" />
          {t('New thread')}
        </Button>
      </div>
      <div className="flex flex-col gap-2">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label={t('Thread view')}
            value={tab}
            onValueChange={(next) => onTab(next as DirectoryTab)}
            options={[
              { value: 'all', label: t('All') },
              { value: 'pulls', label: t('Pull requests') },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <div ref={searchWrapRef} className="flex-1 basis-32">
            <Input
              aria-label={searchLabel}
              placeholder={searchLabel}
              type="search"
              maxLength={120}
              value={search}
              onChange={(e) => onSearch(e.currentTarget.value)}
            />
          </div>
          <Picker
            label={t('Filter by status')}
            value={filter}
            change={onFilter}
            items={Object.entries(options).map(([id, label]) => ({ id, label }))}
          >
            <span className="truncate">{options[filter]}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span data-slot="directory-count">{countText}</span>
          <span
            role="status"
            data-slot="directory-status"
            data-failed={statusFailed ? '' : undefined}
            className="text-xs text-muted-foreground data-failed:text-destructive"
          >
            {statusText}
          </span>
        </div>
      </div>
    </>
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
  onNewThread?: () => void
}

function useDirectoryTabState(pulls: boolean, activeFactory?: Bot) {
  const { t } = useTranslation('shell')
  const [tab, setTab] = useState<DirectoryTab>(pulls ? 'pulls' : 'all')
  const [prevPulls, setPrevPulls] = useState(pulls)
  if (pulls !== prevPulls) {
    setPrevPulls(pulls)
    setTab(pulls ? 'pulls' : 'all')
  }
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [pullFilter, setPullFilter] = useState('linked')
  const showingPulls = tab === 'pulls'
  const defaultFilter = showingPulls ? 'linked' : 'all'
  const filter = showingPulls ? pullFilter : statusFilter
  const setFilter = showingPulls ? setPullFilter : setStatusFilter
  const options: Record<string, string> = showingPulls
    ? { linked: t('All pull requests'), ...pullStateLabels() }
    : { all: t('All statuses'), ...workStatusLabels() }
  const filters = {
    search: search.trim(),
    ...(showingPulls
      ? { state: 'all', pullState: filter }
      : { ...(filter === 'archived' ? { workStatus: 'archived' as const } : {}), pullState: 'all' }),
    ...(activeFactory ? { botId: activeFactory.id } : {}),
  }
  const clearFilters = () => {
    setSearch('')
    setFilter(defaultFilter)
  }
  return {
    tab,
    setTab,
    showingPulls,
    search,
    setSearch,
    filter,
    setFilter,
    options,
    filters,
    hasActiveFilter: Boolean(search.trim()) || filter !== defaultFilter,
    clearFilters,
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
  onNewThread,
}: DirectoryProps) {
  const { t } = useTranslation('shell')
  const viewLink = useViewLink()
  const time = useActivityTime()
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const { statusText, state, announce, copy } = useCopyFeedback('link')
  const view = useDirectoryTabState(pulls, activeFactory)

  useEffect(() => {
    if (!focusSearchSeq) return
    searchWrapRef.current?.querySelector('input')?.focus()
    onSearchFocused?.()
  }, [focusSearchSeq, onSearchFocused])

  const organize = useDirectoryMutation(scope, announce)
  const { query: list, rows } = useDirectory(scope, view.filters, ready)
  const visibleRows =
    !view.showingPulls && view.filter !== 'all'
      ? rows.filter((item) => item.workStatus === view.filter)
      : rows
  const botNames = useMemo(() => new Map(bots?.map((b) => [b.id, b.name])), [bots])

  return (
    <div
      data-slot="directory"
      tabIndex={0}
      role="region"
      aria-label={t('Threads')}
      className="capy-scroll h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6">
        <DirectoryToolbar
          tab={view.tab}
          search={view.search}
          filter={view.filter}
          options={view.options}
          activeFactory={activeFactory}
          searchWrapRef={searchWrapRef}
          countText={list.isSuccess ? t('Showing {{count, number}}', { count: visibleRows.length }) : ''}
          statusText={statusText}
          statusFailed={state === 'failed'}
          onTab={view.setTab}
          onSearch={view.setSearch}
          onFilter={view.setFilter}
          onClearFactory={onClearFactory}
          onNewThread={onNewThread ?? (() => void open('new'))}
        />
        <Notice error={organize.error} />
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
        {list.isSuccess && !visibleRows.length && !list.hasNextPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <p className="text-muted-foreground">
              {view.showingPulls ? t('No linked pull requests') : t('No threads found')}
            </p>
            {view.hasActiveFilter && (
              <Button variant="outline" onClick={view.clearFilters}>
                {t('Clear filters')}
              </Button>
            )}
          </div>
        )}
        {visibleRows.length > 0 && (
          <div className="flex flex-col gap-2">
            {visibleRows.map((item) => (
              <DirectoryRow
                key={item.directoryId}
                item={item}
                pulls={view.showingPulls}
                filter={view.filter}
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
          <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
            {t('Load more')}
          </Button>
        )}
      </div>
    </div>
  )
}
