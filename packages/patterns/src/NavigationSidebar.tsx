import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, updateDesktopTray, type Account, type Bot, type ThreadRow } from '@mikka/client'
import { useDirectory, useIntentKey, useViewLink, type OpenView } from './controls'
import { pages, renderSidebarFooter, renderSidebarHeader, type StateFilter } from './SidebarHeader'
import { Phase, phases, renderSidebarThreadList } from './SidebarThreadList'

export { pages, Phase, phases }

export function useDirectoryMutation(scope: string, announce?: (message: string) => void) {
  const client = useQueryClient()
  const intents = useIntentKey()
  return useMutation({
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
      announce?.(field === 'archived' ? '已归档' : value ? '已置顶' : '已取消置顶')
      return client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
  })
}

function copyViewLink(url: string, setCopyStatus: (status: string) => void) {
  navigator.clipboard.writeText(url).then(
    () => {
      setCopyStatus('已复制链接')
      setTimeout(() => setCopyStatus(''), 1500)
    },
    () => setCopyStatus('复制链接失败'),
  )
}

export function NavigationSidebar({
  scope,
  account,
  bots,
  active,
  open,
  openInSide,
  create,
  createThread,
  switchTo,
  createWorkspace,
  addAccount,
  signOut,
  busy,
  searchFocusSeq,
}: {
  scope: string
  account: Account
  bots: Bot[]
  active: string
  open: OpenView
  openInSide?: (item: ThreadRow) => void
  create: () => void
  createThread: (environmentId?: string) => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
  busy: boolean
  searchFocusSeq?: number
}) {
  const viewLink = useViewLink()
  const [term, setTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [copyStatus, setCopyStatus] = useState('')
  useEffect(() => {
    if (!searchFocusSeq) return
    setSearching(true)
    const timer = setTimeout(() => {
      document.querySelector<HTMLInputElement>('input[aria-label="搜索线程"]')?.focus()
    }, 0)
    return () => clearTimeout(timer)
  }, [searchFocusSeq])
  const filters =
    term.trim() || stateFilter !== 'all'
      ? { search: term.trim(), state: stateFilter, pullState: 'all' }
      : undefined
  const count = useQuery({
    queryKey: [scope, 'inbox', 'count'],
    queryFn: ({ signal }) => api.inboxCount(account.workspace.id, signal),
  })
  const directory = useDirectory(scope, filters)
  const threads = useMemo(
    () => (directory.error ? [] : (directory.data?.pages.flatMap((page) => page.items) ?? [])),
    [directory.data, directory.error],
  )
  const filtered = !!filters
  const waiting = count.data?.count ?? 0
  const unavailable = busy || count.isError || directory.isError
  const ready = directory.isFetchedAfterMount && count.isFetchedAfterMount
  useEffect(() => {
    if (unavailable) void updateDesktopTray()
    else
      void updateDesktopTray({
        waiting: ready ? waiting : 0,
        rows: !ready ? null : filtered ? [] : threads,
        hasMore: filtered || directory.hasNextPage,
      })
  }, [threads, directory.hasNextPage, filtered, unavailable, waiting, ready])
  const organize = useDirectoryMutation(scope)
  return (
    <nav aria-label="工作区" className="workspace-nav flex flex-col min-h-0 h-full">
      {renderSidebarHeader(
        account,
        active,
        busy,
        searching,
        stateFilter,
        () => {
          setSearching(!searching)
          setTerm('')
        },
        setStateFilter,
        open,
        switchTo,
        createWorkspace,
        addAccount,
        count.isSuccess ? waiting : 0,
      )}
      {renderSidebarThreadList(
        bots,
        threads,
        active,
        searching,
        term,
        stateFilter,
        Boolean(filters),
        copyStatus,
        organize,
        directory,
        setTerm,
        () => setStateFilter('all'),
        open,
        openInSide,
        create,
        createThread,
        (view) => copyViewLink(viewLink(view), setCopyStatus),
      )}
      {renderSidebarFooter(account.accounts[0].email, active, busy, open, signOut)}
    </nav>
  )
}
