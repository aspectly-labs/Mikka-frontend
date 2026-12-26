import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import {
  api,
  selectedWebServer,
  onDesktopThreadClick,
  updateDesktopTray,
  watchWorkspace,
  type Account,
  type Connection,
  type Detail,
} from '@mikka/client'
import type { CommandSettingsSectionId } from './commandRegistry'
import type { Draft } from './Composer'
import {
  matchesShortcut,
  openView,
  SHORTCUT_ACTIONS,
  useIntentKey,
  useMedia,
  useReportZone,
  type PersonalPreferencesController,
} from './controls'
import { shouldInvalidateWorkspaceQuery } from './liveInvalidation'
import { pages } from './NavigationSidebar'
import type { useScheduleActions } from './schedule'

export type Drafts = Record<string, Draft>
export type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>
export type ScheduleActions = ReturnType<typeof useScheduleActions>
type WorkspaceModal = 'account' | 'workspace' | 'bot' | 'environment' | 'nav' | 'palette'

export const SEED_DRAFT: Draft = { text: '' }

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
    // boundary-fallback: browser localStorage may be blocked or contain corrupt workspace tab JSON
  }
  return { active: 'home', tabs: ['home'] }
}

function workspaceDestination(workspaceId: unknown, label: string, current: string) {
  if (workspaceId === undefined) return
  // Only the issuing site may resolve a linked workspace. Null blocks ambiguous links.
  const id = typeof workspaceId === 'string' && !selectedWebServer() ? workspaceId.toLowerCase() : null
  if (id !== current) return { id, label }
}

export function useWorkspaceTabs(scope: string, workspace: string) {
  const [initial] = useState(() => restore(scope))
  const pathname = useLocation({ select: (l) => l.pathname })
  const search = useSearch({ strict: false }) as {
    view?: string
    section?: string
    app?: string
    workspace?: unknown
    workspaceId?: unknown
  }
  const settings = pathname.endsWith('/settings')
  const app = search.app === 'slack' ? 'Slack' : search.app === 'github' ? 'GitHub' : undefined
  const plugin = search.section === 'plugins' && !!app
  const integrations = settings && (search.section === 'connections' || search.section === 'integrations')
  const linkedWorkspace =
    settings && search.section === 'billing'
      ? workspaceDestination(search.workspace, '查看账单', workspace)
      : app && (integrations || (plugin && search.app === 'slack'))
        ? workspaceDestination(plugin ? search.workspaceId : search.workspace, '查看 ' + app, workspace)
        : undefined
  const navigate = useNavigate()
  const active = plugin || settings ? 'settings' : valid(search.view) ? search.view : initial.active
  const [order, setOrder] = useState(initial.tabs)
  const [closed, setClosed] = useState<string[]>([])
  const tabs = order.includes(active) ? order : [...order, active]
  const recent = closed.find((id) => !tabs.includes(id))
  useEffect(() => {
    if (linkedWorkspace !== undefined) return
    if (!order.includes(active)) {
      setOrder([...order, active])
      return
    }
    try {
      localStorage.setItem(scope, JSON.stringify({ active, tabs: order }))
    } catch {
      // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
    }
  }, [active, order, scope, linkedWorkspace])
  async function replace(remaining: string[], next: string) {
    if (active !== next) await navigate({ to: '/', search: { view: next }, replace: true })
    const removed = tabs.filter((id) => !remaining.includes(id))
    if (removed.length) {
      setClosed((previous) => [...new Set([...removed, ...previous])])
    }
    setOrder(remaining)
  }
  return {
    tabs,
    active,
    recent,
    replace,
    settingsSection: plugin ? 'integrations' : search.section,
    linkedWorkspace,
  }
}

export type TabState = ReturnType<typeof useWorkspaceTabs>

function useSidebarPreference(scope: string, narrow: boolean, openNav: () => void) {
  const [sidebar, setSidebar] = useState(() => {
    try {
      return localStorage.getItem(scope + ':sidebar') !== 'closed'
    } catch {
      // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
      return true
    }
  })
  function toggleSidebar() {
    if (narrow) return openNav()
    setSidebar(!sidebar)
    try {
      localStorage.setItem(scope + ':sidebar', sidebar ? 'closed' : 'open')
    } catch {
      // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
    }
  }
  return { sidebar, toggleSidebar }
}

function useWorkspaceLiveSync(
  scope: string,
  workspace: string,
  client: QueryClient,
  connect: (status: Connection) => void,
) {
  useEffect(() => {
    return watchWorkspace(
      workspace,
      (events) => {
        void client.invalidateQueries({
          predicate: (query) =>
            shouldInvalidateWorkspaceQuery({
              queryKey: query.queryKey,
              scope,
              workspace,
              events,
              getChat: () => client.getQueryData(query.queryKey),
              getTaskList: () => client.getQueryData([scope, 'tasks']),
              getThreadDetail: (id) => client.getQueryData<Detail>([scope, 'thread', id]),
              findThreadDetailByRun: (id) =>
                client
                  .getQueriesData<Detail>({ queryKey: [scope, 'thread'] })
                  .map(([, data]) => data)
                  .find(
                    (data) =>
                      data?.thread.latestRunId === id ||
                      data?.live?.runs.some((r) => r.workspaceId === workspace && r.id === id),
                  ),
            }),
        })
      },
      connect,
    )
  }, [workspace, scope, client, connect])
}

type ShortcutHandlers = {
  toggleSidebar: () => void
  openSettings: () => void
  createThread: () => void
  select: (view: string) => Promise<void>
  busy: boolean
  sidebarHidden: boolean
  toggleTheme: () => void
  openPalette: () => void
  modalOpen: boolean
  paletteOpen: boolean
  shortcuts: PersonalPreferencesController['shortcuts']
}

function useWorkspaceShortcuts(handlers: ShortcutHandlers) {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    // An unmounted sidebar stops observing its queries. Keep navigation, never private rows.
    if (handlers.sidebarHidden) void updateDesktopTray({ waiting: 0, rows: [], hasMore: true })
  }, [handlers.sidebarHidden])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if (document.documentElement.dataset.recordingShortcut === 'true') return
      const target = event.target as HTMLElement | null
      const inEditable = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
      )
      const current = ref.current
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
    const stop = onDesktopThreadClick((view) => {
      if (ref.current.busy) return
      if (view === 'new') ref.current.createThread()
      else if (valid(view)) void ref.current.select(view)
    })
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      stop?.()
      void updateDesktopTray()
    }
  }, [])
}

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
  if (view.startsWith('new:')) return drafts[view]?.text.trim().slice(0, 60) || '新建线程'
  if (view === 'settings') return '设置'
  const page = pages.find(([key]) => key === view)
  if (page) return page[1]
  if (view === 'home') return homeBot?.name ?? 'Bot 聊天'
  if (view.startsWith('bot:')) return list.find((b) => 'bot:' + b.id === view)?.name ?? 'Bot 聊天'
  const data = client.getQueryData<Detail>([scope, 'thread', view.slice(7)])
  return data?.thread.detail.name || '工作线程'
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

export function useWorkspaceController({
  scope,
  account,
  preferences,
  drafts,
  setDrafts,
  tabState,
}: WorkspaceControllerArgs) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const workspace = account.workspace.id
  const { active } = tabState
  const data = useWorkspaceData(scope, workspace, active)
  const [modal, setModal] = useState<WorkspaceModal>()
  const [settingsNavSeq, setSettingsNavSeq] = useState(0)
  const [workspaceIntentKey, setWorkspaceIntentKey] = useState(() => crypto.randomUUID())
  const [sideRequest, setSideRequest] = useState<{ seq: number; target: string }>()
  const [connection, connect] = useState<Connection>('connecting')
  const narrow = useMedia('(max-width: 767px)')
  const close = () => setModal(undefined)
  const { sidebar, toggleSidebar } = useSidebarPreference(scope, narrow, () => setModal('nav'))

  useReportZone(scope)
  useWorkspaceLiveSync(scope, workspace, client, connect)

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
  const logoutForm = useRef<HTMLFormElement>(null)
  const session = useWorkspaceSession(client, { close, logoutForm })

  function edit(key: string) {
    return (patch: Partial<Draft>, completedId?: string) => {
      setDrafts((prev) => {
        const current = prev[key] ?? SEED_DRAFT
        if (completedId && current.submissionId !== completedId) return prev
        return { ...prev, [key]: { ...current, ...patch } }
      })
    }
  }
  function createThread(environmentId?: string) {
    const view = 'new:' + crypto.randomUUID()
    if (environmentId) edit(view)({ dispatch: { agent: 'codex', cloud: false, environmentId } })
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
  function openCreateWorkspace() {
    session.reset()
    setWorkspaceIntentKey(crypto.randomUUID())
    setModal('workspace')
  }
  const title = (view: string) => resolveViewTitle(view, drafts, data.homeBot, data.list, scope, client)

  useWorkspaceShortcuts({
    toggleSidebar,
    openSettings: () => void select('settings'),
    createThread,
    select,
    busy: session.isPending,
    sidebarHidden: modal === 'account' || ((narrow || !sidebar) && modal !== 'nav'),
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
    active,
    modal,
    setModal,
    close,
    settingsNavSeq,
    workspaceIntentKey,
    setWorkspaceIntentKey,
    sideRequest,
    sidebar,
    toggleSidebar,
    connection,
    narrow,
    selection,
    select,
    openSide,
    session,
    logoutForm,
    draft: drafts[data.chatKey] ?? SEED_DRAFT,
    edit,
    createThread,
    toggleTheme,
    openSettingsSection,
    openCreateWorkspace,
    title,
  }
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>
