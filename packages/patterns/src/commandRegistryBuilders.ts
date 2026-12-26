import type { Bot, ThreadRow } from '@mikka/client'
import type { ShortcutAction } from './controls'

export type CommandGroupId = 'actions' | 'navigation' | 'settings' | 'recent'

export type CommandSettingsSectionId =
  | 'appearance'
  | 'shortcuts'
  | 'models'
  | 'billing'
  | 'skills-mcp'
  | 'integrations'
  | 'members'
  | 'bots'

export type CommandIconId =
  | 'new-thread'
  | 'sidebar'
  | 'theme'
  | 'settings'
  | 'inbox'
  | 'tasks'
  | 'pulls'
  | 'threads'
  | 'automations'
  | 'environments'
  | 'appearance'
  | 'shortcuts'
  | 'models'
  | 'billing'
  | 'skills-mcp'
  | 'integrations'
  | 'members'
  | 'bots'
  | 'bot'
  | 'tab'
  | 'thread'

export type CommandItem = {
  id: string
  group: CommandGroupId
  groupLabel: string
  label: string
  subtitle?: string
  keywords: string[]
  shortcut?: string
  icon: CommandIconId
  run: () => void
}

export type CommandGroup = {
  id: CommandGroupId
  label: string
  items: CommandItem[]
}

export type CommandThreadRef = Pick<ThreadRow, 'directoryId' | 'threadId' | 'title' | 'state'>

export type CommandRegistryContext = {
  actions: {
    createThread: () => void
    toggleSidebar: () => void
    toggleTheme: () => void
    openSettings: () => void
    openView: (view: string) => void
    openSettingsSection: (section: CommandSettingsSectionId) => void
    openThread?: (thread: CommandThreadRef) => void
  }
  shortcuts?: Partial<Record<ShortcutAction, string>>
  dark?: boolean
  bots: Pick<Bot, 'id' | 'name' | 'coordinator'>[]
  tabs: { id: string; label: string }[]
  threads?: CommandThreadRef[]
}

export const COMMAND_GROUPS: readonly { id: CommandGroupId; label: string }[] = [
  { id: 'actions', label: '快捷操作' },
  { id: 'navigation', label: '导航页面' },
  { id: 'settings', label: '设置' },
  { id: 'recent', label: 'Bot 与最近标签页' },
]

const GROUP_LABELS: Record<CommandGroupId, string> = {
  actions: '快捷操作',
  navigation: '导航页面',
  settings: '设置',
  recent: 'Bot 与最近标签页',
}

const SHORTCUT_CODE_LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

export function formatCompactShortcut(binding?: string): string | undefined {
  if (!binding) return undefined
  const parts = binding.split('+').filter(Boolean)
  if (!parts.length) return undefined
  return parts
    .map((part) => {
      if (part === 'Mod') return '⌘'
      if (part === 'Alt') return '⌥'
      if (part === 'Shift') return '⇧'
      if (part.startsWith('Key')) return part.slice(3)
      if (part.startsWith('Digit')) return part.slice(5)
      return SHORTCUT_CODE_LABELS[part] ?? part
    })
    .join('')
}

function makeCommand(
  id: string,
  group: CommandGroupId,
  label: string,
  icon: CommandIconId,
  keywords: string[],
  run: () => void,
  subtitle?: string,
  shortcut?: string,
): CommandItem {
  return { id, group, groupLabel: GROUP_LABELS[group], label, subtitle, keywords, shortcut, icon, run }
}

const SETTINGS_COMMANDS: readonly [CommandSettingsSectionId, string, string, CommandIconId, string][] = [
  [
    'appearance',
    '外观',
    '设置 · 个人',
    'appearance',
    'appearance theme dark light font diff split unified color scheme 外观 主题 字体 分栏 统一视图 深色 浅色',
  ],
  [
    'shortcuts',
    '快捷键',
    '设置 · 个人',
    'shortcuts',
    'shortcuts keyboard keys hotkey binding 快捷键 键盘 热键',
  ],
  [
    'models',
    '模型与订阅',
    '设置 · 计算与模型',
    'models',
    'models subscriptions claude codex max effort routing cloud 模型 订阅 路由',
  ],
  [
    'billing',
    '账单与用量',
    '设置 · 账单',
    'billing',
    'billing usage credits cost plan invoice 账单 用量 额度 积分 成本',
  ],
  [
    'skills-mcp',
    '技能与 MCP',
    '设置 · Agent',
    'skills-mcp',
    'skills mcp plugins tools servers catalog 技能 插件 工具 服务器',
  ],
  [
    'integrations',
    '集成与连接',
    '设置 · 外部集成',
    'integrations',
    'integrations connections github linear slack oauth 外部集成 集成 连接',
  ],
  [
    'members',
    '工作区成员',
    '设置 · 工作区',
    'members',
    'members roles invite team admin 成员与角色 成员 角色 邀请 管理员',
  ],
  ['bots', 'Bot 管理', '设置 · Agent', 'bots', 'bots agent profile archive bot 管理 配置档 归档'],
]

const NAV_COMMANDS: readonly [
  'inbox' | 'suggestions' | 'tasks' | 'pulls' | 'threads' | 'automations' | 'environments',
  string,
  CommandIconId,
  string,
  string?,
][] = [
  ['inbox', '收件箱', 'inbox', 'inbox 收件箱 待处理 稍后处理 已完成'],
  ['suggestions', '今日建议', 'inbox', 'suggestions today 建议 今日'],
  ['tasks', '任务', 'tasks', 'tasks issues planning todo 任务 规划'],
  ['pulls', 'PR', 'pulls', 'pr pull pulls github merge 拉取请求 合并', '拉取请求'],
  ['threads', '线程', 'threads', 'threads directory conversations history 线程 列表 目录', '全部工作线程'],
  ['automations', '自动化', 'automations', 'automations schedules cron timer 自动化 定时 计划'],
  [
    'environments',
    '环境',
    'environments',
    'environments repos cloud sandbox 环境 仓库 云端',
    '云端与仓库环境',
  ],
]

export function buildActionCommands({ actions, shortcuts, dark }: CommandRegistryContext): CommandItem[] {
  return [
    makeCommand(
      'action:create-thread',
      'actions',
      '新建线程',
      'new-thread',
      'new thread chat create 新建 线程 开始'.split(' '),
      actions.createThread,
      undefined,
      formatCompactShortcut(shortcuts?.['task.create']),
    ),
    makeCommand(
      'action:toggle-sidebar',
      'actions',
      '切换侧边栏',
      'sidebar',
      'sidebar nav navigation panel toggle 侧边栏 导航 收起 展开'.split(' '),
      actions.toggleSidebar,
      undefined,
      formatCompactShortcut(shortcuts?.['sidebar.toggle']),
    ),
    makeCommand(
      'action:toggle-theme',
      'actions',
      '切换深色/浅色主题',
      'theme',
      'theme dark light mode color 主题 深色 浅色 暗黑 明亮'.split(' '),
      actions.toggleTheme,
      dark ? '当前：深色' : '当前：浅色',
      formatCompactShortcut(shortcuts?.['theme.toggle']),
    ),
    makeCommand(
      'action:open-settings',
      'actions',
      '打开设置',
      'settings',
      'settings preferences config options 设置 偏好 配置'.split(' '),
      actions.openSettings,
      undefined,
      formatCompactShortcut(shortcuts?.['settings.open']),
    ),
  ]
}

export function buildNavigationAndSettingsCommands(
  actions: CommandRegistryContext['actions'],
): CommandItem[] {
  const items: CommandItem[] = []
  for (const [view, label, icon, keywords, subtitle] of NAV_COMMANDS) {
    items.push(
      makeCommand(
        'nav:' + view,
        'navigation',
        label,
        icon,
        keywords.split(' '),
        () => actions.openView(view),
        subtitle,
      ),
    )
  }
  for (const [section, label, subtitle, icon, keywords] of SETTINGS_COMMANDS) {
    items.push(
      makeCommand(
        'settings:' + section,
        'settings',
        label,
        icon,
        keywords.split(' '),
        () => actions.openSettingsSection(section),
        subtitle,
      ),
    )
  }
  return items
}

export function buildRecentCommands({
  actions,
  bots,
  tabs,
  threads = [],
}: CommandRegistryContext): CommandItem[] {
  const items: CommandItem[] = []
  const seenViews = new Set<string>()
  for (const bot of bots) {
    const viewId = bot.coordinator ? 'home' : 'bot:' + bot.id
    seenViews.add(viewId)
    items.push(
      makeCommand(
        'bot:' + bot.id,
        'recent',
        bot.name,
        'bot',
        ['bot', 'chat', bot.name],
        () => actions.openView(viewId),
        bot.coordinator ? '主 Bot' : 'Bot',
      ),
    )
  }
  for (const tab of tabs) {
    if (seenViews.has(tab.id)) continue
    seenViews.add(tab.id)
    items.push(
      makeCommand(
        'tab:' + tab.id,
        'recent',
        tab.label,
        tab.id.startsWith('thread:') ? 'thread' : 'tab',
        ['tab', 'open', '标签页', tab.label],
        () => actions.openView(tab.id),
        '已打开标签页',
      ),
    )
  }
  for (const thread of threads) {
    const viewId = thread.threadId ? 'thread:' + thread.threadId : undefined
    if (viewId && seenViews.has(viewId)) continue
    if (viewId) seenViews.add(viewId)
    const label = thread.title || '工作线程'
    items.push(
      makeCommand(
        'thread:' + thread.directoryId,
        'recent',
        label,
        'thread',
        ['thread', '工作线程', label],
        () => {
          if (actions.openThread) actions.openThread(thread)
          else if (viewId) actions.openView(viewId)
        },
        '工作线程',
      ),
    )
  }
  return items
}
