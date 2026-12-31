import { i18n } from '@mikka/i18n'
import {
  buildActionCommands,
  buildNavigationAndSettingsCommands,
  buildRecentCommands,
  COMMAND_GROUPS,
  makeCommand,
  type ActiveThreadCommandState,
  type CommandGroup,
  type CommandGroupId,
  type CommandIconId,
  type CommandItem,
  type CommandRegistryContext,
  type CommandSettingsSectionId,
} from './commandRegistryBuilders'

export {
  COMMAND_GROUPS,
  type ActiveThreadCommandState,
  type CommandGroup,
  type CommandGroupId,
  type CommandIconId,
  type CommandItem,
  type CommandRegistryContext,
  type CommandSettingsSectionId,
}

const INSPECTOR_TAB_COMMANDS = [
  ['overview', 'Inspector · Overview', 'inspector', 'inspector overview context panel 总览 检查器 上下文'],
  ['diff', 'Inspector · Changes', 'diff', 'inspector diff changes patch code 变更 代码 对比 检查器'],
  ['files', 'Inspector · Files', 'environments', 'inspector files artifacts tree 文件 产物 检查器'],
  ['setup', 'Inspector · Sandbox', 'models', 'inspector sandbox git branch status 沙箱 分支 检查器'],
] as const

const t = i18n.getFixedT(null, 'shell')

function buildThreadAndTabCommands({
  actions,
  shortcuts,
  diffView,
  activeThread,
  tabs,
}: CommandRegistryContext): CommandItem[] {
  const items: CommandItem[] = []
  if (actions.toggleInspector) {
    items.push(
      makeCommand(
        'action:toggle-inspector',
        'actions',
        t('Toggle inspector'),
        'inspector',
        'inspector panel context details split toggle 检查器 详情 面板 收起 展开'.split(' '),
        actions.toggleInspector,
        undefined,
        shortcuts?.['inspector.toggle'],
      ),
    )
  }
  if (activeThread && actions.selectInspectorTab) {
    for (const [tab, label, icon, keywords] of INSPECTOR_TAB_COMMANDS) {
      if (tab !== 'overview' && !activeThread.hasRuns) continue
      items.push(
        makeCommand('action:inspector-' + tab, 'actions', t(label), icon, keywords.split(' '), () =>
          actions.selectInspectorTab!(tab),
        ),
      )
    }
  }
  if (activeThread?.canStop && actions.stopThread) {
    items.push(
      makeCommand(
        'action:stop-thread',
        'actions',
        t('Stop thread'),
        'stop',
        'stop cancel abort halt thread 停止 取消 中断 线程'.split(' '),
        actions.stopThread,
        undefined,
        shortcuts?.['thread.stop'],
      ),
    )
  }
  if (activeThread && actions.copyThreadLink) {
    items.push(
      makeCommand(
        'action:copy-thread-link',
        'actions',
        t('Copy thread link'),
        'link',
        'copy link url share thread 复制 链接 分享 线程'.split(' '),
        actions.copyThreadLink,
      ),
    )
  }
  if (activeThread && actions.toggleDiffView) {
    items.push(
      makeCommand(
        'action:toggle-diff-view',
        'actions',
        t('Toggle diff view'),
        'diff',
        'diff split unified side by side view toggle 对比 分栏 统一视图 切换'.split(' '),
        actions.toggleDiffView,
        i18n.t(diffView === 'split' ? 'Side by side' : 'Unified', { ns: 'personal' }),
      ),
    )
  }
  if (tabs.length > 1) {
    const tabEntries = [
      ['action:close-tab', 'Close tab', 'close tab 关闭 标签页', actions.closeTab],
      ['action:next-tab', 'Next tab', 'next tab switch 下一个 标签页 切换', actions.nextTab],
      [
        'action:previous-tab',
        'Previous tab',
        'previous prev tab switch 上一个 标签页 切换',
        actions.previousTab,
      ],
    ] as const
    for (const [id, label, keywords, run] of tabEntries) {
      if (run) items.push(makeCommand(id, 'actions', t(label), 'tab', keywords.split(' '), run))
    }
  }
  return items
}

export function commandRegistry(context: CommandRegistryContext): CommandItem[] {
  return [
    ...buildActionCommands(context),
    ...buildThreadAndTabCommands(context),
    ...buildNavigationAndSettingsCommands(context.actions, context.botId),
    ...buildRecentCommands(context),
  ]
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
    label: i18n.t(label, { ns: 'shell' }),
    items: items.filter((item) => item.group === id),
  })).filter((group) => group.items.length > 0)
}
