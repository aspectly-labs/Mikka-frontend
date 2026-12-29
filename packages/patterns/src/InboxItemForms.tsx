import { useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, ApiError, type Account, type FactoryBinding, type FactoryPendingQuestion } from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import {
  CircleAlert,
  CircleCheck,
  FileText,
  GitPullRequest,
  Inbox as InboxIcon,
  MessageCircleQuestion,
} from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import type { InboxAttentionKind } from './FactoryProjection'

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
        <MessageCircleQuestion />
      </span>
    )
  if (kind === 'answered_question')
    return (
      <span aria-hidden="true" className="inline-flex shrink-0 text-status-success">
        <CircleCheck />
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

export function FactoryQuestionDecision({
  scope,
  taskId,
  replyRef,
  secondaryActions,
  onAnswered,
}: {
  scope: string
  taskId: string
  replyRef: RefObject<HTMLTextAreaElement | null>
  secondaryActions: ReactNode
  onAnswered: (taskId: string) => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const query = useQuery({
    queryKey: [scope, 'factoryQuestions', taskId],
    queryFn: ({ signal }) => api.factoryPendingQuestions(taskId, signal),
    retry: false,
  })
  if (query.isPending) {
    return (
      <div className="flex flex-col gap-3">
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading questions…')}
        </p>
        <div className="flex flex-wrap items-center gap-2">{secondaryActions}</div>
      </div>
    )
  }
  if (query.error) {
    return (
      <div className="flex flex-col gap-3">
        <Notice error={query.error} retry={query.refetch} />
        <div className="flex flex-wrap items-center gap-2">{secondaryActions}</div>
      </div>
    )
  }
  const question = query.data?.questions.find((q) => q.status === 'waiting_user' || q.status === 'open')
  if (!question?.question) {
    return <div className="flex flex-wrap items-center gap-2">{secondaryActions}</div>
  }
  return (
    <FactoryQuestionReplyForm
      key={question.reference.questionId + ':' + question.reference.questionRevision}
      question={question}
      replyRef={replyRef}
      secondaryActions={secondaryActions}
      onAnswered={() => onAnswered(taskId)}
    />
  )
}

function FactoryQuestionReplyForm({
  question,
  replyRef,
  secondaryActions,
  onAnswered,
}: {
  question: FactoryPendingQuestion
  replyRef: RefObject<HTMLTextAreaElement | null>
  secondaryActions: ReactNode
  onAnswered: () => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const intents = useIntentKey()
  const [draft, setDraft] = useState('')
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
      setDraft('')
      await onAnswered()
    },
  })

  function submitDraft() {
    const trimmed = draft.trim()
    if (!trimmed || answer.isPending) return
    answer.mutate(trimmed)
  }

  return (
    <div data-slot="inbox-question-panel" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <p className="text-sm text-foreground wrap-anywhere">{question.question}</p>
        {options.length > 0 && (
          <div className="capy-scroll flex max-h-48 flex-wrap items-start gap-2 overflow-y-auto overscroll-contain">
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
        )}
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          submitDraft()
        }}
      >
        <Textarea
          ref={replyRef}
          rows={3}
          value={draft}
          onChange={(event) => {
            setDraft(event.currentTarget.value)
            if (answer.error) answer.reset()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              submitDraft()
            }
          }}
          placeholder={t('Write your reply…')}
          aria-label={t('Answer question')}
          maxLength={4000}
          disabled={answer.isPending}
        />
        <Notice
          error={answer.error}
          retry={answer.variables ? () => answer.mutate(answer.variables) : undefined}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">{secondaryActions}</div>
          <Button type="submit" variant="primary" disabled={answer.isPending || !draft.trim()}>
            {answer.isPending ? t('Submitting…') : t('Send', { ns: 'threads' })}
          </Button>
        </div>
      </form>
    </div>
  )
}

export function ThreadReplyDecision({
  threadId,
  account,
  replyRef,
  secondaryActions,
  onReplied,
}: {
  threadId: string
  account: Account
  replyRef: RefObject<HTMLTextAreaElement | null>
  secondaryActions: ReactNode
  onReplied: () => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const [draft, setDraft] = useState('')
  const [submissionId, setSubmissionId] = useState<string>()
  const reply = useMutation({
    mutationFn: ({ text, requestId }: { text: string; requestId: string }) =>
      api.replyToThread(threadId, account, text, requestId),
    onSuccess: async () => {
      setDraft('')
      setSubmissionId(undefined)
      await onReplied()
    },
  })

  function submitDraft() {
    const trimmed = draft.trim()
    if (!trimmed || reply.isPending) return
    const requestId = submissionId ?? crypto.randomUUID()
    setSubmissionId(requestId)
    reply.mutate({ text: trimmed, requestId })
  }

  return (
    <form
      data-slot="inbox-thread-reply"
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        submitDraft()
      }}
    >
      <Textarea
        ref={replyRef}
        rows={3}
        value={draft}
        onChange={(event) => {
          setDraft(event.currentTarget.value)
          setSubmissionId(undefined)
          if (reply.error) reply.reset()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            submitDraft()
          }
        }}
        placeholder={t('Write your reply…')}
        aria-label={t('Answer question')}
        maxLength={4000}
        disabled={reply.isPending}
      />
      <Notice error={reply.error} retry={reply.variables ? () => reply.mutate(reply.variables) : undefined} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">{secondaryActions}</div>
        <Button type="submit" variant="primary" disabled={reply.isPending || !draft.trim()}>
          {reply.isPending ? t('Submitting…') : t('Send', { ns: 'threads' })}
        </Button>
      </div>
    </form>
  )
}

export function DeliverableAcceptButton({
  scope,
  taskId,
  revision,
  busy,
  onAccepted,
}: {
  scope: string
  taskId: string
  revision: number
  busy: boolean
  onAccepted: (taskId: string) => Promise<void>
}) {
  const { t } = useTranslation('factory')
  const intents = useIntentKey()
  const evidence = useQuery({
    queryKey: [scope, 'factoryApproval', taskId, revision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(taskId, signal),
    retry: false,
  })
  const accept = useMutation({
    mutationFn: (binding: FactoryBinding) => {
      const intent = 'accept:' + taskId + ':' + binding.revision
      const key = intents.keyFor(intent)
      return api.factorySubmitApproval(taskId, 'accept', { binding, eventId: key }, key)
    },
    onSuccess: async (_, binding) => {
      intents.clear('accept:' + taskId + ':' + binding.revision)
      await onAccepted(taskId)
    },
  })
  if (evidence.error) {
    if (
      evidence.error instanceof ApiError &&
      evidence.error.status === 409 &&
      evidence.error.code === 'factoryTransition'
    )
      return null
    return <Notice error={evidence.error} retry={() => void evidence.refetch()} />
  }
  const binding = evidence.data?.binding
  if (!binding) return null
  return (
    <>
      <Button variant="primary" disabled={busy || accept.isPending} onClick={() => accept.mutate(binding)}>
        {accept.isPending ? t('Accepting…') : t('Accept')}
      </Button>
      {accept.error && (
        <Notice
          error={accept.error}
          retry={accept.variables ? () => accept.mutate(accept.variables) : undefined}
        />
      )}
    </>
  )
}

export function SpecNoteField({
  threadId,
  account,
  noteContainerRef,
  busy,
  onNoteSent,
}: {
  threadId: string
  account: Account
  noteContainerRef: RefObject<HTMLDivElement | null>
  busy: boolean
  onNoteSent: () => Promise<void>
}) {
  const { t } = useTranslation('factory')
  const [note, setNote] = useState('')
  const [submissionId, setSubmissionId] = useState<string>()
  const send = useMutation({
    mutationFn: ({ text, requestId }: { text: string; requestId: string }) =>
      api.replyToThread(threadId, account, text, requestId),
    onSuccess: async () => {
      setNote('')
      setSubmissionId(undefined)
      await onNoteSent()
    },
  })
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        const trimmed = note.trim()
        if (!trimmed || send.isPending) return
        const requestId = submissionId ?? crypto.randomUUID()
        setSubmissionId(requestId)
        send.mutate({ text: trimmed, requestId })
      }}
    >
      <div ref={noteContainerRef} className="min-w-0 flex-1">
        <Input
          value={note}
          onChange={(event) => {
            setNote(event.currentTarget.value)
            setSubmissionId(undefined)
            if (send.error) send.reset()
          }}
          placeholder={t('Add a note…')}
          aria-label={t('Add a note…')}
          maxLength={2000}
          disabled={busy || send.isPending}
        />
      </div>
      {note.trim() && (
        <Button type="submit" variant="outline" disabled={busy || send.isPending}>
          {send.isPending ? t('Submitting…') : t('Send note')}
        </Button>
      )}
      {send.error && (
        <div className="w-full">
          <Notice error={send.error} retry={send.variables ? () => send.mutate(send.variables) : undefined} />
        </div>
      )}
    </form>
  )
}
