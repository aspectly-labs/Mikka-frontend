import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Bot } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { Bot as BotIcon, ChevronDown, Plus } from 'lucide-react'
import { DirectoryRow } from './DirectoryRow'
import { pullStateLabels, workStatusLabels } from './SidebarHeader'
import { useDirectoryMutation } from './NavigationSidebar'
import { Notice, useDirectory, useViewLink, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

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
  pulls,
  search,
  filter,
  options,
  activeFactory,
  searchWrapRef,
  countText,
  statusText,
  statusFailed,
  onSearch,
  onFilter,
  onClearFactory,
  onNewRun,
}: {
  pulls: boolean
  search: string
  filter: string
  options: Record<string, string>
  activeFactory?: Bot
  searchWrapRef: RefObject<HTMLDivElement | null>
  countText: string
  statusText: string
  statusFailed: boolean
  onSearch: (next: string) => void
  onFilter: (next: string) => void
  onClearFactory?: () => void
  onNewRun: () => void
}) {
  const { t } = useTranslation('shell')
  const searchLabel = pulls ? t('Search pull requests') : t('Search runs')
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{pulls ? t('Pull requests') : t('Runs')}</h1>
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
        <Button variant="outline" onClick={onNewRun}>
          <Plus aria-hidden="true" />
          {t('New run')}
        </Button>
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
  onNewRun?: () => void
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
  onNewRun,
}: DirectoryProps) {
  const { t } = useTranslation('shell')
  const viewLink = useViewLink()
  const time = useActivityTime()
  const searchWrapRef = useRef<HTMLDivElement>(null)
  const { statusText, state, announce, copy } = useCopyFeedback('link')
  const defaultFilter = pulls ? 'linked' : 'all'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(defaultFilter)

  useEffect(() => {
    if (!focusSearchSeq) return
    searchWrapRef.current?.querySelector('input')?.focus()
    onSearchFocused?.()
  }, [focusSearchSeq, onSearchFocused])

  const organize = useDirectoryMutation(scope, announce)
  const options: Record<string, string> = pulls
    ? { linked: t('All pull requests'), ...pullStateLabels() }
    : { all: t('All statuses'), ...workStatusLabels() }
  const filters = {
    search: search.trim(),
    ...(pulls
      ? { state: 'all', pullState: filter }
      : {
          ...(filter === 'archived' ? { workStatus: 'archived' as const } : {}),
          pullState: 'all',
        }),
    ...(activeFactory ? { botId: activeFactory.id } : {}),
  }
  const hasActiveFilter = Boolean(search.trim()) || filter !== defaultFilter
  const { query: list, rows } = useDirectory(scope, filters, ready)
  const visibleRows = !pulls && filter !== 'all' ? rows.filter((item) => item.workStatus === filter) : rows
  const botNames = useMemo(() => new Map(bots?.map((b) => [b.id, b.name])), [bots])

  return (
    <div
      data-slot="directory"
      tabIndex={0}
      role="region"
      aria-label={pulls ? t('Pull requests') : t('Runs')}
      className="capy-scroll h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6">
        <DirectoryToolbar
          pulls={pulls}
          search={search}
          filter={filter}
          options={options}
          activeFactory={activeFactory}
          searchWrapRef={searchWrapRef}
          countText={list.isSuccess ? t('Showing {{count, number}}', { count: visibleRows.length }) : ''}
          statusText={statusText}
          statusFailed={state === 'failed'}
          onSearch={setSearch}
          onFilter={setFilter}
          onClearFactory={onClearFactory}
          onNewRun={onNewRun ?? (() => void open('new'))}
        />
        <Notice error={organize.error} />
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
        {list.isSuccess && !visibleRows.length && !list.hasNextPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <p className="text-muted-foreground">
              {pulls ? t('No linked pull requests') : t('No runs found')}
            </p>
            {hasActiveFilter && (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('')
                  setFilter(defaultFilter)
                }}
              >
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
                pulls={pulls}
                filter={filter}
                botName={!activeFactory && item.botId ? botNames.get(item.botId) : undefined}
                time={time}
                open={open}
                organize={organize}
                onCopyLink={(view) => void copy(viewLink(view))}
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
