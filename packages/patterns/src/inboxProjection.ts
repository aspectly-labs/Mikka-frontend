import { i18n } from '@mikka/i18n'
import type { InboxItem } from '@mikka/client'

export type InboxAttentionKind = NonNullable<InboxItem['attentionKind']>
export type InboxAttentionFilter = 'all' | 'snoozed' | InboxAttentionKind
type InboxPrimaryAction = 'approve_spec' | 'reply' | 'open' | 'accept' | 'dismiss' | 'reopen'
type BadgeTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'

export const INBOX_ATTENTION_BADGE = {
  question: { label: 'Asked question', tone: 'working' },
  answered_question: { label: 'Answered question', tone: 'success' },
  spec_review: { label: 'Spec review', tone: 'attention' },
  pr_review: { label: 'PR review', tone: 'success' },
  blocked: { label: 'Blocked', tone: 'attention' },
  failed: { label: 'Failed', tone: 'destructive' },
} as const satisfies Record<InboxAttentionKind, { label: string; tone: BadgeTone }>

export const INBOX_PENDING_ATTENTION_KINDS = (
  Object.keys(INBOX_ATTENTION_BADGE) as InboxAttentionKind[]
).filter((kind) => kind !== 'answered_question')

const INBOX_SPECIFIC_BLOCK_REASONS = {
  offline: 'Device offline',
  quota: 'Out of quota',
  subscription: 'Subscription issue',
  api_key: 'API key required',
  access_denied: 'Access denied',
} as const

export function inboxItemKey(item: Pick<InboxItem, 'id' | 'type' | 'completion'>): string {
  return item.completion?.id ?? item.type + ':' + item.id
}

export function formatInboxTime(iso: string, language: string): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  return new Intl.DateTimeFormat(language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed)
}

export function formatRelativeInboxTime(iso: string, language: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const diffSec = Math.round((nowMs - parsed) / 1000)
  if (diffSec < 60) return i18n.t('Now', { ns: 'shell' })
  const isZh = language.toLowerCase().startsWith('zh')
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return isZh ? mins + '分钟前' : mins + 'm'
  const hours = Math.floor(mins / 60)
  if (hours < 24) return isZh ? hours + '小时前' : hours + 'h'
  const days = Math.floor(hours / 24)
  if (days < 7) return isZh ? days + '天前' : days + 'd'
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' }).format(parsed)
}

export function resolveInboxAttentionKind(
  item: Pick<InboxItem, 'attentionKind' | 'needsYouKind' | 'factoryStage' | 'reason'>,
): InboxAttentionKind | null {
  if (item.attentionKind) return item.attentionKind
  if (item.needsYouKind) return item.needsYouKind
  if (item.reason === 'needsReply' || item.reason === 'confirm') return 'question'
  if (item.reason === 'review') return item.factoryStage === 'spec' ? 'spec_review' : 'pr_review'
  if (item.reason === 'failed') return 'failed'
  if (item.reason === 'blocked' || (item.reason && Object.hasOwn(INBOX_SPECIFIC_BLOCK_REASONS, item.reason)))
    return 'blocked'
  return null
}

export function inboxBlockReasonLabel(reason: InboxItem['reason']): string | null {
  if (!reason || !Object.hasOwn(INBOX_SPECIFIC_BLOCK_REASONS, reason)) return null
  return i18n.t(INBOX_SPECIFIC_BLOCK_REASONS[reason as keyof typeof INBOX_SPECIFIC_BLOCK_REASONS], {
    ns: 'shell',
  })
}

export function resolveInboxPrimaryAction(item: InboxItem, tab: 'open' | 'done'): InboxPrimaryAction | null {
  if (tab === 'done') {
    if (item.actions.includes('reopen')) return 'reopen'
    if (item.actions.includes('open') || item.threadId || item.runId) return 'open'
    return null
  }
  const kind = resolveInboxAttentionKind(item)
  if (kind === 'spec_review' && item.actions.includes('open') && item.factoryTaskId && item.factoryRevision)
    return 'approve_spec'
  if (kind === 'question' && item.actions.includes('reply') && (item.factoryTaskId || item.threadId))
    return 'reply'
  if (item.actions.includes('accept')) return 'accept'
  if (item.actions.includes('open')) return 'open'
  if (item.actions.includes('dismiss')) return 'dismiss'
  return null
}
