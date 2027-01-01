import {
  Clock3,
  Folder,
  GitPullRequest,
  Inbox,
  ListTodo,
  MessagesSquare,
  SquarePen,
  Workflow,
} from 'lucide-react'
import { i18n } from '@mikka/i18n'
import type { Bot } from '@mikka/client'
import type { ThreadIdentity } from './directoryProjection'
import type { DiffView, ShortcutAction } from './usePersonalPreferences'
import type { InspectorTabId } from './workAreaModel'

export type CommandGroupId = (typeof COMMAND_GROUPS)[number]['id']

export type CommandSettingsSectionId =
  | 'appearance'
  | 'shortcuts'
  | 'models'
  | 'billing'
  | 'skills-mcp'
  | 'integrations'
  | 'members'
  | 'bots'
  | 'workers'

export type CommandIconId =
  | 'new-thread'
  | 'sidebar'
  | 'inspector'
  | 'stop'
  | 'link'
  | 'diff'
  | 'theme'
  | 'settings'
  | 'inbox'
  | 'tasks'
  | 'pulls'
  | 'threads'
  | 'automations'
  | 'environments'
  | 'factory'
  | 'appearance'
  | 'shortcuts'
  | 'models'
  | 'billing'
  | 'skills-mcp'
  | 'integrations'
  | 'members'
  | 'bots'
  | 'workers'
  | 'bot'
  | 'tab'
  | 'thread'

export type CommandItem = {
  id: string
  group: CommandGroupId
  thread?: ThreadIdentity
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

export type ActiveThreadCommandState = {
  canStop: boolean
  hasRuns: boolean
}

export type CommandRegistryContext = {
  actions: {
    createThread: () => void
    toggleSidebar: () => void
    toggleInspector?: () => void
    selectInspectorTab?: (tab: InspectorTabId) => void
    stopThread?: () => void
    copyThreadLink?: () => void
    toggleDiffView?: () => void
    closeTab?: () => void
    nextTab?: () => void
    previousTab?: () => void
    toggleTheme: () => void
    openSettings: () => void
    openView: (view: string) => void
    selectTab: (view: string) => void
    selectFactory: (botId: string) => void
    openSettingsSection: (section: CommandSettingsSectionId) => void
  }
  shortcuts?: Partial<Record<ShortcutAction, string>>
  dark?: boolean
  diffView?: DiffView
  activeThread?: ActiveThreadCommandState
  botId?: string
  bots: Pick<Bot, 'id' | 'name' | 'coordinator'>[]
  tabs: { id: string; label: string; thread?: ThreadIdentity }[]
  threads?: ThreadIdentity[]
}

export const COMMAND_GROUPS = [
  { id: 'actions', label: 'Actions' },
  { id: 'navigation', label: 'Go to' },
  { id: 'settings', label: 'Settings' },
  { id: 'recent', label: 'Bots and recent tabs' },
] as const

const t = i18n.getFixedT(null, 'shell')
const GROUP_LABELS = Object.fromEntries(COMMAND_GROUPS.map(({ id, label }) => [id, label]))

export function makeCommand(
  id: string,
  group: CommandGroupId,
  label: string,
  icon: CommandIconId,
  keywords: string[],
  run: () => void,
  subtitle?: string,
  shortcut?: string,
): CommandItem {
  return { id, group, groupLabel: t(GROUP_LABELS[group]), label, subtitle, keywords, shortcut, icon, run }
}

const SETTINGS_COMMANDS = [
  [
    'appearance',
    'Appearance',
    'Settings · Personal',
    'appearance',
    'appearance theme dark light font diff split unified color scheme 外观 主题 字体 分栏 统一视图 深色 浅色',
  ],
  [
    'shortcuts',
    'Keyboard shortcuts',
    'Settings · Personal',
    'shortcuts',
    'shortcuts keyboard keys hotkey binding 快捷键 键盘 热键',
  ],
  [
    'models',
    'Models and subscriptions',
    'Settings · Compute and models',
    'models',
    'models subscriptions claude codex max effort routing cloud 模型 订阅 路由',
  ],
  [
    'billing',
    'Billing and usage',
    'Settings · Billing',
    'billing',
    'billing usage credits cost plan invoice 账单 用量 额度 积分 成本',
  ],
  [
    'skills-mcp',
    'Skills and MCP',
    'Settings · Agent',
    'skills-mcp',
    'skills mcp plugins tools servers catalog 技能 插件 工具 服务器',
  ],
  [
    'integrations',
    'Integrations and connections',
    'Settings · Integrations',
    'integrations',
    'integrations connections github linear slack oauth 外部集成 集成 连接',
  ],
  [
    'members',
    'Workspace members',
    'Settings · Workspace',
    'members',
    'members roles invite team admin 成员与角色 成员 角色 邀请 管理员',
  ],
  ['bots', 'Bots', 'Settings · Agent', 'bots', 'bots agent profile archive bot 管理 配置档 归档'],
  [
    'workers',
    'Workers',
    'Settings · Agent',
    'workers',
    'workers blueprint stage harness claude codex eve reviewer 蓝图 阶段 路由 审阅',
  ],
] as const

export const pages = [
  ['new', 'New chat', SquarePen, 'new thread chat create 新建 线程 新建线程 开始'],
  ['inbox', 'Inbox', Inbox, 'inbox 收件箱 待处理 稍后处理 已完成'],
  ['threads', 'Threads', MessagesSquare, 'threads directory history 线程 列表 目录'],
  [
    'factory',
    'Blueprint',
    Workflow,
    'factory blueprint workflow yaml stages workers 工厂 蓝图 流程图 阶段',
    'Factory blueprint and live stages',
  ],
  ['automations', 'Automations', Clock3, 'automations schedules cron timer 自动化 定时 计划'],
  ['pulls', 'Pull requests', GitPullRequest, 'pr pull pulls github merge 拉取请求 合并'],
  [
    'environments',
    'Environments',
    Folder,
    'environments repos cloud sandbox 环境 仓库 云端',
    'Cloud and repository environments',
  ],
  ['tasks', 'Tasks', ListTodo, 'tasks issues planning todo 任务 规划'],
  ['suggestions', 'Today’s suggestions', Clock3, 'suggestions today 建议 今日'],
] as const

export function buildActionCommands({ actions, shortcuts, dark }: CommandRegistryContext): CommandItem[] {
  return [
    makeCommand(
      'action:create-thread',
      'actions',
      t('New chat'),
      'new-thread',
      pages[0][3].split(' '),
      actions.createThread,
      undefined,
      shortcuts?.['task.create'],
    ),
    makeCommand(
      'action:toggle-sidebar',
      'actions',
      t('Toggle sidebar'),
      'sidebar',
      'sidebar nav navigation panel toggle 侧边栏 导航 收起 展开'.split(' '),
      actions.toggleSidebar,
      undefined,
      shortcuts?.['sidebar.toggle'],
    ),
    makeCommand(
      'action:toggle-theme',
      'actions',
      t('Toggle light and dark mode'),
      'theme',
      'theme dark light mode color 主题 深色 浅色 暗黑 明亮'.split(' '),
      actions.toggleTheme,
      i18n.t(dark ? 'Dark' : 'Light', { ns: 'personal' }),
      shortcuts?.['theme.toggle'],
    ),
    makeCommand(
      'action:open-settings',
      'actions',
      i18n.t('Open settings', { ns: 'personal' }),
      'settings',
      'settings preferences config options 设置 偏好 配置'.split(' '),
      actions.openSettings,
      undefined,
      shortcuts?.['settings.open'],
    ),
  ]
}

export function buildNavigationAndSettingsCommands(
  actions: CommandRegistryContext['actions'],
  botId?: string,
): CommandItem[] {
  const items: CommandItem[] = []
  if (botId) {
    items.push(
      makeCommand(
        'nav:bot',
        'navigation',
        t('Bot'),
        'bot',
        'bot chat foreman assistant 助手 聊天'.split(' '),
        () => actions.openView('bot:' + botId),
      ),
    )
  }
  for (const [view, label, , keywords, subtitle] of pages) {
    if (view === 'new') continue
    items.push(
      makeCommand(
        'nav:' + view,
        'navigation',
        t(label),
        view === 'suggestions' ? 'inbox' : view,
        keywords.split(' '),
        () => actions.openView(view),
        subtitle ? t(subtitle) : undefined,
      ),
    )
  }
  for (const [section, label, subtitle, icon, keywords] of SETTINGS_COMMANDS) {
    items.push(
      makeCommand(
        'settings:' + section,
        'settings',
        label === 'Integrations and connections' || label === 'Workspace members'
          ? t(label)
          : i18n.t(label, { ns: 'personal' }),
        icon,
        keywords.split(' '),
        () => actions.openSettingsSection(section),
        t(subtitle),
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
    items.push(
      makeCommand(
        'bot:' + bot.id,
        'recent',
        bot.name,
        'bot',
        ['bot', 'factory', '工厂', 'chat', bot.name],
        () => actions.selectFactory(bot.id),
        bot.coordinator ? t('Default factory') : t('Factory'),
      ),
    )
  }
  for (const tab of tabs) {
    if (seenViews.has(tab.id)) continue
    seenViews.add(tab.id)
    items.push({
      thread: tab.thread,
      ...makeCommand(
        'tab:' + tab.id,
        'recent',
        tab.label,
        tab.id.startsWith('thread:') ? 'thread' : 'tab',
        ['tab', 'open', '标签页', tab.label],
        () => actions.selectTab(tab.id),
        t('Open tab'),
      ),
    })
  }
  for (const thread of threads) {
    const item = threadCommand(thread, actions.openView)
    if (seenViews.has(item.id)) continue
    seenViews.add(item.id)
    items.push(item)
  }
  return items
}

export function threadCommand(thread: ThreadIdentity, open: (view: string) => void) {
  const view = 'thread:' + thread.threadId
  const label = thread.title || t('Work thread')
  return {
    thread,
    ...makeCommand(
      view,
      'recent',
      label,
      'thread',
      ['thread', '工作线程', label],
      () => open(view),
      t('Work thread'),
    ),
  }
}

export function taskCommand(
  task: { id: string; title: string; identifier: string | null },
  open: (id: string) => void,
) {
  return makeCommand(
    'task:' + task.id,
    'navigation',
    task.title,
    'tasks',
    [],
    () => open(task.id),
    task.identifier || t('Task'),
  )
}
