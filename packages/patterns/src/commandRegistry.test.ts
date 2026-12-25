import { describe, expect, it, vi } from 'vitest'
import {
  commandRegistry,
  filterCommands,
  formatCompactShortcut,
  groupCommands,
  matchCommand,
  type CommandSettingsSectionId,
} from './commandRegistry'
import { isImeComposingKey } from './CommandPalette'

function createFixture() {
  const createThread = vi.fn()
  const toggleSidebar = vi.fn()
  const toggleTheme = vi.fn()
  const openSettings = vi.fn()
  const openView = vi.fn()
  const openSettingsSection = vi.fn<(section: CommandSettingsSectionId) => void>()
  const openThread = vi.fn()

  const items = commandRegistry({
    actions: {
      createThread,
      toggleSidebar,
      toggleTheme,
      openSettings,
      openView,
      openSettingsSection,
      openThread,
    },
    shortcuts: {
      'task.create': 'KeyC',
      'sidebar.toggle': 'Mod+KeyB',
      'theme.toggle': 'KeyD',
      'settings.open': 'Mod+Comma',
    },
    dark: false,
    bots: [
      { id: '00000000-0000-4000-8000-000000000001', name: 'Coordinator', coordinator: true },
      { id: '00000000-0000-4000-8000-000000000002', name: '发布守卫 Bot', coordinator: false },
    ],
    tabs: [
      { id: 'home', label: 'Coordinator' },
      { id: 'thread:00000000-0000-4000-8000-000000000010', label: '校对文档' },
      { id: 'new:00000000-0000-4000-8000-000000000011', label: '重构命令面板' },
    ],
    threads: [
      {
        directoryId: 'dir-1',
        threadId: '00000000-0000-4000-8000-000000000010',
        title: '校对文档',
        state: 'idle',
      },
      {
        directoryId: 'dir-2',
        threadId: '00000000-0000-4000-8000-000000000012',
        title: '修复构建超时',
        state: 'working',
      },
    ],
  })

  return {
    items,
    spies: {
      createThread,
      toggleSidebar,
      toggleTheme,
      openSettings,
      openView,
      openSettingsSection,
      openThread,
    },
  }
}

describe('commandRegistry', () => {
  it('assembles all 4 canonical Capy command groups with deduplicated bots, tabs, and threads', () => {
    const { items } = createFixture()
    const groups = groupCommands(items)
    expect(groups.map((g) => g.id)).toEqual(['actions', 'navigation', 'settings', 'recent'])

    expect(groups[0].items.map((i) => i.id)).toEqual([
      'action:create-thread',
      'action:toggle-sidebar',
      'action:toggle-theme',
      'action:open-settings',
    ])

    expect(groups[1].items.map((i) => i.id)).toEqual([
      'nav:suggestions',
      'nav:tasks',
      'nav:pulls',
      'nav:threads',
      'nav:automations',
      'nav:environments',
    ])

    expect(groups[2].items.map((i) => i.id)).toEqual([
      'settings:appearance',
      'settings:shortcuts',
      'settings:models',
      'settings:billing',
      'settings:skills-mcp',
      'settings:integrations',
      'settings:members',
      'settings:bots',
    ])

    // Deduplicates 'home' (already represented by Coordinator bot) and 'thread:...010' (already open as tab)
    expect(groups[3].items.map((i) => i.id)).toEqual([
      'bot:00000000-0000-4000-8000-000000000001',
      'bot:00000000-0000-4000-8000-000000000002',
      'tab:thread:00000000-0000-4000-8000-000000000010',
      'tab:new:00000000-0000-4000-8000-000000000011',
      'thread:dir-2',
    ])
  })

  it('wires every action, navigation, settings L2/L3 deep link, bot, tab, and thread callback', () => {
    const { items, spies } = createFixture()
    const byId = new Map(items.map((item) => [item.id, item]))

    byId.get('action:create-thread')?.run()
    expect(spies.createThread).toHaveBeenCalledTimes(1)

    byId.get('action:toggle-sidebar')?.run()
    expect(spies.toggleSidebar).toHaveBeenCalledTimes(1)

    byId.get('action:toggle-theme')?.run()
    expect(spies.toggleTheme).toHaveBeenCalledTimes(1)

    byId.get('action:open-settings')?.run()
    expect(spies.openSettings).toHaveBeenCalledTimes(1)

    byId.get('nav:pulls')?.run()
    expect(spies.openView).toHaveBeenCalledWith('pulls')

    byId.get('settings:appearance')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('appearance')

    byId.get('settings:billing')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('billing')

    byId.get('settings:skills-mcp')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('skills-mcp')

    byId.get('bot:00000000-0000-4000-8000-000000000001')?.run()
    expect(spies.openView).toHaveBeenCalledWith('home')

    byId.get('bot:00000000-0000-4000-8000-000000000002')?.run()
    expect(spies.openView).toHaveBeenCalledWith('bot:00000000-0000-4000-8000-000000000002')

    byId.get('thread:dir-2')?.run()
    expect(spies.openThread).toHaveBeenCalledWith(
      expect.objectContaining({ directoryId: 'dir-2', title: '修复构建超时' }),
    )
  })

  it('supports Chinese, English, keyword, multi-token, and fuzzy subsequence matching', () => {
    const { items } = createFixture()

    expect(filterCommands(items, '')).toHaveLength(items.length)
    expect(filterCommands(items, '外观')[0]?.id).toBe('settings:appearance')
    expect(filterCommands(items, 'billing')[0]?.id).toBe('settings:billing')
    expect(filterCommands(items, 'mcp')[0]?.id).toBe('settings:skills-mcp')
    expect(filterCommands(items, 'diff')[0]?.id).toBe('settings:appearance')
    expect(filterCommands(items, 'theme').map((i) => i.id)).toEqual(
      expect.arrayContaining(['action:toggle-theme', 'settings:appearance']),
    )
    expect(filterCommands(items, 'dark').map((i) => i.id)).toEqual(
      expect.arrayContaining(['action:toggle-theme', 'settings:appearance']),
    )
    expect(filterCommands(items, '校对文档')[0]?.id).toBe('tab:thread:00000000-0000-4000-8000-000000000010')
    expect(filterCommands(items, '修复构建')[0]?.id).toBe('thread:dir-2')
    expect(filterCommands(items, 'blng').map((i) => i.id)).toContain('settings:billing')
    expect(filterCommands(items, '外观 个人')[0]?.id).toBe('settings:appearance')
    expect(filterCommands(items, 'nonexistent-xyz')).toEqual([])

    const appearance = items.find((i) => i.id === 'settings:appearance')!
    expect(matchCommand(appearance, '外观')).toBeGreaterThan(matchCommand(appearance, 'diff'))
  })

  it('formats compact shortcut badges cleanly and detects IME composing events', () => {
    expect(formatCompactShortcut('Mod+KeyK')).toBe('⌘K')
    expect(formatCompactShortcut('Mod+KeyB')).toBe('⌘B')
    expect(formatCompactShortcut('Mod+Comma')).toBe('⌘,')
    expect(formatCompactShortcut('Alt+Shift+Digit2')).toBe('⌥⇧2')
    expect(formatCompactShortcut('')).toBeUndefined()
    expect(formatCompactShortcut(undefined)).toBeUndefined()

    expect(isImeComposingKey({ isComposing: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ isComposing: false, keyCode: 229 })).toBe(true)
    expect(isImeComposingKey({ defaultPrevented: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ repeat: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ shiftKey: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ ctrlKey: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ metaKey: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ altKey: true, keyCode: 13 })).toBe(true)
    expect(isImeComposingKey({ isComposing: false, keyCode: 13 })).toBe(false)
  })
})
