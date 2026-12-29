import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
import { AgentBrandMark } from './ProviderMark'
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

// A stale decision can be retried only by reading it again. Use each mounted
// query's own reader, and never interpret an offline/paused refetch as a receipt.
function useDecisionRefresh(scope: string) {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({
      taskId,
      evidence,
    }: {
      taskId: string
      evidence?: readonly ['factoryApproval' | 'factoryQuestions', number]
    }) => {
      const keys: (string | number)[][] = [[scope, 'factoryFlow', taskId]]
      if (evidence) keys.push([scope, evidence[0], taskId, evidence[1]])
      const reads = keys.map((queryKey) => {
        const query = client.getQueryCache().find({ queryKey, exact: true, type: 'active' })
        return { query, queryKey, before: query?.state.dataUpdateCount ?? 0 }
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        ...reads.map(({ queryKey }) =>
          client.refetchQueries({ queryKey, exact: true, type: 'active' }, { throwOnError: true }),
        ),
      ])
      return reads.every(
        ({ query, before }) =>
          query?.isActive() &&
          query.state.status === 'success' &&
          query.state.dataUpdateCount > before &&
          query.state.fetchStatus === 'idle',
      )
    },
  })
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
  decision: { scope, intents, mutationKey },
  handoff,
  busy,
  compact,
  onReviewed,
  binding,
}: ReviewButtonProps) {
  const { t } = useTranslation('factory')
  const { taskId, issueId, revision } = handoff
  const intent = JSON.stringify(binding ? ['accept', binding] : ['approve_spec', taskId, revision])
  const reload = useDecisionRefresh(scope)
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
  const submitting = busy || review.isPending
  const retry = () => {
    if (!refresh) return review.mutate()
    if (!reload.isPending)
      reload.mutate(
        { taskId, evidence: binding ? ['factoryApproval', revision] : undefined },
        {
          onSuccess: (valid) => {
            if (!valid) return
            intents.clear(intent)
            review.reset()
          },
        },
      )
  }
  return (
    <>
      {!compact && (
        <span className="text-xs font-medium text-foreground">
          {binding ? t('The deliverable is ready for acceptance') : t('Approve the plan to start work')}
        </span>
      )}
      <Button
        variant="primary"
        disabled={submitting || refresh}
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
      <Notice
        error={reload.error ?? review.error}
        retry={reload.isPending || (submitting && !refresh) ? undefined : retry}
      />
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
      <AgentBrandMark brand="github" />
      {handoff.draft ? t('Review draft on GitHub') : t('Review on GitHub')}
      <ExternalLink aria-hidden="true" />
    </a>
  )
}

export function useFactoryAnswer(
  { scope, intents, mutationKey }: DecisionScope,
  onAnswered: (text: string) => Promise<void> | void,
  busy: boolean,
) {
  const reload = useDecisionRefresh(scope)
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
  const submitting = busy || answer.isPending || answer.isSuccess
  const edit = () => {
    if (answer.variables) intents.clear(answer.variables.intent)
    answer.reset()
  }
  function send(question: FactoryPendingQuestion, text: string) {
    if (submitting || refresh || !text || text.length > 4000) return
    const intent = JSON.stringify(['answer', question.reference, text])
    if (answer.variables && answer.variables.intent !== intent) edit()
    answer.mutate({ question, text, intent })
  }
  const retry = () => {
    if (!answer.variables || reload.isPending) return
    if (!refresh) return answer.mutate(answer.variables)
    const { taskId, revision } = answer.variables.question.reference.binding
    reload.mutate(
      { taskId, evidence: ['factoryQuestions', revision] },
      {
        onSuccess: (valid) => {
          if (valid) edit()
        },
      },
    )
  }
  return {
    edit,
    send,
    pending: answer.isPending,
    stale: refresh,
    sent: answer.isSuccess,
    error: reload.error ?? answer.error,
    retry: reload.isPending || (submitting && !refresh) ? undefined : retry,
  }
}

function QuestionHandoff({
  busy,
  decision,
  handoff,
  onMutated,
}: {
  decision: DecisionScope
  busy: boolean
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
      busy={busy || query.isFetching}
      decision={decision}
      onMutated={onMutated}
    />
  )
}

function QuestionForm({
  busy,
  questions,
  decision,
  onMutated,
}: {
  questions: FactoryPendingQuestion[]
  busy: boolean
  decision: DecisionScope
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const answer = useFactoryAnswer(decision, onMutated, busy)
  const send = (id: string, text: string) => answer.send(questions.find((q) => q.questionId === id)!, text)
  if (answer.sent) return <span role="status">{t('Answered')}</span>
  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <DecisionCard
        questions={questions.map(toDecisionPrompt)}
        disabled={busy || answer.pending || answer.stale}
        onSelectOption={(question, option) => send(question.id, option.label)}
        onSubmitCustomReply={(question, text) => send(question.id, text)}
        onEdit={answer.edit}
      />
      <Notice error={answer.error} retry={answer.retry} />
    </div>
  )
}

export function FactoryHandoff({
  busy,
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  busy: boolean
  handoff: FactoryHandoffAction
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const key = handoff.taskId + ':' + handoff.revision
  const decision = { scope, mutationKey: [scope, 'factoryDecision', key], intents: useIntentKey() }
  if (handoff.kind === 'question')
    return (
      <QuestionHandoff key={key} busy={busy} decision={decision} handoff={handoff} onMutated={onMutated} />
    )
  return (
    <div key={key} data-slot="factory-handoff" data-handoff-kind={handoff.kind} className="factory-handoff">
      {handoff.kind === 'pr_review' && handoff.reviewVerdict && (
        <span className="text-xs text-muted-foreground">{t(reviewVerdictLabels[handoff.reviewVerdict])}</span>
      )}
      <FactoryReviewControl decision={decision} busy={busy} handoff={handoff} onReviewed={onMutated} />
    </div>
  )
}
