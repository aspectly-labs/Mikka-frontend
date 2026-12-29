import { useEffect, useRef, useState } from 'react'
import { onDesktopThreadClick, updateDesktopTray, type Bot, type DesktopMenuCommand } from '@mikka/client'
import { matchesShortcut, SHORTCUT_ACTIONS, type PersonalPreferencesController } from './controls'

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

export function useActiveFactory(scope: string, list: Bot[], pending: boolean, homeBot?: Bot) {
  const [stored, setStored] = useState(() => readStorage(scope + ':factory') || 'all')
  const factoryResolving = stored !== 'all' && pending
  const activeFactoryId = stored !== 'all' && list.some((b) => b.id === stored) ? stored : 'all'
  const activeFactoryBot = list.find((b) => b.id === activeFactoryId) ?? homeBot
  const setActiveFactoryId = (next: string) => {
    setStored(next)
    writeStorage(scope + ':factory', next === 'all' ? null : next)
  }
  return { activeFactoryId, activeFactoryBot, factoryResolving, setActiveFactoryId }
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
