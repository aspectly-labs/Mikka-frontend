import {
  buildActionCommands,
  buildNavigationAndSettingsCommands,
  buildRecentCommands,
  COMMAND_GROUPS,
  formatCompactShortcut,
  type CommandGroup,
  type CommandGroupId,
  type CommandIconId,
  type CommandItem,
  type CommandRegistryContext,
  type CommandSettingsSectionId,
  type CommandThreadRef,
} from './commandRegistryBuilders'

export {
  COMMAND_GROUPS,
  formatCompactShortcut,
  type CommandGroup,
  type CommandGroupId,
  type CommandIconId,
  type CommandItem,
  type CommandRegistryContext,
  type CommandSettingsSectionId,
  type CommandThreadRef,
}

export function commandRegistry(context: CommandRegistryContext): CommandItem[] {
  return [
    ...buildActionCommands(context),
    ...buildNavigationAndSettingsCommands(context.actions),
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
    label,
    items: items.filter((item) => item.group === id),
  })).filter((group) => group.items.length > 0)
}
