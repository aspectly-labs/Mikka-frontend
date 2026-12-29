import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useLocation, useMatches, useRouter } from '@tanstack/react-router'
import { Auth, BrowserLogin, LOADING_FALLBACK } from './AuthControls'
import {
  api,
  ApiError,
  isUpgradeRequired,
  requireDesktopUpdate,
  browserLogin,
  selectedWebServer,
  isSiteLink,
  isDesktop,
  localDeviceSetup,
  onSessionChanged,
  type Account,
} from '@mikka/client'
import { SplitView } from '@mikka/ui'
import { SendKeyContext } from './usePersonalPreferences'
import { Notice, usePersonalPreferences, type PersonalPreferencesController } from './controls'
import { EnvironmentList } from './EnvironmentList'
import { FactoryIconRail } from './FactoryIconRail'
import { NavigationSidebar } from './NavigationSidebar'
import { NewThread } from './NewThread'
import { useScheduleActions } from './schedule'
import {
  useWorkspaceController,
  useWorkspaceTabs,
  type Drafts,
  type ScheduleActions,
  type SetDrafts,
  type TabState,
  type WorkspaceController,
} from './useWorkspaceController'
import { DesktopOffline } from './DesktopOffline'
import { LinkedThread, WorkspaceLink } from './WorkspaceLink'
import { WorkspaceRunningNowPill } from './RunningNowPill'
import { WorkspaceConversation, WorkspaceHeader, WorkspaceModals } from './WorkspaceHeader'

const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })))
const Inbox = lazy(() => import('./Inbox'))
const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))
const Planning = lazy(() => import('./Planning').then((m) => ({ default: m.Planning })))
const FactoryBlueprintView = lazy(() => import('./FactoryBlueprintView'))

export function ApplicationShell() {
  const { t } = useTranslation('shell')
  const { pathname } = useLocation()
  const base = useRouter().basepath.replace(/\/$/, '')
  const siteOnly = isSiteLink()
  const reloadSite = siteOnly && selectedWebServer()
  useEffect(() => {
    if (reloadSite) location.reload()
  }, [reloadSite])
  const login = isDesktop() ? null : browserLogin(pathname, location.search, base)
  const [upgradeError, setUpgradeError] = useState<unknown>(null)
  const client = useQueryClient()

  useEffect(() => {
    const unsubscribe = onSessionChanged(() => {
      void client.cancelQueries()
      client.setQueryData(['account'], null)
      void client.resetQueries({ queryKey: ['account'] })
    })
    let upgradeRequested = false
    const check = (error: unknown) => {
      if (!isUpgradeRequired(error)) return
      void client.cancelQueries()
      setUpgradeError(error)
      if (!upgradeRequested) {
        upgradeRequested = true
        void requireDesktopUpdate()?.catch(() => {
          // boundary-fallback: desktop update IPC may fail; shell still fails closed with refresh CTA
        })
      }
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
          <h1 className="text-lg font-semibold">{t('Update required')}</h1>
          <Notice error={upgradeError} />
        </div>
      </main>
    )
  }

  // A history entry can outlive the account that opened this document.
  if (reloadSite) return LOADING_FALLBACK
  if (login?.kind === 'invalid')
    return (
      <main role="alert" className="p-6">
        {t('The sign-in request is invalid or the invitation has expired.')}
      </main>
    )
  if (login)
    return (
      <BrowserLogin base={base} key={login.path} login={login} register={pathname.endsWith('/sign-up')} />
    )
  return <WorkspaceSession siteOnly={siteOnly} />
}

function WorkspaceSession({ siteOnly }: { siteOnly: boolean }) {
  const slug = useMatches({ select: (matches) => (matches.at(-1)?.params as { slug?: string })?.slug })
  const client = useQueryClient()
  const navigate = useNavigate()
  const expectedUser = useRef<string | null>(null)
  const session = useQuery({
    queryKey: ['account'],
    networkMode: isDesktop() ? 'always' : 'online',
    queryFn: async ({ signal }) => {
      const current = await api.account(signal)
      signal.throwIfAborted()
      if (expectedUser.current && current && current.currentAccountId !== expectedUser.current)
        throw new Error('The active account did not match the login response')
      expectedUser.current = null
      return current
    },
  })
  // Main can start offline while Chromium already reports that it is online.
  const { isError, refetch } = session
  useEffect(() => {
    if (!isDesktop() || !isError) return
    const retry = () => void refetch({ cancelRefetch: false })
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [isError, refetch])
  const account = session.data
  const setup = localDeviceSetup()
  const { mutate: register } = useMutation({ mutationKey: ['localDeviceSetup'], mutationFn: setup })
  useEffect(() => {
    if (account?.currentAccountId && setup) register()
  }, [account?.currentAccountId, register, setup])
  const scope = account ? 'mikka:' + account.currentAccountId + ':' + account.workspace.id : undefined
  const preferences = usePersonalPreferences(scope, account ?? undefined)
  if (
    isDesktop() &&
    account === undefined &&
    session.error instanceof ApiError &&
    session.error.status === 503 &&
    session.error.code === 'desktop_backend_unavailable'
  ) {
    const card = document.getElementById('desktop-offline')?.shadowRoot
    if (card) return <DesktopOffline card={card} retry={refetch} />
  }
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
  if (!account || !scope) return failure ?? <Auth siteOnly={siteOnly} done={signedIn} />
  return (
    <WorkspaceState key={scope} scope={scope} workspace={account.workspace.id}>
      {(drafts, setDrafts, scheduleActions, tabState) =>
        failure ??
        (slug || tabState.linkedWorkspace !== undefined ? (
          <WorkspaceLink
            key={slug ?? tabState.linkedWorkspace?.id}
            slug={slug}
            destination={tabState.linkedWorkspace}
            account={account}
            drafts={drafts}
          />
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
  const tabState = useWorkspaceTabs(scope, workspace)
  return children(drafts, setDrafts, scheduleActions, tabState)
}

type ShellWorkspaceProps = {
  scope: string
  account: Account
  drafts: Drafts
  ctrl: WorkspaceController
}

function WorkspaceSettings({
  scope,
  account,
  ctrl,
  preferences,
  tabState,
}: Omit<ShellWorkspaceProps, 'drafts'> & {
  preferences: PersonalPreferencesController
  tabState: TabState
}) {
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
}

function WorkspaceScreen({
  scope,
  account,
  preferences,
  drafts,
  scheduleActions,
  tabState,
  ctrl,
}: ShellWorkspaceProps & {
  preferences: PersonalPreferencesController
  scheduleActions: ScheduleActions
  tabState: TabState
}) {
  const { active } = ctrl
  if (tabState.resource?.directoryId)
    return <LinkedThread scope={scope} directoryId={tabState.resource.directoryId} />
  if (active === 'settings')
    return (
      <WorkspaceSettings
        scope={scope}
        account={account}
        ctrl={ctrl}
        preferences={preferences}
        tabState={tabState}
      />
    )
  const editor = {
    draft: ctrl.draft,
    update: ctrl.edit(ctrl.chatKey),
    createEnvironment: () => ctrl.setModal('environment'),
    open: ctrl.select,
  }
  if (active === 'new' || active.startsWith('new:'))
    return (
      <NewThread
        key={active}
        account={account}
        scope={scope}
        environments={ctrl.envs}
        activeFactory={ctrl.activeFactoryBot}
        editor={editor}
      />
    )
  if (active === 'tasks' || active === 'automations')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Planning
          key={active}
          account={account}
          scope={scope}
          environments={ctrl.envs}
          editor={editor}
          bots={ctrl.list}
          bot={ctrl.homeBot}
          automation={active === 'automations' ? scheduleActions : undefined}
        />
      </Suspense>
    )
  if (active === 'threads' || active === 'pulls')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Directory
          scope={scope}
          pulls={active === 'pulls'}
          open={ctrl.select}
          activeFactory={ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryBot}
          bots={ctrl.list}
          focusSearchSeq={ctrl.threadsSearchFocusSeq}
          onSearchFocused={ctrl.clearThreadsSearchFocus}
          ready={!ctrl.factoryResolving}
          onClearFactory={ctrl.activeFactoryId === 'all' ? undefined : () => ctrl.setActiveFactoryId('all')}
          onNewThread={ctrl.startThread}
        />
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
  if (active === 'inbox' || active === 'suggestions')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Inbox
          scope={scope}
          workspace={ctrl.workspace}
          account={account}
          open={ctrl.select}
          suggestions={active === 'suggestions'}
        />
      </Suspense>
    )
  if (active === 'factory')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <FactoryBlueprintView
          scope={scope}
          workspaceId={ctrl.workspace}
          open={ctrl.select}
          openWorkers={() => ctrl.openSettingsSection('workers')}
        />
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
  const { t } = useTranslation('shell')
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
  const expanded = !ctrl.narrow && ctrl.sidebar
  const rail = <FactoryIconRail account={account} ctrl={ctrl} />
  const nav = <NavigationSidebar scope={scope} account={account} ctrl={ctrl} />
  const runningNow = (
    <WorkspaceRunningNowPill
      scope={scope}
      activeThreadId={ctrl.threadId}
      onOpenThread={(id) => void ctrl.select('thread:' + id)}
      onOpenInbox={() => void ctrl.select('inbox')}
    />
  )
  const drawerNav = (
    <div className="flex min-h-0 flex-1 gap-2">
      {rail}
      <div className="min-w-0 flex-1">{nav}</div>
    </div>
  )
  return (
    <div className="flex h-dvh overflow-hidden bg-sidebar text-sidebar-foreground">
      {!ctrl.narrow && rail}
      <div className="min-w-0 flex-1">
        <SplitView
          primary="workspace"
          storageKey={scope + ':navigation'}
          resizeLabel={t('Resize navigation')}
          navigation={expanded ? <aside className="h-full p-2">{nav}</aside> : undefined}
        >
          <main className="flex h-full min-w-0 flex-col text-foreground">
            <WorkspaceHeader scope={scope} ctrl={ctrl} trailing={runningNow} />
            <div
              className="workspace-canvas flex-1 min-h-0 overflow-hidden bg-background"
              data-new={ctrl.active.split(':')[0] === 'new' || undefined}
            >
              <SendKeyContext value={preferences.sendKey}>
                <WorkspaceScreen
                  scope={scope}
                  account={account}
                  preferences={preferences}
                  drafts={drafts}
                  scheduleActions={scheduleActions}
                  tabState={tabState}
                  ctrl={ctrl}
                />
              </SendKeyContext>
            </div>
          </main>
        </SplitView>
      </div>
      <WorkspaceModals
        scope={scope}
        preferences={preferences}
        tabState={tabState}
        ctrl={ctrl}
        nav={drawerNav}
      />
    </div>
  )
}
