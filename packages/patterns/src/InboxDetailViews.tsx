import { useTranslation } from 'react-i18next'
import type { FactoryFlowData, InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import {
  Check,
  CircleAlert,
  ExternalLink,
  FileText,
  GitPullRequest,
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
      <span data-slot="inbox-attention-pill" data-tone="attention" className="inbox-pill">
        {t('Plan review')}
      </span>
    )
  if (kind === 'blocked')
    return (
      <span data-slot="inbox-attention-pill" data-tone="attention" className="inbox-pill">
        {t('Blocked')}
      </span>
    )
  if (kind === 'failed')
    return (
      <span data-slot="inbox-attention-pill" data-tone="destructive" className="inbox-pill">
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
}: {
  item: InboxItem
  tab: 'open' | 'done'
  kind: InboxAttentionKind | null
  heading: string
  metaLabel: string
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const at = item.completion?.at ?? item.occurredAt
  return (
    <header>
      <p className="inbox-meta">
        <span className="inbox-meta-glyph">
          <InboxKindGlyph kind={tab === 'done' ? 'answered_question' : kind} />
        </span>
        <InboxMetaPill kind={kind} tab={tab} />
        <span className="inbox-meta-text">
          <span className="inbox-meta-source" dir="auto">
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
      <h2 className="inbox-q" tabIndex={-1} dir="auto">
        {heading}
      </h2>
      {item.snoozedUntil && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t('Snoozed until {{time}}', { time: formatInboxTime(item.snoozedUntil, i18n.language) })}
        </p>
      )}
    </header>
  )
}

export function InboxKindGlyph({ kind }: { kind: InboxAttentionKind | null }) {
  if (kind === 'spec_review')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-attention">
        <FileText />
      </span>
    )
  if (kind === 'pr_review')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-success">
        <GitPullRequest />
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
  return (
    <svg
      data-large={large || undefined}
      className="inbox-sent-mark"
      viewBox="0 0 24 24"
      width={large ? 36 : 24}
      height={large ? 36 : 24}
      aria-hidden="true"
    >
      <circle className="inbox-sent-ring" cx="12" cy="12" r="10.25" />
      <path className="inbox-sent-tick" d="m7.6 12.3 3 3 5.8-6.2" pathLength={1} />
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
      <div role="status" data-slot="inbox-confirmation" className="inbox-sent-banner">
        {body}
      </div>
    )
  }
  return (
    <div role="status" data-slot="inbox-confirmation" className="inbox-sent">
      {body}
    </div>
  )
}

export function InboxEmptyState(p: {
  tab: 'open' | 'done'
  hasItems: boolean
  loading: boolean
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
      className="capy-scroll inbox-detail-pane"
    >
      {(p.confirmation || Boolean(p.error)) && (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-6 pt-8">
          {p.confirmation && (
            <InboxSentView title={p.confirmation.title} detail={p.confirmation.detail} compact />
          )}
          <Notice error={p.error} retry={p.retryError} />
        </div>
      )}
      {!p.loading && !p.hasItems && (
        <div data-slot="inbox-empty" className="inbox-center">
          <div className="inbox-caught">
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

function PullFactRow({ pullUrl }: { pullUrl: string }) {
  const { t } = useTranslation('factory')
  return (
    <div className="inbox-fact-row">
      <dt>{t('PR')}</dt>
      <dd>
        <a
          href={pullUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-status-working hover:underline"
        >
          <GitPullRequest aria-hidden="true" />
          <span>{t('Review and merge PR')}</span>
          <ExternalLink aria-hidden="true" />
        </a>
      </dd>
    </div>
  )
}

export function InboxFactsCard({
  item,
  flowData,
  stageLabel,
  reviewVerdict,
  pullUrl,
}: {
  item: InboxItem
  flowData: FactoryFlowData | null | undefined
  stageLabel: string | null
  reviewVerdict: string | null
  pullUrl?: string
}) {
  const { t, i18n } = useTranslation('factory')
  const summary = flowData?.review?.summary
  const branch = summary?.branch?.trim() || null
  const changes = formatInboxChangesFact(summary, i18n.language)
  const checks = formatInboxChecksFact(summary?.checks, i18n.language)
  const specificReason = inboxBlockReasonLabel(item.reason)
  const rows: { label: string; value: string }[] = []
  if (stageLabel) rows.push({ label: t('Stage'), value: stageLabel })
  if (branch) rows.push({ label: t('Branch'), value: branch })
  if (changes) rows.push({ label: t('Changes'), value: changes })
  if (checks) rows.push({ label: t('Checks'), value: checks })
  if (reviewVerdict) rows.push({ label: t('Review'), value: reviewVerdict })
  if (specificReason) rows.push({ label: t('Reason'), value: specificReason })

  if (!rows.length && !pullUrl) return null
  return (
    <div className="inbox-answer">
      <dl data-slot="inbox-facts" className="inbox-facts">
        {rows.map((row) => (
          <div key={row.label} className="inbox-fact-row">
            <dt>{row.label}</dt>
            <dd dir="auto">{row.value}</dd>
          </div>
        ))}
        {pullUrl && <PullFactRow pullUrl={pullUrl} />}
      </dl>
    </div>
  )
}

export function InboxDoneView({
  item,
  context,
  chosenLabel,
  stageLabel,
  reviewVerdict,
  pullUrl,
  busy,
  onAction,
}: {
  item: InboxItem
  context: string | null
  chosenLabel: string
  stageLabel: string | null
  reviewVerdict: string | null
  pullUrl?: string
  busy: boolean
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const completedAt = item.completion?.at ?? item.occurredAt
  const canReopen = item.actions.includes('reopen')
  return (
    <div data-slot="inbox-done" className="inbox-done">
      {context && (
        <p className="inbox-context" dir="auto">
          {context}
        </p>
      )}
      <div className="inbox-chosen">
        <div className="inbox-chosen-row">
          <Check aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground" dir="auto">
            {chosenLabel}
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
        {(stageLabel || reviewVerdict || pullUrl) && (
          <dl data-slot="inbox-facts" className="border-t px-4 py-1 divide-y divide-border">
            {stageLabel && (
              <div className="inbox-fact-row">
                <dt>{t('Stage', { ns: 'factory' })}</dt>
                <dd>{stageLabel}</dd>
              </div>
            )}
            {reviewVerdict && (
              <div className="inbox-fact-row">
                <dt>{t('Review', { ns: 'factory' })}</dt>
                <dd>{reviewVerdict}</dd>
              </div>
            )}
            {pullUrl && <PullFactRow pullUrl={pullUrl} />}
          </dl>
        )}
      </div>
      <div className="flex items-center gap-2">
        {canReopen && (
          <Button
            variant="outline"
            title={t('Move to pending')}
            disabled={busy}
            onClick={() => onAction(item, 'reopen')}
          >
            <RotateCcw aria-hidden="true" />
            {t('Reopen', { ns: 'factory' })}
          </Button>
        )}
        <InboxSecondaryControls
          item={item}
          tab="done"
          busy={busy}
          skipPrimary={canReopen ? 'reopen' : undefined}
          onAction={onAction}
        />
      </div>
    </div>
  )
}
