import { factoryDirectoryFilters, directoryAttentionLabel } from './directoryProjection'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadRow } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { ChevronRight, Inbox, OctagonAlert, X } from 'lucide-react'
import { useDirectory } from './controls'
import { ProgressRing } from './ProgressRing'

export type AwaySummaryBucket = 'completed' | 'needs_you' | 'blocked'

export type AwaySummaryItem = {
  id: string
  threadId: string
  title: string
  bucket: AwaySummaryBucket
  detail?: string | null
  updatedAt?: string | null
  actionKind?: 'thread' | 'inbox'
}

export type AwaySummaryCounts = Record<AwaySummaryBucket, number>

export type AwaySummaryProjection = {
  items: AwaySummaryItem[]
  counts: AwaySummaryCounts
  signature: string
}

export type AwaySummaryCardProps = {
  items: readonly AwaySummaryItem[]
  onOpenThread: (threadId: string) => void
  onOpenInbox?: () => void
  onDismiss?: () => void
  dismissed?: boolean
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  maxVisible?: number
  partial?: boolean
}

export type WorkspaceAwaySummaryCardProps = {
  scope: string
  botId?: string | null
  onOpenThread: (threadId: string) => void
  onOpenInbox: () => void
}

const BUCKET_ORDER: Record<AwaySummaryBucket, number> = {
  needs_you: 0,
  blocked: 1,
  completed: 2,
}

function timestampValue(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function countAwaySummaryBuckets(items: readonly AwaySummaryItem[]): AwaySummaryCounts {
  const counts: AwaySummaryCounts = { completed: 0, needs_you: 0, blocked: 0 }
  for (const item of items) counts[item.bucket]++
  return counts
}

function describeAwayDetail(row: ThreadRow, bucket: AwaySummaryBucket, language: string): string | null {
  if (bucket !== 'completed') return directoryAttentionLabel(row, language)
  const pullTitle = row.pulls?.[0]?.title
  if (pullTitle) return pullTitle
  if (row.taskTitle && row.taskTitle !== row.title) return row.taskTitle
  return row.identifier ?? null
}

export function projectAwaySummary(
  threads: readonly ThreadRow[],
  options?: { botId?: string | null; language?: string },
): AwaySummaryProjection {
  const language = options?.language ?? i18n.language
  const botFilter = options?.botId ?? null
  const items: AwaySummaryItem[] = []
  for (const row of threads) {
    if (
      !row.unread ||
      row.workStatus === 'archived' ||
      row.workStatus === 'working' ||
      row.workStatus === 'waiting' ||
      row.factoryStage === 'cancelled'
    )
      continue
    if (botFilter && row.botId !== botFilter) continue
    const bucket: AwaySummaryBucket = row.workStatus === 'done' ? 'completed' : row.workStatus
    items.push({
      id: row.directoryId,
      threadId: row.threadId,
      title: row.title,
      bucket,
      detail: describeAwayDetail(row, bucket, language),
      updatedAt: row.at ?? null,
      actionKind: 'thread',
    })
  }
  items.sort((a, b) => {
    if (BUCKET_ORDER[a.bucket] !== BUCKET_ORDER[b.bucket]) {
      return BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]
    }
    return timestampValue(b.updatedAt) - timestampValue(a.updatedAt)
  })
  const counts = countAwaySummaryBuckets(items)
  const signature = items
    .map((item) => item.threadId + ':' + item.bucket + ':' + (item.updatedAt ?? ''))
    .join('|')
  return { items, counts, signature }
}

const BUCKET_LABEL_KEYS = {
  completed: 'Completed',
  needs_you: 'Needs you',
  blocked: 'Blocked',
} as const satisfies Record<AwaySummaryBucket, string>

function BucketIcon({ bucket, label }: { bucket: AwaySummaryBucket; label: string }) {
  if (bucket === 'needs_you')
    return (
      <span
        data-slot="away-summary-glyph"
        data-bucket="needs_you"
        className="inline-flex size-4 shrink-0 items-center justify-center"
      >
        <ProgressRing mode="waiting" tone="attention" />
        <span className="sr-only">{label}</span>
      </span>
    )
  if (bucket === 'blocked')
    return (
      <span
        data-slot="away-summary-glyph"
        data-bucket="blocked"
        className="inline-flex size-4 shrink-0 items-center justify-center text-destructive"
      >
        <OctagonAlert aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </span>
    )
  return (
    <span
      data-slot="away-summary-glyph"
      data-bucket="completed"
      className="inline-flex size-4 shrink-0 items-center justify-center"
    >
      <ProgressRing value={1} tone="working" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function AwaySummaryRow({
  item,
  onOpenThread,
  onOpenInbox,
  showRowInbox,
}: {
  item: AwaySummaryItem
  onOpenThread: (threadId: string) => void
  onOpenInbox?: () => void
  showRowInbox: boolean
}) {
  const { t } = useTranslation('factory')
  const title = item.title || t('Work thread', { ns: 'shell' })
  const bucketLabel = t(BUCKET_LABEL_KEYS[item.bucket])
  const jumpToInbox = item.actionKind === 'inbox' && Boolean(onOpenInbox)
  const renderInboxButton =
    item.bucket === 'needs_you' && showRowInbox && !jumpToInbox && Boolean(onOpenInbox)
  const showRespondHint = item.bucket === 'needs_you' && !renderInboxButton
  const handleRowClick = () => {
    if (jumpToInbox && onOpenInbox) onOpenInbox()
    else onOpenThread(item.threadId)
  }

  return (
    <li
      data-slot="away-summary-row"
      data-bucket={item.bucket}
      data-thread-id={item.threadId}
      className="away-summary-row flex min-w-0 items-center gap-1.5 px-1 py-0.5"
    >
      <div className="min-w-0 flex-1">
        <Button variant="row" onClick={handleRowClick}>
          <BucketIcon bucket={item.bucket} label={bucketLabel} />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</span>
          {item.detail && (
            <span
              data-slot="away-summary-detail"
              className="hidden max-w-44 shrink truncate text-muted-foreground sm:inline"
            >
              {item.detail}
            </span>
          )}
          {showRespondHint && (
            <span data-slot="away-summary-cta" className="mikka-needs-pill">
              {t('Respond')}
            </span>
          )}
          <span className="away-summary-chevron inline-flex shrink-0 text-muted-foreground">
            <ChevronRight aria-hidden="true" />
          </span>
        </Button>
      </div>
      {renderInboxButton && onOpenInbox && (
        <Button variant="outline" aria-label={t('Open Inbox')} onClick={onOpenInbox}>
          <Inbox aria-hidden="true" />
          <span>{t('Inbox', { ns: 'shell' })}</span>
        </Button>
      )}
    </li>
  )
}

export function AwaySummaryCard({
  items,
  onOpenThread,
  onOpenInbox,
  onDismiss,
  dismissed: controlledDismissed,
  defaultOpen = true,
  open,
  onOpenChange,
  maxVisible = 5,
  partial,
}: AwaySummaryCardProps) {
  const { t } = useTranslation('factory')
  const [localDismissed, setLocalDismissed] = useState(false)
  const isDismissed = controlledDismissed ?? localDismissed
  if (isDismissed || items.length === 0) return null

  const counts = countAwaySummaryBuckets(items)
  const visibleItems = items.slice(0, Math.max(1, maxVisible))
  const overflowCount = Math.max(0, items.length - visibleItems.length)
  const visibleNeedsYouCount = visibleItems.filter((item) => item.bucket === 'needs_you').length
  const showRowInbox = Boolean(onOpenInbox) && counts.needs_you === 1 && visibleNeedsYouCount === 1
  const showFooterInbox = Boolean(onOpenInbox) && counts.needs_you > 0 && !showRowInbox

  const handleDismiss = () => {
    if (controlledDismissed === undefined) setLocalDismissed(true)
    onDismiss?.()
  }

  const trigger = (
    <span
      data-slot="away-summary-counts"
      className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5"
    >
      <span className="font-medium text-foreground">
        {partial ? t('Recent unread updates') : t('While you were away')}
      </span>
      {counts.completed > 0 && (
        <span data-slot="away-count-completed" className="tabular-nums text-muted-foreground">
          {t('Completed · {{count, number}}', { count: counts.completed })}
        </span>
      )}
      {counts.needs_you > 0 && (
        <span data-slot="away-count-needs-you" className="tabular-nums text-muted-foreground">
          {t('Needs you · {{count, number}}', { count: counts.needs_you })}
        </span>
      )}
      {counts.blocked > 0 && (
        <span data-slot="away-count-blocked" className="tabular-nums text-muted-foreground">
          {t('Blocked · {{count, number}}', { count: counts.blocked })}
        </span>
      )}
    </span>
  )

  const dismissAction = (
    <Button variant="icon" aria-label={t('Dismiss')} title={t('Dismiss')} onClick={handleDismiss}>
      <X aria-hidden="true" />
      <span className="sr-only">{t('Dismiss')}</span>
    </Button>
  )

  return (
    <section
      aria-label={partial ? t('Recent unread updates') : t('While you were away')}
      data-slot="away-summary-card"
      className="away-summary rounded-xl border border-border bg-card shadow-xs text-xs text-card-foreground"
    >
      <Disclosure
        defaultOpen={defaultOpen}
        open={open}
        onOpenChange={onOpenChange}
        trigger={trigger}
        trailing={dismissAction}
      >
        <div data-slot="away-summary-body" className="flex flex-col border-t border-border/70">
          <ul className="away-summary-list flex flex-col divide-y divide-border/60">
            {visibleItems.map((item) => (
              <AwaySummaryRow
                key={item.id}
                item={item}
                onOpenThread={onOpenThread}
                onOpenInbox={onOpenInbox}
                showRowInbox={showRowInbox}
              />
            ))}
          </ul>
          {(overflowCount > 0 || showFooterInbox) && (
            <div
              data-slot="away-summary-footer"
              className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-2.5 py-1.5"
            >
              <span className="tabular-nums text-muted-foreground">
                {overflowCount > 0 ? t('{{count, number}} more', { count: overflowCount }) : ''}
              </span>
              {showFooterInbox && (
                <Button variant="ghost" onClick={onOpenInbox}>
                  <Inbox aria-hidden="true" />
                  <span>{t('Review in Inbox')}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      </Disclosure>
    </section>
  )
}

function readDismissedSignature(storageKey: string): string | null {
  try {
    return sessionStorage.getItem(storageKey)
  } catch {
    // boundary-fallback: browser sessionStorage may be blocked in restricted contexts
    return null
  }
}

function writeDismissedSignature(storageKey: string, signature: string) {
  try {
    sessionStorage.setItem(storageKey, signature)
  } catch {
    // boundary-fallback: browser sessionStorage can throw on quota exceeded or blocked storage
  }
}

export function WorkspaceAwaySummaryCard({
  scope,
  botId = null,
  onOpenThread,
  onOpenInbox,
}: WorkspaceAwaySummaryCardProps) {
  const { i18n: activeI18n } = useTranslation('factory')
  const { query, rows } = useDirectory(scope, factoryDirectoryFilters(botId))
  const storageKey = scope + ':away:' + (botId ?? 'workspace')
  const [dismissed, setDismissed] = useState<{ key: string; signature: string | null }>(() => ({
    key: storageKey,
    signature: readDismissedSignature(storageKey),
  }))
  const dismissedSignature =
    dismissed.key === storageKey ? dismissed.signature : readDismissedSignature(storageKey)
  const summary = projectAwaySummary(rows, { botId, language: activeI18n.language })
  if (summary.items.length === 0 || dismissedSignature === summary.signature) return null

  return (
    <div data-slot="away-summary-container" className="mx-auto w-full max-w-4xl px-5 pt-3 sm:px-7">
      <AwaySummaryCard
        items={summary.items}
        partial={query.hasNextPage}
        onOpenThread={onOpenThread}
        onOpenInbox={onOpenInbox}
        onDismiss={() => {
          setDismissed({ key: storageKey, signature: summary.signature })
          writeDismissedSignature(storageKey, summary.signature)
        }}
      />
    </div>
  )
}
