import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Plus } from 'lucide-react'
import { pullState } from './ContextPanel'
import { DirectoryRow } from './DirectoryRow'
import { phases } from './SidebarHeader'
import { useDirectoryMutation } from './NavigationSidebar'
import { Notice, useDirectory, useViewLink, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

function DirectoryToolbar({
  pulls,
  search,
  filter,
  options,
  countText,
  statusText,
  statusFailed,
  onSearch,
  onFilter,
  onNewThread,
}: {
  pulls: boolean
  search: string
  filter: string
  options: Record<string, string>
  countText: string
  statusText: string
  statusFailed: boolean
  onSearch: (next: string) => void
  onFilter: (next: string) => void
  onNewThread: () => void
}) {
  const { t } = useTranslation('planning')
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">
          {pulls ? t('Pull requests', { ns: 'shell' }) : t('Threads', { ns: 'shell' })}
        </h1>
        <Button variant="outline" onClick={onNewThread}>
          <Plus aria-hidden="true" />
          {t('New thread', { ns: 'shell' })}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="flex-1 basis-32">
          <Input
            aria-label={t('Find threads')}
            placeholder={t('Find threads')}
            type="search"
            maxLength={120}
            value={search}
            onChange={(e) => onSearch(e.currentTarget.value)}
          />
        </div>
        <Picker
          label={t('Filter status')}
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

export function Directory({ scope, pulls, open }: { scope: string; pulls: boolean; open: OpenView }) {
  const { t } = useTranslation('planning')
  const viewLink = useViewLink()
  const { statusText, state, announce, copy } = useCopyFeedback('link')
  const defaultFilter = pulls ? 'linked' : 'all'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(defaultFilter)

  const organize = useDirectoryMutation(scope, announce)

  const options: Record<string, string> = pulls
    ? { linked: t('All PRs'), ...pullState }
    : { all: t('All statuses', { ns: 'shell' }), ...phases() }
  const filters = {
    search: search.trim(),
    state: pulls ? 'all' : filter,
    pullState: pulls ? filter : 'all',
  }
  const hasActiveFilter = Boolean(search.trim()) || filter !== defaultFilter
  const { query: list, rows } = useDirectory(scope, filters)

  return (
    <div
      data-slot="directory"
      tabIndex={0}
      role="region"
      aria-label={pulls ? t('PR list') : t('Thread list')}
      className="capy-scroll h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6">
        <DirectoryToolbar
          pulls={pulls}
          search={search}
          filter={filter}
          options={options}
          countText={list.isSuccess ? t('Showing {{count, number}}', { count: rows.length }) : ''}
          statusText={statusText}
          statusFailed={state === 'failed'}
          onSearch={setSearch}
          onFilter={setFilter}
          onNewThread={() => open('new')}
        />
        <Notice error={organize.error} />
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">{t('Loading…')}</p>}
        {list.isSuccess && !rows.length && !list.hasNextPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <p className="text-muted-foreground">{pulls ? t('No linked PRs') : t('No threads')}</p>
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
        {rows.length > 0 && (
          <div className="flex flex-col gap-2">
            {rows.map((item) => (
              <DirectoryRow
                key={item.directoryId}
                item={item}
                pulls={pulls}
                filter={filter}
                open={open}
                organize={organize}
                onCopyLink={(view) => void copy(viewLink(view))}
              />
            ))}
          </div>
        )}
        {list.hasNextPage && (
          <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
            {t('Load more', { ns: 'shell' })}
          </Button>
        )}
      </div>
    </div>
  )
}
