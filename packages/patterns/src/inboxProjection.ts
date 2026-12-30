import { i18n } from '@mikka/i18n'
import type { Detail, FactoryReviewSummary, InboxItem, ReviewCheckCounts } from '@mikka/client'

export type InboxAttentionKind = NonNullable<InboxItem['attentionKind']>
export type InboxAttentionFilter = 'all' | 'snoozed' | InboxAttentionKind
type InboxPrimaryAction = 'open' | 'accept' | 'dismiss' | 'reopen'
type BadgeTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'

export const INBOX_ATTENTION_BADGE = {
  question: { label: 'Asked question', tone: 'working' },
  answered_question: { label: 'Answered question', tone: 'success' },
  spec_review: { label: 'Spec review', tone: 'attention' },
  pr_review: { label: 'Review requested', tone: 'attention' },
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

export function inboxSourceLabel(source: string) {
  return source === 'foreman'
    ? i18n.t('Bot', { ns: 'shell' })
    : source === 'agent'
      ? i18n.t('Agent', { ns: 'factory' })
      : source
}

// The list and detail can refresh in either order. The turn is also the
// decision identity when a Bot asks another question in the same thread.
export function currentInboxThread(item: InboxItem | null, detail: Detail | undefined) {
  if (item?.source !== 'foreman') return detail
  const owner = detail?.foreman
  const last = owner?.turns.at(-1)
  if (
    detail?.thread.threadId === item.threadId &&
    owner?.target === 'foreman' &&
    owner.turnId === item.id &&
    last?.id === item.id &&
    last.outcome === 'question'
  )
    return detail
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
  if (diffSec < 60) return i18n.t('Now', { ns: 'shell', lng: language })
  const isZh = language.toLowerCase().startsWith('zh')
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return isZh ? mins + '分钟前' : mins + 'm'
  const hours = Math.floor(mins / 60)
  if (hours < 24) return isZh ? hours + '小时前' : hours + 'h'
  const days = Math.floor(hours / 24)
  if (days < 7) return isZh ? days + '天前' : days + 'd'
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' }).format(parsed)
}

export function formatLongRelativeInboxTime(iso: string, language: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const mins = Math.max(0, Math.round((nowMs - parsed) / 60_000))
  if (mins < 1) return i18n.t('Just now', { ns: 'factory', lng: language })
  const rtf = new Intl.RelativeTimeFormat(language, { numeric: 'auto' })
  if (mins < 60) return rtf.format(-mins, 'minute')
  const hours = Math.round(mins / 60)
  if (hours < 24) return rtf.format(-hours, 'hour')
  return rtf.format(-Math.round(hours / 24), 'day')
}

export function formatShortInboxDate(iso: string, language: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const d = new Date(parsed)
  const now = new Date(nowMs)
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const dayDiff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
  if (dayDiff === 0) return i18n.t('Today', { ns: 'factory', lng: language })
  if (dayDiff === 1) return i18n.t('Yesterday', { ns: 'factory', lng: language })
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' }).format(parsed)
}

export function formatInboxChangesFact(
  summary: Pick<FactoryReviewSummary, 'changedFiles' | 'additions' | 'deletions'> | null | undefined,
  language: string,
): string | null {
  if (!summary) return null
  const parts: string[] = []
  if (typeof summary.changedFiles === 'number') {
    parts.push(
      i18n.t('{{count, number}} files', { ns: 'factory', lng: language, count: summary.changedFiles }),
    )
  }
  if (typeof summary.additions === 'number' || typeof summary.deletions === 'number') {
    const adds = summary.additions ?? 0
    const dels = summary.deletions ?? 0
    parts.push('+' + adds + ' / -' + dels)
  }
  return parts.length ? parts.join(' · ') : null
}

export function formatInboxChecksFact(
  checks: ReviewCheckCounts | null | undefined,
  language: string,
): string | null {
  if (!checks) return null
  const parts: string[] = []
  if (checks.failed > 0)
    parts.push(i18n.t('{{count, number}} failed', { ns: 'factory', lng: language, count: checks.failed }))
  if (checks.passed > 0)
    parts.push(i18n.t('{{count, number}} passed', { ns: 'factory', lng: language, count: checks.passed }))
  if (checks.pending > 0)
    parts.push(i18n.t('{{count, number}} pending', { ns: 'factory', lng: language, count: checks.pending }))
  return parts.length ? parts.join(' · ') : null
}

export function formatQuestionAnswerSubmission(optionLabel: string | undefined, customText: string): string {
  return customText.length ? customText.trim() : (optionLabel?.trim() ?? '')
}

export function middleTruncate(label: string, max = 28): string {
  if (label.length <= max) return label
  const tail = Math.min(11, Math.floor(max / 2.5))
  return label.slice(0, max - tail - 1).trimEnd() + '…' + label.slice(-tail)
}

export function parseCsvPreview(text: string, delimiter = ',', maxRows = 40): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === delimiter) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      cell = ''
      if (row.some((value) => value.trim() !== '')) rows.push(row)
      row = []
      if (rows.length >= maxRows) return rows
    } else {
      cell += ch
    }
  }
  row.push(cell)
  if (row.some((value) => value.trim() !== '')) rows.push(row)
  return rows
}

const RECEIPT_LABELS = {
  answered: 'Answered',
  approved: 'Approved',
  merged: 'Merged',
  accepted: 'Accepted',
  rejected: 'Rejected',
  dismissed: 'Marked done',
} as const satisfies Record<NonNullable<InboxItem['completion']>['action'], string>

export function inboxCompletionLabel(item: Pick<InboxItem, 'type' | 'completion'>) {
  const action = item.completion?.action
  const label =
    action === 'accepted' && item.type === 'suggestion'
      ? 'Delegated'
      : action
        ? RECEIPT_LABELS[action]
        : 'Done'
  return i18n.t(label, { ns: 'factory' })
}

export function resolveInboxAttentionKind(
  item: Pick<InboxItem, 'attentionKind' | 'needsYouKind' | 'factoryStage' | 'reason' | 'completion'>,
): InboxAttentionKind | null {
  if (item.completion) return item.completion.action === 'answered' ? 'answered_question' : null
  if (item.attentionKind !== undefined) return item.attentionKind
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
    if (item.actions.includes('open')) return 'open'
    return null
  }
  if (item.type === 'suggestion' && item.actions.includes('accept')) return 'accept'
  if (item.actions.includes('open')) return 'open'
  if (item.actions.includes('dismiss')) return 'dismiss'
  return null
}
