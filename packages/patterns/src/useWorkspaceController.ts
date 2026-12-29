import { i18n } from '@mikka/i18n'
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
  type ThreadRow,
} from '@mikka/client'
import type { CommandSettingsSectionId } from './commandRegistry'
import type { Draft } from './Composer'
import {
  linkId,
  linkedResource,
  openView,
  useIntentKey,
  useMedia,
  useReportZone,
  type PersonalPreferencesController,
} from './controls'
import {
  applyWorkspaceTabReplace,
  dispatchDesktopMenuCommand,
  projectWorkspaceTabs,
  readStorage,
  useActiveFactory,
  useSidebarPreference,
  useWorkspaceShortcuts,
  writeStorage,
} from './desktopMenuCommands'
import { useWorkspaceLiveSync } from './liveInvalidation'
import { pages } from './commandRegistryBuilders'
import type { useScheduleActions } from './schedule'

export type Drafts = Record<string, Draft>
export type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>
export type ScheduleActions = ReturnType<typeof useScheduleActions>
type WorkspaceModal = 'account' | 'workspace' | 'bot' | 'environment' | 'nav' | 'palette'

export const SEED_DRAFT: Draft = { text: '' }

function valid(view: unknown): view is string {
  if (typeof view !== 'string') return false
  if (view === 'home' || view === 'settings' || pages.some(([key]) => key === view)) return true
  const colon = view.indexOf(':')
  return ['thread', 'bot', 'new'].includes(view.slice(0, colon)) && !!linkId(view.slice(colon + 1))
}

function restore(scope: string) {
  try {
    const saved = JSON.parse(readStorage(scope) ?? 'null')
    if (Array.isArray(saved?.tabs) && saved.tabs.every(valid) && valid(saved.active))
      return { active: saved.active, tabs: [...new Set<string>(saved.tabs)] }
  } catch {
    // boundary-fallback: browser localStorage may contain corrupt workspace tab JSON
  }
  return { active: 'new', tabs: ['new'] }
}

function workspaceDestination(workspaceId: unknown, label: string, current: string) {
  if (workspaceId === undefined) return
  // Only the issuing site may resolve a linked workspace. Null blocks ambiguous links.
  const id = typeof workspaceId === 'string' && !selectedWebServer() ? workspaceId.toLowerCase() : null
  if (id !== current) return { id, label }
}

export function useWorkspaceTabs(scope: string, workspace: string) {
  const { t } = useTranslation('shell')
  const [initial] = useState(() => restore(scope))
  const pathname = useLocation({ select: (l) => l.pathname })
  const search = useSearch({ strict: false }) as Record<string, unknown> & { section?: string }
  const bots = useQuery<Bot[]>({ queryKey: [scope, 'bots'], enabled: false })
  const homeBot = bots.error ? undefined : (bots.data?.find((b) => b.coordinator) ?? bots.data?.[0])
  const homeBotView = homeBot ? 'bot:' + homeBot.id : undefined
  const settings = pathname.endsWith('/settings')
  const app = search.app === 'slack' ? 'Slack' : search.app === 'github' ? 'GitHub' : undefined
  const plugin = search.section === 'plugins' && !!app
  const integrations = settings && (search.section === 'connections' || search.section === 'integrations')
  const resource = settings || plugin || valid(search.view) ? undefined : linkedResource(search)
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
  const rawActive =
    plugin || settings ? 'settings' : valid(search.view) ? search.view : (resource?.view ?? initial.active)
  const [order, setOrder] = useState(initial.tabs)
  const [closed, setClosed] = useState<string[]>([])
  const { tabs, active, recent, needsSync } = projectWorkspaceTabs(order, rawActive, closed, homeBotView)
  const tabsKey = tabs.join('\0')
  useEffect(() => {
    if (linkedWorkspace !== undefined) return
    const list = tabsKey.split('\0')
    if (needsSync) {
      setOrder(list)
      return
    }
    writeStorage(scope, JSON.stringify({ active, tabs: list }))
  }, [active, tabsKey, needsSync, scope, linkedWorkspace])
  async function replace(remaining: string[], next: string) {
    const result = applyWorkspaceTabReplace(tabs, closed, remaining, next, rawActive, homeBotView)
    if (result.shouldNavigate) await navigate({ to: '/', search: { view: result.next }, replace: true })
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

function resolveViewTitle(
  view: string,
  drafts: Drafts,
  homeBot: { name: string } | undefined,
  list: { id: string; name: string }[],
  scope: string,
  client: QueryClient,
) {
  const t = i18n.getFixedT(null, 'shell')
  if (view === 'new' || view.startsWith('new:'))
    return drafts[view]?.text.trim().slice(0, 60) || t('New thread')
  if (view === 'settings') return t('Settings')
  const page = pages.find(([key]) => key === view)
  if (page) return t(page[1])
  if (view === 'home') return homeBot?.name ?? t('Bot chat')
  if (view.startsWith('bot:')) return list.find((b) => 'bot:' + b.id === view)?.name ?? t('Bot chat')
  const threadId = view.slice(7)
  const history = client.getQueryState<Detail>([scope, 'thread', threadId])
  if (history?.status === 'error') return t('Work thread')
  if (history?.status === 'success' && history.data?.thread.detail.name)
    return history.data.thread.detail.name
  for (const [, data] of client.getQueriesData<{ pages?: { items?: ThreadRow[] }[] }>({
    queryKey: [scope, 'directory'],
  })) {
    for (const pageData of data?.pages ?? []) {
      const match = pageData.items?.find((row) => row.threadId === threadId)
      if (match?.title) return match.title
    }
  }
  return t('Work thread')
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

function copyUrlToClipboard(url: string) {
  void navigator.clipboard?.writeText(url).catch(() => {
    // boundary-fallback: clipboard write may be denied when window lacks focus or permission
  })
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
  const hasNewDraft = Boolean(drafts.new?.text || drafts.new?.image || drafts.new?.pendingStart)
  const startThread = () => {
    if (hasNewDraft) return actions.createThread()
    if (drafts.new?.createdThreadId) actions.edit('new')({ createdThreadId: undefined })
    return actions.select('new')
  }
  const selectFactory = (botId: string, environmentId?: string | null) => {
    factory.setActiveFactoryId(botId)
    const candidate = environmentId ?? data.list.find((b) => b.id === botId)?.environmentId ?? undefined
    const envId = candidate && data.envs.some((env) => env.id === candidate) ? candidate : undefined
    if (hasNewDraft) return actions.createThread(envId ?? null)
    if (drafts.new?.environmentId || drafts.new?.repositoryKey || drafts.new?.createdThreadId)
      actions.edit('new')({ environmentId: undefined, repositoryKey: undefined, createdThreadId: undefined })
    void actions.select('new')
  }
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
    validView: valid,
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
    startThread,
    selectFactory,
    toggleTheme,
    openSettingsSection: actions.openSettingsSection,
    openCreateWorkspace,
    title,
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>
