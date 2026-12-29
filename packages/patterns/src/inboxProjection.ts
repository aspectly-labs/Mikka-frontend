import type { InboxItem } from '@mikka/client'

export type InboxAttentionKind = NonNullable<InboxItem['attentionKind']>
export type InboxAttentionFilter = 'all' | InboxAttentionKind
type BadgeTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'

export const INBOX_ATTENTION_BADGE = {
  question: { label: 'Asked question', tone: 'attention' },
  answered_question: { label: 'Answered question', tone: 'neutral' },
  spec_review: { label: 'Spec review', tone: 'attention' },
  pr_review: { label: 'PR review', tone: 'attention' },
  blocked: { label: 'Blocked', tone: 'attention' },
  failed: { label: 'Failed', tone: 'destructive' },
} as const satisfies Record<InboxAttentionKind, { label: string; tone: BadgeTone }>

export const INBOX_PENDING_ATTENTION_KINDS = (
  Object.keys(INBOX_ATTENTION_BADGE) as InboxAttentionKind[]
).filter((kind) => kind !== 'answered_question')

export const INBOX_SPECIFIC_BLOCK_REASONS = {
  offline: 'Device offline',
  quota: 'Out of quota',
  subscription: 'Subscription issue',
  api_key: 'API key required',
  access_denied: 'Access denied',
} as const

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

export function isBlockedInboxItem(
  item: Pick<InboxItem, 'attentionKind' | 'needsYouKind' | 'factoryStage' | 'reason'>,
): boolean {
  const kind = resolveInboxAttentionKind(item)
  return kind === 'blocked' || kind === 'failed'
}
