import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import type { Account, Detail, FactoryFlowData, FactoryPendingQuestion, InboxItem } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowLeft, PanelRight } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  projectWarpFactory,
  resolveInboxAttentionKind,
  reviewVerdictLabels,
} from './FactoryProjection'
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
  latestAnsweredQuestion: FactoryPendingQuestion | null,
  fallbackTitle: string,
  doneFallback: string,
) {
  const kind = resolveInboxAttentionKind(item)
  const flow = projectWarpFactory(flowData ?? null)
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
  const showDeliverableAccept = Boolean(
    tab === 'open' &&
    kind === 'pr_review' &&
    !flow.pullUrl &&
    item.factoryTaskId &&
    item.factoryRevision &&
    flowData?.needsYou?.kind === 'pr_review',
  )
  const showQuestionHeading = Boolean(isFactoryQuestion && activeQuestion?.question?.trim())
  const heading = showQuestionHeading ? activeQuestion!.question.trim() : item.title || fallbackTitle
  const metaLabel = showQuestionHeading ? item.title || item.source : item.source
  const context = resolveContextText(
    heading,
    isFactoryQuestion ? activeQuestion : latestAnsweredQuestion,
    threadData,
  )
  const chosenLabel =
    latestAnsweredQuestion?.recordedAnswer?.trim() ||
    (flow.completion ? factoryCompletionLabel(flow.completion) : null) ||
    doneFallback
  return {
    kind,
    flow,
    stageLabel,
    specTask,
    isFactoryQuestion,
    isThreadQuestion,
    showDeliverableAccept,
    heading,
    metaLabel,
    context,
    chosenLabel,
  }
}

type DetailProps = {
  scope: string
  account: Account
  tab: 'open' | 'done'
  item: InboxItem | null
  itemKey: string | null
  hasItems: boolean
  loading: boolean
  narrow: boolean
  showPanelToggle: boolean
  busy: boolean
  approvingTaskId: string | null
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
  latestAnsweredQuestion: FactoryPendingQuestion | null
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
  onApprovePlan: (taskId: string, revision: number) => void
  onQuestionAnswered: (taskId: string, label?: string) => Promise<void>
  onThreadReplied: (label?: string) => Promise<void>
}

function InboxOpenDecisionControl(p: {
  scope: string
  account: Account
  item: InboxItem
  itemKey: string
  tab: 'open' | 'done'
  busy: boolean
  approvingTaskId: string | null
  view: ReturnType<typeof deriveDecisionPresentation>
  activeQuestion: FactoryPendingQuestion | null
  questionsLoading: boolean
  questionsError: unknown
  retryQuestions: () => void
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onQuestionAnswered: (taskId: string, label?: string) => Promise<void>
  onThreadReplied: (label?: string) => Promise<void>
}) {
  const { item, tab, busy, view, onAction } = p
  const secondary = <InboxSecondaryControls item={item} tab={tab} busy={busy} onAction={onAction} />
  if (view.isFactoryQuestion && item.factoryTaskId) {
    return (
      <FactoryQuestionDecision
        key={item.factoryTaskId}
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
        threadId={item.threadId}
        account={p.account}
        replyRef={p.replyRef}
        secondaryActions={secondary}
        onReplied={p.onThreadReplied}
      />
    )
  }
  return (
    <InboxActionBar
      key={p.itemKey + ':actions'}
      scope={p.scope}
      account={p.account}
      item={item}
      tab={tab}
      busy={busy}
      approvingTaskId={p.approvingTaskId}
      specTask={view.specTask}
      pullUrl={view.flow.pullUrl}
      showDeliverableAccept={view.showDeliverableAccept}
      showReplyInput={Boolean(view.specTask || view.kind === 'pr_review')}
      noteContainerRef={p.noteContainerRef}
      onAction={onAction}
      onApprovePlan={p.onApprovePlan}
      onAccepted={p.onQuestionAnswered}
      onThreadReplied={p.onThreadReplied}
    />
  )
}

function InboxItemDecisionBody(
  p: Omit<DetailProps, 'item' | 'itemKey' | 'hasItems' | 'loading' | 'onOpenThreads'> & {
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
    p.latestAnsweredQuestion,
    t('Untitled thread'),
    t('Done', { ns: 'factory' }),
  )
  const reviewVerdict = view.flow.reviewVerdict
    ? t(reviewVerdictLabels[view.flow.reviewVerdict], { ns: 'factory' })
    : null
  const inPlaceSent = p.confirmation?.itemKey === itemKey ? p.confirmation : null
  const bannerSent = p.confirmation && p.confirmation.itemKey !== itemKey ? p.confirmation : null
  const showQuestionsError = Boolean(!view.isFactoryQuestion && p.questionsError)
  const hasNotice = Boolean(p.error || p.flowError || showQuestionsError || p.threadError)

  return (
    <article key={itemKey} className="inbox-reading-col">
      {bannerSent && <InboxSentView title={bannerSent.title} detail={bannerSent.detail} compact />}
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
        <InboxDoneView
          item={item}
          context={view.context}
          chosenLabel={view.chosenLabel}
          stageLabel={view.stageLabel}
          reviewVerdict={reviewVerdict}
          pullUrl={view.flow.pullUrl}
          busy={busy}
          onAction={onAction}
        />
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
              pullUrl={view.flow.pullUrl}
            />
          )}
          <InboxOpenDecisionControl
            scope={p.scope}
            account={p.account}
            item={item}
            itemKey={itemKey}
            tab={tab}
            busy={busy}
            approvingTaskId={p.approvingTaskId}
            view={view}
            activeQuestion={p.activeQuestion}
            questionsLoading={p.questionsLoading}
            questionsError={p.questionsError}
            retryQuestions={p.retryQuestions}
            replyRef={p.replyRef}
            noteContainerRef={p.noteContainerRef}
            questionControlRef={p.questionControlRef}
            onAction={onAction}
            onApprovePlan={p.onApprovePlan}
            onQuestionAnswered={p.onQuestionAnswered}
            onThreadReplied={p.onThreadReplied}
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
    <section
      data-slot="inbox-detail"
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
        scope={p.scope}
        account={p.account}
        tab={p.tab}
        narrow={p.narrow}
        showPanelToggle={p.showPanelToggle}
        busy={p.busy}
        approvingTaskId={p.approvingTaskId}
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
        latestAnsweredQuestion={p.latestAnsweredQuestion}
        questionsLoading={p.questionsLoading}
        questionsError={p.questionsError}
        retryQuestions={p.retryQuestions}
        replyRef={p.replyRef}
        noteContainerRef={p.noteContainerRef}
        questionControlRef={p.questionControlRef}
        onBack={p.onBack}
        onOpenPanel={p.onOpenPanel}
        onAction={p.onAction}
        onApprovePlan={p.onApprovePlan}
        onQuestionAnswered={p.onQuestionAnswered}
        onThreadReplied={p.onThreadReplied}
        item={p.item}
        itemKey={p.itemKey}
      />
    </section>
  )
}
