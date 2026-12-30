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
