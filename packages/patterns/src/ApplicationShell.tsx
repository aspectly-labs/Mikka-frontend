import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useLocation, useMatches, useRouter } from '@tanstack/react-router'
import { Auth, DesktopConfirmation } from './AuthControls'
import {
  api,
  isUpgradeRequired,
  browserLogin,
  isDesktop,
  onDesktopSessionChanged,
  type Account,
  type ThreadRow,
} from '@mikka/client'
import { SplitView } from '@mikka/ui'
import { Invitation, Notice, usePersonalPreferences, type PersonalPreferencesController } from './controls'
import { ConversationPanes } from './ConversationPanes'
import { EnvironmentList } from './EnvironmentList'
import { NavigationSidebar } from './NavigationSidebar'
import { NewThread } from './NewThread'
import { useScheduleActions } from './schedule'
import { ThreadScreen } from './ThreadScreen'
import {
  SEED_DRAFT,
  useWorkspaceController,
  useWorkspaceTabs,
  type Drafts,
  type ScheduleActions,
  type SetDrafts,
  type TabState,
  type WorkspaceController,
} from './useWorkspaceController'
import { WorkspaceLink } from './WorkspaceLink'
import { WorkspaceHeader, WorkspaceModals } from './WorkspaceHeader'

const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })))
const Suggestions = lazy(() => import('./Settings').then((m) => ({ default: m.Suggestions })))
const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))
const Planning = lazy(() => import('./Planning').then((m) => ({ default: m.Planning })))

export function ApplicationShell() {
  const { pathname } = useLocation()
  const login = isDesktop() ? null : browserLogin(pathname, location.search)
  const [upgradeError, setUpgradeError] = useState<unknown>(null)
  const client = useQueryClient()

  useEffect(() => {
    const unsubscribe = onDesktopSessionChanged(() => {
      void client.cancelQueries()
      client.setQueryData(['account'], null)
      void client.resetQueries({ queryKey: ['account'] })
    })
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
      unsubscribe?.()
      unsubQuery()
      unsubMutation()
    }
  }, [client])

  if (upgradeError) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="flex max-w-84 flex-col gap-4 rounded-xl border bg-card p-6">
          <h1 className="text-lg font-semibold">需要更新客户端</h1>
          <Notice error={upgradeError} />
        </div>
      </main>
    )
  }

  if (login?.kind === 'invalid')
    return (
      <main role="alert" className="p-6">
        登录请求无效或邀请已过期。
      </main>
    )
  if (login) return <BrowserLogin key={login.path} login={login} register={pathname.endsWith('/sign-up')} />
  return <WorkspaceSession />
}

type Login = Exclude<ReturnType<typeof browserLogin>, null | { kind: 'invalid' }>

function BrowserLogin({ login, register }: { login: Login; register: boolean }) {
  usePersonalPreferences()
  const [another, setAnother] = useState(login.kind === 'confirm' && login.addAccount)
  const base = useRouter().basepath.replace(/\/$/, '')
  const expected = useRef<string | null>(null)
  const client = useQueryClient()
  const identity = useQuery({
    queryKey: ['browserIdentity'],
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const session = await api.handoffSession(signal)
      signal.throwIfAborted()
      if (expected.current && expected.current !== session?.user.id)
        throw new Error('The active account did not match the login response')
      expected.current = null
      return session
    },
  })
  useEffect(() => {
    if (login.kind === 'login' && identity.isSuccess && identity.data) location.replace(base + login.path)
  }, [base, login.kind, login.path, identity.isSuccess, identity.data])
  if (identity.error) return <Notice error={identity.error} retry={identity.refetch} />
  if (identity.isPending) return LOADING_FALLBACK
  if (login.kind === 'invite')
    return (
      <Invitation
        key={identity.data?.session.id}
        invite={login}
        base={base}
        email={identity.data?.user.email}
      />
    )
  if (identity.data && !another)
    return login.kind === 'confirm' ? (
      <DesktopConfirmation account={identity.data} path={login.path} change={() => setAnother(true)} />
    ) : null
  async function signedIn(user: string) {
    expected.current = user
    setAnother(false)
    client.setQueryData(['account'], null)
    await client.resetQueries({ queryKey: ['browserIdentity'] })
  }
  return <Auth done={signedIn} register={register} />
}

function WorkspaceSession() {
  const slug = useMatches({ select: (matches) => (matches.at(-1)?.params as { slug?: string })?.slug })
  const client = useQueryClient()
  const navigate = useNavigate()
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
  const account = session.data
  const scope = account ? 'mikka:' + account.currentAccountId + ':' + account.workspace.id : undefined
  const preferences = usePersonalPreferences(scope, account?.workspace.id)
  const failure = session.error && (
    <main className="p-6">
      <Notice error={session.error} retry={session.refetch} />
    </main>
  )
  if (session.isPending) return LOADING_FALLBACK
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
        failure ??
        (slug ? (
          <WorkspaceLink key={slug} slug={slug} account={account} drafts={drafts} />
        ) : (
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
        ))
      }
    </WorkspaceState>
  )
}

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

const LOADING_FALLBACK = (
  <p role="status" className="p-6 text-muted-foreground">
    正在加载…
  </p>
)

function WorkspaceConversation({
  scope,
  account,
  drafts,
  ctrl,
}: {
  scope: string
  account: Account
  drafts: Drafts
  ctrl: WorkspaceController
}) {
  function conversation(key: string) {
    return (
      <ThreadScreen
        key={key}
        scope={scope}
        account={account}
        bot={key === ctrl.chatKey ? ctrl.bot : undefined}
        bots={ctrl.list}
        threadId={key.startsWith('thread:') ? key.slice(7) : undefined}
        draft={drafts[key] ?? SEED_DRAFT}
        update={ctrl.edit(key)}
      />
    )
  }
  if (ctrl.bots.isPending && !ctrl.threadId)
    return (
      <p role="status" className="m-auto">
        正在加载 Bot…
      </p>
    )
  if (ctrl.bot || ctrl.threadId)
    return (
      <ConversationPanes
        key={ctrl.chatKey}
        owner={ctrl.chatKey}
        scope={scope}
        workspaceId={ctrl.workspace}
        bot={ctrl.bot}
        threadId={ctrl.threadId}
        environments={ctrl.envs}
        narrow={ctrl.narrow}
        selection={ctrl.selection}
        sideRequest={ctrl.sideRequest}
        open={ctrl.select}
        conversation={conversation}
        title={ctrl.title}
        create={() => ctrl.setModal('environment')}
        onStartThread={(environmentId) => ctrl.createThread(environmentId)}
      />
    )
  return conversation(ctrl.chatKey)
}

function WorkspaceScreen({
  scope,
  account,
  preferences,
  drafts,
  scheduleActions,
  tabState,
  ctrl,
}: {
  scope: string
  account: Account
  preferences: PersonalPreferencesController
  drafts: Drafts
  scheduleActions: ScheduleActions
  tabState: TabState
  ctrl: WorkspaceController
}) {
  const { active } = ctrl
  if (active === 'settings')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Settings
          key={(tabState.settingsSection ?? 'default') + ':' + ctrl.settingsNavSeq}
          account={account}
          scope={scope}
          preferences={preferences}
          initialSection={tabState.settingsSection}
          bots={ctrl.list}
          environments={ctrl.envs}
          create={() => ctrl.setModal('environment')}
          createBot={() => ctrl.setModal('bot')}
          switchTo={(id, accountId) => ctrl.session.mutate({ id, accountId })}
          createWorkspace={ctrl.openCreateWorkspace}
          addAccount={() => ctrl.setModal('account')}
          signOut={() => ctrl.session.mutate(undefined)}
        />
      </Suspense>
    )
  if (active === 'new' || active.startsWith('new:'))
    return (
      <NewThread
        key={active}
        account={account}
        scope={scope}
        bot={ctrl.homeBot}
        environments={ctrl.envs}
        draft={ctrl.draft}
        update={ctrl.edit(ctrl.chatKey)}
        create={() => ctrl.setModal('environment')}
        open={ctrl.select}
      />
    )
  if (active === 'tasks' || active === 'automations')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Planning
          key={active}
          account={account}
          bots={ctrl.list}
          environments={ctrl.envs}
          scope={scope}
          automation={active === 'automations' ? scheduleActions : undefined}
          open={ctrl.select}
        />
      </Suspense>
    )
  if (active === 'threads' || active === 'pulls')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Directory key={active} scope={scope} pulls={active === 'pulls'} open={ctrl.select} />
      </Suspense>
    )
  if (active === 'environments')
    return (
      <div className="capy-scroll h-full">
        <div className="mx-auto max-w-3xl px-6">
          <EnvironmentList
            environments={ctrl.envs}
            create={() => ctrl.setModal('environment')}
            scope={scope}
            workspaceId={account.workspace.id}
            onStartThread={(environmentId) => ctrl.createThread(environmentId)}
          />
        </div>
      </div>
    )
  if (active === 'suggestions')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Suggestions scope={scope} />
      </Suspense>
    )
  return <WorkspaceConversation scope={scope} account={account} drafts={drafts} ctrl={ctrl} />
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
  const ctrl = useWorkspaceController({ scope, account, preferences, drafts, setDrafts, tabState })
  if (ctrl.modal === 'account')
    return (
      <Auth
        back={ctrl.close}
        done={async (user) => {
          await signedIn(user)
          ctrl.close()
        }}
      />
    )
  const inConversation = !!(ctrl.bot || ctrl.threadId)
  const nav = (
    <NavigationSidebar
      account={account}
      scope={scope}
      bots={ctrl.list}
      active={ctrl.active.startsWith('new:') ? 'new' : ctrl.active}
      open={ctrl.select}
      openInSide={inConversation ? (item: ThreadRow) => void ctrl.openSide(item) : undefined}
      create={() => ctrl.setModal('bot')}
      createThread={ctrl.createThread}
      switchTo={(id, accountId) => ctrl.session.mutate({ id, accountId })}
      createWorkspace={ctrl.openCreateWorkspace}
      addAccount={() => ctrl.setModal('account')}
      signOut={() => ctrl.session.mutate(undefined)}
      busy={ctrl.session.isPending}
    />
  )
  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar text-sidebar-foreground">
      <SplitView
        primary="workspace"
        storageKey={scope + ':navigation'}
        navigation={!ctrl.narrow && ctrl.sidebar ? <aside className="h-full p-2">{nav}</aside> : undefined}
      >
        <main className="min-w-0 flex flex-col h-full bg-background text-foreground">
          <WorkspaceHeader scope={scope} tabState={tabState} ctrl={ctrl} />
          <div className="flex-1 min-h-0">
            <WorkspaceScreen
              scope={scope}
              account={account}
              preferences={preferences}
              drafts={drafts}
              scheduleActions={scheduleActions}
              tabState={tabState}
              ctrl={ctrl}
            />
          </div>
        </main>
      </SplitView>
      <WorkspaceModals scope={scope} preferences={preferences} tabState={tabState} ctrl={ctrl} nav={nav} />
    </div>
  )
}
