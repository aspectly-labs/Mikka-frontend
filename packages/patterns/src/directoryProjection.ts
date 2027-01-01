import { i18n } from '@mikka/i18n'
import type { ThreadRow } from '@mikka/client'

export function factoryDirectoryFilters(botId?: string | null, archived = false) {
  if (!botId && !archived) return undefined
  return {
    search: '',
    pullState: 'all',
    botId: botId ?? undefined,
    ...(archived ? { workStatus: 'archived' as const } : {}),
  }
}

export function directoryAttentionLabel(row: ThreadRow, language = i18n.language) {
  const t = i18n.getFixedT(language, 'factory')
  const kind = row.attentionKind ?? row.needsYouKind
  if (kind === 'spec_review') return t('Review plan')
  if (kind === 'question') return t('Awaiting reply')
  if (kind === 'failed') return t('Execution failed')
  if (row.workStatus === 'blocked' || kind === 'blocked') return t('Blocked')
  if (kind === 'pr_review' && row.pulls?.some((p) => p.state === 'open')) return t('Review PR')
  return t('Waiting on you')
}

export type ThreadIdentity = Pick<ThreadRow, 'threadId' | 'title' | 'botId' | 'identifier' | 'pulls'>

export type ThreadContext = { label: string; short: string }

function visibleText(value: string) {
  return value.trim().replace(/\s+/g, ' ')
}

// Compact touch tabs can show only three full-width characters before the ellipsis.
function visiblePrefix(label: string) {
  if (/^\p{ASCII}{1,6}$/u.test(label)) return label
  const count = /^\p{ASCII}{3}/u.test(label) ? 4 : 3
  return Array.from(label).slice(0, count).join('')
}

// Keep the distinguishing part at the start, where narrow tabs can show it.
function compactLabels(labels: string[]) {
  const prefixes = new Map<string, string[]>()
  for (const label of labels) {
    const key = visiblePrefix(label)
    const prefix = prefixes.get(key)
    const chars = Array.from(label)
    if (!prefix) prefixes.set(key, chars)
    else {
      const difference = prefix.findIndex((char, i) => chars[i] !== char)
      if (difference >= 0) prefix.length = difference
    }
  }
  return labels.map((label) => {
    const prefix = prefixes.get(visiblePrefix(label))?.join('')
    return prefix && label.length > prefix.length ? label.slice(prefix.length).trimStart() : label
  })
}

export function threadContexts(
  rows: readonly ThreadIdentity[],
  factories: readonly { id: string; name: string }[] = [],
) {
  const names = new Map(factories.map(({ id, name }) => [id, name]))
  const groups = new Map<string, ThreadIdentity[]>()
  for (const row of rows) {
    const title = visibleText(row.title || i18n.t('Work thread', { ns: 'shell' }))
    const group = groups.get(title)
    if (group) group.push(row)
    else groups.set(title, [row])
  }
  const contexts = new Map<string, ThreadContext>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const candidates = [
      group.map(({ botId }) => botId && names.get(botId)),
      group.map(({ identifier }) => identifier),
      group.map(({ pulls }) => pulls?.[0]?.url.split('/')[4]),
      group.map(({ threadId }) => threadId.slice(-6)),
      group.map(({ threadId }) => threadId.slice(0, 6)),
    ]
    let labels = group.map(({ threadId }) => threadId)
    let short = labels
    for (const values of candidates) {
      const normalized = values.map((value) => visibleText(value ?? ''))
      if (!normalized.every(Boolean) || new Set(normalized).size !== group.length) continue
      const compact = compactLabels(normalized)
      const visible = compact.map(visiblePrefix)
      if (new Set(visible).size !== group.length) continue
      labels = normalized
      short = compact
      break
    }
    group.forEach(({ threadId }, index) =>
      contexts.set(threadId, { label: labels[index], short: short[index] }),
    )
  }
  return contexts
}
