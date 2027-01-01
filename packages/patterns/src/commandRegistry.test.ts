import { i18n } from '@mikka/i18n'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { FACTORY_NAV_IDS, HOME_NAV_IDS } from './SidebarHeader'
import { shortcutHint } from './usePersonalPreferences'
import {
  commandRegistry,
  filterCommands,
  groupCommands,
  matchCommand,
  type CommandSettingsSectionId,
} from './commandRegistry'

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})

function createFixture(overrides?: { dark?: boolean; botId?: string }) {
  const createThread = vi.fn()
  const toggleSidebar = vi.fn()
  const toggleTheme = vi.fn()
  const openSettings = vi.fn()
  const openView = vi.fn()
  const selectTab = vi.fn()
  const selectFactory = vi.fn<(botId: string) => void>()
  const openSettingsSection = vi.fn<(section: CommandSettingsSectionId) => void>()

  const items = commandRegistry({
    actions: {
      createThread,
      toggleSidebar,
      toggleTheme,
      openSettings,
      openView,
      selectTab,
      selectFactory,
      openSettingsSection,
    },
    shortcuts: {
      'task.create': 'KeyC',
      'sidebar.toggle': 'Mod+KeyB',
      'theme.toggle': 'KeyD',
      'settings.open': 'Mod+Comma',
    },
    dark: overrides?.dark ?? false,
    botId: overrides?.botId,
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
        threadId: '00000000-0000-4000-8000-000000000010',
        title: '校对文档',
      },
      {
        threadId: '00000000-0000-4000-8000-000000000012',
        title: '修复构建超时',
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
      selectTab,
      selectFactory,
      openSettingsSection,
    },
  }
}

describe('commandRegistry', () => {
  it('assembles all 4 canonical Capy command groups with factories, open tabs, and deduplicated threads', () => {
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
      'nav:inbox',
      'nav:threads',
      'nav:factory',
      'nav:automations',
      'nav:pulls',
      'nav:environments',
      'nav:tasks',
      'nav:suggestions',
    ])

    const factoryFixture = createFixture({ botId: '00000000-0000-4000-8000-000000000001' })
    const factoryNav = groupCommands(factoryFixture.items)[1].items
    expect(factoryNav.map((i) => i.id)).toEqual([
      'nav:bot',
      'nav:inbox',
      'nav:threads',
      'nav:factory',
      'nav:automations',
      'nav:pulls',
      'nav:environments',
      'nav:tasks',
      'nav:suggestions',
    ])
    factoryNav[0]?.run()
    expect(factoryFixture.spies.openView).toHaveBeenCalledWith('bot:00000000-0000-4000-8000-000000000001')

    expect(groups[2].items.map((i) => i.id)).toEqual([
      'settings:appearance',
      'settings:shortcuts',
      'settings:models',
      'settings:billing',
      'settings:skills-mcp',
      'settings:integrations',
      'settings:members',
      'settings:bots',
      'settings:workers',
    ])

    // Keeps open deep-linked tab:home alongside factory items and deduplicates 'thread:...010' (already open as tab)
    expect(groups[3].items.map((i) => i.id)).toEqual([
      'bot:00000000-0000-4000-8000-000000000001',
      'bot:00000000-0000-4000-8000-000000000002',
      'tab:home',
      'tab:thread:00000000-0000-4000-8000-000000000010',
      'tab:new:00000000-0000-4000-8000-000000000011',
      'thread:00000000-0000-4000-8000-000000000012',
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

    byId.get('nav:factory')?.run()
    expect(spies.openView).toHaveBeenCalledWith('factory')

    byId.get('settings:appearance')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('appearance')

    byId.get('settings:billing')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('billing')

    byId.get('settings:skills-mcp')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('skills-mcp')

    byId.get('settings:workers')?.run()
    expect(spies.openSettingsSection).toHaveBeenCalledWith('workers')

    byId.get('bot:00000000-0000-4000-8000-000000000001')?.run()
    expect(spies.selectFactory).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000001')

    byId.get('bot:00000000-0000-4000-8000-000000000002')?.run()
    expect(spies.selectFactory).toHaveBeenLastCalledWith('00000000-0000-4000-8000-000000000002')

    byId.get('tab:home')?.run()
    expect(spies.selectTab).toHaveBeenLastCalledWith('home')
    expect(spies.openView).not.toHaveBeenCalledWith('home')

    byId.get('thread:00000000-0000-4000-8000-000000000012')?.run()
    expect(spies.openView).toHaveBeenLastCalledWith('thread:00000000-0000-4000-8000-000000000012')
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
    expect(filterCommands(items, '修复构建')[0]?.id).toBe('thread:00000000-0000-4000-8000-000000000012')
    expect(filterCommands(items, 'blng').map((i) => i.id)).toContain('settings:billing')
    expect(filterCommands(items, '外观 个人')[0]?.id).toBe('settings:appearance')
    expect(filterCommands(items, 'nonexistent-xyz')).toEqual([])

    const appearance = items.find((i) => i.id === 'settings:appearance')!
    expect(matchCommand(appearance, '外观')).toBeGreaterThan(matchCommand(appearance, 'diff'))
  })

  it.each([
    ['Mod+KeyK', 'MacIntel', ['⌘', 'K'], 'Meta+K'],
    ['Mod+KeyK', 'Linux x86_64', ['Ctrl', 'K'], 'Control+K'],
    ['Mod+KeyB', 'Win32', ['Ctrl', 'B'], 'Control+B'],
    ['Mod+Comma', 'MacIntel', ['⌘', ','], 'Meta+,'],
    ['Mod+Slash', 'Linux x86_64', ['Ctrl', '/'], 'Control+/'],
    ['Alt+Shift+Digit2', 'Win32', ['Alt', 'Shift', '2'], 'Alt+Shift+2'],
    ['KeyD', 'MacIntel', ['D'], 'D'],
    ['Mod+Enter', 'iPad', ['⌘', 'Enter'], 'Meta+Enter'],
    ['Shift+F10', 'Linux', ['Shift', 'F10'], 'Shift+F10'],
  ] as const)(
    'formats %s on %s as key caps and a matching ARIA shortcut',
    (binding, platform, labels, aria) => {
      expect(shortcutHint(binding, platform)).toEqual({ labels, aria })
    },
  )

  it('retains physical bindings and uses crisp theme values without padded labels', async () => {
    const actions = createFixture().items.filter((item) => item.group === 'actions')
    expect(actions.map((item) => item.shortcut)).toEqual(['KeyC', 'Mod+KeyB', 'KeyD', 'Mod+Comma'])
    expect(createFixture({ dark: false }).items.find((i) => i.id === 'action:toggle-theme')?.subtitle).toBe(
      '浅色',
    )
    expect(createFixture({ dark: true }).items.find((i) => i.id === 'action:toggle-theme')?.subtitle).toBe(
      '深色',
    )
    await i18n.changeLanguage('en')
    expect(createFixture({ dark: false }).items.find((i) => i.id === 'action:toggle-theme')?.subtitle).toBe(
      'Light',
    )
    expect(createFixture({ dark: true }).items.find((i) => i.id === 'action:toggle-theme')?.subtitle).toBe(
      'Dark',
    )
    await i18n.changeLanguage('zh-CN')
  })

  it('uses Thread-only command labels and minimal Factory/Home sidebar nav slices', async () => {
    expect(FACTORY_NAV_IDS).toEqual(['threads', 'factory', 'automations'])
    expect(HOME_NAV_IDS).toEqual(['threads', 'automations'])

    const zh = createFixture().items
    expect(zh.find((i) => i.id === 'action:create-thread')?.label).toBe('新建线程')
    expect(zh.find((i) => i.id === 'nav:threads')?.label).toBe('线程')
    expect(zh.find((i) => i.id === 'nav:threads')?.subtitle).toBeUndefined()

    await i18n.changeLanguage('en')
    const en = createFixture().items
    expect(en.find((i) => i.id === 'action:create-thread')?.label).toBe('New chat')
    expect(en.find((i) => i.id === 'nav:threads')?.label).toBe('Threads')
    expect(en.find((i) => i.id === 'nav:threads')?.subtitle).toBeUndefined()
    await i18n.changeLanguage('zh-CN')
  })

  it('adds active-thread contextual commands and Web tab actions with right shortcuts and guards', async () => {
    await i18n.changeLanguage('en')
    const toggleInspector = vi.fn()
    const selectInspectorTab = vi.fn()
    const stopThread = vi.fn()
    const copyThreadLink = vi.fn()
    const toggleDiffView = vi.fn()
    const closeTab = vi.fn()
    const nextTab = vi.fn()
    const previousTab = vi.fn()

    const items = commandRegistry({
      actions: {
        createThread: vi.fn(),
        toggleSidebar: vi.fn(),
        toggleInspector,
        selectInspectorTab,
        stopThread,
        copyThreadLink,
        toggleDiffView,
        closeTab,
        nextTab,
        previousTab,
        toggleTheme: vi.fn(),
        openSettings: vi.fn(),
        openView: vi.fn(),
        selectTab: vi.fn(),
        selectFactory: vi.fn(),
        openSettingsSection: vi.fn(),
      },
      shortcuts: {
        'inspector.toggle': 'Mod+Shift+KeyB',
        'thread.stop': 'Mod+Period',
      },
      diffView: 'split',
      activeThread: { canStop: true, hasRuns: true },
      bots: [],
      tabs: [
        { id: 'thread:a', label: 'A' },
        { id: 'thread:b', label: 'B' },
      ],
    })

    const byId = new Map(items.map((item) => [item.id, item]))
    expect(byId.get('action:toggle-inspector')?.shortcut).toBe('Mod+Shift+KeyB')
    expect(byId.get('action:stop-thread')?.shortcut).toBe('Mod+Period')
    expect(byId.get('action:toggle-diff-view')?.subtitle).toBe('Side by side')

    byId.get('action:toggle-inspector')?.run()
    byId.get('action:inspector-overview')?.run()
    byId.get('action:inspector-diff')?.run()
    byId.get('action:inspector-files')?.run()
    byId.get('action:inspector-setup')?.run()
    byId.get('action:stop-thread')?.run()
    byId.get('action:copy-thread-link')?.run()
    byId.get('action:toggle-diff-view')?.run()
    byId.get('action:close-tab')?.run()
    byId.get('action:next-tab')?.run()
    byId.get('action:previous-tab')?.run()

    expect(toggleInspector).toHaveBeenCalledTimes(1)
    expect(selectInspectorTab.mock.calls).toEqual([['overview'], ['diff'], ['files'], ['setup']])
    expect(stopThread).toHaveBeenCalledTimes(1)
    expect(copyThreadLink).toHaveBeenCalledTimes(1)
    expect(toggleDiffView).toHaveBeenCalledTimes(1)
    expect(closeTab).toHaveBeenCalledTimes(1)
    expect(nextTab).toHaveBeenCalledTimes(1)
    expect(previousTab).toHaveBeenCalledTimes(1)

    const idleNoRuns = commandRegistry({
      actions: {
        createThread: vi.fn(),
        toggleSidebar: vi.fn(),
        toggleInspector,
        selectInspectorTab,
        stopThread,
        closeTab,
        toggleTheme: vi.fn(),
        openSettings: vi.fn(),
        openView: vi.fn(),
        selectTab: vi.fn(),
        selectFactory: vi.fn(),
        openSettingsSection: vi.fn(),
      },
      activeThread: { canStop: false, hasRuns: false },
      bots: [],
      tabs: [{ id: 'thread:a', label: 'A' }],
    })
    const idleIds = idleNoRuns.map((item) => item.id)
    expect(idleIds).toContain('action:inspector-overview')
    expect(idleIds).not.toContain('action:inspector-diff')
    expect(idleIds).not.toContain('action:inspector-files')
    expect(idleIds).not.toContain('action:inspector-setup')
    expect(idleIds).not.toContain('action:stop-thread')
    expect(idleIds).not.toContain('action:close-tab')
    await i18n.changeLanguage('zh-CN')
  })
})
