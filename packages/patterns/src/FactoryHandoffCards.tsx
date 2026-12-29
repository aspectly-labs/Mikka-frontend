import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, type FactoryPendingQuestion } from '@mikka/client'
import { Notice, useIntentKey } from './controls'
import { DecisionCard, toDecisionPrompt } from './DecisionCard'
import { currentFactoryQuestions, reviewVerdictLabels, type FactoryHandoffAction } from './FactoryProjection'
import { decisionNeedsRefresh, useDecisionRefresh, type DecisionScope } from './factoryDecision'
import { FactoryReviewControl } from './FactoryReviewControl'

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
