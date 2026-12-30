import { useEffect, useRef, useState } from 'react'
import { useSearch } from '@tanstack/react-router'
import { selectedScope, carriesFactory } from './workspaceRoutes'
import type { QueryClient } from '@tanstack/react-query'
import { i18n } from '@mikka/i18n'
import {
  onDesktopThreadClick,
  selectedWebServer,
  updateDesktopTray,
  type Bot,
  type DesktopMenuCommand,
  type Detail,
  type ThreadRow,
} from '@mikka/client'
import type { Draft } from './Composer'
import { pages } from './commandRegistryBuilders'
import { linkId, matchesShortcut, SHORTCUT_ACTIONS, type PersonalPreferencesController } from './controls'

export function workspaceDestination(workspaceId: unknown, label: string, current: string) {
  if (workspaceId === undefined) return
  // Only the issuing site may resolve a linked workspace. Null blocks ambiguous links.
  const id = typeof workspaceId === 'string' && !selectedWebServer() ? workspaceId.toLowerCase() : null
  if (id !== current) return { id, label }
}

export function copyUrlToClipboard(url: string) {
  void navigator.clipboard?.writeText(url).catch(() => {
    // boundary-fallback: clipboard write may be denied when window lacks focus or permission
  })
}

export function resolveViewTitle(
  view: string,
  drafts: Record<string, Draft>,
  homeBot: { name: string } | undefined,
  list: { id: string; name: string }[],
  scope: string,
  client: QueryClient,
  threadTitles?: Record<string, string>,
) {
  const t = i18n.getFixedT(null, 'shell')
  if (view === 'new' || view.startsWith('new:'))
    return drafts[view]?.text.trim().slice(0, 60) || t('New chat')
  if (view === 'settings') return t('Settings')
  const page = pages.find(([key]) => key === view)
  if (page) return t(page[1])
  if (view === 'home') return homeBot?.name ?? t('Bot')
  if (view.startsWith('bot:')) return list.find((b) => 'bot:' + b.id === view)?.name ?? t('Bot')
  const threadId = view.slice(7)
  const history = client.getQueryState<Detail>([scope, 'thread', threadId])
  if (history?.status === 'error') return t('Work thread')
  if (history?.status === 'success' && history.data?.thread.detail.name)
    return history.data.thread.detail.name
  if (threadTitles) return threadTitles[threadId] || t('Work thread')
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

export type DesktopMenuContext = {
  tabs: string[]
  active: string
  recent?: string
  select: (view: string) => Promise<void>
  replace: (remaining: string[], next: string) => Promise<void>
  createThread: () => void
  duplicateTab: () => void
  copyCurrentUrl: () => void
  openSettings: () => void
  openDevices: () => void
  historyBack: () => void
  historyForward: () => void
}

export function readStorage(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
    return null
  }
}

export function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
  }
}

export function useSidebarPreference(scope: string, narrow: boolean, openNav: () => void) {
  const sidebarButton = useRef<HTMLButtonElement>(null)
  const [sidebar, setSidebar] = useState(() => readStorage(scope + ':sidebar') !== 'closed')
  function toggleSidebar() {
    if (narrow) return openNav()
    if (document.activeElement === sidebarButton.current)
      requestAnimationFrame(() => sidebarButton.current?.focus())
    setSidebar(!sidebar)
    writeStorage(scope + ':sidebar', sidebar ? 'closed' : 'open')
  }
  return { sidebar, toggleSidebar, sidebarButton }
}

export function validView(view: unknown): view is string {
  if (typeof view !== 'string') return false
  if (view === 'home' || view === 'settings' || pages.some(([key]) => key === view)) return true
  const colon = view.indexOf(':')
  return ['thread', 'bot', 'new'].includes(view.slice(0, colon)) && !!linkId(view.slice(colon + 1))
}

export function restoreWorkspaceTabs(scope: string) {
  try {
    const saved = JSON.parse(readStorage(scope) ?? 'null')
    if (Array.isArray(saved?.tabs) && saved.tabs.every(validView) && validView(saved.active))
      return {
        restored: true,
        active: saved.active as string,
        tabs: [...new Set<string>(saved.tabs)],
        locations: saved.locations as Record<string, Record<string, unknown>> | undefined,
      }
  } catch {
    // boundary-fallback: browser localStorage may contain corrupt workspace tab JSON
  }
  const storedFactory = readStorage(scope + ':factory')
  const initial = storedFactory === 'home' || storedFactory === 'all' ? 'inbox' : 'home'
  return { restored: false, active: initial, tabs: [initial] }
}

export function resolveActiveFactory(
  stored: string | null,
  list: readonly Bot[],
  pending: boolean,
  homeBot?: Bot,
  view?: string,
  boundFactory?: string | null,
) {
  if (
    view?.startsWith('thread:') ||
    ((view === 'new' || view?.startsWith('new:')) && boundFactory !== undefined)
  ) {
    const bot = list.find((entry) => entry.id === boundFactory)
    return {
      activeFactoryId: bot?.id ?? 'all',
      activeFactoryBot: bot,
      factoryResolving: boundFactory === undefined || (boundFactory !== null && pending),
    }
  }
  const chatId = view === 'home' ? homeBot?.id : view?.startsWith('bot:') ? view.slice(4) : undefined
  if (chatId || (pending && view === 'home')) {
    const bot = list.find((entry) => entry.id === chatId)
    return { activeFactoryId: bot?.id ?? 'all', activeFactoryBot: bot, factoryResolving: pending }
  }
  const isHome = stored === 'home' || stored === 'all'
  const factoryResolving = !isHome && pending
  if (isHome) return { activeFactoryId: 'all', activeFactoryBot: undefined, factoryResolving }
  const matched = stored ? list.find((b) => b.id === stored) : undefined
  if (matched) return { activeFactoryId: matched.id, activeFactoryBot: matched, factoryResolving }
  if (homeBot) return { activeFactoryId: homeBot.id, activeFactoryBot: homeBot, factoryResolving }
  return { activeFactoryId: 'all', activeFactoryBot: undefined, factoryResolving }
}

export function resolveDefaultView(
  storedFactory: string | null,
  list: readonly Bot[],
  botsResolved: boolean,
  homeBot?: Bot,
) {
  if (storedFactory === 'home' || storedFactory === 'all') return 'inbox'
  if (!botsResolved) return 'home'
  if (storedFactory) {
    const matched = list.find((b) => b.id === storedFactory)
    if (matched) return homeBot && matched.id === homeBot.id ? 'home' : 'bot:' + matched.id
  }
  return homeBot ? 'home' : 'inbox'
}

export function projectSessionTabs({
  settled,
  explicitView,
  landingView,
  storedFactory,
  bots,
  botsResolved,
  homeBot,
  order,
  closed,
}: {
  settled: boolean
  explicitView?: string
  landingView: string
  storedFactory: string | null
  bots: readonly Bot[]
  botsResolved: boolean
  homeBot?: Bot
  order: readonly string[]
  closed: readonly string[]
}) {
  const defaultLand = !settled && !explicitView
  const defaultView = resolveDefaultView(storedFactory, bots, botsResolved, homeBot)
  const rawActive = explicitView ?? (defaultLand ? defaultView : landingView)
  const homeBotView = homeBot ? 'bot:' + homeBot.id : undefined
  const baseOrder = defaultLand ? [defaultView] : order
  const projected = projectWorkspaceTabs(baseOrder, rawActive, closed, homeBotView)
  const canPersist = !defaultLand || botsResolved || storedFactory === 'home' || storedFactory === 'all'
  return { ...projected, defaultLand, defaultView, rawActive, homeBotView, canPersist }
}

export function useActiveFactory(
  scope: string,
  list: Bot[],
  pending: boolean,
  view: string,
  homeBot?: Bot,
  boundFactory?: string | null,
) {
  const [stored, setStored] = useState<string | null>(() => readStorage(scope + ':factory'))
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const entry = carriesFactory(view) ? selectedScope(search.factory) : undefined
  const pinned =
    view.startsWith('thread:') || ((view === 'new' || view.startsWith('new:')) && boundFactory !== undefined)
  const missing = !pinned && entry !== undefined && entry !== 'home' && !list.some((b) => b.id === entry)
  const resolved = resolveActiveFactory(
    missing ? 'home' : (entry ?? stored),
    list,
    pending,
    homeBot,
    view,
    boundFactory,
  )
  const scoped =
    view === 'home' ||
    view.startsWith('bot:') ||
    view.startsWith('thread:') ||
    ((view === 'new' || view.startsWith('new:')) && boundFactory !== undefined)
  const selected = scoped ? resolved.activeFactoryBot?.id : entry
  useEffect(() => {
    if (!selected || (selected !== 'home' && selected !== resolved.activeFactoryId)) return
    setStored(selected)
    writeStorage(scope + ':factory', selected)
  }, [scope, selected, resolved.activeFactoryId])
  return {
    ...resolved,
    factoryResolving: resolved.factoryResolving || (missing && pending),
    factoryMissing: missing && !pending,
  }
}

export function canonicalView(id: string, homeBotView?: string) {
  return homeBotView && id === homeBotView ? 'home' : id
}

export function projectWorkspaceTabs(
  order: readonly string[],
  rawActive: string,
  closed: readonly string[],
  homeBotView?: string,
) {
  const active = canonicalView(rawActive, homeBotView)
  const normalizedOrder = [...new Set(order.map((id) => canonicalView(id, homeBotView)))]
  const tabs = normalizedOrder.includes(active) ? normalizedOrder : [...normalizedOrder, active]
  const normalizedClosed = [...new Set(closed.map((id) => canonicalView(id, homeBotView)))]
  const recent = normalizedClosed.find((id) => !tabs.includes(id))
  const needsSync =
    normalizedOrder.length !== order.length ||
    normalizedOrder.some((id, index) => id !== order[index]) ||
    !normalizedOrder.includes(active)
  return { tabs, active, recent, needsSync }
}

export function applyWorkspaceTabReplace(
  tabs: readonly string[],
  closed: readonly string[],
  remaining: readonly string[],
  next: string,
  rawActive: string,
  homeBotView?: string,
) {
  const nextCanonical = canonicalView(next, homeBotView)
  const remainingCanonical = [...new Set(remaining.map((id) => canonicalView(id, homeBotView)))]
  const removed = tabs.filter((id) => !remainingCanonical.includes(id))
  const nextClosed = removed.length
    ? [...new Set([...removed, ...closed.map((id) => canonicalView(id, homeBotView))])]
    : [...closed]
  const shouldNavigate = canonicalView(rawActive, homeBotView) !== nextCanonical
  return {
    order: remainingCanonical,
    closed: nextClosed,
    next: nextCanonical,
    shouldNavigate,
  }
}

export function dispatchDesktopMenuCommand(command: DesktopMenuCommand, ctx: DesktopMenuContext) {
  const { tabs, active } = ctx
  const index = tabs.indexOf(active)
  switch (command.type) {
    case 'tab.new':
    case 'thread.new':
      ctx.createThread()
      return
    case 'tab.close':
      if (tabs.length > 1 && index >= 0) {
        void ctx.replace(tabs.toSpliced(index, 1), tabs[index + 1] ?? tabs[index - 1])
      }
      return
    case 'tab.closeOthers':
      if (tabs.length > 1) void ctx.replace([active], active)
      return
    case 'tab.reopen':
      if (ctx.recent) void ctx.select(ctx.recent)
      return
    case 'tab.duplicate':
      ctx.duplicateTab()
      return
    case 'tab.copyUrl':
      ctx.copyCurrentUrl()
      return
    case 'tab.next':
      if (tabs.length > 1 && index >= 0) void ctx.select(tabs[(index + 1) % tabs.length])
      return
    case 'tab.previous':
      if (tabs.length > 1 && index >= 0) void ctx.select(tabs[(index - 1 + tabs.length) % tabs.length])
      return
    case 'tab.select': {
      const target = command.index === 9 ? tabs.at(-1) : tabs[command.index - 1]
      if (target && target !== active) void ctx.select(target)
      return
    }
    case 'history.back':
      ctx.historyBack()
      return
    case 'history.forward':
      ctx.historyForward()
      return
    case 'settings.open':
      ctx.openSettings()
      return
    case 'computer.add':
      ctx.openDevices()
      return
  }
}

export type ShortcutHandlers = {
  toggleSidebar: () => void
  openSettings: () => void
  createThread: () => void
  select: (view: string) => Promise<void>
  validView: (view: unknown) => view is string
  onMenuCommand: (command: DesktopMenuCommand) => void
  busy: boolean
  sidebarHidden: boolean
  toggleTheme: () => void
  openPalette: () => void
  modalOpen: boolean
  paletteOpen: boolean
  shortcuts: PersonalPreferencesController['shortcuts']
}

export function useWorkspaceShortcuts(handlers: ShortcutHandlers) {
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
    const stop = onDesktopThreadClick(
      (view) => {
        if (ref.current.busy) return
        if (view === 'new') ref.current.createThread()
        else if (ref.current.validView(view)) void ref.current.select(view)
      },
      (command) => {
        if (!ref.current.busy && !ref.current.modalOpen) ref.current.onMenuCommand(command)
      },
    )
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      stop?.()
      void updateDesktopTray()
    }
  }, [])
}
