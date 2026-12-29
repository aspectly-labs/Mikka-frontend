import { describe, expect, it, vi } from 'vitest'
import { dispatchDesktopMenuCommand, type DesktopMenuContext } from './desktopMenuCommands'

function makeContext(overrides: Partial<DesktopMenuContext> = {}) {
  const ctx: DesktopMenuContext = {
    tabs: ['home', 'thread:a', 'thread:b'],
    active: 'thread:a',
    recent: 'settings',
    select: vi.fn(async () => {}),
    replace: vi.fn(async () => {}),
    createThread: vi.fn(),
    duplicateTab: vi.fn(),
    copyCurrentUrl: vi.fn(),
    openSettings: vi.fn(),
    openDevices: vi.fn(),
    historyBack: vi.fn(),
    historyForward: vi.fn(),
    ...overrides,
  }
  return ctx
}

describe('dispatchDesktopMenuCommand', () => {
  it('routes thread, tab creation, duplicate, copy URL, history, settings, and computer.add commands', () => {
    const ctx = makeContext()
    dispatchDesktopMenuCommand({ type: 'tab.new' }, ctx)
    dispatchDesktopMenuCommand({ type: 'thread.new' }, ctx)
    dispatchDesktopMenuCommand({ type: 'tab.duplicate' }, ctx)
    dispatchDesktopMenuCommand({ type: 'tab.copyUrl' }, ctx)
    dispatchDesktopMenuCommand({ type: 'history.back' }, ctx)
    dispatchDesktopMenuCommand({ type: 'history.forward' }, ctx)
    dispatchDesktopMenuCommand({ type: 'settings.open' }, ctx)
    dispatchDesktopMenuCommand({ type: 'computer.add' }, ctx)

    expect(ctx.createThread).toHaveBeenCalledTimes(2)
    expect(ctx.duplicateTab).toHaveBeenCalledTimes(1)
    expect(ctx.copyCurrentUrl).toHaveBeenCalledTimes(1)
    expect(ctx.historyBack).toHaveBeenCalledTimes(1)
    expect(ctx.historyForward).toHaveBeenCalledTimes(1)
    expect(ctx.openSettings).toHaveBeenCalledTimes(1)
    expect(ctx.openDevices).toHaveBeenCalledTimes(1)
  })

  it('closes active or other tabs safely without closing the final tab', () => {
    const ctx = makeContext({ tabs: ['home', 'thread:a', 'thread:b'], active: 'thread:a' })
    dispatchDesktopMenuCommand({ type: 'tab.close' }, ctx)
    expect(ctx.replace).toHaveBeenCalledWith(['home', 'thread:b'], 'thread:b')

    const lastCtx = makeContext({ tabs: ['home', 'thread:a'], active: 'thread:a' })
    dispatchDesktopMenuCommand({ type: 'tab.close' }, lastCtx)
    expect(lastCtx.replace).toHaveBeenCalledWith(['home'], 'home')

    const single = makeContext({ tabs: ['home'], active: 'home' })
    dispatchDesktopMenuCommand({ type: 'tab.close' }, single)
    dispatchDesktopMenuCommand({ type: 'tab.closeOthers' }, single)
    expect(single.replace).not.toHaveBeenCalled()

    const others = makeContext()
    dispatchDesktopMenuCommand({ type: 'tab.closeOthers' }, others)
    expect(others.replace).toHaveBeenCalledWith(['thread:a'], 'thread:a')
  })

  it('cycles next/previous tabs with wraparound, reopens closed tabs, and handles tab.select 1..9', () => {
    const ctx = makeContext({ tabs: ['home', 'thread:a', 'thread:b'], active: 'thread:b' })
    dispatchDesktopMenuCommand({ type: 'tab.next' }, ctx)
    expect(ctx.select).toHaveBeenLastCalledWith('home')

    const startCtx = makeContext({ tabs: ['home', 'thread:a', 'thread:b'], active: 'home' })
    dispatchDesktopMenuCommand({ type: 'tab.previous' }, startCtx)
    expect(startCtx.select).toHaveBeenLastCalledWith('thread:b')

    dispatchDesktopMenuCommand({ type: 'tab.reopen' }, ctx)
    expect(ctx.select).toHaveBeenLastCalledWith('settings')

    const noRecent = makeContext({ recent: undefined })
    dispatchDesktopMenuCommand({ type: 'tab.reopen' }, noRecent)
    expect(noRecent.select).not.toHaveBeenCalled()

    const selectCtx = makeContext({ tabs: ['home', 'thread:a', 'thread:b', 'tasks'], active: 'home' })
    dispatchDesktopMenuCommand({ type: 'tab.select', index: 1 }, selectCtx)
    expect(selectCtx.select).not.toHaveBeenCalled()
    dispatchDesktopMenuCommand({ type: 'tab.select', index: 2 }, selectCtx)
    expect(selectCtx.select).toHaveBeenLastCalledWith('thread:a')
    dispatchDesktopMenuCommand({ type: 'tab.select', index: 9 }, selectCtx)
    expect(selectCtx.select).toHaveBeenLastCalledWith('tasks')
    dispatchDesktopMenuCommand({ type: 'tab.select', index: 7 }, selectCtx)
    expect(selectCtx.select).toHaveBeenCalledTimes(2)
  })
})

describe('alias-aware workspace tab state (order / closed / recent)', () => {
  const homeBotView = 'bot:00000000-0000-4000-8000-000000000001'

  it('preserves real closed/recent history when home and bot:<coordinatorId> coexist across close and reorder', async () => {
    const { applyWorkspaceTabReplace, projectWorkspaceTabs } = await import('./desktopMenuCommands')

    // Start with home, thread:a, thread:b; close thread:b first.
    let order = ['home', 'thread:a', 'thread:b']
    let closed: string[] = []
    const step1 = applyWorkspaceTabReplace(
      order,
      closed,
      ['home', 'thread:a'],
      'thread:a',
      'thread:b',
      homeBotView,
    )
    order = step1.order
    closed = step1.closed
    expect(order).toEqual(['home', 'thread:a'])
    expect(closed).toEqual(['thread:b'])

    // Open explicit URL /?view=bot:<coordinatorId> while home is already open.
    const proj1 = projectWorkspaceTabs(order, homeBotView, closed, homeBotView)
    expect(proj1).toEqual({
      tabs: ['home', 'thread:a'],
      active: 'home',
      recent: 'thread:b',
      needsSync: false,
    })

    // Drag-reorder tabs while on /?view=bot:<coordinatorId>: closed/recent stay intact, URL does not rewrite.
    const reorder = applyWorkspaceTabReplace(
      proj1.tabs,
      closed,
      ['thread:a', 'home'],
      'home',
      homeBotView,
      homeBotView,
    )
    order = reorder.order
    closed = reorder.closed
    expect(reorder.shouldNavigate).toBe(false)
    expect(closed).toEqual(['thread:b'])
    expect(projectWorkspaceTabs(order, homeBotView, closed, homeBotView).recent).toBe('thread:b')

    // Close sibling thread:a while on /?view=bot:<coordinatorId>: records thread:a, never home or homeBotView.
    const closeSibling = applyWorkspaceTabReplace(order, closed, ['home'], 'home', homeBotView, homeBotView)
    order = closeSibling.order
    closed = closeSibling.closed
    expect(closeSibling.shouldNavigate).toBe(false)
    expect(closed).toEqual(['thread:a', 'thread:b'])
    expect(projectWorkspaceTabs(order, homeBotView, closed, homeBotView).recent).toBe('thread:a')

    // Cold reload before bots loaded: order had both home and homeBotView; once bots resolve, dedupe without corrupting closed.
    const coldProj = projectWorkspaceTabs(
      ['home', homeBotView, 'thread:c'],
      homeBotView,
      ['thread:b'],
      homeBotView,
    )
    expect(coldProj).toEqual({
      tabs: ['home', 'thread:c'],
      active: 'home',
      recent: 'thread:b',
      needsSync: true,
    })

    // Closing home while active on /?view=bot:<coordinatorId> navigates away and records canonical 'home' in closed.
    const closeHome = applyWorkspaceTabReplace(
      coldProj.tabs,
      ['thread:b'],
      ['thread:c'],
      'thread:c',
      homeBotView,
      homeBotView,
    )
    expect(closeHome).toEqual({
      order: ['thread:c'],
      closed: ['home', 'thread:b'],
      next: 'thread:c',
      shouldNavigate: true,
    })
    expect(projectWorkspaceTabs(closeHome.order, 'thread:c', closeHome.closed, homeBotView).recent).toBe(
      'home',
    )
  })
})

describe('reloadOrUpdate (HTTP 426 CTA)', () => {
  it('reloads on web, reloads on Electron resolve-visible and reject, and stays quiet when Electron hides the window', async () => {
    const { reloadOrUpdate } = await import('./controls')
    const reload = vi.fn()
    vi.stubGlobal('location', { protocol: 'https:', host: 'app', reload })
    vi.stubGlobal('window', { location: { reload } })
    vi.stubGlobal('document', { hidden: false })

    // 1. Web: reloads directly without desktop bridge.
    reloadOrUpdate()
    expect(reload).toHaveBeenCalledTimes(1)

    // 2. Electron resolve while window remains visible (dev build or hosted API upgrade): reloads.
    const requireUpdate = vi.fn<() => Promise<void>>().mockResolvedValueOnce(undefined)
    vi.stubGlobal('location', { protocol: 'mikka:', host: 'app', reload })
    vi.stubGlobal('window', { location: { reload }, mikka: { app: { requireUpdate } } })
    reloadOrUpdate()
    await Promise.resolve()
    await Promise.resolve()
    expect(requireUpdate).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledTimes(2)

    // 3. Electron resolve after main hides the window to show the native update gate: does NOT reload.
    requireUpdate.mockImplementationOnce(async () => {
      vi.stubGlobal('document', { hidden: true })
    })
    reloadOrUpdate()
    await Promise.resolve()
    await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(2)

    // 4. Electron reject: falls back to page reload even if hidden state changes.
    vi.stubGlobal('document', { hidden: false })
    requireUpdate.mockRejectedValueOnce(new Error('ipc failed'))
    reloadOrUpdate()
    await Promise.resolve()
    await Promise.resolve()
    expect(reload).toHaveBeenCalledTimes(3)

    vi.unstubAllGlobals()
  })
})

describe('readStorage / writeStorage boundary fallbacks', () => {
  it('reads, writes, removes keys and degrades safely when localStorage throws', async () => {
    const { readStorage, writeStorage } = await import('./desktopMenuCommands')
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value)
      },
      removeItem: (key: string) => {
        store.delete(key)
      },
    })

    expect(readStorage('scope:factory')).toBeNull()
    writeStorage('scope:factory', 'bot-1')
    expect(readStorage('scope:factory')).toBe('bot-1')
    writeStorage('scope:factory', null)
    expect(readStorage('scope:factory')).toBeNull()

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    })
    expect(readStorage('scope:factory')).toBeNull()
    expect(() => writeStorage('scope:factory', 'bot-1')).not.toThrow()
    expect(() => writeStorage('scope:factory', null)).not.toThrow()
    vi.unstubAllGlobals()
  })
})

describe('resolveActiveFactory and resolveDefaultView (Home -> inbox, Factory -> Bot Chat, B5 reload gating)', () => {
  const coordinator = { id: 'bot-coord', name: 'Coordinator', coordinator: true, environmentId: null }
  const release = { id: 'bot-release', name: 'Release', coordinator: false, environmentId: 'env-1' }

  it('resolves the active Bot Chat before a saved selection, including aliases, reload and Back', async () => {
    const { resolveActiveFactory } = await import('./desktopMenuCommands')
    const list = [coordinator, release]
    expect(resolveActiveFactory('home', [], true, undefined, 'bot:bot-release').factoryResolving).toBe(true)
    expect(resolveActiveFactory('home', list, false, coordinator, 'bot:bot-release').activeFactoryBot).toBe(
      release,
    )
    expect(resolveActiveFactory('bot-release', list, false, coordinator, 'home').activeFactoryBot).toBe(
      coordinator,
    )
    expect(resolveActiveFactory('home', list, false, coordinator, 'inbox').activeFactoryId).toBe('all')
    expect(resolveActiveFactory('bot-release', list, false, coordinator, 'factory').activeFactoryBot).toBe(
      release,
    )
  })

  it('keeps deep links and drafts in the owning Factory regardless of the last selected chat', async () => {
    const { resolveActiveFactory } = await import('./desktopMenuCommands')
    const resolve = (view: string, owner?: string | null) =>
      resolveActiveFactory(coordinator.id, [coordinator, release], false, coordinator, view, owner)
    expect(resolve('thread:issue').factoryResolving).toBe(true)
    expect(resolve('thread:issue', release.id).activeFactoryBot).toBe(release)
    expect(resolve('thread:issue', null).activeFactoryId).toBe('all')
    expect(resolve('thread:issue', 'unavailable').activeFactoryId).toBe('all')
    expect(resolve('new:note', release.id).activeFactoryBot).toBe(release)
    expect(resolve('new', null).activeFactoryId).toBe('all')
    expect(resolve('new').activeFactoryBot).toBe(coordinator)
  })

  it('defaults to primary Factory Bot Chat when bots exist and Inbox on Home or zero bots', async () => {
    const { resolveActiveFactory, resolveDefaultView } = await import('./desktopMenuCommands')

    // Pending initial load gates directory query (B5)
    expect(resolveActiveFactory(null, [], true, undefined)).toEqual({
      activeFactoryId: 'all',
      activeFactoryBot: undefined,
      factoryResolving: true,
    })
    // Resolved with bots -> selects homeBot and lands on 'home' (Bot Chat)
    expect(resolveActiveFactory(null, [coordinator, release], false, coordinator)).toEqual({
      activeFactoryId: 'bot-coord',
      activeFactoryBot: coordinator,
      factoryResolving: false,
    })
    expect(resolveDefaultView(null, [coordinator, release], true, coordinator)).toBe('home')

    // Resolved with zero bots -> falls back to Home ('all') and lands on 'inbox'
    expect(resolveActiveFactory(null, [], false, undefined)).toEqual({
      activeFactoryId: 'all',
      activeFactoryBot: undefined,
      factoryResolving: false,
    })
    expect(resolveDefaultView(null, [], true, undefined)).toBe('inbox')

    // Explicit Home ('home') never waits on bots and lands on 'inbox'
    expect(resolveActiveFactory('home', [], true, undefined)).toEqual({
      activeFactoryId: 'all',
      activeFactoryBot: undefined,
      factoryResolving: false,
    })
    expect(resolveDefaultView('home', [coordinator, release], true, coordinator)).toBe('inbox')

    // Explicit secondary Factory gates on reload while pending, then lands on bot:<id>
    expect(resolveActiveFactory('bot-release', [], true, undefined).factoryResolving).toBe(true)
    expect(resolveActiveFactory('bot-release', [coordinator, release], false, coordinator)).toEqual({
      activeFactoryId: 'bot-release',
      activeFactoryBot: release,
      factoryResolving: false,
    })
    expect(resolveDefaultView('bot-release', [coordinator, release], true, coordinator)).toBe(
      'bot:bot-release',
    )

    // Deleted saved Factory gracefully falls back to homeBot -> 'home'
    expect(resolveActiveFactory('bot-gone', [coordinator], false, coordinator).activeFactoryId).toBe(
      'bot-coord',
    )
    expect(resolveDefaultView('bot-gone', [coordinator], true, coordinator)).toBe('home')
  })

  it('preserves first-session open tabs when navigating back to / after settling (V2-B1)', async () => {
    const { projectSessionTabs } = await import('./desktopMenuCommands')

    // 1. Fresh session resolves default landing to Coordinator ('home')
    const initial = projectSessionTabs({
      settled: false,
      explicitView: undefined,
      landingView: 'home',
      storedFactory: null,
      bots: [coordinator, release],
      botsResolved: true,
      homeBot: coordinator,
      order: ['home'],
      closed: [],
    })
    expect(initial.tabs).toEqual(['home'])
    expect(initial.active).toBe('home')
    expect(initial.canPersist).toBe(true)

    // 2. Settled session opens 'tasks' and 'threads' tabs
    const afterTasks = projectSessionTabs({
      settled: true,
      explicitView: 'tasks',
      landingView: initial.defaultView,
      storedFactory: null,
      bots: [coordinator, release],
      botsResolved: true,
      homeBot: coordinator,
      order: initial.tabs,
      closed: [],
    })
    expect(afterTasks.tabs).toEqual(['home', 'tasks'])

    const afterThreads = projectSessionTabs({
      settled: true,
      explicitView: 'threads',
      landingView: initial.defaultView,
      storedFactory: null,
      bots: [coordinator, release],
      botsResolved: true,
      homeBot: coordinator,
      order: afterTasks.tabs,
      closed: [],
    })
    expect(afterThreads.tabs).toEqual(['home', 'tasks', 'threads'])

    // 3. Browser Back to `/` (no explicit ?view=) MUST preserve all open tabs
    const backAtRoot = projectSessionTabs({
      settled: true,
      explicitView: undefined,
      landingView: initial.defaultView,
      storedFactory: null,
      bots: [coordinator, release],
      botsResolved: true,
      homeBot: coordinator,
      order: afterThreads.tabs,
      closed: [],
    })
    expect(backAtRoot.tabs).toEqual(['home', 'tasks', 'threads'])
    expect(backAtRoot.active).toBe('home')

    // 4. Zero-bots fresh session settles on 'inbox' and also preserves open tabs on Back to `/`
    const zeroInit = projectSessionTabs({
      settled: false,
      explicitView: undefined,
      landingView: 'home',
      storedFactory: null,
      bots: [],
      botsResolved: true,
      homeBot: undefined,
      order: ['home'],
      closed: [],
    })
    expect(zeroInit.tabs).toEqual(['inbox'])
    const zeroBack = projectSessionTabs({
      settled: true,
      explicitView: undefined,
      landingView: zeroInit.defaultView,
      storedFactory: null,
      bots: [],
      botsResolved: true,
      homeBot: undefined,
      order: ['inbox', 'tasks'],
      closed: [],
    })
    expect(zeroBack.tabs).toEqual(['inbox', 'tasks'])
    expect(zeroBack.active).toBe('inbox')
  })

  it('resolves Thread-only tab titles in en and zh-CN with zero Run terminology', async () => {
    const { i18n } = await import('@mikka/i18n')
    const { QueryClient } = await import('@tanstack/react-query')
    const { resolveViewTitle } = await import('./desktopMenuCommands')
    const client = new QueryClient()

    await i18n.changeLanguage('en')
    expect(resolveViewTitle('new', {}, undefined, [], 's', client)).toBe('New thread')
    expect(resolveViewTitle('new:draft-1', {}, undefined, [], 's', client)).toBe('New thread')
    expect(resolveViewTitle('threads', {}, undefined, [], 's', client)).toBe('Threads')
    expect(resolveViewTitle('pulls', {}, undefined, [], 's', client)).toBe('Pull requests')

    await i18n.changeLanguage('zh-CN')
    expect(resolveViewTitle('new', {}, undefined, [], 's', client)).toBe('新建线程')
    expect(resolveViewTitle('threads', {}, undefined, [], 's', client)).toBe('线程')
    expect(resolveViewTitle('pulls', {}, undefined, [], 's', client)).toBe('PR')
  })
})
