import { useTranslation } from 'react-i18next'
import type { FactoryFlowData, InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import {
  Check,
  CircleAlert,
  ExternalLink,
  FileText,
  Inbox as InboxIcon,
  ListChecks,
  RotateCcw,
  Split,
} from 'lucide-react'
import { Notice, type OpenView } from './controls'
import {
  formatInboxChangesFact,
  formatInboxChecksFact,
  formatInboxTime,
  formatLongRelativeInboxTime,
  inboxBlockReasonLabel,
  inboxCompletionLabel,
  resolveInboxPrimaryAction,
  type InboxAttentionKind,
} from './FactoryProjection'
import { InboxSecondaryControls } from './InboxActions'

export type InboxConfirmation = {
  itemKey: string
  title: string
  detail?: string
}

function InboxMetaPill({ kind, tab }: { kind: InboxAttentionKind | null; tab: 'open' | 'done' }) {
  const { t } = useTranslation('factory')
  if (tab !== 'open') return null
  if (kind === 'spec_review')
    return (
      <span
        data-slot="inbox-attention-pill"
        data-tone="attention"
        className="shrink-0 rounded-sm border border-status-attention/25 bg-status-attention/10 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-status-attention"
      >
        {t('Plan review')}
      </span>
    )
  if (kind === 'blocked')
    return (
      <span
        data-slot="inbox-attention-pill"
        data-tone="attention"
        className="shrink-0 rounded-sm border border-status-attention/25 bg-status-attention/10 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-status-attention"
      >
        {t('Blocked')}
      </span>
    )
  if (kind === 'failed')
    return (
      <span
        data-slot="inbox-attention-pill"
        data-tone="destructive"
        className="shrink-0 rounded-sm bg-diff-remove-bg px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-diff-remove-fg"
      >
        {t('Failed')}
      </span>
    )
  return null
}

export function InboxDetailHeader({
  item,
  tab,
  kind,
  heading,
  metaLabel,
  narrow,
}: {
  item: InboxItem
  tab: 'open' | 'done'
  kind: InboxAttentionKind | null
  heading: string
  metaLabel: string
  narrow?: boolean
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const at = item.completion?.at ?? item.occurredAt
  return (
    <header>
      <p className="flex min-w-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
        <span className="inbox-meta-glyph flex size-3.5 shrink-0 items-center justify-center">
          <InboxKindGlyph kind={kind} />
        </span>
        <InboxMetaPill kind={kind} tab={tab} />
        <span className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
          <span className="min-w-0 truncate" dir="auto">
            {metaLabel}
          </span>
          {at && (
            <>
              <span aria-hidden="true">·</span>
              <time
                dateTime={at}
                title={formatInboxTime(at, i18n.language)}
                className="shrink-0 tabular-nums"
              >
                {tab === 'done'
                  ? t('Done', { ns: 'factory' })
                  : formatLongRelativeInboxTime(at, i18n.language)}
              </time>
            </>
          )}
        </span>
      </p>
      {narrow ? (
        <h2
          className="mt-2.5 text-xl font-medium leading-snug tracking-tight text-balance wrap-anywhere text-foreground outline-none"
          tabIndex={-1}
          dir="auto"
        >
          {heading}
        </h2>
      ) : (
        <h2
          className="mt-2.5 text-2xl font-medium leading-snug tracking-tight text-balance wrap-anywhere text-foreground outline-none"
          tabIndex={-1}
          dir="auto"
        >
          {heading}
        </h2>
      )}
      {item.snoozedUntil && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('Snoozed until {{time}}', { time: formatInboxTime(item.snoozedUntil, i18n.language) })}
        </p>
      )}
    </header>
  )
}

export function InboxKindGlyph({ kind }: { kind: InboxAttentionKind | null }) {
  if (kind === 'spec_review' || kind === 'pr_review')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-attention">
        <FileText />
      </span>
    )
  if (kind === 'question')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-working">
        <Split />
      </span>
    )
  if (kind === 'answered_question')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-success">
        <Check />
      </span>
    )
  if (kind === 'failed')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-destructive">
        <CircleAlert />
      </span>
    )
  if (kind === 'blocked')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-attention">
        <CircleAlert />
      </span>
    )
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 text-muted-foreground">
      <InboxIcon />
    </span>
  )
}

export function InboxSentMark({ large }: { large?: boolean }) {
  const paths = (
    <>
      <circle className="inbox-sent-ring" cx="12" cy="12" r="10.25" />
      <path className="inbox-sent-tick" d="m7.6 12.3 3 3 5.8-6.2" pathLength={1} />
    </>
  )
  return large ? (
    <svg
      className="size-9 shrink-0 overflow-visible"
      viewBox="0 0 24 24"
      width={36}
      height={36}
      aria-hidden="true"
    >
      {paths}
    </svg>
  ) : (
    <svg
      className="size-6 shrink-0 overflow-visible"
      viewBox="0 0 24 24"
      width={24}
      height={24}
      aria-hidden="true"
    >
      {paths}
    </svg>
  )
}

export function InboxSentView({
  title,
  detail,
  compact,
}: {
  title: string
  detail?: string
  compact?: boolean
}) {
  const body = (
    <>
      <InboxSentMark />
      <div className="flex min-w-0 flex-col">
        <span className="text-xs font-medium text-foreground">{title}</span>
        {detail && (
          <span className="truncate text-xs text-muted-foreground" dir="auto">
            {detail}
          </span>
        )}
      </div>
    </>
  )
  if (compact) {
    return (
      <div
        role="status"
        data-slot="inbox-confirmation"
        className="inbox-sent mb-4 flex items-center gap-2.5 rounded-xl border bg-card px-3 py-2 shadow-xs"
      >
        {body}
      </div>
    )
  }
  return (
    <div role="status" data-slot="inbox-confirmation" className="inbox-sent mt-6 flex items-start gap-3">
      {body}
    </div>
  )
}

export function InboxEmptyState(p: {
  tab: 'open' | 'done'
  empty: boolean
  confirmation: InboxConfirmation | null
  error: unknown
  retryError?: () => void
  onOpenThreads: OpenView
}) {
  const { t } = useTranslation(['factory', 'threads'])
  return (
    <section
      data-slot="inbox-detail"
      aria-label={t('Inbox detail')}
      className="capy-scroll inbox-detail-pane relative flex min-h-0 min-w-0 flex-1 flex-col"
    >
      {(p.confirmation || Boolean(p.error)) && (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-6 pt-8">
          {p.confirmation && (
            <InboxSentView title={p.confirmation.title} detail={p.confirmation.detail} compact />
          )}
          <Notice error={p.error} retry={p.retryError} />
        </div>
      )}
      {p.empty && !p.error && (
        <div data-slot="inbox-empty" className="flex flex-1 items-center justify-center px-6 py-8">
          <div className="inbox-caught flex flex-col items-center gap-3 text-center">
            <InboxSentMark large />
            <h2 className="text-base font-medium text-foreground">
              {p.tab === 'open' ? t('You’re all caught up') : t('No completed items')}
            </h2>
            {p.tab === 'open' && (
              <Button variant="outline" onClick={() => void p.onOpenThreads('threads')}>
                <ListChecks aria-hidden="true" />
                {t('View threads', { ns: 'threads' })}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

export function InboxFactsCard({
  item,
  flowData,
  stageLabel,
  reviewVerdict,
}: {
  item: InboxItem
  flowData: FactoryFlowData | null | undefined
  stageLabel: string | null
  reviewVerdict: string | null
}) {
  const { t, i18n } = useTranslation('factory')
  const summary = flowData?.review?.summary
  const branch = summary?.branch?.trim() || null
  const changes = formatInboxChangesFact(summary, i18n.language)
  const checks = formatInboxChecksFact(summary?.checks, i18n.language)
  const specificReason = inboxBlockReasonLabel(item.reason)
  const rows: { label: string; value: string }[] = []
  if (stageLabel) rows.push({ label: t('Stage'), value: stageLabel })
  if (flowData?.pullRequest?.state === 'closed') rows.push({ label: t('PR'), value: t('PR closed') })
  if (flowData?.pullRequest?.state === 'merged') rows.push({ label: t('PR'), value: t('Merged') })
  if (branch) rows.push({ label: t('Branch'), value: branch })
  if (changes) rows.push({ label: t('Changes'), value: changes })
  if (checks) rows.push({ label: t('Checks'), value: checks })
  if (reviewVerdict) rows.push({ label: t('Review'), value: reviewVerdict })
  if (specificReason) rows.push({ label: t('Reason'), value: specificReason })

  if (!rows.length) return null
  return (
    <div className="mt-6 md:mt-8">
      <dl
        data-slot="inbox-facts"
        className="divide-y divide-border rounded-xl border bg-card px-4 py-1 shadow-xs"
      >
        {rows.map((row) => (
          <div key={row.label} className="flex min-h-10 items-center gap-3">
            <dt className="w-20 shrink-0 text-xs text-muted-foreground">{row.label}</dt>
            <dd className="min-w-0 flex-1 py-2.5 text-sm wrap-anywhere text-foreground" dir="auto">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function InboxDoneView({
  item,
  busy,
  onAction,
}: {
  item: InboxItem
  busy: boolean
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const completedAt = item.completion?.at ?? item.occurredAt
  const answer = item.completion?.action === 'answered' && item.completion.answer
  const primary = resolveInboxPrimaryAction(item, 'done') ?? undefined
  const reopen = primary === 'reopen'
  const Icon = reopen ? RotateCcw : ExternalLink
  return (
    <div data-slot="inbox-done" className="mt-6 flex flex-col gap-4">
      <div className="rounded-xl border bg-card shadow-xs">
        <div className="inbox-chosen-row flex min-h-11 items-center gap-2.5 px-4 text-sm">
          <Check aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground" dir="auto">
            {inboxCompletionLabel(item)}
          </span>
          {completedAt && (
            <time
              dateTime={completedAt}
              title={formatInboxTime(completedAt, i18n.language)}
              className="shrink-0 text-xs tabular-nums text-muted-foreground"
            >
              {formatLongRelativeInboxTime(completedAt, i18n.language)}
            </time>
          )}
        </div>
        {answer && (
          <p dir="auto" className="px-4 pb-4 text-sm leading-6 whitespace-pre-wrap wrap-anywhere">
            {answer}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        {primary && (
          <Button
            variant="outline"
            title={reopen ? t('Move to pending') : undefined}
            disabled={busy}
            onClick={() => onAction(item, primary)}
          >
            <Icon aria-hidden="true" />
            {t(reopen ? 'Reopen' : 'Open thread', { ns: 'factory' })}
          </Button>
        )}
        <InboxSecondaryControls
          item={item}
          tab="done"
          busy={busy}
          skipPrimary={primary}
          onAction={onAction}
        />
      </div>
    </div>
  )
}
