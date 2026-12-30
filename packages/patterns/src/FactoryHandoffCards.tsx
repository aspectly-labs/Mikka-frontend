import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type FactoryPendingQuestion } from '@mikka/client'
import { Notice, useIntentKey } from './controls'
import { DecisionCard, toDecisionPrompt } from './DecisionCard'
import { currentFactoryQuestions, reviewVerdictLabels, type FactoryHandoffAction } from './FactoryProjection'
import {
  decisionNeedsRefresh,
  useDecisionRefresh,
  useFactoryMutation,
  type FactoryDecisionScope,
} from './factoryDecision'
import { FactoryReviewControl } from './FactoryReviewControl'

export function useFactoryAnswer(
  { scope, intents }: FactoryDecisionScope,
  question: FactoryPendingQuestion,
  onAnswered: (text: string) => Promise<void> | void,
  busy: boolean,
) {
  const reload = useDecisionRefresh(scope)
  const answer = useFactoryMutation(scope, question, {
    mutationFn: ({ text, intent }: { text: string; intent: string }) =>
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
  const submitting = busy || answer.pending || answer.isSuccess
  const edit = () => {
    if (answer.variables && !answer.isPending) intents.clear(answer.variables.intent)
    answer.reset()
  }
  function send(text: string) {
    if (submitting || refresh || !text || text.length > 4000) return
    const intent = JSON.stringify(['answer', question.reference, text])
    if (answer.variables && answer.variables.intent !== intent) edit()
    answer.mutate({ text, intent })
  }
  const retry = () => {
    if (!answer.variables || reload.isPending) return
    if (!refresh) return answer.mutate(answer.variables)
    const { taskId, revision } = question.reference.binding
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
    pending: answer.pending,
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
  decision: FactoryDecisionScope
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
  decision: FactoryDecisionScope
  onMutated: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const [index, setIndex] = useState(0)
  const answer = useFactoryAnswer(decision, questions[index], onMutated, busy)
  if (answer.sent) return <span role="status">{t('Answered')}</span>
  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <DecisionCard
        questions={questions.map(toDecisionPrompt)}
        activeIndex={index}
        onActiveIndexChange={setIndex}
        disabled={busy || answer.stale}
        pending={answer.pending}
        onSelectOption={(_, option) => answer.send(option.label)}
        onSubmitCustomReply={(_, text) => answer.send(text)}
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
  const decision = { scope, intents: useIntentKey() }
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
