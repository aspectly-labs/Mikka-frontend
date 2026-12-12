import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { api, type Cursor, type Environment } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Folder, Plus, GitPullRequest } from 'lucide-react'
import { Notice } from './controls'
import { Phase, phases } from './NavigationSidebar'
import { pullState } from './ContextPanel'

export function Directory({
  scope,
  pulls,
  open,
}: {
  scope: string
  pulls: boolean
  open: (view: string) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(pulls ? 'linked' : 'all')
  const options: Record<string, string> = pulls
    ? { linked: '所有 PR', ...pullState }
    : { all: '所有状态', ...phases }
  const filters = { search: search.trim(), state: pulls ? 'all' : filter, pullState: pulls ? filter : 'all' }
  const list = useInfiniteQuery({
    queryKey: [scope, 'directory', filters],
    initialPageParam: null as Cursor,
    queryFn: ({ signal, pageParam }) => api.directory(pageParam, signal, filters),
    getNextPageParam: (page) => page.cursor ?? undefined,
  })
  const rows = list.error
    ? []
    : (list.data?.pages.flatMap((p) => p.items.filter((t) => t.kind === 'run')) ?? [])
  return (
    <div className="overflow-y-auto h-full">
      <div className="mx-auto max-w-3xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{pulls ? 'PR' : '线程'}</h1>
          <Button variant="outline" onClick={() => open('new')}>
            <Plus />
            新建线程
          </Button>
        </div>
        <div className="flex gap-2">
          <Input
            aria-label="查找线程"
            placeholder="查找线程"
            type="search"
            maxLength={120}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
          />
          <Picker
            label="筛选状态"
            value={filter}
            change={setFilter}
            items={Object.entries(options).map(([id, label]) => ({ id, label }))}
          >
            {options[filter]}
            <ChevronDown />
          </Picker>
        </div>
        <Notice error={list.error} retry={list.refetch} />
        {list.isPending && <p role="status">加载中…</p>}
        {list.isSuccess && !rows.length && (
          <p className="text-muted-foreground">{pulls ? '暂无关联 PR' : '暂无线程'}</p>
        )}
        {rows.map((t) => (
          <div key={t.id} className="border-b pb-2">
            <Button variant="row" onClick={() => open('thread:' + (t.threadId ?? t.id))}>
              <Phase state={t.state} />
              <span className="flex-1 truncate">{t.title}</span>
              <span className="text-xs text-muted-foreground">
                {phases[t.state as keyof typeof phases] ?? t.state}
              </span>
            </Button>
            {t.pulls
              ?.filter((p) => !pulls || filter === 'linked' || p.state === filter)
              .map((p) => (
                <a
                  key={p.url}
                  className="flex gap-2 items-center px-3 py-2 text-muted-foreground hover:text-foreground"
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <GitPullRequest />
                  <span className="truncate">{p.title || p.url}</span>
                  {pullState[p.state]}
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

export function EnvironmentList({
  environments,
  create,
}: {
  environments: Environment[]
  create: () => void
}) {
  return (
    <section className="space-y-4 py-5">
      <div className="flex justify-between items-center">
        <h2 className="font-medium">工作区环境</h2>
        <Button variant="outline" onClick={create}>
          <Plus />
          新建环境
        </Button>
      </div>
      {!environments.length && <p className="text-muted-foreground">暂无环境</p>}
      {environments.map((e) => (
        <div key={e.id} className="flex gap-3 wrap-anywhere">
          <Folder />
          <div>
            {e.name}
            <p className="text-xs text-muted-foreground">{e.repositoryKeys.join(' · ')}</p>
          </div>
        </div>
      ))}
    </section>
  )
}
