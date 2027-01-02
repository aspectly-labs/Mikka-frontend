import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useNavigate, useLocation, useMatches, useRouter } from '@tanstack/react-router'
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
  serverLink,
  type Account,
} from '@mikka/client'
import { SplitView } from '@mikka/ui'
import { SendKeyContext } from './usePersonalPreferences'
import { Notice, usePersonalPreferences, type PersonalPreferencesController } from './controls'
import { WorkspaceScreen } from './WorkspaceScreen'
import { FactoryAssignmentNotice, roles, useWorkspaceWorkers, workerSetupStatus } from './WorkerSetup'
import { isWorkAreaAccessDenied } from './workAreaModel'
import { FactoryIconRail } from './FactoryIconRail'
import { NavigationSidebar } from './NavigationSidebar'
import { useScheduleActions } from './schedule'
import {
  useWorkspaceController,
  useWorkspaceTabs,
  type ScheduleActions,
  type TabState,
} from './useWorkspaceController'
import { DesktopOffline } from './DesktopOffline'
import {
  canRestoreDraft,
  useWorkspaceDrafts,
  WorkspaceSwitch,
  type Drafts,
  type SetDrafts,
} from './workspaceDrafts'
import { WorkspaceLink } from './WorkspaceLink'
import { WorkspaceRunningNowPill } from './RunningNowPill'
import { WorkspaceHeader, WorkspaceModals } from './WorkspaceHeader'

const Onboarding = lazy(() => import('./WorkerOnboarding'))

type SessionProps = { enterScope(scope: string, signal: AbortSignal): Promise<void> }

function workspaceScope(account: Account) {
  return JSON.stringify([serverLink('/mikka'), account.currentAccountId, account.workspace.id])
}

export function ApplicationShell({ enterScope }: SessionProps) {
  const { t } = useTranslation('shell')
  const { pathname, publicHref, searchStr } = useLocation()
  const base = useRouter().basepath.replace(/\/$/, '')
  const siteOnly = isSiteLink(publicHref)
  const login = isDesktop() ? null : browserLogin(pathname, searchStr, base)
  const [upgradeError, setUpgradeError] = useState<unknown>(null)
  const client = useQueryClient()

  useEffect(() => {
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

  // A link for the issuing site cannot authorize a change of server.
  if ((siteOnly || login) && selectedWebServer()) return <Navigate to="/" search={{}} replace />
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
  return <WorkspaceSession siteOnly={siteOnly} enterScope={enterScope} />
}

function WorkspaceSession({ siteOnly, enterScope }: SessionProps & { siteOnly: boolean }) {
  const slug = useMatches({ select: (matches) => (matches.at(-1)?.params as { slug?: string })?.slug })
  const client = useQueryClient()
  const navigate = useNavigate()
  const [saved, setSaved] = useState<Record<string, Drafts>>({})
  const expectedUser = useRef<string | null>(null)
  const session = useQuery({
    queryKey: ['account'],
    networkMode: isDesktop() ? 'always' : 'online',
    queryFn: async ({ signal }) => {
      const current = await api.account(signal)
      signal.throwIfAborted()
      if (expectedUser.current && current && current.currentAccountId !== expectedUser.current)
        throw new Error('The active account did not match the login response')
      if (current) await enterScope(workspaceScope(current), signal)
      signal.throwIfAborted()
      if (!current) setSaved({})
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
  const scope = account ? workspaceScope(account) : undefined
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
  if (isWorkAreaAccessDenied(session.error) && Object.keys(saved).length) setSaved({})
  if (session.isPending) return LOADING_FALLBACK
  async function signedIn(user: string) {
    setSaved({})
    void client.cancelQueries()
    client.setQueryData(['account'], null)
    expectedUser.current = user
    if (account && account.currentAccountId !== user) {
      await navigate({ to: '/', search: { view: undefined }, replace: true })
    }
    await client.resetQueries({ queryKey: ['account'] })
  }
  if (!account || !scope || isWorkAreaAccessDenied(session.error))
    return failure ?? <Auth siteOnly={siteOnly} done={signedIn} />
  return (
    <WorkspaceState
      key={scope}
      scope={scope}
      workspace={account.workspace.id}
      saved={saved}
      setSaved={setSaved}
    >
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
          <WorkerEntry scope={scope} account={account}>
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
          </WorkerEntry>
        ))
      }
    </WorkspaceState>
  )
}

// Factory-specific overrides do not configure the three personal defaults.
// Admission lasts only for this signed-in workspace. A background refresh
// after admission must not unmount a live conversation.
function WorkerEntry({ scope, account, children }: { scope: string; account: Account; children: ReactNode }) {
  const [entered, enter] = useState(false)
  const query = useWorkspaceWorkers(scope, account.workspace.id, !entered)
  const workers = query.data?.workers ?? []
  const complete = roles.every(({ id, role }) =>
    workers.some((w) => w.kind === 'builtin' && w.id === id && w.capabilityRole === role && w.enabled),
  )
  const status = workerSetupStatus(workers)
  const ready = query.isSuccess && complete && !status.pending.length && !status.reviewConflict
  useEffect(() => {
    if (ready && !query.isFetching) enter(true)
  }, [ready, query.isFetching])
  if (entered) return children
  if (query.isPending || ready) return LOADING_FALLBACK
  return (
    <Suspense fallback={LOADING_FALLBACK}>
      <Onboarding
        scope={scope}
        account={account}
        workers={workers}
        status={status}
        error={query.error}
        incomplete={!complete}
        retry={() => void query.refetch()}
      />
    </Suspense>
  )
}

// Retain drafts and pending actions through a failed refetch while unmounting workspace content.
function WorkspaceState({
  scope,
  workspace,
  saved,
  setSaved,
  children,
}: {
  scope: string
  workspace: string
  saved: Record<string, Drafts>
  setSaved: React.Dispatch<React.SetStateAction<Record<string, Drafts>>>
  children: (
    drafts: Drafts,
    setDrafts: SetDrafts,
    scheduleActions: ScheduleActions,
    tabState: TabState,
  ) => React.ReactNode
}) {
  const { drafts, setDrafts } = useWorkspaceDrafts(
    saved[scope],
    Object.keys(saved).some((key) => key !== scope),
  )
  // Consume the snapshot once so clearing or sending a restored draft cannot resurrect it.
  useEffect(() => {
    setSaved((previous) => {
      if (!previous[scope]) return previous
      const next = { ...previous }
      delete next[scope]
      return next
    })
  }, [scope, setSaved])
  function switchWorkspace(sameAccount: boolean) {
    if (!sameAccount) return setSaved({})
    const next = { ...saved }
    const keep = Object.entries(drafts).filter(([, draft]) => canRestoreDraft(draft))
    if (keep.length) next[scope] = Object.fromEntries(keep)
    else delete next[scope]
    setSaved(next)
  }
  const scheduleActions = useScheduleActions(scope, workspace)
  const tabState = useWorkspaceTabs(scope, workspace, drafts)
  return (
    <WorkspaceSwitch value={switchWorkspace}>
      {tabState.workAreas.editors}
      {children(drafts, setDrafts, scheduleActions, tabState)}
    </WorkspaceSwitch>
  )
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
      botId={ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryId}
      ready={!ctrl.factoryResolving}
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
            {ctrl.active === 'factory' && !ctrl.factoryResolving && ctrl.activeFactoryBot && (
              <FactoryAssignmentNotice
                scope={scope}
                workspaceId={ctrl.workspace}
                factoryId={ctrl.activeFactoryBot.id}
                open={(id) => ctrl.openSettingsSection('workers', id)}
              />
            )}
            <div
              inert={ctrl.session.isPending && !ctrl.session.isPaused}
              className="workspace-canvas flex-1 min-h-0 overflow-hidden bg-background"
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
        account={account}
        scope={scope}
        preferences={preferences}
        tabState={tabState}
        ctrl={ctrl}
        nav={drawerNav}
      />
    </div>
  )
}
