import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type FactoryFlowData, type InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowLeft, Check, CircleCheck, ExternalLink, GitPullRequest } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import {
  factoryStageLabel,
  formatInboxTime,
  formatRelativeInboxTime,
  INBOX_ATTENTION_BADGE,
  inboxBlockReasonLabel,
  projectWarpFactory,
  resolveInboxAttentionKind,
  reviewVerdictLabels,
  type InboxAttentionKind,
} from './FactoryProjection'
import { buildSecondaryButtons, InboxActionBar } from './InboxActions'
import { FactoryQuestionDecision, InboxKindGlyph, SpecNoteField, ThreadReplyDecision } from './InboxItemForms'
import { SemanticPill } from './PlanningBadges'

function FactRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="text-right font-medium text-foreground wrap-anywhere">{value}</span>
    </div>
  )
}

function ConfirmationPill({ text, centered }: { text: string | null; centered?: boolean }) {
  if (!text) return null
  if (centered) {
    return (
      <p
        role="status"
        data-slot="inbox-confirmation"
        className="mx-auto inline-flex w-fit items-center gap-1.5 rounded-full bg-diff-add-bg px-3 py-1 text-xs font-medium text-diff-add-fg"
      >
        <Check aria-hidden="true" />
        {text}
      </p>
    )
  }
  return (
    <p
      role="status"
      data-slot="inbox-confirmation"
      className="inline-flex w-fit items-center gap-1.5 rounded-full bg-diff-add-bg px-3 py-1 text-xs font-medium text-diff-add-fg"
    >
      <Check aria-hidden="true" />
      {text}
    </p>
  )
}

function InboxEmptyState(p: {
  tab: 'open' | 'done'
  hasItems: boolean
  loading: boolean
  confirmation: string | null
  error: unknown
  retryError?: () => void
  onOpenThreads: OpenView
}) {
  const { t } = useTranslation('factory')
  return (
    <section data-slot="inbox-detail" aria-label={t('Inbox detail')} className="capy-scroll flex-1 min-w-0">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8 sm:px-8">
        <ConfirmationPill text={p.confirmation} centered />
        <Notice error={p.error} retry={p.retryError} />
        {!p.loading && !p.hasItems && (
          <div
            data-slot="inbox-empty"
            className="mx-auto flex max-w-md flex-col items-center gap-3 py-8 text-center"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-9 items-center justify-center rounded-full bg-diff-add-bg text-diff-add-fg"
            >
              <CircleCheck />
            </span>
            <h2 className="text-xl font-medium text-foreground">
              {p.tab === 'open' ? t('You’re all caught up') : t('No completed items')}
            </h2>
            {p.tab === 'open' && (
              <Button variant="outline" onClick={() => void p.onOpenThreads('threads')}>
                {t('Open threads')}
              </Button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function InboxDetailHeader({
  item,
  kind,
  stageLabel,
}: {
  item: InboxItem
  kind: InboxAttentionKind | null
  stageLabel: string | null
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const badge = kind ? INBOX_ATTENTION_BADGE[kind] : null
  const at = item.completion?.at ?? item.occurredAt
  return (
    <header className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <InboxKindGlyph kind={kind} />
        {badge && (
          <SemanticPill
            slot="inbox-attention-pill"
            label={t(badge.label, { ns: 'factory' })}
            tone={badge.tone}
          />
        )}
        {stageLabel && <SemanticPill slot="inbox-stage-pill" label={stageLabel} tone="muted" />}
        <span>{item.source}</span>
        {at && (
          <time dateTime={at} title={formatInboxTime(at, i18n.language)} className="tabular-nums">
            {'· ' + formatRelativeInboxTime(at, i18n.language)}
          </time>
        )}
      </div>
      <h2 className="text-2xl font-medium tracking-tight wrap-anywhere text-foreground">
        {item.title || t('Untitled thread')}
      </h2>
      {item.snoozedUntil && (
        <p className="text-xs text-muted-foreground">
          {t('Snoozed until {{time}}', { time: formatInboxTime(item.snoozedUntil, i18n.language) })}
        </p>
      )}
    </header>
  )
}

function InboxFactsCard({
  item,
  tab,
  stageLabel,
  reviewVerdict,
  hasSpecTask,
  pullUrl,
}: {
  item: InboxItem
  tab: 'open' | 'done'
  stageLabel: string | null
  reviewVerdict: string | null
  hasSpecTask: boolean
  pullUrl?: string
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const specificReason = inboxBlockReasonLabel(item.reason)
  const completedAt = tab === 'done' && item.completion?.at ? item.completion.at : null
  const hasAnyFact = Boolean(
    stageLabel || specificReason || reviewVerdict || completedAt || hasSpecTask || pullUrl,
  )
  if (!hasAnyFact) return null
  return (
    <div data-slot="inbox-facts" className="flex flex-col gap-2.5 rounded-xl border bg-card p-4">
      {stageLabel && <FactRow label={t('Stage', { ns: 'factory' })} value={stageLabel} />}
      {specificReason && <FactRow label={t('Reason', { ns: 'factory' })} value={specificReason} />}
      {reviewVerdict && <FactRow label={t('Review', { ns: 'factory' })} value={reviewVerdict} />}
      {completedAt && (
        <FactRow
          label={t('Completed at', { ns: 'factory' })}
          value={formatInboxTime(completedAt, i18n.language)}
        />
      )}
      {hasSpecTask && (
        <FactRow
          label={t('Plan summary', { ns: 'factory' })}
          value={t('Approve the plan to start work', { ns: 'factory' })}
        />
      )}
      {pullUrl && (
        <div className="flex items-center justify-between gap-4 text-xs">
          <span className="shrink-0 text-muted-foreground">{t('PR', { ns: 'factory' })}</span>
          <a
            href={pullUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-status-working hover:underline"
          >
            <GitPullRequest aria-hidden="true" />
            <span>{t('Review and merge PR', { ns: 'factory' })}</span>
            <ExternalLink aria-hidden="true" />
          </a>
        </div>
      )}
    </div>
  )
}

type DetailProps = {
  scope: string
  account: Account
  tab: 'open' | 'done'
  item: InboxItem | null
  hasItems: boolean
  loading: boolean
  narrow: boolean
  busy: boolean
  approvingTaskId: string | null
  confirmation: string | null
  error: unknown
  retryError?: () => void
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  onBack?: () => void
  onOpenThreads: OpenView
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onQuestionAnswered: (taskId: string) => Promise<void>
  onThreadReplied: () => Promise<void>
}

function InboxItemDecisionBody(
  p: Omit<DetailProps, 'item' | 'hasItems' | 'loading' | 'onOpenThreads'> & {
    item: InboxItem
    kind: InboxAttentionKind | null
    flowData: FactoryFlowData | null | undefined
    flowError: unknown
    retryFlow: () => void
  },
) {
  const { t } = useTranslation(['shell', 'factory'])
  const { item, tab, kind, scope, account, busy, onAction } = p
  const flow = projectWarpFactory(p.flowData ?? null)
  const stageLabel = item.factoryStage ? factoryStageLabel(item.factoryStage) : null
  const specTask =
    tab === 'open' &&
    kind === 'spec_review' &&
    item.actions.includes('open') &&
    item.factoryTaskId &&
    item.factoryRevision
      ? { taskId: item.factoryTaskId, revision: item.factoryRevision }
      : null
  const isFactoryQuestion = Boolean(
    tab === 'open' && kind === 'question' && item.actions.includes('reply') && item.factoryTaskId,
  )
  const isThreadQuestion = Boolean(
    tab === 'open' &&
    kind === 'question' &&
    item.actions.includes('reply') &&
    !item.factoryTaskId &&
    item.threadId,
  )
  const pullUrl = flow.pullUrl
  const reviewVerdict = flow.reviewVerdict
    ? t(reviewVerdictLabels[flow.reviewVerdict], { ns: 'factory' })
    : null
  const showDeliverableAccept = Boolean(
    tab === 'open' &&
    kind === 'pr_review' &&
    !pullUrl &&
    item.factoryTaskId &&
    item.factoryRevision &&
    p.flowData?.needsYou?.kind === 'pr_review',
  )

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-8 sm:px-8">
      {p.narrow && p.onBack && (
        <div>
          <Button variant="ghost" aria-label={t('Back to inbox', { ns: 'factory' })} onClick={p.onBack}>
            <ArrowLeft aria-hidden="true" />
            {t('Inbox')}
          </Button>
        </div>
      )}
      <ConfirmationPill text={p.confirmation} />
      <Notice error={p.error} retry={p.retryError} />
      <Notice error={p.flowError} retry={p.retryFlow} />
      <InboxDetailHeader item={item} kind={kind} stageLabel={stageLabel} />
      {!isFactoryQuestion && (
        <InboxFactsCard
          item={item}
          tab={tab}
          stageLabel={stageLabel}
          reviewVerdict={reviewVerdict}
          hasSpecTask={Boolean(specTask)}
          pullUrl={pullUrl}
        />
      )}
      {specTask && item.threadId && (
        <SpecNoteField
          key={item.id + ':note'}
          threadId={item.threadId}
          account={account}
          noteContainerRef={p.noteContainerRef}
          busy={busy}
          onNoteSent={p.onThreadReplied}
        />
      )}
      {isFactoryQuestion && item.factoryTaskId ? (
        <FactoryQuestionDecision
          key={item.factoryTaskId}
          scope={scope}
          taskId={item.factoryTaskId}
          replyRef={p.replyRef}
          secondaryActions={buildSecondaryButtons(t, item, tab, busy, onAction)}
          onAnswered={p.onQuestionAnswered}
        />
      ) : isThreadQuestion && item.threadId ? (
        <ThreadReplyDecision
          key={item.threadId}
          threadId={item.threadId}
          account={account}
          replyRef={p.replyRef}
          secondaryActions={buildSecondaryButtons(t, item, tab, busy, onAction)}
          onReplied={p.onThreadReplied}
        />
      ) : (
        <InboxActionBar
          scope={scope}
          item={item}
          tab={tab}
          busy={busy}
          approvingTaskId={p.approvingTaskId}
          specTask={specTask}
          pullUrl={pullUrl}
          showDeliverableAccept={showDeliverableAccept}
          onAction={onAction}
          onApprovePlan={p.onApprovePlan}
          onAccepted={p.onQuestionAnswered}
        />
      )}
    </div>
  )
}

export function InboxDetailPane(p: DetailProps) {
  const { t } = useTranslation('factory')
  const { item, tab, scope } = p
  const kind = item ? resolveInboxAttentionKind(item) : null
  const shouldLoadFlow = Boolean(
    item?.factoryTaskId && (kind === 'pr_review' || kind === 'spec_review' || tab === 'done'),
  )
  const flowQuery = useQuery<FactoryFlowData | null>({
    queryKey: [scope, 'factoryFlow', item?.factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(item!.factoryTaskId!, signal),
    enabled: shouldLoadFlow,
    retry: false,
  })
  if (!item) {
    return (
      <InboxEmptyState
        tab={tab}
        hasItems={p.hasItems}
        loading={p.loading}
        confirmation={p.confirmation}
        error={p.error}
        retryError={p.retryError}
        onOpenThreads={p.onOpenThreads}
      />
    )
  }
  return (
    <section data-slot="inbox-detail" aria-label={t('Inbox detail')} className="capy-scroll flex-1 min-w-0">
      <InboxItemDecisionBody
        scope={p.scope}
        account={p.account}
        tab={p.tab}
        narrow={p.narrow}
        busy={p.busy}
        approvingTaskId={p.approvingTaskId}
        confirmation={p.confirmation}
        error={p.error}
        retryError={p.retryError}
        replyRef={p.replyRef}
        noteContainerRef={p.noteContainerRef}
        onBack={p.onBack}
        onAction={p.onAction}
        onApprovePlan={p.onApprovePlan}
        onQuestionAnswered={p.onQuestionAnswered}
        onThreadReplied={p.onThreadReplied}
        item={item}
        kind={kind}
        flowData={flowQuery.error ? null : flowQuery.data}
        flowError={flowQuery.error}
        retryFlow={() => void flowQuery.refetch()}
      />
    </section>
  )
}
