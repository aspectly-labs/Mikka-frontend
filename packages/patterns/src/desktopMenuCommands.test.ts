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

describe('canonicalTabs', () => {
  it('deduplicates bot:<coordinatorId> into the home tab without rewriting its active URL on reorder', async () => {
    const { canonicalTabs } = await import('./desktopMenuCommands')
    const replace = vi.fn(async (_remaining: string[], _next: string) => {})
    const homeBotView = 'bot:00000000-0000-4000-8000-000000000001'
    const base = {
      tabs: ['home', 'new', 'thread:a', homeBotView],
      active: homeBotView,
      recent: homeBotView,
      replace,
      settingsSection: undefined,
      linkedWorkspace: undefined,
      resource: undefined,
    }
    const result = canonicalTabs(base, homeBotView)
    expect(result.tabs).toEqual(['home', 'new', 'thread:a'])
    expect(result.active).toBe('home')
    expect(result.recent).toBeUndefined()

    await result.replace(['new', 'home', 'thread:a'], 'home')
    expect(replace).toHaveBeenLastCalledWith(['new', homeBotView, 'thread:a'], homeBotView)

    await result.replace(['new', 'thread:a'], 'new')
    expect(replace).toHaveBeenLastCalledWith(['new', 'thread:a'], 'new')
  })
})
