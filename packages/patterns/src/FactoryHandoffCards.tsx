import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  api,
  ApiError,
  isUpgradeRequired,
  type FactoryBinding,
  type FactoryPendingQuestion,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import { DecisionCard, toDecisionPrompt } from './DecisionCard'
import {
  currentFactoryQuestions,
  resolveDeliverableBinding,
  reviewVerdictLabels,
  type FactoryHandoffAction,
} from './FactoryProjection'

export type DecisionScope = {
  scope: string
  mutationKey: readonly string[]
  intents: ReturnType<typeof useIntentKey>
}

export type ReviewHandoff = Exclude<FactoryHandoffAction, { kind: 'question' }>
export type OnReviewed = (taskId: string, receipt?: 'approved' | 'accepted') => Promise<void> | void

export function decisionNeedsRefresh(error: unknown) {
  return (
    error instanceof ApiError &&
    ([401, 403, 404, 409, 422].includes(error.status) || isUpgradeRequired(error))
  )
}

type ReviewProps = {
  decision: DecisionScope
  handoff: ReviewHandoff
  busy?: boolean
  compact?: boolean
  onReviewed: OnReviewed
}

type ReviewButtonProps = Omit<ReviewProps, 'handoff'> &
  (
    | { handoff: Extract<ReviewHandoff, { kind: 'spec_review' }>; binding?: never }
    | { handoff: Extract<ReviewHandoff, { kind: 'pr_review' }>; binding: FactoryBinding }
  )

function ReviewButton({
  decision: { intents, mutationKey },
  handoff,
  busy,
  compact,
  onReviewed,
  binding,
}: ReviewButtonProps) {
  const { t } = useTranslation('factory')
  const { taskId, issueId, revision } = handoff
  const intent = JSON.stringify(binding ? ['accept', binding] : ['approve_spec', taskId, revision])
  const review = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: async () => {
      const eventId = intents.keyFor(intent)
      if (binding) {
        const receipt = await api.factorySubmitApproval(taskId, 'accept', { binding, eventId })
        if (
          'status' in receipt &&
          receipt.status === 'accepted' &&
          receipt.binding.taskId === taskId &&
          receipt.binding.issueId === issueId &&
          receipt.binding.candidateId === binding.candidateId &&
          receipt.binding.revision > revision
        )
          return 'accepted' as const
      } else {
        const receipt = await api.factoryApproveSpec(taskId, { binding: { taskId, revision }, eventId })
        if (
          receipt.binding.taskId === taskId &&
          receipt.binding.issueId === issueId &&
          receipt.binding.revision > revision &&
          receipt.stage === 'implement'
        )
          return 'approved' as const
      }
      return undefined
    },
    onSuccess: async (receipt) => {
      intents.clear(intent)
      await onReviewed(taskId, receipt)
    },
  })

  if (review.isSuccess)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {review.data === 'approved'
          ? t('Approved')
          : review.data === 'accepted'
            ? t('Accepted')
            : t('Awaiting confirmation')}
      </span>
    )
  const refresh = decisionNeedsRefresh(review.error)
  return (
    <>
      {!compact && (
        <span className="text-xs font-medium text-foreground">
          {binding ? t('The deliverable is ready for acceptance') : t('Approve the plan to start work')}
        </span>
      )}
      <Button
        variant="primary"
        disabled={busy || review.isPending || refresh}
        onKeyDown={(event) => {
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
        }}
        onClick={() => review.mutate()}
      >
        {binding
          ? review.isPending
            ? t('Accepting…')
            : t('Accept')
          : review.isPending
            ? t('Approving…')
            : t('Approve plan')}
      </Button>
      <Notice error={review.error} retry={refresh ? () => void onReviewed(taskId) : () => review.mutate()} />
    </>
  )
}

function DeliverableReview(p: ReviewProps & { handoff: Extract<ReviewHandoff, { kind: 'pr_review' }> }) {
  const { t } = useTranslation('factory')
  const { taskId, revision } = p.handoff
  const evidence = useQuery({
    queryKey: [p.decision.scope, 'factoryApproval', taskId, revision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(taskId, signal),
    retry: false,
  })
  if (evidence.isPending)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {t('Loading details…')}
      </span>
    )
  if (evidence.error) return <Notice error={evidence.error} retry={evidence.refetch} />
  const binding = resolveDeliverableBinding(p.handoff, evidence.data)
  if (!binding)
    return (
      <>
        <span role="status" className="text-xs text-muted-foreground">
          {t('Review unavailable')}
        </span>
        <Button disabled={evidence.isFetching} onClick={() => void p.onReviewed(taskId)}>
          {t('Refresh')}
        </Button>
      </>
    )
  return (
    <ReviewButton
      key={binding.attemptId + ':' + binding.candidateId}
      decision={p.decision}
      handoff={p.handoff}
      binding={binding}
      busy={p.busy || evidence.isFetching}
      compact={p.compact}
      onReviewed={p.onReviewed}
    />
  )
}

export function FactoryReviewControl({ decision, handoff, busy, compact, onReviewed }: ReviewProps) {
  const { t } = useTranslation('factory')
  if (handoff.kind === 'spec_review')
    return (
      <ReviewButton
        decision={decision}
        handoff={handoff}
        busy={busy}
        compact={compact}
        onReviewed={onReviewed}
      />
    )
  if (!handoff.pullUrl)
    return (
      <DeliverableReview
        decision={decision}
        handoff={handoff}
        busy={busy}
        compact={compact}
        onReviewed={onReviewed}
      />
    )
  return (
    <a
      href={handoff.pullUrl}
      target="_blank"
      rel="noopener noreferrer"
      data-variant="primary"
      className="btn text-xs"
    >
      {handoff.draft ? t('Review PR') : t('Review and merge PR')}
      <ExternalLink aria-hidden="true" />
    </a>
  )
}

export function useFactoryAnswer(
  { intents, mutationKey }: DecisionScope,
  onAnswered: (text: string) => Promise<void> | void,
) {
  const answer = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: ({
      question,
      text,
      intent,
    }: {
      question: FactoryPendingQuestion
      text: string
      intent: string
    }) =>
      api.factoryAnswerQuestion(question.questionId, {
        reference: question.reference,
        answerId: intents.keyFor(intent),
        text,
      }),
    onSuccess: async (_, { text, intent }) => {
      intents.clear(intent)
      await onAnswered(text)
    },
  })
  const refresh = decisionNeedsRefresh(answer.error)
  const edit = () => {
    if (answer.variables) intents.clear(answer.variables.intent)
    answer.reset()
  }
  function send(question: FactoryPendingQuestion, text: string) {
    if (answer.isPending || answer.isSuccess || refresh || !text || text.length > 4000) return
    const intent = JSON.stringify(['answer', question.reference, text])
    if (answer.variables && answer.variables.intent !== intent) edit()
    answer.mutate({ question, text, intent })
  }
  return {
    edit,
    send,
    pending: answer.isPending,
    stale: refresh,
    sent: answer.isSuccess,
    error: answer.error,
    retry: answer.variables && !refresh ? () => answer.mutate(answer.variables!) : undefined,
  }
}

function QuestionHandoff({
  decision,
  handoff,
  onMutated,
}: {
  decision: DecisionScope
  handoff: Extract<FactoryHandoffAction, { kind: 'question' }>
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const query = useQuery({
    queryKey: [decision.scope, 'factoryQuestions', handoff.taskId, handoff.revision],
    queryFn: ({ signal }) => api.factoryPendingQuestions(handoff.taskId, signal),
    retry: false,
  })

  if (query.isPending)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {t('Loading questions…')}
      </span>
    )
  if (query.error) return <Notice error={query.error} retry={query.refetch} />

  const questions = currentFactoryQuestions(query.data?.questions ?? [], handoff)
  if (!questions.length) return null
  return (
    <QuestionForm
      key={JSON.stringify(questions.map((q) => q.reference))}
      questions={questions}
      decision={decision}
      onMutated={onMutated}
    />
  )
}

function QuestionForm({
  questions,
  decision,
  onMutated,
}: {
  questions: FactoryPendingQuestion[]
  decision: DecisionScope
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const answer = useFactoryAnswer(decision, onMutated)
  const send = (id: string, text: string) => answer.send(questions.find((q) => q.questionId === id)!, text)
  if (answer.sent) return <span role="status">{t('Answered')}</span>
  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <DecisionCard
        questions={questions.map(toDecisionPrompt)}
        disabled={answer.pending || answer.stale}
        onSelectOption={(question, option) => send(question.id, option.label)}
        onSubmitCustomReply={(question, text) => send(question.id, text)}
        onEdit={answer.edit}
      />
      <Notice error={answer.error} retry={answer.retry ?? onMutated} />
    </div>
  )
}

export function FactoryHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: FactoryHandoffAction
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const key = handoff.taskId + ':' + handoff.revision
  const decision = { scope, mutationKey: [scope, 'factoryDecision', key], intents: useIntentKey() }
  if (handoff.kind === 'question')
    return <QuestionHandoff key={key} decision={decision} handoff={handoff} onMutated={onMutated} />
  return (
    <div key={key} data-slot="factory-handoff" data-handoff-kind={handoff.kind} className="factory-handoff">
      {handoff.kind === 'pr_review' && handoff.reviewVerdict && (
        <span className="text-xs text-muted-foreground">{t(reviewVerdictLabels[handoff.reviewVerdict])}</span>
      )}
      <FactoryReviewControl decision={decision} handoff={handoff} onReviewed={onMutated} />
    </div>
  )
}
