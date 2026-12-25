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

const SETTINGS_COMMANDS: readonly {
  section: CommandSettingsSectionId
  label: string
  subtitle: string
  icon: CommandIconId
  keywords: string[]
}[] = [
  {
    section: 'appearance',
    label: '外观',
    subtitle: '设置 · 个人',
    icon: 'appearance',
    keywords: [
      'appearance',
      'theme',
      'dark',
      'light',
      'font',
      'diff',
      'split',
      'unified',
      'color',
      'scheme',
      '外观',
      '主题',
      '字体',
      '分栏',
      '统一视图',
      '深色',
      '浅色',
    ],
  },
  {
    section: 'shortcuts',
    label: '快捷键',
    subtitle: '设置 · 个人',
    icon: 'shortcuts',
    keywords: ['shortcuts', 'keyboard', 'keys', 'hotkey', 'binding', '快捷键', '键盘', '热键'],
  },
  {
    section: 'models',
    label: '模型与订阅',
    subtitle: '设置 · 计算与模型',
    icon: 'models',
    keywords: [
      'models',
      'subscriptions',
      'claude',
      'codex',
      'max',
      'effort',
      'routing',
      'cloud',
      '模型',
      '订阅',
      '路由',
    ],
  },
  {
    section: 'billing',
    label: '账单与用量',
    subtitle: '设置 · 账单',
    icon: 'billing',
    keywords: [
      'billing',
      'usage',
      'credits',
      'cost',
      'plan',
      'invoice',
      '账单',
      '用量',
      '额度',
      '积分',
      '成本',
    ],
  },
  {
    section: 'skills-mcp',
    label: '技能与 MCP',
    subtitle: '设置 · Agent',
    icon: 'skills-mcp',
    keywords: ['skills', 'mcp', 'plugins', 'tools', 'servers', 'catalog', '技能', '插件', '工具', '服务器'],
  },
  {
    section: 'integrations',
    label: '集成与连接',
    subtitle: '设置 · 外部集成',
    icon: 'integrations',
    keywords: [
      'integrations',
      'connections',
      'github',
      'linear',
      'slack',
      'oauth',
      '外部集成',
      '集成',
      '连接',
    ],
  },
  {
    section: 'members',
    label: '工作区成员',
    subtitle: '设置 · 工作区',
    icon: 'members',
    keywords: ['members', 'roles', 'invite', 'team', 'admin', '成员与角色', '成员', '角色', '邀请', '管理员'],
  },
  {
    section: 'bots',
    label: 'Bot 管理',
    subtitle: '设置 · Agent',
    icon: 'bots',
    keywords: ['bots', 'agent', 'profile', 'archive', 'bot', '管理', '配置档', '归档'],
  },
]

const NAV_COMMANDS: readonly {
  view: 'suggestions' | 'tasks' | 'pulls' | 'threads' | 'automations' | 'environments'
  label: string
  subtitle?: string
  icon: CommandIconId
  keywords: string[]
}[] = [
  {
    view: 'suggestions',
    label: '收件箱',
    subtitle: '今日建议',
    icon: 'inbox',
    keywords: ['inbox', 'suggestions', 'today', '收件箱', '建议', '今日'],
  },
  {
    view: 'tasks',
    label: '任务',
    icon: 'tasks',
    keywords: ['tasks', 'issues', 'planning', 'todo', '任务', '规划'],
  },
  {
    view: 'pulls',
    label: 'PR',
    subtitle: '拉取请求',
    icon: 'pulls',
    keywords: ['pr', 'pull', 'pulls', 'github', 'merge', '拉取请求', '合并'],
  },
  {
    view: 'threads',
    label: '线程',
    subtitle: '全部工作线程',
    icon: 'threads',
    keywords: ['threads', 'directory', 'conversations', 'history', '线程', '列表', '目录'],
  },
  {
    view: 'automations',
    label: '自动化',
    icon: 'automations',
    keywords: ['automations', 'schedules', 'cron', 'timer', '自动化', '定时', '计划'],
  },
  {
    view: 'environments',
    label: '环境',
    subtitle: '云端与仓库环境',
    icon: 'environments',
    keywords: ['environments', 'repos', 'cloud', 'sandbox', '环境', '仓库', '云端'],
  },
]

export function commandRegistry(context: CommandRegistryContext): CommandItem[] {
  const { actions, shortcuts, dark, bots, tabs, threads = [] } = context
  const items: CommandItem[] = [
    {
      id: 'action:create-thread',
      group: 'actions',
      groupLabel: GROUP_LABELS.actions,
      label: '新建线程',
      keywords: ['new', 'thread', 'chat', 'create', '新建', '线程', '开始'],
      shortcut: formatCompactShortcut(shortcuts?.['task.create']),
      icon: 'new-thread',
      run: actions.createThread,
    },
    {
      id: 'action:toggle-sidebar',
      group: 'actions',
      groupLabel: GROUP_LABELS.actions,
      label: '切换侧边栏',
      keywords: ['sidebar', 'nav', 'navigation', 'panel', 'toggle', '侧边栏', '导航', '收起', '展开'],
      shortcut: formatCompactShortcut(shortcuts?.['sidebar.toggle']),
      icon: 'sidebar',
      run: actions.toggleSidebar,
    },
    {
      id: 'action:toggle-theme',
      group: 'actions',
      groupLabel: GROUP_LABELS.actions,
      label: '切换深色/浅色主题',
      subtitle: dark ? '当前：深色' : '当前：浅色',
      keywords: ['theme', 'dark', 'light', 'mode', 'color', '主题', '深色', '浅色', '暗黑', '明亮'],
      shortcut: formatCompactShortcut(shortcuts?.['theme.toggle']),
      icon: 'theme',
      run: actions.toggleTheme,
    },
    {
      id: 'action:open-settings',
      group: 'actions',
      groupLabel: GROUP_LABELS.actions,
      label: '打开设置',
      keywords: ['settings', 'preferences', 'config', 'options', '设置', '偏好', '配置'],
      shortcut: formatCompactShortcut(shortcuts?.['settings.open']),
      icon: 'settings',
      run: actions.openSettings,
    },
  ]

  for (const nav of NAV_COMMANDS) {
    items.push({
      id: 'nav:' + nav.view,
      group: 'navigation',
      groupLabel: GROUP_LABELS.navigation,
      label: nav.label,
      subtitle: nav.subtitle,
      keywords: nav.keywords,
      icon: nav.icon,
      run: () => actions.openView(nav.view),
    })
  }

  for (const item of SETTINGS_COMMANDS) {
    items.push({
      id: 'settings:' + item.section,
      group: 'settings',
      groupLabel: GROUP_LABELS.settings,
      label: item.label,
      subtitle: item.subtitle,
      keywords: item.keywords,
      icon: item.icon,
      run: () => actions.openSettingsSection(item.section),
    })
  }

  const seenViews = new Set<string>()

  for (const bot of bots) {
    const viewId = bot.coordinator ? 'home' : 'bot:' + bot.id
    seenViews.add(viewId)
    items.push({
      id: 'bot:' + bot.id,
      group: 'recent',
      groupLabel: GROUP_LABELS.recent,
      label: bot.name,
      subtitle: bot.coordinator ? '主 Bot' : 'Bot',
      keywords: ['bot', 'chat', bot.name],
      icon: 'bot',
      run: () => actions.openView(viewId),
    })
  }

  for (const tab of tabs) {
    if (seenViews.has(tab.id)) continue
    seenViews.add(tab.id)
    items.push({
      id: 'tab:' + tab.id,
      group: 'recent',
      groupLabel: GROUP_LABELS.recent,
      label: tab.label,
      subtitle: '已打开标签页',
      keywords: ['tab', 'open', '标签页', tab.label],
      icon: tab.id.startsWith('thread:') ? 'thread' : 'tab',
      run: () => actions.openView(tab.id),
    })
  }

  for (const thread of threads) {
    const viewId = thread.threadId ? 'thread:' + thread.threadId : undefined
    if (viewId && seenViews.has(viewId)) continue
    if (viewId) seenViews.add(viewId)
    const label = thread.title || '工作线程'
    items.push({
      id: 'thread:' + thread.directoryId,
      group: 'recent',
      groupLabel: GROUP_LABELS.recent,
      label,
      subtitle: '工作线程',
      keywords: ['thread', '工作线程', label],
      icon: 'thread',
      run: () => {
        if (actions.openThread) actions.openThread(thread)
        else if (viewId) actions.openView(viewId)
      },
    })
  }

  return items
}

function subsequenceMatch(needle: string, haystack: string): boolean {
  if (needle.length < 2 || needle.length > haystack.length) return false
  let cursor = 0
  for (let i = 0; i < haystack.length && cursor < needle.length; i++) {
    if (haystack[i] === needle[cursor]) cursor++
  }
  return cursor === needle.length
}

function scoreToken(
  token: string,
  label: string,
  subtitle: string,
  groupLabel: string,
  keywords: string[],
): number {
  if (label === token) return 100
  if (label.startsWith(token)) return 85
  if (label.includes(token)) return 70
  for (const keyword of keywords) {
    if (keyword === token) return 60
    if (keyword.startsWith(token)) return 52
    if (keyword.includes(token)) return 44
  }
  if (subtitle && subtitle.includes(token)) return 36
  if (groupLabel.includes(token)) return 28
  if (subsequenceMatch(token, label)) return 20
  for (const keyword of keywords) {
    if (subsequenceMatch(token, keyword)) return 14
  }
  return 0
}

export function matchCommand(item: CommandItem, query: string): number {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return 1
  const tokens = normalized.split(/\s+/).filter(Boolean)
  if (!tokens.length) return 1
  const label = item.label.toLowerCase()
  const subtitle = (item.subtitle ?? '').toLowerCase()
  const groupLabel = item.groupLabel.toLowerCase()
  const keywords = item.keywords.map((entry) => entry.toLowerCase())
  let total = 0
  for (const token of tokens) {
    const score = scoreToken(token, label, subtitle, groupLabel, keywords)
    if (score === 0) return 0
    total += score
  }
  return total
}

export function filterCommands(items: readonly CommandItem[], query: string): CommandItem[] {
  const normalized = query.trim()
  if (!normalized) return [...items]
  const scored: { item: CommandItem; score: number; index: number }[] = []
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    const score = matchCommand(item, normalized)
    if (score > 0) scored.push({ item, score, index })
  }
  scored.sort((a, b) => b.score - a.score || a.index - b.index)
  return scored.map((entry) => entry.item)
}

export function groupCommands(items: readonly CommandItem[]): CommandGroup[] {
  return COMMAND_GROUPS.map(({ id, label }) => ({
    id,
    label,
    items: items.filter((item) => item.group === id),
  })).filter((group) => group.items.length > 0)
}
