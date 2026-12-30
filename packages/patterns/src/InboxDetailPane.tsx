import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, Detail, FactoryFlowData, FactoryPendingQuestion, InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowLeft, PanelRight } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import {
  currentWorkerPrompt,
  inboxSourceLabel,
  factoryStageLabel,
  projectWarpFactory,
  resolveInboxAttentionKind,
  resolveFactoryHandoff,
  reviewVerdictLabels,
} from './FactoryProjection'
import type { DecisionScope, OnReviewed } from './factoryDecision'
import { InboxActionBar, InboxSecondaryControls } from './InboxActions'
import {
  InboxDetailHeader,
  InboxDoneView,
  InboxEmptyState,
  InboxFactsCard,
  InboxSentView,
  type InboxConfirmation,
} from './InboxDetailViews'
import { FactoryQuestionDecision, ThreadReplyDecision, type QuestionKeyboardHandle } from './InboxItemForms'

export type { InboxConfirmation } from './InboxDetailViews'

function resolveContextText(
  heading: string,
  question: FactoryPendingQuestion | null,
  thread: Detail | null | undefined,
): string | null {
  for (const raw of [question?.originalText, question?.header, thread?.thread.prompt]) {
    const trimmed = raw?.trim()
    if (trimmed && trimmed !== heading.trim()) return trimmed
  }
  return null
}

function deriveDecisionPresentation(
  item: InboxItem,
  tab: 'open' | 'done',
  flowData: FactoryFlowData | null | undefined,
  threadData: Detail | null | undefined,
  activeQuestion: FactoryPendingQuestion | null,
  fallbackTitle: string,
) {
  const kind = resolveInboxAttentionKind(item)
  const flow = projectWarpFactory(flowData ?? null)
  const stageLabel = item.factoryStage ? factoryStageLabel(item.factoryStage) : null
  const handoff = tab === 'open' ? resolveFactoryHandoff(flowData, item) : null
  const canReply = Boolean(
    item.actions.includes('reply') &&
    item.threadId &&
    threadData?.thread.threadId === item.threadId &&
    threadData.thread.ownedByCurrentUser &&
    threadData.thread.replyAvailable,
  )
  const turn = item.source === 'foreman' ? threadData?.foreman?.turns.at(-1) : undefined
  const latestRunId = threadData?.thread.latestRunId
  const runId = turn
    ? (latestRunId ?? undefined)
    : item.factoryTaskId && kind === 'question'
      ? currentWorkerPrompt(item, flowData, threadData?.thread)
      : item.runId && item.runId === latestRunId && threadData?.foreman?.target !== 'foreman'
        ? item.runId
        : undefined
  const isFactoryQuestion = handoff?.kind === 'question'
  const isThreadQuestion = Boolean(tab === 'open' && kind === 'question' && (turn || runId) && canReply)
  const question = isFactoryQuestion ? activeQuestion?.question?.trim() : turn?.response?.trim()
  const heading = question || item.title || fallbackTitle
  const metaLabel = (question && item.title) || inboxSourceLabel(item.source)
  const context = turn
    ? turn.message !== metaLabel && turn.message !== heading && turn.message
    : resolveContextText(heading, isFactoryQuestion ? activeQuestion : null, threadData)
  return {
    kind,
    flow,
    stageLabel,
    handoff: handoff && handoff.kind !== 'question' ? handoff : null,
    canReply,
    isFactoryQuestion,
    isThreadQuestion,
    turnId: turn?.id,
    runId,
    heading,
    metaLabel,
    context,
  }
}

type DetailProps = {
  decision: DecisionScope
  account: Account
  tab: 'open' | 'done'
  item: InboxItem | null
  itemKey: string | null
  empty: boolean
  narrow: boolean
  showPanelToggle: boolean
  busy: boolean
  confirmation: InboxConfirmation | null
  error: unknown
  retryError?: () => void
  flowData: FactoryFlowData | null | undefined
  flowError: unknown
  retryFlow: () => void
  threadData: Detail | null | undefined
  threadError: unknown
  retryThread: () => void
  activeQuestion: FactoryPendingQuestion | null
  questionsLoading: boolean
  questionsError: unknown
  retryQuestions: () => void
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  onBack?: () => void
  onOpenPanel: () => void
  onOpenThreads: OpenView
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onReviewed: OnReviewed
  onQuestionAnswered: (taskId: string, label?: string) => Promise<void>
  refreshThread: (label?: string) => Promise<void>
}

function InboxOpenDecisionControl(p: {
  decision: DecisionScope
  account: Account
  item: InboxItem
  itemKey: string
  tab: 'open' | 'done'
  busy: boolean
  view: ReturnType<typeof deriveDecisionPresentation>
  activeQuestion: FactoryPendingQuestion | null
  questionsLoading: boolean
  questionsError: unknown
  retryQuestions: () => void
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onReviewed: OnReviewed
  onQuestionAnswered: (taskId: string, label?: string) => Promise<void>
  refreshThread: (label?: string) => Promise<void>
}) {
  const { item, tab, busy, view, onAction } = p
  const secondary = <InboxSecondaryControls item={item} tab={tab} busy={busy} onAction={onAction} />
  if (view.isFactoryQuestion && item.factoryTaskId) {
    return (
      <FactoryQuestionDecision
        key={item.factoryTaskId}
        decision={p.decision}
        busy={busy}
        taskId={item.factoryTaskId}
        loading={p.questionsLoading}
        error={p.questionsError}
        question={p.activeQuestion}
        retryLoad={p.retryQuestions}
        replyRef={p.replyRef}
        noteContainerRef={p.noteContainerRef}
        questionControlRef={p.questionControlRef}
        secondaryActions={secondary}
        onAnswered={p.onQuestionAnswered}
      />
    )
  }
  if (view.isThreadQuestion && item.threadId) {
    return (
      <ThreadReplyDecision
        key={item.threadId}
        decision={p.decision}
        busy={busy}
        threadId={item.threadId}
        expectedLatestRunId={view.runId}
        expectedTurnId={view.turnId}
        account={p.account}
        replyRef={p.replyRef}
        secondaryActions={secondary}
        refreshThread={p.refreshThread}
      />
    )
  }
  return (
    <InboxActionBar
      key={p.itemKey + ':actions'}
      decision={p.decision}
      account={p.account}
      item={item}
      busy={busy}
      handoff={view.handoff}
      expectedLatestRunId={view.handoff && view.canReply ? view.runId : undefined}
      noteContainerRef={p.noteContainerRef}
      onAction={onAction}
      onReviewed={p.onReviewed}
      refreshThread={p.refreshThread}
    />
  )
}

function InboxItemDecisionBody(
  p: Omit<DetailProps, 'item' | 'itemKey' | 'empty' | 'onOpenThreads'> & {
    item: InboxItem
    itemKey: string
  },
) {
  const { t } = useTranslation(['shell', 'factory'])
  const { item, itemKey, tab, busy, onAction } = p
  const view = deriveDecisionPresentation(
    item,
    tab,
    p.flowData,
    p.threadData,
    p.activeQuestion,
    t('Untitled thread'),
  )
  const reviewVerdict = view.flow.reviewVerdict
    ? t(reviewVerdictLabels[view.flow.reviewVerdict], { ns: 'factory' })
    : null
  const inPlaceSent = p.confirmation?.itemKey === itemKey ? p.confirmation : null
  const showQuestionsError = Boolean(!view.isFactoryQuestion && p.questionsError)
  const hasNotice = Boolean(p.error || p.flowError || showQuestionsError || p.threadError)

  return (
    <article key={itemKey} className="inbox-reading-col">
      {hasNotice && (
        <div className="mb-4 flex flex-col gap-2">
          <Notice error={p.error} retry={p.retryError} />
          <Notice error={p.flowError} retry={p.retryFlow} />
          {showQuestionsError && <Notice error={p.questionsError} retry={p.retryQuestions} />}
          <Notice error={p.threadError} retry={p.retryThread} />
        </div>
      )}
      <InboxDetailHeader
        item={item}
        tab={tab}
        kind={view.kind}
        heading={view.heading}
        metaLabel={view.metaLabel}
      />
      {tab === 'done' ? (
        <InboxDoneView item={item} busy={busy} onAction={onAction} />
      ) : inPlaceSent ? (
        <InboxSentView title={inPlaceSent.title} detail={inPlaceSent.detail} />
      ) : (
        <>
          {view.context && (
            <p className="inbox-context" dir="auto">
              {view.context}
            </p>
          )}
          {!view.isFactoryQuestion && !view.isThreadQuestion && (
            <InboxFactsCard
              item={item}
              flowData={p.flowData}
              stageLabel={view.stageLabel}
              reviewVerdict={reviewVerdict}
            />
          )}
          <InboxOpenDecisionControl
            decision={p.decision}
            account={p.account}
            item={item}
            itemKey={itemKey}
            tab={tab}
            busy={busy}
            view={view}
            activeQuestion={p.activeQuestion}
            questionsLoading={p.questionsLoading}
            questionsError={p.questionsError}
            retryQuestions={p.retryQuestions}
            replyRef={p.replyRef}
            noteContainerRef={p.noteContainerRef}
            questionControlRef={p.questionControlRef}
            onAction={onAction}
            onReviewed={p.onReviewed}
            onQuestionAnswered={p.onQuestionAnswered}
            refreshThread={p.refreshThread}
          />
        </>
      )}
    </article>
  )
}

export function InboxDetailPane(p: DetailProps) {
  const { t } = useTranslation(['shell', 'factory'])
  if (!p.item || !p.itemKey) {
    return (
      <InboxEmptyState
        tab={p.tab}
        empty={p.empty}
        confirmation={p.confirmation}
        error={p.error}
        retryError={p.retryError}
        onOpenThreads={p.onOpenThreads}
      />
    )
  }
  return (
    <section
      data-slot="inbox-detail"
      tabIndex={-1}
      data-narrow={p.narrow || undefined}
      aria-label={t('Inbox detail', { ns: 'factory' })}
      className="capy-scroll inbox-detail-pane"
    >
      {p.narrow && p.onBack && (
        <div className="sticky top-0 z-10 flex h-12 shrink-0 items-center justify-between border-b bg-background px-3">
          <Button variant="ghost" aria-label={t('Back to inbox', { ns: 'factory' })} onClick={p.onBack}>
            <ArrowLeft aria-hidden="true" />
            {t('Inbox')}
          </Button>
          <Button
            variant="icon"
            aria-label={t('Show thread panel', { ns: 'factory' })}
            title={t('Show thread panel', { ns: 'factory' })}
            onClick={p.onOpenPanel}
          >
            <PanelRight aria-hidden="true" />
          </Button>
        </div>
      )}
      {!p.narrow && p.showPanelToggle && (
        <div className="inbox-panel-open-wrap">
          <Button
            variant="icon"
            aria-label={t('Show thread panel', { ns: 'factory' })}
            title={t('Show thread panel', { ns: 'factory' })}
            onClick={p.onOpenPanel}
          >
            <PanelRight aria-hidden="true" />
          </Button>
        </div>
      )}
      <InboxItemDecisionBody
        decision={p.decision}
        account={p.account}
        tab={p.tab}
        narrow={p.narrow}
        showPanelToggle={p.showPanelToggle}
        busy={p.busy}
        confirmation={p.confirmation}
        error={p.error}
        retryError={p.retryError}
        flowData={p.flowData}
        flowError={p.flowError}
        retryFlow={p.retryFlow}
        threadData={p.threadData}
        threadError={p.threadError}
        retryThread={p.retryThread}
        activeQuestion={p.activeQuestion}
        questionsLoading={p.questionsLoading}
        questionsError={p.questionsError}
        retryQuestions={p.retryQuestions}
        replyRef={p.replyRef}
        noteContainerRef={p.noteContainerRef}
        questionControlRef={p.questionControlRef}
        onBack={p.onBack}
        onOpenPanel={p.onOpenPanel}
        onAction={p.onAction}
        onReviewed={p.onReviewed}
        onQuestionAnswered={p.onQuestionAnswered}
        refreshThread={p.refreshThread}
        item={p.item}
        itemKey={p.itemKey}
      />
    </section>
  )
}
