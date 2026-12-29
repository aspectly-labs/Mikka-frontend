import { useTranslation } from 'react-i18next'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router'
import {
  api,
  selectedWebServer,
  serverLink,
  type Account,
  type Bot,
  type Connection,
  type Detail,
} from '@mikka/client'
import type { CommandSettingsSectionId } from './commandRegistry'
import type { Draft } from './Composer'
import {
  linkedResource,
  openView,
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
  readStorage,
  resolveDefaultView,
  resolveViewTitle,
  restoreWorkspaceTabs,
  useActiveFactory,
  useSidebarPreference,
  useWorkspaceShortcuts,
  validView,
  writeStorage,
} from './desktopMenuCommands'
import { useWorkspaceLiveSync } from './liveInvalidation'
import type { useScheduleActions } from './schedule'

export type Drafts = Record<string, Draft>
export type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>
export type ScheduleActions = ReturnType<typeof useScheduleActions>
type WorkspaceModal = 'account' | 'workspace' | 'bot' | 'environment' | 'nav' | 'palette'

export const SEED_DRAFT: Draft = { text: '' }

function workspaceDestination(workspaceId: unknown, label: string, current: string) {
  if (workspaceId === undefined) return
  // Only the issuing site may resolve a linked workspace. Null blocks ambiguous links.
  const id = typeof workspaceId === 'string' && !selectedWebServer() ? workspaceId.toLowerCase() : null
  if (id !== current) return { id, label }
}

export function useWorkspaceTabs(scope: string, workspace: string) {
  const { t } = useTranslation('shell')
  const [initial] = useState(() => restoreWorkspaceTabs(scope))
  const [storedFactory] = useState(() => readStorage(scope + ':factory'))
  const pathname = useLocation({ select: (l) => l.pathname })
  const search = useSearch({ strict: false }) as Record<string, unknown> & { section?: string }
  const bots = useQuery<Bot[]>({ queryKey: [scope, 'bots'], enabled: false })
  const homeBot = bots.error ? undefined : (bots.data?.find((b) => b.coordinator) ?? bots.data?.[0])
  const homeBotView = homeBot ? 'bot:' + homeBot.id : undefined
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
  const defaultLand = !initial.restored && !plugin && !settings && !validView(search.view) && !resource
  const defaultView = resolveDefaultView(storedFactory, bots.data ?? [], bots.isSuccess, homeBot)
  const rawActive =
    plugin || settings
      ? 'settings'
      : validView(search.view)
        ? search.view
        : (resource?.view ?? (defaultLand ? defaultView : initial.active))
  const [order, setOrder] = useState(initial.tabs)
  const [edited, setEdited] = useState(false)
  const [closed, setClosed] = useState<string[]>([])
  const baseOrder = defaultLand && !edited ? [defaultView] : order
  const { tabs, active, recent, needsSync } = projectWorkspaceTabs(baseOrder, rawActive, closed, homeBotView)
  const tabsKey = tabs.join('\0')
  const canPersist = !defaultLand || bots.isSuccess || storedFactory === 'home' || storedFactory === 'all'
  useEffect(() => {
    if (linkedWorkspace !== undefined || !canPersist) return
    const list = tabsKey.split('\0')
    if (needsSync || (defaultLand && !edited && tabsKey !== order.join('\0'))) {
      setOrder(list)
      return
    }
    writeStorage(scope, JSON.stringify({ active, tabs: list }))
  }, [active, tabsKey, needsSync, scope, linkedWorkspace, canPersist, defaultLand, edited, order])
  async function replace(remaining: string[], next: string) {
    const result = applyWorkspaceTabReplace(tabs, closed, remaining, next, rawActive, homeBotView)
    if (result.shouldNavigate) await navigate({ to: '/', search: { view: result.next }, replace: true })
    setEdited(true)
    setClosed(result.closed)
    setOrder(result.order)
  }
  return {
    tabs,
    active,
    recent,
    replace,
    settingsSection: plugin ? 'integrations' : search.section,
    linkedWorkspace,
    resource,
  }
}

export type TabState = ReturnType<typeof useWorkspaceTabs>

export function useWorkspaceSession(
  client: QueryClient,
  {
    close,
    stayOnPage,
    logoutForm,
  }: { close?: () => void; stayOnPage?: boolean; logoutForm?: RefObject<HTMLFormElement | null> } = {},
) {
  const navigate = useNavigate()
  const intents = useIntentKey()
  const refresh = async () => {
    close?.()
    await client.cancelQueries()
    client.setQueryData(['account'], null)
    if (!stayOnPage) await navigate({ to: '/', search: { view: undefined }, replace: true })
    await client.resetQueries({ queryKey: ['account'] })
  }
  return useMutation({
    mutationFn: async (target?: { id: string; accountId?: string } | { name: string; key: string }) => {
      if (target && 'name' in target) await api.createWorkspace(target.name, target.key)
      else if (target)
        await api.switchWorkspace(
          target.id,
          target.accountId,
          intents.keyFor('switch:' + target.accountId + ':' + target.id),
        )
      else return api.signOut(intents.keyFor('signOut'))
    },
    onSuccess: (step, target) => {
      if (target && 'id' in target) intents.clear('switch:' + target.accountId + ':' + target.id)
      else if (!target) intents.clear('signOut')
      if (step?.url) return location.replace(step.url)
      if (step?.action) {
        const form = logoutForm?.current
        if (form) {
          form.action = step.action
          form.submit()
        }
        return
      }
      return refresh()
    },
  })
}

function useWorkspaceData(scope: string, workspace: string, active: string) {
  const bots = useQuery({
    queryKey: [scope, 'bots'],
    queryFn: ({ signal }) => api.bots(workspace, signal),
  })
  const environments = useQuery({
    queryKey: [scope, 'environments'],
    queryFn: ({ signal }) => api.environments(workspace, signal),
  })
  const list = bots.error ? [] : (bots.data ?? [])
  const envs = environments.error ? [] : (environments.data?.environments ?? [])
  const homeBot = list.find((b) => b.coordinator) ?? list[0]
  const bot = active === 'home' ? homeBot : list.find((b) => 'bot:' + b.id === active)
  const threadId = active.startsWith('thread:') ? active.slice(7) : undefined
  const chatKey = bot ? 'bot:' + bot.id : active
  useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  useQuery({ queryKey: [scope, 'directory', undefined], enabled: false, notifyOnChangeProps: ['data'] })
  return { bots, environments, list, envs, homeBot, bot, threadId, chatKey }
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
  setSettingsNavSeq: React.Dispatch<React.SetStateAction<number>>,
  setSideRequest: React.Dispatch<React.SetStateAction<{ seq: number; target: string } | undefined>>,
  defaultEnvironmentId?: string,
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
    [active],
  )
  const select = openView(selection, (view) => {
    close()
    void navigate({ to: '/', search: { view } })
  })
  const openSide = openView(selection, (view) => {
    close()
    setSideRequest((prev) => ({ seq: (prev?.seq ?? 0) + 1, target: view }))
  })
  const edit = createDraftEditor(setDrafts)
  const createThread = (environmentId?: string | null) => {
    const view = 'new:' + crypto.randomUUID()
    const targetEnv = environmentId === undefined ? defaultEnvironmentId : (environmentId ?? undefined)
    if (targetEnv) edit(view)({ environmentId: targetEnv })
    void select(view)
  }
  const duplicateTab = () => {
    const view = 'new:' + crypto.randomUUID()
    if ((active === 'new' || active.startsWith('new:')) && drafts[active])
      edit(view)({ ...drafts[active], submissionId: undefined })
    void select(view)
  }
  const openSettingsTarget = (section: string) => {
    close()
    setSettingsNavSeq((n) => n + 1)
    void navigate({ to: '/', search: { view: 'settings', section } })
  }
  const menuContext = {
    tabs: tabState.tabs,
    active,
    recent: tabState.recent,
    select,
    replace: tabState.replace,
    createThread,
    duplicateTab,
    copyCurrentUrl: () => copyUrlToClipboard(serverLink(router.state.location.publicHref)),
    openSettings: () => void select('settings'),
    openDevices: () => openSettingsTarget('computers'),
    historyBack: () => window.history.back(),
    historyForward: () => window.history.forward(),
  }
  return {
    selection,
    select,
    openSide,
    edit,
    createThread,
    openSettingsSection: (section: CommandSettingsSectionId) => openSettingsTarget(section),
    menuContext,
  }
}

function createFactoryNavHandlers({
  drafts,
  actions,
  setActiveFactoryId,
  setRunsSearchFocusSeq,
}: {
  drafts: Drafts
  actions: ReturnType<typeof useWorkspaceActions>
  setActiveFactoryId: (next: string) => void
  setRunsSearchFocusSeq: React.Dispatch<React.SetStateAction<number>>
}) {
  const hasNewDraft = Boolean(drafts.new?.text || drafts.new?.image || drafts.new?.pendingStart)
  const startThread = () => {
    if (hasNewDraft) return actions.createThread()
    if (drafts.new?.createdThreadId) actions.edit('new')({ createdThreadId: undefined })
    return actions.select('new')
  }
  const selectHome = () => {
    setActiveFactoryId('all')
    void actions.select('inbox')
  }
  const selectFactory = (botId: string) => {
    if (botId === 'all' || botId === 'home') return selectHome()
    setActiveFactoryId(botId)
    if (
      !hasNewDraft &&
      (drafts.new?.environmentId || drafts.new?.repositoryKey || drafts.new?.createdThreadId)
    )
      actions.edit('new')({ environmentId: undefined, repositoryKey: undefined, createdThreadId: undefined })
    void actions.select('bot:' + botId)
  }
  const openRunsSearch = () => {
    setRunsSearchFocusSeq((n) => n + 1)
    void actions.select('threads')
  }
  return { startThread, selectHome, selectFactory, openRunsSearch }
}

export function useWorkspaceController({
  scope,
  account,
  preferences,
  drafts,
  setDrafts,
  tabState,
}: WorkspaceControllerArgs) {
  const client = useQueryClient()
  const workspace = account.workspace.id
  const { active, tabs, recent, replace } = tabState
  const data = useWorkspaceData(scope, workspace, active)
  const factory = useActiveFactory(scope, data.list, data.bots.isPending, data.homeBot)
  const [modal, setModal] = useState<WorkspaceModal>()
  const [settingsNavSeq, setSettingsNavSeq] = useState(0)
  const [runsSearchFocusSeq, setRunsSearchFocusSeq] = useState(0)
  const [workspaceIntentKey, setWorkspaceIntentKey] = useState(() => crypto.randomUUID())
  const [sideRequest, setSideRequest] = useState<{ seq: number; target: string }>()
  const [connection, connect] = useState<Connection>('connecting')
  const narrow = useMedia('(max-width: 767px)')
  const close = () => setModal(undefined)
  const navigation = useSidebarPreference(scope, narrow, () => setModal('nav'))

  useReportZone(scope)
  useWorkspaceLiveSync(scope, account, client, connect)

  const logoutForm = useRef<HTMLFormElement>(null)
  const session = useWorkspaceSession(client, { close, logoutForm })
  const factoryEnvId =
    factory.activeFactoryBot?.environmentId &&
    data.envs.some((env) => env.id === factory.activeFactoryBot?.environmentId)
      ? factory.activeFactoryBot.environmentId
      : undefined
  const actions = useWorkspaceActions(
    tabState,
    drafts,
    setDrafts,
    close,
    setSettingsNavSeq,
    setSideRequest,
    factoryEnvId,
  )
  const factoryNav = createFactoryNavHandlers({
    drafts,
    actions,
    setActiveFactoryId: factory.setActiveFactoryId,
    setRunsSearchFocusSeq,
  })
  const toggleTheme = () =>
    preferences.setTheme(
      preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark) ? 'light' : 'dark',
    )
  const openCreateWorkspace = () => {
    session.reset()
    setWorkspaceIntentKey(crypto.randomUUID())
    setModal('workspace')
  }
  const title = (view: string) => resolveViewTitle(view, drafts, data.homeBot, data.list, scope, client)

  useWorkspaceShortcuts({
    toggleSidebar: navigation.toggleSidebar,
    openSettings: actions.menuContext.openSettings,
    createThread: actions.createThread,
    select: actions.select,
    validView,
    onMenuCommand: (command) => dispatchDesktopMenuCommand(command, actions.menuContext),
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
    workspace,
    ...data,
    ...factory,
    shortcuts: preferences.shortcuts,
    active,
    tabs,
    recent,
    replace,
    modal,
    setModal,
    close,
    settingsNavSeq,
    runsSearchFocusSeq,
    workspaceIntentKey,
    setWorkspaceIntentKey,
    sideRequest,
    ...navigation,
    connection,
    narrow,
    selection: actions.selection,
    select: actions.select,
    openSide: actions.openSide,
    session,
    logoutForm,
    draft: drafts[data.chatKey] ?? SEED_DRAFT,
    edit: actions.edit,
    createThread: actions.createThread,
    ...factoryNav,
    toggleTheme,
    openSettingsSection: actions.openSettingsSection,
    openCreateWorkspace,
    title,
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>
