import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Plus } from 'lucide-react'
import { pullState } from './ContextPanel'
import { DirectoryRow } from './DirectoryRow'
import { phases } from './NavigationSidebar'
import { Notice, useDirectory, useIntentKey, type OpenView } from './controls'

const STATUS_FEEDBACK_DURATION_MS = 2000

function useDirectoryStatus() {
  const [statusText, setStatusText] = useState('')
  const [statusFailed, setStatusFailed] = useState(false)
  const mountedRef = useRef(true)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastAnnouncedRef = useRef('')

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current)
      }
    }
  }, [])

  function announce(message: string, failed = false) {
    if (!mountedRef.current) return
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    const nextMessage = message === lastAnnouncedRef.current ? message + '\u00A0' : message
    lastAnnouncedRef.current = nextMessage
    setStatusFailed(failed)
    setStatusText('')
    if (typeof requestAnimationFrame === 'function') {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        if (mountedRef.current) setStatusText(nextMessage)
      })
    } else {
      setStatusText(nextMessage)
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      if (!mountedRef.current) return
      setStatusFailed(false)
      setStatusText('')
    }, STATUS_FEEDBACK_DURATION_MS)
  }

  async function copyLink(threadId: string) {
    const url = new URL('/?view=' + encodeURIComponent('thread:' + threadId), location.origin).href
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(url)
      announce('已复制链接', false)
    } catch {
      announce('复制链接失败', true)
    }
  }

  return { statusText, statusFailed, announce, copyLink }
}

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
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{pulls ? 'PR' : '线程'}</h1>
        <Button variant="outline" onClick={onNewThread}>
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
            onChange={(e) => onSearch(e.currentTarget.value)}
          />
        </div>
        <Picker
          label="筛选状态"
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
  const client = useQueryClient()
  const intents = useIntentKey()
  const { statusText, statusFailed, announce, copyLink } = useDirectoryStatus()
  const defaultFilter = pulls ? 'linked' : 'all'
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState(defaultFilter)

  const organize = useMutation({
    mutationFn: ({
      directoryId,
      field,
      value,
    }: {
      directoryId: string
      field: 'pinned' | 'archived'
      value: boolean
    }) =>
      api.setConversationOrganization(
        directoryId,
        field,
        value,
        intents.keyFor(field + ':' + directoryId + ':' + String(value)),
      ),
    onSuccess: (_, { directoryId, field, value }) => {
      intents.clear(field + ':' + directoryId + ':' + String(value))
      announce(field === 'archived' ? '已归档' : value ? '已置顶' : '已取消置顶', false)
      return client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
  })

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
    <div
      data-slot="directory"
      tabIndex={0}
      role="region"
      aria-label={pulls ? 'PR 列表' : '线程列表'}
      className="capy-scroll h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-4 sm:p-6">
        <DirectoryToolbar
          pulls={pulls}
          search={search}
          filter={filter}
          options={options}
          countText={list.isSuccess ? `显示 ${rows.length} 条` : ''}
          statusText={statusText}
          statusFailed={statusFailed}
          onSearch={setSearch}
          onFilter={setFilter}
          onNewThread={() => open('new')}
        />
        <Notice error={organize.error} />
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
        {rows.length > 0 && (
          <div className="flex flex-col gap-2">
            {rows.map((item) => (
              <DirectoryRow
                key={item.directoryId}
                item={item}
                pulls={pulls}
                filter={filter}
                open={open}
                pending={organize.isPending}
                onPin={(row) =>
                  organize.mutate({ directoryId: row.directoryId, field: 'pinned', value: !row.pinned })
                }
                onArchive={(row) =>
                  organize.mutate({ directoryId: row.directoryId, field: 'archived', value: true })
                }
                onCopyLink={(threadId) => void copyLink(threadId)}
              />
            ))}
          </div>
        )}
        {list.hasNextPage && (
          <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
            加载更多
          </Button>
        )}
      </div>
    </div>
  )
}
