import { useState } from 'react'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, GitPullRequest, Plus } from 'lucide-react'
import { pullState } from './ContextPanel'
import { Phase, phases } from './NavigationSidebar'
import { Notice, ThreadLink, useDirectory, type OpenView } from './controls'

export function Directory({ scope, pulls, open }: { scope: string; pulls: boolean; open: OpenView }) {
  const defaultFilter = pulls ? 'linked' : 'all'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(defaultFilter)
  const options: Record<string, string> = pulls
    ? { linked: '全部 PR', ...pullState }
    : { all: '全部状态', ...phases }
  const filters = {
    search: search.trim(),
    state: pulls ? 'all' : filter,
    pullState: pulls ? filter : 'all',
  }
  const hasActiveFilter = Boolean(search.trim()) || filter !== defaultFilter
  const list = useDirectory(scope, filters)
  const rows = list.error ? [] : (list.data?.pages.flatMap((p) => p.items) ?? [])
  return (
    <div data-slot="directory" className="overflow-y-auto h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{pulls ? 'PR' : '线程'}</h1>
          <Button variant="outline" onClick={() => open('new')}>
            <Plus aria-hidden="true" />
            新建线程
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex-1 basis-32">
            <Input
              aria-label="查找线程"
              placeholder="查找线程"
              type="search"
              maxLength={120}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
            />
          </div>
          <Picker
            label="筛选状态"
            value={filter}
            change={setFilter}
            items={Object.entries(options).map(([id, label]) => ({ id, label }))}
          >
            <span className="truncate">{options[filter]}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">加载中…</p>}
        {list.isSuccess && !rows.length && !list.hasNextPage && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3">
            <p className="text-muted-foreground">{pulls ? '暂无关联 PR' : '暂无线程'}</p>
            {hasActiveFilter && (
              <Button
                variant="outline"
                onClick={() => {
                  setSearch('')
                  setFilter(defaultFilter)
                }}
              >
                清除筛选
              </Button>
            )}
          </div>
        )}
        {rows.map((t) => (
          <div key={t.directoryId} className="flex flex-col gap-1 border-b pb-2">
            <ThreadLink item={t} open={open}>
              <Phase state={t.state} />
              <span className="min-w-0 flex-1 truncate">{t.title || '工作线程'}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {phases[t.state as keyof typeof phases] ?? t.state}
              </span>
            </ThreadLink>
            {t.pulls
              ?.filter(
                (p) =>
                  p.url.startsWith('https://github.com/') &&
                  (!pulls || filter === 'linked' || p.state === filter),
              )
              .map((p) => (
                <a
                  key={p.url}
                  className="flex items-center gap-2 px-3 py-2 text-muted-foreground hover:text-foreground"
                  href={p.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <GitPullRequest aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{p.title || p.url}</span>
                  <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                    {pullState[p.state]}
                  </span>
                </a>
              ))}
          </div>
        ))}
        {list.hasNextPage && (
          <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
            加载更多
          </Button>
        )}
      </div>
    </div>
  )
}
