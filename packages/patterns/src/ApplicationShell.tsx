import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import {
  api,
  isUpgradeRequired,
  watchWorkspace,
  type Account,
  type Connection,
  type Detail,
  type ThreadRow,
} from '@mikka/client'
import { Modal, Button, Input, SplitView } from '@mikka/ui'
import { PanelLeft, RefreshCw, Search } from 'lucide-react'
import {
  Auth,
  CreateResource,
  Icon,
  matchesShortcut,
  Notice,
  SHORTCUT_ACTIONS,
  useIntentKey,
  useMedia,
  usePersonalPreferences,
  useReportZone,
  openView,
  type PersonalPreferencesController,
} from './controls'
import { NavigationSidebar, pages } from './NavigationSidebar'
import { EnvironmentList } from './EnvironmentList'
import { NewThread } from './NewThread'
import { useScheduleActions } from './schedule'
import { WorkspaceTabBar } from './WorkspaceTabBar'
import { ThreadScreen } from './ThreadScreen'
import { ConversationPanes } from './ConversationPanes'
import { CommandPalette } from './CommandPalette'
import type { CommandSettingsSectionId } from './commandRegistry'
import type { Draft } from './Composer'

const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })))
const Suggestions = lazy(() => import('./Settings').then((m) => ({ default: m.Suggestions })))
const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))
const Planning = lazy(() => import('./Planning').then((m) => ({ default: m.Planning })))

const valid = (view: unknown): view is string =>
  typeof view === 'string' &&
  (pages.some(([key]) => key === view) ||
    /^(home|settings|(thread|bot|new):[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(view))
function restore(scope: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(scope) ?? 'null')
    if (Array.isArray(saved?.tabs) && saved.tabs.every(valid) && valid(saved.active))
      return { active: saved.active, tabs: [...new Set<string>(saved.tabs)] }
  } catch {
    /* Storage can be disabled by the browser. */
  }
  return { active: 'home', tabs: ['home'] }
}

export function ApplicationShell() {
  const expectedUser = useRef<string | null>(null)
  const [upgradeError, setUpgradeError] = useState<unknown>(null)
  const session = useQuery({
    queryKey: ['account'],
    queryFn: async ({ signal }) => {
      const current = await api.account(signal)
      signal.throwIfAborted()
      if (expectedUser.current && current && current.currentAccountId !== expectedUser.current)
        throw new Error('The active account did not match the login response')
      expectedUser.current = null
      return current
    },
  })
  const account = session.data
  const scope = account ? 'mikka:' + account.currentAccountId + ':' + account.workspace.id : undefined
  const preferences = usePersonalPreferences(scope, account?.workspace.id)
  const client = useQueryClient()
  const navigate = useNavigate()

  useEffect(() => {
    const check = (error: unknown) => {
      if (!isUpgradeRequired(error)) return
      void client.cancelQueries()
      setUpgradeError(error)
    }
    const unsubQuery = client.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') check(event.action.error)
    })
    const unsubMutation = client.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'error') check(event.action.error)
    })
    return () => {
      unsubQuery()
      unsubMutation()
    }
  }, [client])

  if (upgradeError || isUpgradeRequired(session.error)) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="flex max-w-84 flex-col gap-4 rounded-xl border bg-card p-6">
          <h1 className="text-lg font-semibold">需要更新客户端</h1>
          <Notice error={upgradeError ?? session.error} />
        </div>
      </main>
    )
  }

  const failure = session.error && (
    <main className="p-6">
      <Notice error={session.error} retry={session.refetch} />
    </main>
  )
  if (session.isPending)
    return (
      <main className="p-6" role="status">
        正在打开 Mikka…
      </main>
    )
  async function signedIn(user: string) {
    await client.cancelQueries()
    expectedUser.current = user
    if (account && account.currentAccountId !== user) {
      await navigate({ to: '/', search: { view: undefined }, replace: true })
    }
    // Authentication may already have changed the browser's identity. Drop the
    // previous scope before reading it back, including when the read fails.
    client.setQueryData(['account'], null)
    await client.resetQueries({ queryKey: ['account'] })
  }
  if (!account || !scope) return failure ?? <Auth done={signedIn} />
  return (
    <WorkspaceState key={scope} scope={scope} workspace={account.workspace.id}>
      {(drafts, setDrafts, scheduleActions, tabState) =>
        failure ?? (
          <Workspace
            scope={scope}
            account={account}
            preferences={preferences}
            signedIn={signedIn}
            drafts={drafts}
            setDrafts={setDrafts}
            scheduleActions={scheduleActions}
            tabState={tabState}
          />
        )
      }
    </WorkspaceState>
  )
}

type Drafts = Record<string, Draft>
type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>

type ScheduleActions = ReturnType<typeof useScheduleActions>
function useWorkspaceTabs(scope: string) {
  const [initial] = useState(() => restore(scope))
  const pathname = useLocation({ select: (l) => l.pathname })
  const search = useSearch({ strict: false }) as { view?: string; section?: string }
  const navigate = useNavigate()
  const active = pathname.endsWith('/settings')
    ? 'settings'
    : valid(search.view)
      ? search.view
      : initial.active
  const [order, setOrder] = useState(initial.tabs)
  const [closed, setClosed] = useState<string[]>([])
  const tabs = order.includes(active) ? order : [...order, active]
  const recent = closed.find((id) => !tabs.includes(id))
  useEffect(() => {
    if (!order.includes(active)) {
      setOrder([...order, active])
      return
    }
    try {
      localStorage.setItem(scope, JSON.stringify({ active, tabs: order }))
    } catch {
      /* Keep tabs in memory. */
    }
  }, [active, order, scope])
  async function replace(remaining: string[], next: string) {
    if (active !== next) await navigate({ to: '/', search: { view: next }, replace: true })
    const removed = tabs.filter((id) => !remaining.includes(id))
    if (removed.length) {
      setClosed((previous) => [...new Set([...removed, ...previous])])
    }
    setOrder(remaining)
  }
  return { tabs, active, recent, replace, settingsSection: search.section }
}
type TabState = ReturnType<typeof useWorkspaceTabs>
// Retain drafts and pending actions through a failed refetch while unmounting workspace content.
function WorkspaceState({
  scope,
  workspace,
  children,
}: {
  scope: string
  workspace: string
  children: (
    drafts: Drafts,
    setDrafts: SetDrafts,
    scheduleActions: ScheduleActions,
    tabState: TabState,
  ) => React.ReactNode
}) {
  const [drafts, setDrafts] = useState<Drafts>({})
  const scheduleActions = useScheduleActions(scope, workspace)
  const tabState = useWorkspaceTabs(scope)
  return children(drafts, setDrafts, scheduleActions, tabState)
}
function Workspace({
  scope,
  account,
  preferences,
  signedIn,
  drafts,
  setDrafts,
  scheduleActions,
  tabState,
}: {
  drafts: Drafts
  setDrafts: SetDrafts
  scheduleActions: ScheduleActions
  tabState: TabState
  scope: string
  account: Account
  preferences: PersonalPreferencesController
  signedIn: (user: string) => Promise<void>
}) {
  const client = useQueryClient()
  const workspace = account.workspace.id
  const bots = useQuery({
    queryKey: [scope, 'bots'],
    queryFn: ({ signal }) => api.bots(workspace, signal),
  })
  const environments = useQuery({
    queryKey: [scope, 'environments'],
    queryFn: ({ signal }) => api.environments(workspace, signal),
  })
  const { active } = tabState
  const navigate = useNavigate()
  const [modal, setModal] = useState<'account' | 'workspace' | 'bot' | 'environment' | 'nav' | 'palette'>()
  const [settingsNavSeq, setSettingsNavSeq] = useState(0)
  const [workspaceIntentKey, setWorkspaceIntentKey] = useState(() => crypto.randomUUID())
  const [sideRequest, setSideRequest] = useState<{ seq: number; target: string }>()
  const [sidebar, setSidebar] = useState(() => {
    try {
      return localStorage.getItem(scope + ':sidebar') !== 'closed'
    } catch {
      return true
    }
  })
  function toggleSidebar() {
    if (narrow) return setModal('nav')
    setSidebar(!sidebar)
    try {
      localStorage.setItem(scope + ':sidebar', sidebar ? 'closed' : 'open')
    } catch {
      /* The current window still works without storage. */
    }
  }
  const [connection, connect] = useState<Connection>('connecting')
  const narrow = useMedia('(max-width: 767px)')
  useReportZone(scope)
  useEffect(() => {
    return watchWorkspace(
      workspace,
      (events) => {
        void client.invalidateQueries({
          predicate: (query) => {
            const [owner, key, id] = query.queryKey
            if (owner !== scope) return false
            if (!events.length) return true
            if (key === 'devices') return events.some((e) => e.kind === 'device_list')
            if (key === 'tasks' && id && events.some((e) => e.id === id && e.kind.startsWith('issue')))
              return true
            if (key === 'tasks' || key === 'states')
              return events.some((e) => e.kind === 'issue_list' || e.kind === 'workspace_settings')
            if (key === 'schedules') return events.some((e) => e.kind === 'schedule_list')
            if (
              key === 'modelOrder' ||
              key === 'personalSettings' ||
              key === 'subscriptions' ||
              key === 'workspaceDetail' ||
              key === 'skills' ||
              key === 'mcp' ||
              key === 'billing'
            )
              return events.some((e) =>
                ['device_list', 'workspace_settings', 'owner_settings'].includes(e.kind),
              )
            if (key === 'directory')
              return events.some((e) => ['thread', 'thread_list', 'run', 'task_run_list'].includes(e.kind))
            if (key === 'bots' || key === 'environments' || key === 'archivedBots' || key === 'botDetail')
              return events.some((e) => e.kind === 'bot_list' || e.kind === 'workspace_settings')
            if (key === 'chat')
              return events.some((e) => e.kind === 'bot_chat' || e.kind === 'coordinator_session')
            if (
              key === 'factoryFlow' ||
              key === 'factoryActivity' ||
              key === 'factoryApproval' ||
              key === 'factoryQuestions'
            )
              return events.some(
                (e) =>
                  (e.kind === 'factory_task' && (!id || !e.id || e.id === id)) ||
                  ['factory_issue', 'thread', 'run', 'issue', 'issue_list'].includes(e.kind),
              )
            if (key === 'factoryQuestion')
              return events.some((e) =>
                ['factory_task', 'factory_issue', 'thread', 'run', 'issue', 'issue_list'].includes(e.kind),
              )
            if (key === 'taskPresentation')
              return events.some(
                (e) =>
                  ((e.kind === 'factory_issue' || e.kind === 'issue') && (!id || !e.id || e.id === id)) ||
                  ['factory_task', 'thread', 'run', 'issue_list'].includes(e.kind),
              )
            if (key === 'threadIssue')
              return events.some(
                (e) =>
                  (e.kind === 'thread' && (!id || !e.id || e.id === id)) ||
                  ['issue', 'issue_list', 'factory_issue'].includes(e.kind),
              )
            if (key === 'threadFiles' || key === 'threadMachine') {
              const matchingDetail =
                client.getQueryData<Detail>([scope, 'thread', id]) ??
                client
                  .getQueriesData<Detail>({ queryKey: [scope, 'thread'] })
                  .map(([, data]) => data)
                  .find(
                    (data) =>
                      data?.thread.latestRunId === id ||
                      data?.live?.runs.some((r) => r.workspaceId === workspace && r.id === id),
                  )
              return events.some(
                (e) =>
                  ['thread', 'run'].includes(e.kind) &&
                  (e.id === id ||
                    matchingDetail?.thread.id === e.id ||
                    matchingDetail?.thread.threadId === e.id ||
                    matchingDetail?.thread.latestRunId === e.id ||
                    matchingDetail?.live?.runs.some((r) => r.workspaceId === workspace && r.id === e.id)),
              )
            }
            if (key !== 'thread' && key !== 'pulls') return false
            const detail = client.getQueryData<Detail>([scope, 'thread', id])
            return events.some(
              (e) =>
                ['thread', 'run'].includes(e.kind) &&
                (e.id === id ||
                  detail?.thread.threadId === e.id ||
                  detail?.thread.latestRunId === e.id ||
                  detail?.live?.runs.some((r) => r.workspaceId === workspace && r.id === e.id)) &&
                (key !== 'thread' || !e.rev || (detail?.live?.revisions?.[e.kind + ':' + e.id] ?? 0) < e.rev),
            )
          },
        })
      },
      connect,
    )
  }, [workspace, scope, client])
  const close = () => setModal(undefined)
  const selection = useRef(0)
  useLayoutEffect(
    () => () => {
      // Back/forward navigation and workspace switches also supersede a pending lookup.
      selection.current++
    },
    [active],
  )
  const select = openView(selection, (view) => {
    close()
    void navigate({ to: '/', search: { view } })
  })
  const refresh = async () => {
    close()
    await client.cancelQueries()
    await navigate({ to: '/', search: { view: undefined }, replace: true })
    await client.resetQueries({ queryKey: ['account'] })
  }
  const intents = useIntentKey()
  const session = useMutation({
    mutationFn: async (target?: { id: string; accountId: string } | { name: string; key: string }) => {
      if (target && 'name' in target) await api.createWorkspace(target.name, target.key)
      else if (target)
        await api.switchWorkspace(
          target.id,
          target.accountId,
          intents.keyFor('switch:' + target.accountId + ':' + target.id),
        )
      else await api.signOut(intents.keyFor('signOut'))
    },
    onSuccess: (_, target) => {
      if (target && 'id' in target) intents.clear('switch:' + target.accountId + ':' + target.id)
      else if (!target) intents.clear('signOut')
      return refresh()
    },
  })
  const list = bots.error ? [] : (bots.data ?? [])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const threadId = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  const seed = { text: '' }
  const draft = drafts[chatKey] ?? seed
  function edit(key: string) {
    return (patch: Partial<Draft>, completedId?: string) => {
      setDrafts((prev) => {
        const current = prev[key] ?? seed
        if (completedId && current.submissionId !== completedId) return prev
        return { ...prev, [key]: { ...current, ...patch } }
      })
    }
  }
  const openSide = openView(selection, (view) => {
    close()
    setSideRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, target: view }))
  })
  function createThread(environmentId?: string) {
    const view = 'new:' + crypto.randomUUID()
    if (environmentId) {
      edit(view)({ dispatch: { agent: 'codex', cloud: false, environmentId } })
    }
    void select(view)
  }
  function toggleTheme() {
    const next =
      preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark) ? 'light' : 'dark'
    preferences.setTheme(next)
  }
  function openSettingsSection(section: CommandSettingsSectionId) {
    close()
    setSettingsNavSeq((n) => n + 1)
    void navigate({ to: '/', search: { view: 'settings', section } })
  }
  const shortcutHandlers = useRef({
    toggleSidebar,
    openSettings: () => void select('settings'),
    createThread: () => createThread(),
    toggleTheme,
    openPalette: () => setModal((prev) => (prev === 'palette' ? undefined : 'palette')),
    modalOpen: Boolean(modal),
    paletteOpen: modal === 'palette',
    shortcuts: preferences.shortcuts,
  })
  shortcutHandlers.current = {
    toggleSidebar,
    openSettings: () => void select('settings'),
    createThread: () => createThread(),
    toggleTheme,
    openPalette: () => setModal((prev) => (prev === 'palette' ? undefined : 'palette')),
    modalOpen: Boolean(modal),
    paletteOpen: modal === 'palette',
    shortcuts: preferences.shortcuts,
  }
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (document.documentElement.dataset.recordingShortcut === 'true') return
      const target = event.target as HTMLElement | null
      const inEditable = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
      )
      const current = shortcutHandlers.current
      for (const item of SHORTCUT_ACTIONS) {
        if (inEditable && !item.editable) continue
        if (
          current.modalOpen &&
          item.action !== 'sidebar.toggle' &&
          !(current.paletteOpen && item.action === 'search.open')
        )
          continue
        const binding = current.shortcuts[item.action]
        if (!matchesShortcut(event, binding)) continue
        event.preventDefault()
        if (item.action === 'sidebar.toggle') current.toggleSidebar()
        else if (item.action === 'settings.open') current.openSettings()
        else if (item.action === 'task.create') current.createThread()
        else if (item.action === 'theme.toggle') current.toggleTheme()
        else if (item.action === 'search.open') current.openPalette()
        return
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  function conversation(key: string) {
    return (
      <ThreadScreen
        key={key}
        scope={scope}
        account={account}
        bot={key === chatKey ? bot : undefined}
        bots={list}
        threadId={key.startsWith('thread:') ? key.slice(7) : undefined}
        draft={drafts[key] ?? seed}
        update={edit(key)}
      />
    )
  }
  useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  if (modal === 'account')
    return (
      <Auth
        back={close}
        done={async (user) => {
          await signedIn(user)
          close()
        }}
      />
    )
  function title(view: string) {
    if (view.startsWith('new:')) return drafts[view]?.text.trim().slice(0, 60) || '新建线程'
    if (view === 'settings') return '设置'
    const page = pages.find(([key]) => key === view)
    if (page) return page[1]
    if (view === 'home') return homeBot?.name ?? 'Bot 聊天'
    if (view.startsWith('bot:')) return list.find((b) => 'bot:' + b.id === view)?.name ?? 'Bot 聊天'
    const data = client.getQueryData<Detail>([scope, 'thread', view.slice(7)])
    return data?.thread.detail.name || '工作线程'
  }
  const inConversation = !!(bot || threadId)
  const nav = (
    <NavigationSidebar
      account={account}
      scope={scope}
      bots={list}
      active={active.startsWith('new:') ? 'new' : active}
      open={select}
      openInSide={inConversation ? (item: ThreadRow) => void openSide(item) : undefined}
      create={() => setModal('bot')}
      createThread={createThread}
      switchTo={(id, accountId) => session.mutate({ id, accountId })}
      createWorkspace={() => {
        session.reset()
        setWorkspaceIntentKey(crypto.randomUUID())
        setModal('workspace')
      }}
      addAccount={() => setModal('account')}
      signOut={() => session.mutate(undefined)}
      busy={session.isPending}
    />
  )
  const fallback = (
    <p role="status" className="p-6 text-muted-foreground">
      正在加载…
    </p>
  )
  const screen =
    active === 'settings' ? (
      <Suspense fallback={fallback}>
        <Settings
          key={(tabState.settingsSection ?? 'default') + ':' + settingsNavSeq}
          account={account}
          scope={scope}
          preferences={preferences}
          initialSection={tabState.settingsSection}
          bots={list}
          environments={envs}
          create={() => setModal('environment')}
          createBot={() => setModal('bot')}
          switchTo={(id, accountId) => session.mutate({ id, accountId })}
          createWorkspace={() => {
            session.reset()
            setWorkspaceIntentKey(crypto.randomUUID())
            setModal('workspace')
          }}
          addAccount={() => setModal('account')}
          signOut={() => session.mutate(undefined)}
        />
      </Suspense>
    ) : active === 'new' || active.startsWith('new:') ? (
      <NewThread
        key={active}
        account={account}
        scope={scope}
        bot={homeBot}
        environments={envs}
        draft={draft}
        update={edit(chatKey)}
        create={() => setModal('environment')}
        open={select}
      />
    ) : active === 'tasks' || active === 'automations' ? (
      <Suspense fallback={fallback}>
        <Planning
          key={active}
          account={account}
          bots={list}
          environments={envs}
          scope={scope}
          automation={active === 'automations' ? scheduleActions : undefined}
        />
      </Suspense>
    ) : active === 'threads' || active === 'pulls' ? (
      <Suspense fallback={fallback}>
        <Directory key={active} scope={scope} pulls={active === 'pulls'} open={select} />
      </Suspense>
    ) : active === 'environments' ? (
      <div className="overflow-y-auto h-full">
        <div className="mx-auto max-w-3xl px-6">
          <EnvironmentList environments={envs} create={() => setModal('environment')} />
        </div>
      </div>
    ) : active === 'suggestions' ? (
      <Suspense fallback={fallback}>
        <Suggestions scope={scope} />
      </Suspense>
    ) : bots.isPending && !threadId ? (
      <p role="status" className="m-auto">
        正在加载 Bot…
      </p>
    ) : bot || threadId ? (
      <ConversationPanes
        key={chatKey}
        owner={chatKey}
        scope={scope}
        bot={bot}
        threadId={threadId}
        environments={envs}
        narrow={narrow}
        selection={selection}
        sideRequest={sideRequest}
        open={select}
        conversation={conversation}
        title={title}
        create={() => setModal('environment')}
      />
    ) : (
      conversation(chatKey)
    )
  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar text-sidebar-foreground">
      <SplitView
        primary="workspace"
        storageKey={scope + ':navigation'}
        navigation={!narrow && sidebar ? <aside className="h-full p-2">{nav}</aside> : undefined}
      >
        <main className="min-w-0 flex flex-col h-full bg-background text-foreground">
          <header className="flex h-10 pointer-coarse:h-11 shrink-0 items-center bg-sidebar sm:px-2 sm:gap-1 border-b">
            <Icon label="工作区导航" action={toggleSidebar}>
              <PanelLeft />
            </Icon>
            <WorkspaceTabBar
              active={active}
              tabs={tabState.tabs}
              replace={tabState.replace}
              recent={tabState.recent}
              select={select}
              title={title}
              add={() => select('new:' + crypto.randomUUID())}
            />
            <div className="hidden shrink-0 pointer-coarse:hidden md:flex">
              <Button
                variant="ghost"
                aria-label="命令面板"
                title="命令面板 (⌘K)"
                onClick={() => setModal('palette')}
              >
                <Search aria-hidden="true" />
                <kbd className="rounded border bg-background px-1.5 py-0.5 text-xs font-sans text-foreground">
                  ⌘K
                </kbd>
              </Button>
            </div>
          </header>
          {connection !== 'connected' && connection !== 'connecting' && (
            <div
              role="status"
              className="flex justify-center items-center gap-2 text-xs text-muted-foreground"
            >
              {connection === 'offline' ? '连接中断，正在重连' : '实时更新暂不可用'}
              <Button onClick={() => void client.invalidateQueries({ queryKey: [scope] })}>
                <RefreshCw />
                刷新
              </Button>
            </div>
          )}
          {modal !== 'workspace' && <Notice error={session.error} />}
          <Notice error={bots.error} retry={bots.refetch} />
          <Notice error={environments.error} retry={environments.refetch} />
          <div className="flex-1 min-h-0">{screen}</div>
        </main>
      </SplitView>
      {modal === 'palette' && (
        <CommandPalette
          scope={scope}
          bots={list}
          tabs={tabState.tabs.map((id) => ({ id, label: title(id) }))}
          shortcuts={preferences.shortcuts}
          dark={preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark)}
          close={close}
          createThread={() => createThread()}
          toggleSidebar={toggleSidebar}
          toggleTheme={toggleTheme}
          openSettings={() => void select('settings')}
          openView={(view) => void select(view)}
          openSettingsSection={openSettingsSection}
          openThread={(row) => void select(row)}
        />
      )}
      {modal === 'nav' && (
        <Modal title="工作区导航" side="left" close={close}>
          {nav}
        </Modal>
      )}
      {modal === 'workspace' && (
        <Modal title="创建工作区" close={close}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name')).trim()
              if (name && !session.isPending) session.mutate({ name, key: workspaceIntentKey })
            }}
          >
            <label className="grid gap-2">
              工作区名称
              <Input
                name="name"
                required
                maxLength={120}
                disabled={session.isPending}
                onChange={() => {
                  setWorkspaceIntentKey(crypto.randomUUID())
                  session.reset()
                }}
              />
            </label>
            <Notice error={session.error} />
            <Button variant="primary" type="submit" disabled={session.isPending}>
              创建
            </Button>
          </form>
        </Modal>
      )}
      {(modal === 'environment' || modal === 'bot') && (
        <CreateResource
          kind={modal}
          workspace={workspace}
          environments={envs}
          close={close}
          done={(botId) => {
            void client.invalidateQueries({ queryKey: [scope, 'bots'] })
            void client.invalidateQueries({ queryKey: [scope, 'environments'] })
            close()
            if (botId) select('bot:' + botId)
          }}
        />
      )}
    </div>
  )
}
