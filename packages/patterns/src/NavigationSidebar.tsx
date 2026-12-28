import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, updateDesktopTray, type Account } from '@mikka/client'
import { Notice, useDirectory, useIntentKey, useViewLink } from './controls'
import { SidebarFooter, SidebarHeader, type StateFilter } from './SidebarHeader'
import { SidebarThreadList, type OrganizeInput } from './SidebarThreadList'
import { useCopyFeedback } from './useCopyFeedback'
import type { WorkspaceController } from './useWorkspaceController'

export function useDirectoryMutation(scope: string, announce?: (message: string) => void) {
  const client = useQueryClient()
  const { t } = useTranslation('shell')
  const intents = useIntentKey()
  return useMutation({
    mutationFn: ({ directoryId, field, value }: OrganizeInput) =>
      api.setConversationOrganization(
        directoryId,
        field,
        value,
        intents.keyFor(field + ':' + directoryId + ':' + String(value)),
      ),
    onSuccess: (_, { directoryId, field, value }) => {
      intents.clear(field + ':' + directoryId + ':' + String(value))
      announce?.(t(field === 'archived' ? 'Archived' : value ? 'Pinned' : 'Unpinned'))
      return client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
  })
}

export function NavigationSidebar({
  scope,
  account,
  ctrl,
}: {
  scope: string
  account: Account
  ctrl: WorkspaceController
}) {
  const { t } = useTranslation('shell')
  const { active, select: open, session, createThread } = ctrl
  const busy = session.isPending
  const viewLink = useViewLink()
  const [term, setTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const { statusText: copyStatus, copy } = useCopyFeedback('link', { duration: 1500, keepFailure: true })
  const filters =
    term.trim() || stateFilter !== 'all'
      ? { search: term.trim(), state: stateFilter, pullState: 'all' }
      : undefined
  const count = useQuery({
    queryKey: [scope, 'inbox', 'count'],
    queryFn: ({ signal }) => api.inboxCount(account.workspace.id, signal),
  })
  const { query: directory, rows: threads } = useDirectory(scope, filters)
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
    <nav
      aria-label={t('Workspace', { ns: 'personal' })}
      className="workspace-nav flex flex-col min-h-0 h-full"
    >
      <SidebarHeader account={account} ctrl={ctrl} />
      <SidebarThreadList
        bots={ctrl.list}
        environments={ctrl.envs}
        threads={threads}
        active={active}
        searching={searching}
        term={term}
        stateFilter={stateFilter}
        hasFilters={filtered}
        copyStatus={copyStatus}
        organize={organize}
        directory={directory}
        onTermChange={setTerm}
        setStateFilter={setStateFilter}
        toggleSearch={() => {
          setSearching(!searching)
          setTerm('')
        }}
        open={open}
        openInSide={ctrl.bot || ctrl.threadId ? (item) => void ctrl.openSide(item) : undefined}
        create={() => ctrl.setModal('bot')}
        startThread={ctrl.startThread}
        createThread={createThread}
        copyLink={(view) => copy(viewLink(view))}
      />
      <Notice error={count.error} retry={count.refetch} />
      <SidebarFooter
        email={account.accounts[0].email}
        active={active}
        busy={busy}
        open={open}
        signOut={() => session.mutate(undefined)}
        pending={count.isSuccess ? waiting : 0}
      />
    </nav>
  )
}
