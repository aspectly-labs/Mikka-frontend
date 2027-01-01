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

export function threadContexts(
  rows: readonly ThreadIdentity[],
  factories: readonly { id: string; name: string }[] = [],
) {
  const names = new Map(factories.map(({ id, name }) => [id, name]))
  const groups = new Map<string, ThreadIdentity[]>()
  for (const row of rows) {
    const title = (row.title || i18n.t('Work thread', { ns: 'shell' })).trim().replace(/\s+/g, ' ')
    const group = groups.get(title)
    if (group) group.push(row)
    else groups.set(title, [row])
  }
  const contexts = new Map<string, string>()
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const candidates = [
      group.map(({ botId }) => botId && names.get(botId)),
      group.map(({ identifier }) => identifier),
      group.map(({ pulls }) => pulls?.[0]?.url.split('/')[4]),
      group.map(({ threadId }) => threadId.slice(-6)),
      group.map(({ threadId }) => threadId.slice(0, 6)),
    ]
    const labels = candidates.find((values) => values.every(Boolean) && new Set(values).size === group.length)
    group.forEach(({ threadId }, index) => contexts.set(threadId, labels?.[index] || threadId))
  }
  return contexts
}
