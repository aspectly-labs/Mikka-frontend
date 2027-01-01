import { assertWorkspaceSwitch, draftTabs, needsCurrentWorkspace, WorkspaceSwitch } from './workspaceDrafts'
import type { Drafts, SetDrafts } from './workspaceDrafts'
import { isDraft, workspaceRoute, useTabLocations } from './workspaceRoutes'
import { useWorkspaceData, useWorkspaceTarget } from './useWorkspaceData'
import { factoryDirectoryFilters } from './directoryProjection'
import { useTranslation } from 'react-i18next'
import { useContext, useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router'
import {
  api,
  markSamlLogoutPending,
  serverLink,
  type Account,
  type Bot,
  type Connection,
} from '@mikka/client'
import type { Draft } from './Composer'
import {
  linkedResource,
  openView,
  useDirectory,
  useIntentKey,
  useMedia,
  useReportZone,
  type PersonalPreferencesController,
} from './controls'
import {
  applyWorkspaceTabReplace,
  copyUrlToClipboard,
  dispatchDesktopMenuCommand,
  projectWorkspaceTabs,
  resolveDefaultView,
  readStorage,
  resolveViewTitle,
  useSidebarPreference,
  useWorkspaceShortcuts,
  validView,
  workspaceDestination,
  writeStorage,
} from './desktopMenuCommands'
import { useWorkspaceLiveSync } from './liveInvalidation'
import { clearLocalShortcuts } from './usePersonalPreferences'
import { useWorkspaceWorkAreas } from './WorkspaceWorkAreas'
import type { PaneCommandHandlers } from './workAreaModel'
import type { useScheduleActions } from './schedule'

export type ScheduleActions = ReturnType<typeof useScheduleActions>
type WorkspaceModal = 'account' | 'workspace' | 'bot' | 'factoryName' | 'environment' | 'nav' | 'palette'

export const SEED_DRAFT: Draft = { text: '' }

export function useWorkspaceTabs(scope: string, workspace: string, drafts: Drafts) {
  const { t } = useTranslation('shell')
  const [storedFactory] = useState(() => readStorage(scope + ':factory'))
  const [groups, setGroups] = useState(() => draftTabs(drafts))
  const pathname = useLocation({ select: (l) => l.pathname })
  const search = useSearch({ strict: false }) as Record<string, unknown> & { section?: string }
  const bots = useQuery<Bot[]>({
    queryKey: [scope, 'bots'],
    queryFn: ({ signal }) => api.bots(workspace, signal),
    enabled: false,
  })
  // Keep the home tab's owner while a failed refresh hides Bot actions.
  const homeBot = bots.data?.find((b) => b.coordinator) ?? bots.data?.[0]
  const settings = pathname.endsWith('/settings')
  const app = search.app === 'slack' ? 'Slack' : search.app === 'github' ? 'GitHub' : undefined
  const plugin = search.section === 'plugins' && !!app
  const integrations = settings && (search.section === 'connections' || search.section === 'integrations')
  const resource = settings || plugin || validView(search.view) ? undefined : linkedResource(search)
  const linkedWorkspace =
    settings && search.section === 'billing'
      ? workspaceDestination(search.workspace, t('view billing'), workspace)
      : app && (integrations || (plugin && search.app === 'slack'))
        ? workspaceDestination(
            plugin ? search.workspaceId : search.workspace,
            t('view {{app}}', { app }),
            workspace,
          )
        : resource
          ? workspaceDestination(search.workspace, t('open link'), workspace)
          : undefined
  const navigate = useNavigate()
  const requested = plugin || settings ? 'settings' : validView(search.view) ? search.view : resource?.view
  const receipt = (view: string) =>
    isDraft(view) && drafts[view]?.createdThreadId ? 'thread:' + drafts[view].createdThreadId : view
  const list = bots.data ?? []
  const landing = resolveDefaultView(storedFactory, list, bots.isSuccess, homeBot)
  const rawActive = receipt(requested ?? landing)
  const target = useWorkspaceTarget(
    scope,
    workspace,
    rawActive,
    search,
    storedFactory,
    list,
    bots.isSuccess && linkedWorkspace === undefined,
    homeBot,
    drafts[rawActive],
  )
  const factory = target.activeFactoryBot?.id ?? 'home'
  const ready = !target.factoryResolving
  const group = ready ? groups[factory] : undefined
  const homeBotView = homeBot && 'bot:' + homeBot.id
  const order = group?.order ?? []
  // Choosing a different Factory moves a draft. Its old tab and reopen
  // shortcut must leave the original Factory, even after sending it.
  function belongs(view: string) {
    const draft = isDraft(view) && drafts[view]
    return !draft || draft.factoryId === undefined || (draft.factoryId ?? 'home') === factory
  }
  const closed = (group?.closed ?? []).filter((id) => belongs(id) && receipt(id) === id)
  const { tabs, active, recent } = projectWorkspaceTabs(
    order.filter(belongs).map(receipt),
    rawActive,
    closed,
    homeBotView,
  )
  const locations = useTabLocations(active, search, ready ? factory : undefined)
  const redirect = requested && requested !== rawActive
  const { issue, automation } = target
  const correctScope = ready && (issue || automation) && factory !== search.factory
  useLayoutEffect(() => {
    if (redirect || correctScope)
      void navigate({
        to: '/',
        search: workspaceRoute(rawActive, factory, { issue, automation }),
        state: (previous) => previous,
        replace: true,
      })
  }, [redirect, correctScope, rawActive, issue, automation, factory, navigate])
  useEffect(() => {
    if (!ready || resource?.directoryId) return
    if (tabs.length !== order.length || tabs.some((view, i) => view !== order[i]))
      setGroups((prev) => ({ ...prev, [factory]: { order: tabs, closed } }))
  }, [ready, resource?.directoryId, factory, tabs, order, closed])
  useEffect(() => {
    if (ready && !resource?.directoryId && !target.transientFactory) writeStorage(scope + ':factory', factory)
  }, [ready, resource?.directoryId, target.transientFactory, scope, factory])
  async function replace(remaining: string[], next: string) {
    const result = applyWorkspaceTabReplace(tabs, closed, remaining, next, rawActive, homeBotView)
    if (result.shouldNavigate) await locations.visit(result.next, true)
    setGroups((prev) => ({ ...prev, [factory]: { closed: result.closed, order: result.order } }))
  }
  const inactive = Object.entries(groups).flatMap(([id, value]) =>
    ready && id === factory ? [] : value.order,
  )
  const workAreas = useWorkspaceWorkAreas(scope, bots, tabs, inactive, active, homeBotView, replace)
  return {
    tabs,
    active,
    recent,
    workAreas,
    target,
    visit: locations.visit,
    entry: locations.entry,
    replace: workAreas.replace,
    settingsSection: plugin ? 'integrations' : resource?.billing ? 'billing' : search.section,
    settingsWorker:
      search.section === 'workers' && typeof search.worker === 'string' ? search.worker : undefined,
    linkedWorkspace,
    resource,
  }
}

export type TabState = ReturnType<typeof useWorkspaceTabs>

export function useWorkspaceSession(
  client: QueryClient,
  drafts: Drafts,
  {
    close,
    stayOnPage,
    logoutForm,
  }: { close?: () => void; stayOnPage?: boolean; logoutForm?: RefObject<HTMLFormElement | null> } = {},
) {
  const navigate = useNavigate()
  const router = useRouter()
  const switchWorkspace = useContext(WorkspaceSwitch)
  const intents = useIntentKey()
  const refresh = async (sameAccount: boolean) => {
    close?.()
    await client.cancelQueries()
    client.setQueryData(['account'], null)
    // Clearing the old workspace retires its cache. A workspace move is still pending, not a sign-out.
    if (sameAccount)
      client
        .getQueryCache()
        .find({ queryKey: ['account'] })
        ?.reset()
    if (!stayOnPage) await navigate({ to: '/', search: { view: undefined }, replace: true })
    await client.resetQueries({ queryKey: ['account'] })
  }
  return useMutation({
    mutationFn: async (target?: { id: string; accountId?: string } | { name: string; key: string }) => {
      if (target) assertWorkspaceSwitch(drafts)
      if (target && 'name' in target) await api.createWorkspace(target.name, target.key)
      else if (target)
        await api.switchWorkspace(
          target.id,
          target.accountId,
          intents.keyFor('switch:' + target.accountId + ':' + target.id),
        )
      else return api.signOut(intents.keyFor('signOut'), router.basepath)
    },
    onSuccess: (step, target) => {
      // A sign-out can finish after the transport already switched profiles.
      const currentAccount = client.getQueryData<Account>(['account'])
      if (!currentAccount) return
      switchWorkspace?.(
        !!target &&
          ('name' in target || !target.accountId || target.accountId === currentAccount.currentAccountId),
      )
      if (target && 'id' in target) intents.clear('switch:' + target.accountId + ':' + target.id)
      else if (!target) {
        intents.clear('signOut')
        clearLocalShortcuts(currentAccount.currentAccountId)
      }
      if (step?.url) return location.replace(step.url)
      if (step?.action) {
        const form = logoutForm?.current
        if (form) {
          markSamlLogoutPending()
          form.action = step.action
          form.submit()
        }
        return
      }
      const owner = target && 'id' in target ? target.accountId : undefined
      return refresh(!!target && (!owner || owner === currentAccount.currentAccountId))
    },
  })
}

type WorkspaceControllerArgs = {
  scope: string
  account: Account
  preferences: PersonalPreferencesController
  drafts: Drafts
  setDrafts: SetDrafts
  tabState: TabState
}

function createDraftEditor(setDrafts: SetDrafts) {
  return (key: string) => (patch: Partial<Draft>, completedId?: string) => {
    setDrafts((prev) => {
      const current = prev[key] ?? SEED_DRAFT
      if (completedId && current.submissionId !== completedId) return prev
      return { ...prev, [key]: { ...current, ...patch } }
    })
  }
}

function useWorkspaceActions(
  tabState: TabState,
  drafts: Drafts,
  setDrafts: SetDrafts,
  close: () => void,
  factory?: Bot,
) {
  const navigate = useNavigate()
  const router = useRouter()
  const { active } = tabState
  const selection = useRef(0)
  useLayoutEffect(
    () => () => {
      // Back/forward navigation and workspace switches also supersede a pending lookup.
      selection.current++
    },
    [active, tabState.entry],
  )
  const show = (view: string, inspectPull?: boolean, factoryId = factory?.id ?? 'home') => {
    close()
    void navigate({
      to: '/',
      search: workspaceRoute(view, factoryId, { section: inspectPull ? 'pulls' : undefined }),
    })
  }
  const select = openView(selection, show)
  const openAll = (view: string) => {
    selection.current++
    show(view, false, 'home')
  }
  const edit = createDraftEditor(setDrafts)
  const selectTab = async (view: string) => {
    selection.current++
    close()
    await tabState.visit(view)
  }
  const createThread = () => {
    const draft = tabState.tabs.find(
      (tab) =>
        isDraft(tab) &&
        (drafts[tab]?.factoryId ?? null) === (factory?.id ?? null) &&
        !drafts[tab]?.text &&
        !needsCurrentWorkspace(drafts[tab] ?? SEED_DRAFT),
    )
    if (draft) return void selectTab(draft)
    const view = 'new:' + crypto.randomUUID()
    edit(view)({ environmentId: factory?.environmentId ?? undefined, factoryId: factory?.id ?? null })
    void select(view)
  }
  const changeDraftFactory = (id: string) => {
    selection.current++
    void navigate({ to: '/', search: workspaceRoute(active, id), replace: true })
  }
  const openSettingsTarget = (section: string, worker?: string) => {
    close()
    void navigate({
      to: '/',
      search: workspaceRoute('settings', factory?.id ?? 'home', { section, worker }),
    })
  }
  const menuContext = {
    tabs: tabState.tabs,
    active,
    recent: tabState.recent,
    select: selectTab,
    replace: tabState.replace,
    createThread,
    copyCurrentUrl: () => copyUrlToClipboard(serverLink(router.state.location.publicHref)),
    openSettings: () => void select('settings'),
    openDevices: () => openSettingsTarget('computers'),
    historyBack: () => window.history.back(),
    historyForward: () => window.history.forward(),
  }
  return {
    select,
    openAll,
    selectTab,
    changeDraftFactory,
    edit,
    createThread,
    openSettingsSection: openSettingsTarget,
    menuContext,
  }
}

export function useWorkspaceController(args: WorkspaceControllerArgs) {
  const { scope, account, preferences, drafts, setDrafts, tabState } = args
  const client = useQueryClient()
  const { active, tabs, recent, replace } = tabState
  const data = useWorkspaceData(scope, account, active)
  const draft = drafts[data.chatKey] ?? SEED_DRAFT
  const activeFactoryBot = data.factories.find((bot) => bot.id === tabState.target.activeFactoryId)
  useDirectory(
    scope,
    factoryDirectoryFilters(
      tabState.target.activeFactoryId === 'all' ? undefined : tabState.target.activeFactoryId,
    ),
    false,
  )
  const [modal, setModal] = useState<WorkspaceModal>()
  const [threadsSearchFocusSeq, setThreadsSearchFocusSeq] = useState(0)
  const clearThreadsSearchFocus = useCallback(() => setThreadsSearchFocusSeq(0), [])
  const [workspaceIntentKey, setWorkspaceIntentKey] = useState(() => crypto.randomUUID())
  const [connection, connect] = useState<Connection>('connecting')
  const narrow = useMedia('(max-width: 767px)')
  const close = () => setModal(undefined)
  const navigation = useSidebarPreference(scope, narrow, () => setModal('nav'))

  useReportZone(scope)
  useWorkspaceLiveSync(scope, account, client, connect)

  const logoutForm = useRef<HTMLFormElement>(null)
  const paneCommands = useRef<PaneCommandHandlers>({})
  const session = useWorkspaceSession(client, drafts, { close, logoutForm })
  const { menuContext, ...actionHandlers } = useWorkspaceActions(
    tabState,
    drafts,
    setDrafts,
    close,
    activeFactoryBot,
  )
  const selectHome = () => actionHandlers.openAll('inbox')
  const selectFactory = (botId: string) =>
    botId === 'all' || botId === 'home' ? selectHome() : void actionHandlers.select('bot:' + botId)
  const openThreadsSearch = () => {
    setThreadsSearchFocusSeq((n) => n + 1)
    void actionHandlers.select('threads')
  }
  const toggleTheme = () =>
    preferences.setTheme(
      preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark) ? 'light' : 'dark',
    )
  const toggleDiffView = () => preferences.setDiffView(preferences.diffView === 'split' ? 'unified' : 'split')
  const openCreateWorkspace = () => {
    session.reset()
    setWorkspaceIntentKey(crypto.randomUUID())
    setModal('workspace')
  }
  const title = (view: string) =>
    resolveViewTitle(view, drafts, data.homeFactory, data.factories, scope, client)
  const runMenu = (command: Parameters<typeof dispatchDesktopMenuCommand>[0]) =>
    dispatchDesktopMenuCommand(command, menuContext)
  const invoke = (fn?: () => void) => (fn ? (fn(), true) : false)

  useWorkspaceShortcuts({
    toggleSidebar: navigation.toggleSidebar,
    toggleInspector: () => invoke(paneCommands.current.toggleInspector),
    stopThread: () => invoke(paneCommands.current.stopActive),
    openSettings: menuContext.openSettings,
    createThread: actionHandlers.createThread,
    select: actionHandlers.select,
    validView,
    onMenuCommand: runMenu,
    busy: session.isPending,
    sidebarHidden: modal === 'account' || ((narrow || !navigation.sidebar) && modal !== 'nav'),
    toggleTheme,
    openPalette: () => setModal((prev) => (prev === 'palette' ? undefined : 'palette')),
    modalOpen: Boolean(modal),
    paletteOpen: modal === 'palette',
    shortcuts: preferences.shortcuts,
  })

  return {
    client,
    workspace: account.workspace.id,
    workspaceName: account.workspace.name,
    ...data,
    ...tabState.target,
    activeFactoryBot,
    ...navigation,
    ...actionHandlers,
    workAreas: tabState.workAreas,
    inspectPull: active.startsWith('thread:') && tabState.settingsSection === 'pulls',
    shortcuts: preferences.shortcuts,
    active,
    tabs,
    recent,
    replace,
    modal,
    setModal,
    close,
    threadsSearchFocusSeq,
    clearThreadsSearchFocus,
    workspaceIntentKey,
    setWorkspaceIntentKey,
    connection,
    narrow,
    session,
    logoutForm,
    paneCommands,
    draft,
    copyCurrentUrl: menuContext.copyCurrentUrl,
    selectHome,
    selectFactory,
    openThreadsSearch,
    toggleTheme,
    toggleDiffView,
    runMenu,
    openCreateWorkspace,
    title,
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>
