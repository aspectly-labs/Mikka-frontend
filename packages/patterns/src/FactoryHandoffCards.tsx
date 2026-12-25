import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError, type FactoryBinding } from '@mikka/client'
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
  const summaryText =
    [handoff.title, handoff.summary].filter(Boolean).join(' · ') || '实现方案已生成，批准后将开始执行'

  return (
    <div data-slot="factory-handoff" data-handoff-kind="spec_review" className="factory-handoff">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="truncate font-medium text-foreground">{summaryText}</span>
        {handoff.specUrl && (
          <a
            href={handoff.specUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 underline text-primary"
          >
            查看方案
          </a>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate()}>
          {approve.isPending ? '正在批准…' : '批准方案'}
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

function useFactoryQuestion(
  scope: string,
  handoff: Extract<FactoryHandoffAction, { kind: 'question' }>,
  onMutated?: () => Promise<void> | void,
) {
  const intents = useIntentKey()
  const [draftAnswer, setDraftAnswer] = useState('')
  const direct = useQuery({
    queryKey: [scope, 'factoryQuestion', handoff.questionId],
    queryFn: ({ signal }) => api.factoryQuestion(handoff.questionId!, signal),
    enabled: Boolean(handoff.questionId),
    retry: false,
  })
  const pending = useQuery({
    queryKey: [scope, 'factoryQuestions', handoff.taskId],
    queryFn: ({ signal }) => api.factoryPendingQuestions(handoff.taskId, signal),
    enabled: !handoff.questionId,
    retry: false,
  })
  const activePending = pending.data?.questions.find(
    (q) => q.status === 'waiting_user' || q.status === 'open',
  )
  const detail = direct.data
  const reference = detail?.reference ?? activePending?.reference
  const questionId = detail?.id ?? activePending?.questionId ?? handoff.questionId
  const questionText = detail?.question ?? activePending?.question ?? handoff.inlineQuestion
  const contextText = detail?.context?.trim() || undefined
  const isOpen = detail
    ? detail.status === 'waiting_user' || detail.status === 'open'
    : Boolean(activePending)
  const options: { label: string; value?: string }[] = activePending?.options.length
    ? activePending.options.map((opt) => ({ label: opt.label, value: opt.value }))
    : detail?.options.length
      ? detail.options.map((label) => ({ label }))
      : []

  const answer = useMutation({
    mutationFn: ({ text, value }: { text: string; value?: string }) => {
      if (!questionId || !reference) throw new Error('Missing question reference')
      const intent = 'answer:' + questionId + ':' + reference.questionRevision + ':' + text
      const key = intents.keyFor(intent)
      return api.factoryAnswerQuestion(
        questionId,
        { reference, answerId: key, text, ...(value ? { value } : {}) },
        key,
      )
    },
    onSuccess: async (_, { text }) => {
      if (questionId && reference) {
        intents.clear('answer:' + questionId + ':' + reference.questionRevision + ':' + text)
      }
      setDraftAnswer('')
      await onMutated?.()
    },
  })

  return {
    draftAnswer,
    setDraftAnswer,
    loading: handoff.questionId ? direct.isPending : pending.isPending,
    readError: handoff.questionId ? direct.error : pending.error,
    retryRead: () => void (handoff.questionId ? direct.refetch() : pending.refetch()),
    ready: Boolean(reference && questionId && isOpen && questionText),
    questionText,
    contextText,
    options,
    answer,
  }
}

function QuestionHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: Extract<FactoryHandoffAction, { kind: 'question' }>
  onMutated?: () => Promise<void> | void
}) {
  const {
    draftAnswer,
    setDraftAnswer,
    loading,
    readError,
    retryRead,
    ready,
    questionText,
    contextText,
    options,
    answer,
  } = useFactoryQuestion(scope, handoff, onMutated)

  if (loading) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <span role="status" className="text-xs text-muted-foreground">
          正在加载待回复问题…
        </span>
      </div>
    )
  }

  if (readError) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <div className="w-full text-xs">
          <Notice error={readError} retry={retryRead} />
        </div>
      </div>
    )
  }

  if (!ready) return null

  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <div className="flex w-full flex-col gap-2 text-xs">
        <p className="font-medium text-foreground">{questionText}</p>
        {contextText && <p className="text-muted-foreground">{contextText}</p>}
        {options.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {options.map((opt) => (
              <Button
                key={opt.value ?? opt.label}
                variant="outline"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ text: opt.label, value: opt.value })}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        )}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const trimmed = draftAnswer.trim()
            if (!trimmed || answer.isPending) return
            answer.mutate({ text: trimmed })
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              value={draftAnswer}
              onChange={(event) => {
                setDraftAnswer(event.currentTarget.value)
                if (answer.error) answer.reset()
              }}
              placeholder="输入回复内容…"
              aria-label="回复问题"
              maxLength={4000}
              disabled={answer.isPending}
            />
          </div>
          <Button type="submit" variant="primary" disabled={answer.isPending || !draftAnswer.trim()}>
            {answer.isPending ? '正在提交…' : '提交回复'}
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
  const intents = useIntentKey()
  const shouldLoadEvidence = !handoff.approvalBinding && !handoff.pullUrl
  const evidence = useQuery({
    queryKey: [scope, 'factoryApproval', handoff.taskId],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(handoff.taskId, signal),
    enabled: shouldLoadEvidence,
    retry: false,
  })
  const binding = handoff.approvalBinding ?? evidence.data?.binding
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
          正在加载验收信息…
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
            正在等待发布确认，稍后可刷新查看最新状态
          </span>
          <Button onClick={() => void evidence.refetch()}>刷新</Button>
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

  const candidateKind = evidence.data?.manifest.candidate.kind
  const isDeliverable = handoff.deliverable || candidateKind === 'report' || candidateKind === 'deliverable'
  const verdictText = handoff.reviewVerdict ? reviewVerdictLabels[handoff.reviewVerdict] : undefined
  const summaryText = handoff.pullUrl
    ? 'PR 已就绪，请审阅并合并'
    : isDeliverable
      ? '交付物已就绪，请确认验收'
      : '代码改动已就绪，请确认验收'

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
            查看 PR 并合并
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        {binding && (
          <Button
            variant={handoff.pullUrl ? 'outline' : 'primary'}
            disabled={accept.isPending}
            onClick={() => accept.mutate(binding)}
          >
            {accept.isPending ? '正在确认…' : '确认验收'}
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
    return (
      <QuestionHandoff
        key={handoff.taskId + ':' + (handoff.questionId ?? '')}
        scope={scope}
        handoff={handoff}
        onMutated={onMutated}
      />
    )
  return (
    <ApprovalHandoff
      key={handoff.taskId + ':' + handoff.revision}
      scope={scope}
      handoff={handoff}
      onMutated={onMutated}
    />
  )
}
