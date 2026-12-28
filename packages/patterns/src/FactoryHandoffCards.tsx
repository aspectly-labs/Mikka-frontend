import { useTranslation } from 'react-i18next'
import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError, type FactoryBinding, type FactoryPendingQuestion } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import { reviewVerdictLabels, type FactoryHandoffAction } from './FactoryProjection'

function SpecReviewHandoff({
  handoff,
  onMutated,
}: {
  handoff: Extract<FactoryHandoffAction, { kind: 'spec_review' }>
  onMutated?: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const intents = useIntentKey()
  const intent = 'approve_spec:' + handoff.taskId + ':' + handoff.revision
  const approve = useMutation({
    mutationFn: () => {
      const key = intents.keyFor(intent)
      return api.factoryApproveSpec(
        handoff.taskId,
        { binding: { taskId: handoff.taskId, revision: handoff.revision }, eventId: key },
        key,
      )
    },
    onSuccess: async () => {
      intents.clear(intent)
      await onMutated?.()
    },
  })
  return (
    <div data-slot="factory-handoff" data-handoff-kind="spec_review" className="factory-handoff">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="truncate font-medium text-foreground">{t('Approve the plan to start work')}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate()}>
          {approve.isPending ? t('Approving…') : t('Approve plan')}
        </Button>
      </div>
      {approve.error && (
        <div className="w-full text-xs">
          <Notice error={approve.error} retry={() => approve.mutate()} />
        </div>
      )}
    </div>
  )
}

function QuestionHandoff({
  scope,
  handoff: { taskId },
  onMutated,
}: {
  scope: string
  handoff: Extract<FactoryHandoffAction, { kind: 'question' }>
  onMutated?: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const query = useQuery({
    queryKey: [scope, 'factoryQuestions', taskId],
    queryFn: ({ signal }) => api.factoryPendingQuestions(taskId, signal),
    retry: false,
  })

  if (query.isPending) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <span role="status" className="text-xs text-muted-foreground">
          {t('Loading questions…')}
        </span>
      </div>
    )
  }

  if (query.error) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <div className="w-full text-xs">
          <Notice error={query.error} retry={query.refetch} />
        </div>
      </div>
    )
  }

  const question = query.data?.questions.find((q) => q.status === 'waiting_user' || q.status === 'open')
  if (!question?.question) return null
  return (
    <QuestionForm
      key={question.reference.questionId + ':' + question.reference.questionRevision}
      question={question}
      onMutated={onMutated}
    />
  )
}

function QuestionForm({
  question,
  onMutated,
}: {
  question: FactoryPendingQuestion
  onMutated?: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const intents = useIntentKey()
  const [draftAnswer, setDraftAnswer] = useState('')
  const { questionId, reference, options } = question
  const intent = 'answer:' + questionId + ':' + reference.questionRevision + ':'
  const answer = useMutation({
    mutationFn: (text: string) =>
      api.factoryAnswerQuestion(questionId, {
        reference,
        answerId: intents.keyFor(intent + text),
        text,
      }),
    onSuccess: async (_, text) => {
      intents.clear(intent + text)
      setDraftAnswer('')
      await onMutated?.()
    },
  })

  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <div className="flex w-full flex-col gap-2 text-xs">
        <div className="capy-scroll flex max-h-48 flex-wrap items-start gap-2 overflow-y-auto overscroll-contain">
          <p className="w-full font-medium wrap-anywhere text-foreground">{question.question}</p>
          {options.map((opt) => (
            <Button
              key={opt.value}
              variant="outline"
              disabled={answer.isPending}
              onClick={() => answer.mutate(opt.label)}
            >
              <span className="whitespace-normal wrap-anywhere">{opt.label}</span>
            </Button>
          ))}
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const trimmed = draftAnswer.trim()
            if (!trimmed || answer.isPending) return
            answer.mutate(trimmed)
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              value={draftAnswer}
              onChange={(event) => {
                setDraftAnswer(event.currentTarget.value)
                if (answer.error) answer.reset()
              }}
              placeholder={t('Write your reply…')}
              aria-label={t('Answer question')}
              maxLength={4000}
              disabled={answer.isPending}
            />
          </div>
          <Button type="submit" variant="primary" disabled={answer.isPending || !draftAnswer.trim()}>
            {answer.isPending ? t('Submitting…') : t('Submit reply')}
          </Button>
        </form>
        {answer.error && (
          <Notice
            error={answer.error}
            retry={answer.variables ? () => answer.mutate(answer.variables) : undefined}
          />
        )}
      </div>
    </div>
  )
}

function ApprovalHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: Extract<FactoryHandoffAction, { kind: 'pr_review' }>
  onMutated?: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const intents = useIntentKey()
  const shouldLoadEvidence = !handoff.pullUrl
  const evidence = useQuery({
    queryKey: [scope, 'factoryApproval', handoff.taskId, handoff.revision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(handoff.taskId, signal),
    enabled: shouldLoadEvidence,
    retry: false,
  })
  const current = shouldLoadEvidence ? evidence.data : undefined
  const binding = current?.binding
  const accept = useMutation({
    mutationFn: (target: FactoryBinding) => {
      const intent = 'accept:' + handoff.taskId + ':' + target.revision
      const key = intents.keyFor(intent)
      return api.factorySubmitApproval(handoff.taskId, 'accept', { binding: target, eventId: key }, key)
    },
    onSuccess: async (_, target) => {
      intents.clear('accept:' + handoff.taskId + ':' + target.revision)
      await onMutated?.()
    },
  })

  if (shouldLoadEvidence && evidence.isPending) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
        <span role="status" className="text-xs text-muted-foreground">
          {t('Loading details…')}
        </span>
      </div>
    )
  }

  if (shouldLoadEvidence && evidence.error) {
    if (
      evidence.error instanceof ApiError &&
      evidence.error.status === 409 &&
      evidence.error.code === 'factoryTransition'
    ) {
      return (
        <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
          <span role="status" className="text-xs text-muted-foreground">
            {t('Waiting for publication. Refresh to check the latest status.')}
          </span>
          <Button onClick={() => void evidence.refetch()}>{t('Refresh')}</Button>
        </div>
      )
    }
    return (
      <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
        <div className="w-full text-xs">
          <Notice error={evidence.error} retry={() => void evidence.refetch()} />
        </div>
      </div>
    )
  }

  if (!handoff.pullUrl && !binding) return null

  const candidateKind = current?.manifest.candidate.kind
  const isDeliverable = handoff.deliverable || candidateKind === 'report' || candidateKind === 'deliverable'
  const verdictText = handoff.reviewVerdict ? t(reviewVerdictLabels[handoff.reviewVerdict]) : undefined
  const summaryText = handoff.pullUrl
    ? t('The PR is ready to review and merge')
    : isDeliverable
      ? t('The deliverable is ready for acceptance')
      : t('The changes are ready for acceptance')

  return (
    <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-foreground">{summaryText}</span>
        {verdictText && <span className="text-muted-foreground">{verdictText}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {handoff.pullUrl && (
          <a
            href={handoff.pullUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-variant="primary"
            className="btn text-xs"
          >
            {t('Review and merge PR')}
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        {binding && (
          <Button variant="primary" disabled={accept.isPending} onClick={() => accept.mutate(binding)}>
            {accept.isPending ? t('Accepting…') : t('Accept')}
          </Button>
        )}
      </div>
      {accept.error && (
        <div className="w-full text-xs">
          <Notice
            error={accept.error}
            retry={accept.variables ? () => accept.mutate(accept.variables) : undefined}
          />
        </div>
      )}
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
  onMutated?: () => Promise<void> | void
}) {
  if (handoff.kind === 'spec_review')
    return (
      <SpecReviewHandoff
        key={handoff.taskId + ':' + handoff.revision}
        handoff={handoff}
        onMutated={onMutated}
      />
    )
  if (handoff.kind === 'question')
    return <QuestionHandoff key={handoff.taskId} scope={scope} handoff={handoff} onMutated={onMutated} />
  return (
    <ApprovalHandoff
      key={handoff.pullUrl ?? handoff.taskId + ':' + handoff.revision}
      scope={scope}
      handoff={handoff}
      onMutated={onMutated}
    />
  )
}
