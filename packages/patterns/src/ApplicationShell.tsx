import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { api, watchWorkspace, type Account, type Connection, type Detail } from '@mikka/client'
import { Modal, Button, Input, SplitView } from '@mikka/ui'
import { PanelLeft, PanelRight, RefreshCw } from 'lucide-react'
import { Auth, CreateResource, Icon, Notice, useAppearance, useMedia, type OpenView } from './controls'
import { Settings, Suggestions, useReportZone } from './Settings'
import { NavigationSidebar, pages } from './NavigationSidebar'
import { Directory, EnvironmentList } from './Directory'
import { NewThread } from './NewThread'
import { Planning, useScheduleActions } from './Planning'
import { WorkspaceTabBar } from './WorkspaceTabBar'
import { ThreadScreen } from './ThreadScreen'
import { ContextPanel } from './ContextPanel'
import type { Draft } from './Composer'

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
  const appearance = useAppearance()
  const client = useQueryClient()
  const navigate = useNavigate()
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
  const account = session.data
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
  if (!account) return failure ?? <Auth done={signedIn} />
  const scope = 'mikka:' + account.currentAccountId + ':' + account.workspace.id
  return (
    <WorkspaceState key={scope} scope={scope} workspace={account.workspace.id}>
      {(drafts, setDrafts, scheduleActions, tabState) =>
        failure ?? (
          <Workspace
            scope={scope}
            account={account}
            appearance={appearance}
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
  const search = useSearch({ strict: false }) as { view?: string }
  const navigate = useNavigate()
  const active = valid(search.view) ? search.view : initial.active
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
  return { tabs, active, recent, replace }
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
  appearance,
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
  appearance: React.ReactNode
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
  const [modal, setModal] = useState<'account' | 'workspace' | 'bot' | 'environment' | 'nav' | 'panel'>()
  const [sidebar, setSidebar] = useState(true)
  const [right, setRight] = useState(() => matchMedia('(min-width: 1360px)').matches)
  const [connection, connect] = useState<Connection>('connecting')
  const wide = useMedia('(min-width: 1080px)')
  const narrow = useMedia('(max-width: 759px)')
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
            if (key === 'modelOrder')
              return events.some((e) =>
                ['device_list', 'workspace_settings', 'owner_settings'].includes(e.kind),
              )
            if (key === 'directory')
              return events.some((e) => ['thread', 'thread_list', 'run', 'task_run_list'].includes(e.kind))
            if (key === 'bots' || key === 'environments')
              return events.some((e) => e.kind === 'bot_list' || e.kind === 'workspace_settings')
            if (key === 'chat')
              return events.some((e) => e.kind === 'bot_chat' || e.kind === 'coordinator_session')
            if (key !== 'thread' && key !== 'pulls') return false
            const detail = client.getQueryData<Detail>([scope, 'thread', id])
            return events.some(
              (e) =>
                ['thread', 'run'].includes(e.kind) &&
                (e.id === id ||
                  detail?.thread.threadId === e.id ||
                  detail?.live?.runs.some((r) => r.workspaceId === workspace && r.id === e.id)) &&
                (key === 'pulls' || !e.rev || (detail?.live?.revisions?.[e.kind + ':' + e.id] ?? 0) < e.rev),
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
  const select: OpenView = async (target) => {
    const request = ++selection.current
    const view =
      typeof target === 'string'
        ? target
        : 'thread:' + (target.threadId ?? (await api.resolveThreadId(target.directoryId)))
    if (request !== selection.current) return
    close()
    void navigate({ to: '/', search: { view } })
  }
  const refresh = async () => {
    close()
    await client.cancelQueries()
    await navigate({ to: '/', search: { view: undefined }, replace: true })
    await client.resetQueries({ queryKey: ['account'] })
  }
  const session = useMutation({
    mutationFn: async (target?: { id: string; accountId: string } | { name: string }) => {
      if (target && 'name' in target) await api.createWorkspace(target.name)
      else if (target) await api.switchWorkspace(target.id, target.accountId)
      else await api.signOut()
    },
    onSuccess: () => refresh(),
  })
  const list = bots.error ? [] : (bots.data ?? [])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const threadId = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  const seed = { text: '' }
  const draft = drafts[chatKey] ?? seed
  function update(patch: Partial<Draft>, completedId?: string) {
    setDrafts((prev) => {
      const current = prev[chatKey] ?? seed
      if (completedId && current.submissionId !== completedId) return prev
      return { ...prev, [chatKey]: { ...current, ...patch } }
    })
  }
  const detail = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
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
  const nav = (
    <NavigationSidebar
      account={account}
      scope={scope}
      bots={list}
      active={active.startsWith('new:') ? 'new' : active}
      open={select}
      create={() => setModal('bot')}
      switchTo={(id, accountId) => session.mutate({ id, accountId })}
      createWorkspace={() => {
        session.reset()
        setModal('workspace')
      }}
      addAccount={() => setModal('account')}
      signOut={() => session.mutate(undefined)}
      busy={session.isPending}
    />
  )
  const panel =
    (bot || threadId) && !detail.error ? (
      <ContextPanel
        key={chatKey}
        scope={scope}
        bot={bot}
        threadId={threadId}
        environments={envs}
        open={select}
      />
    ) : undefined
  const screen =
    active === 'settings' ? (
      <Settings
        account={account}
        scope={scope}
        appearance={appearance}
        environments={envs}
        create={() => setModal('environment')}
        signOut={() => session.mutate(undefined)}
      />
    ) : active === 'new' || active.startsWith('new:') ? (
      <NewThread
        key={active}
        account={account}
        scope={scope}
        bot={homeBot}
        environments={envs}
        draft={draft}
        update={update}
        create={() => setModal('environment')}
        open={select}
      />
    ) : active === 'tasks' || active === 'automations' ? (
      <Planning
        key={active}
        account={account}
        bots={list}
        environments={envs}
        scope={scope}
        automation={active === 'automations' ? scheduleActions : undefined}
      />
    ) : active === 'threads' || active === 'pulls' ? (
      <Directory key={active} scope={scope} pulls={active === 'pulls'} open={select} />
    ) : active === 'environments' ? (
      <div className="overflow-y-auto h-full">
        <div className="mx-auto max-w-3xl px-6">
          <EnvironmentList environments={envs} create={() => setModal('environment')} />
        </div>
      </div>
    ) : active === 'suggestions' ? (
      <Suggestions scope={scope} />
    ) : bots.isPending && !threadId ? (
      <p role="status" className="m-auto">
        正在加载 Bot…
      </p>
    ) : (
      <ThreadScreen
        key={chatKey}
        scope={scope}
        account={account}
        bot={bot}
        bots={list}
        threadId={threadId}
        draft={draft}
        update={update}
      />
    )
  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar text-sidebar-foreground">
      {!narrow && sidebar && (
        <aside className="w-68 pointer-coarse:w-72 p-2 shrink-0 border-r border-sidebar-border">{nav}</aside>
      )}
      <main className="min-w-0 flex flex-col flex-1 bg-background text-foreground">
        <header className="flex h-11 shrink-0 items-center bg-sidebar sm:px-2 sm:gap-1 border-b">
          <Icon label="工作区导航" action={() => (narrow ? setModal('nav') : setSidebar(!sidebar))}>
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
          {panel && (
            <Icon
              label="线程上下文"
              pressed={wide ? right : modal === 'panel'}
              action={() => (wide ? setRight(!right) : setModal('panel'))}
            >
              <PanelRight />
            </Icon>
          )}
        </header>
        {connection !== 'connected' && connection !== 'connecting' && (
          <div role="status" className="flex justify-center items-center gap-2 text-xs text-muted-foreground">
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
        <div className="flex-1 min-h-0">
          <SplitView detail={wide && right ? panel : undefined}>
            <div className="flex flex-col h-full min-w-0">{screen}</div>
          </SplitView>
        </div>
      </main>
      {modal === 'nav' && (
        <Modal title="工作区导航" side="left" close={close}>
          {nav}
        </Modal>
      )}
      {modal === 'panel' && panel && (
        <Modal title="线程上下文" side="right" close={close}>
          {panel}
        </Modal>
      )}
      {modal === 'workspace' && (
        <Modal title="创建工作区" close={close}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name')).trim()
              if (name && !session.isPending) session.mutate({ name })
            }}
          >
            <label className="grid gap-2">
              工作区名称
              <Input name="name" required maxLength={120} disabled={session.isPending} />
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
