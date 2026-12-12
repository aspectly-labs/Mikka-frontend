import { useEffect, useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { api, watchWorkspace, type Account, type Connection, type Detail } from '@mikka/client'
import { Modal, Button, SplitView } from '@mikka/ui'
import { PanelLeft, PanelRight, RefreshCw } from 'lucide-react'
import { Auth, CreateResource, Icon, Notice, useAppearance, useMedia } from './controls'
import { Settings, Suggestions, useReportZone } from './Settings'
import { NavigationSidebar } from './NavigationSidebar'
import { WorkspaceTabBar } from './WorkspaceTabBar'
import { ThreadScreen } from './ThreadScreen'
import { ContextPanel } from './ContextPanel'
import { Composer, type Draft } from './Composer'

const valid = (view: unknown): view is string =>
  typeof view === 'string' &&
  /^(home|settings|suggestions|(thread|bot):[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(view)
function restore(scope: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(scope) ?? 'null')
    if (Array.isArray(saved?.tabs) && saved.tabs.every(valid) && valid(saved.active))
      return { active: saved.active, tabs: saved.tabs as string[] }
  } catch {
    /* Storage can be disabled by the browser. */
  }
  return { active: 'home', tabs: ['home'] }
}

export function ApplicationShell() {
  const session = useQuery({ queryKey: ['account'], queryFn: ({ signal }) => api.account(signal) })
  const [guestDraft, setGuestDraft] = useState<Draft>({ text: '' })
  if (session.error)
    return (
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
  const scope = account ? 'mikka:' + account.currentAccountId + ':' + account.workspace.id : 'mikka:guest'
  return (
    <Workspace
      key={scope}
      scope={scope}
      account={account}
      guestDraft={guestDraft}
      saveGuest={setGuestDraft}
    />
  )
}
function Workspace({
  scope,
  account,
  guestDraft,
  saveGuest,
}: {
  scope: string
  account: Account | null
  guestDraft: Draft
  saveGuest: (draft: Draft) => void
}) {
  const client = useQueryClient()
  const workspace = account?.workspace.id
  const bots = useQuery({
    queryKey: [scope, 'bots'],
    enabled: !!workspace,
    queryFn: ({ signal }) => api.bots(workspace!, signal),
  })
  const environments = useQuery({
    queryKey: [scope, 'environments'],
    enabled: !!workspace,
    queryFn: ({ signal }) => api.environments(workspace!, signal),
  })
  const [initial] = useState(() => restore(scope))
  const [tabs, setTabs] = useState(initial.tabs)
  const search = useSearch({ strict: false }) as { view?: string }
  const navigate = useNavigate()
  const active = valid(search.view) && (account || search.view === 'settings') ? search.view : initial.active
  const openTabs = tabs.includes(active) ? tabs : [...tabs, active]
  const [modal, setModal] = useState<'login' | 'bot' | 'environment' | 'nav' | 'panel'>()
  const [sidebar, setSidebar] = useState(true)
  const [right, setRight] = useState(false)
  const [connection, connect] = useState<Connection>('connecting')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const appearance = useAppearance()
  const wide = useMedia('(min-width: 1080px)')
  const narrow = useMedia('(max-width: 759px)')
  useReportZone(scope, !!account)
  useEffect(() => {
    const next = tabs.includes(active) ? tabs : [...tabs, active]
    try {
      localStorage.setItem(scope, JSON.stringify({ active, tabs: next }))
    } catch {
      /* Keep tabs in memory. */
    }
  }, [active, tabs, scope])
  useEffect(() => {
    if (!workspace) return
    return watchWorkspace(
      workspace,
      (events) => {
        void client.invalidateQueries({
          predicate: (query) => {
            const [owner, key, id] = query.queryKey
            if (owner !== scope) return false
            if (!events.length) return true
            if (key === 'directory' || key === 'search')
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
  function select(view: string) {
    close()
    setTabs((current) => (current.includes(view) ? current : [...current, view]))
    void navigate({ to: '/', search: { view } })
  }
  const refresh = async () => {
    close()
    await client.cancelQueries()
    await navigate({ to: '/', search: { view: 'home' }, replace: true })
    await client.invalidateQueries({ queryKey: ['account'] })
  }
  const session = useMutation({
    mutationFn: async (id?: string) => {
      if (id) await api.switchWorkspace(id)
      else await api.signOut()
    },
    onSuccess: refresh,
  })
  const list = bots.error ? [] : (bots.data ?? [])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const id = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  const seed = active === 'home' ? guestDraft : { text: '' }
  const draft = drafts[chatKey] ?? seed
  function update(patch: Partial<Draft>, completedId?: string) {
    if (!account) {
      saveGuest({ ...draft, ...patch })
      return
    }
    if (active === 'home') saveGuest({ text: '' })
    setDrafts((prev) => {
      const current = prev[chatKey] ?? seed
      if (completedId && current.submissionId !== completedId) return prev
      return { ...prev, [chatKey]: { ...current, ...patch } }
    })
  }
  const detail = useQuery<Detail>({ queryKey: [scope, 'thread', id], enabled: false })
  function title(view: string) {
    if (view === 'settings') return '设置'
    if (view === 'suggestions') return '今日建议'
    if (view === 'home') return homeBot?.name ?? '开始聊天'
    if (view.startsWith('bot:')) return list.find((b) => 'bot:' + b.id === view)?.name ?? 'Bot 聊天'
    const data = client.getQueryData<Detail>([scope, 'thread', view.slice(7)])
    return data?.thread.detail.name || '工作线程'
  }
  const nav = (
    <NavigationSidebar
      account={account}
      scope={scope}
      bots={list}
      active={active}
      open={select}
      login={() => setModal('login')}
      create={() => setModal('bot')}
      switchTo={(id) => session.mutate(id)}
    />
  )
  const panel =
    account && (bot || id) && !detail.error ? (
      <ContextPanel key={chatKey} scope={scope} bot={bot} id={id} environments={envs} />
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
    ) : !account ? (
      <div className="flex h-full overflow-auto">
        <Composer draft={draft} update={update} welcome submit={() => setModal('login')} />
      </div>
    ) : active === 'suggestions' ? (
      <Suggestions scope={scope} />
    ) : bots.isPending && !id ? (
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
        id={id}
        draft={draft}
        update={update}
      />
    )
  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar text-sidebar-foreground">
      {!narrow && sidebar && (
        <aside className="w-64 p-3 shrink-0 border-r border-sidebar-border">{nav}</aside>
      )}
      <main className="min-w-0 flex flex-col flex-1 bg-background text-foreground">
        <header className="flex h-13 shrink-0 items-center bg-sidebar px-2 gap-2 border-b">
          <Icon label="工作区导航" action={() => (narrow ? setModal('nav') : setSidebar(!sidebar))}>
            <PanelLeft />
          </Icon>
          {account && !narrow ? (
            <WorkspaceTabBar
              tabs={openTabs}
              active={active}
              select={select}
              replace={setTabs}
              title={title}
              add={() => setModal('nav')}
            />
          ) : (
            <span className="flex-1 truncate font-medium">{account ? title(active) : 'Mikka'}</span>
          )}
          {!account && (
            <Button variant="primary" onClick={() => setModal('login')}>
              登录
            </Button>
          )}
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
        {account && connection !== 'connected' && connection !== 'connecting' && (
          <div role="status" className="flex justify-center items-center gap-2 text-xs text-muted-foreground">
            {connection === 'offline' ? '连接中断，正在重连' : '实时更新暂不可用'}
            <Button onClick={() => void client.invalidateQueries({ queryKey: [scope] })}>
              <RefreshCw />
              刷新
            </Button>
          </div>
        )}
        <Notice error={session.error} />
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
      {modal === 'login' && <Auth close={close} done={() => void refresh()} />}
      {(modal === 'environment' || modal === 'bot') && workspace && (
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
