import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { api, type Account, type FactoryPendingQuestion } from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Notice, useIntentKey } from './controls'
import { formatQuestionAnswerSubmission } from './FactoryProjection'

export type QuestionKeyboardHandle = {
  pickIndex: (index: number) => boolean
  submit: () => void
}

function FactoryQuestionOptions({
  options,
  selectedValue,
  disabled,
  onSelect,
}: {
  options: FactoryPendingQuestion['options']
  selectedValue: string
  disabled: boolean
  onSelect: (value: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="inbox-options" role="group" aria-label={t('Answer question')} className="inbox-options">
      {options.map((opt, index) => {
        const isSelected = selectedValue === opt.value
        const pros = (opt.pros ?? []).slice(0, 2)
        const cons = (opt.cons ?? []).slice(0, 2)
        const hasDetails = pros.length > 0 || cons.length > 0
        return (
          <Button
            key={opt.value}
            variant="row"
            aria-pressed={isSelected}
            aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
            disabled={disabled}
            onClick={() => onSelect(opt.value)}
          >
            <span className="inbox-opt-grid">
              <span aria-hidden="true" className="inbox-opt-num">
                {index + 1}
              </span>
              <span className="inbox-opt-body">
                <span className="inbox-opt-head">
                  <span className="inbox-opt-title" dir="auto">
                    {opt.label}
                  </span>
                  {opt.recommended && (
                    <span className="inbox-pill" data-tone="recommended">
                      {t('Recommended')}
                    </span>
                  )}
                </span>
                {opt.description && (
                  <span className="inbox-opt-desc" dir="auto">
                    {opt.description}
                  </span>
                )}
                {hasDetails && (
                  <span
                    className="inbox-opt-more"
                    data-open={isSelected || undefined}
                    aria-hidden={!isSelected}
                  >
                    <span className="inbox-opt-more-inner">
                      {pros.map((line) => (
                        <span key={'p:' + line} className="inbox-opt-line">
                          <span aria-hidden="true" className="inbox-opt-sign">
                            +
                          </span>
                          <span className="sr-only">{t('Pro:')} </span>
                          <span dir="auto">{line}</span>
                        </span>
                      ))}
                      {cons.map((line) => (
                        <span key={'c:' + line} className="inbox-opt-line">
                          <span aria-hidden="true" className="inbox-opt-sign">
                            –
                          </span>
                          <span className="sr-only">{t('Con:')} </span>
                          <span dir="auto">{line}</span>
                        </span>
                      ))}
                    </span>
                  </span>
                )}
              </span>
            </span>
          </Button>
        )
      })}
    </div>
  )
}

function FreeAnswerTextarea({
  replyRef,
  draft,
  disabled,
  onChange,
  onSubmitShortcut,
}: {
  replyRef: RefObject<HTMLTextAreaElement | null>
  draft: string
  disabled: boolean
  onChange: (next: string) => void
  onSubmitShortcut: () => void
}) {
  const { t } = useTranslation('factory')
  return (
    <Textarea
      ref={replyRef}
      rows={3}
      value={draft}
      onChange={(event) => onChange(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          onSubmitShortcut()
        }
      }}
      placeholder={t('Write your answer…')}
      aria-label={t('Answer question')}
      maxLength={4000}
      disabled={disabled}
    />
  )
}

function QuestionFooterBar({
  hasOptions,
  draft,
  submission,
  pending,
  noteContainerRef,
  secondaryActions,
  onDraftChange,
}: {
  hasOptions: boolean
  draft: string
  submission: string
  pending: boolean
  noteContainerRef: RefObject<HTMLDivElement | null>
  secondaryActions: ReactNode
  onDraftChange: (next: string) => void
}) {
  const { t } = useTranslation(['factory', 'threads'])
  return (
    <div className="inbox-foot">
      {hasOptions && (
        <div ref={noteContainerRef} className="inbox-reply-box">
          <Input
            value={draft}
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            placeholder={t('Or tell it something else…')}
            aria-label={t('Or tell it something else…')}
            maxLength={4000}
            disabled={pending}
          />
        </div>
      )}
      <div className="inbox-foot-actions">
        {secondaryActions}
        <Button type="submit" variant="primary" aria-keyshortcuts="Enter" disabled={pending || !submission}>
          {pending ? t('Submitting…') : t('Send', { ns: 'threads' })}
        </Button>
      </div>
    </div>
  )
}

export function FactoryQuestionDecision({
  taskId,
  loading,
  error,
  question,
  retryLoad,
  replyRef,
  noteContainerRef,
  questionControlRef,
  secondaryActions,
  onAnswered,
}: {
  taskId: string
  loading: boolean
  error: unknown
  question: FactoryPendingQuestion | null
  retryLoad: () => void
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  secondaryActions: ReactNode
  onAnswered: (taskId: string, label?: string) => Promise<void>
}) {
  const { t } = useTranslation('factory')
  if (loading) {
    return (
      <div className="inbox-answer flex flex-col gap-3">
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading questions…')}
        </p>
        <div className="inbox-foot">
          <div className="inbox-foot-actions">{secondaryActions}</div>
        </div>
      </div>
    )
  }
  if (error) {
    return (
      <div className="inbox-answer flex flex-col gap-3">
        <Notice error={error} retry={retryLoad} />
        <div className="inbox-foot">
          <div className="inbox-foot-actions">{secondaryActions}</div>
        </div>
      </div>
    )
  }
  if (!question?.question) {
    return (
      <div className="inbox-foot">
        <div className="inbox-foot-actions">{secondaryActions}</div>
      </div>
    )
  }
  return (
    <FactoryQuestionReplyForm
      key={question.reference.questionId + ':' + question.reference.questionRevision}
      question={question}
      replyRef={replyRef}
      noteContainerRef={noteContainerRef}
      questionControlRef={questionControlRef}
      secondaryActions={secondaryActions}
      onAnswered={(label) => onAnswered(taskId, label)}
    />
  )
}

function FactoryQuestionReplyForm({
  question,
  replyRef,
  noteContainerRef,
  questionControlRef,
  secondaryActions,
  onAnswered,
}: {
  question: FactoryPendingQuestion
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  secondaryActions: ReactNode
  onAnswered: (label: string) => Promise<void>
}) {
  const intents = useIntentKey()
  const { questionId, reference, options } = question
  const hasOptions = options.length > 0
  const [selectedOption, setSelectedOption] = useState<string>(
    () => options.find((opt) => opt.recommended)?.value ?? options[0]?.value ?? '',
  )
  const [draft, setDraft] = useState('')
  const intent = 'answer:' + questionId + ':' + reference.questionRevision + ':'
  const answer = useMutation({
    mutationFn: (text: string) =>
      api.factoryAnswerQuestion(questionId, { reference, answerId: intents.keyFor(intent + text), text }),
    onSuccess: async (_, text) => {
      intents.clear(intent + text)
      setDraft('')
      await onAnswered(text)
    },
  })

  const chosenOption = hasOptions ? options.find((opt) => opt.value === selectedOption) : undefined
  const submission = formatQuestionAnswerSubmission(chosenOption?.label, draft)
  const submitAnswer = () => {
    if (submission && !answer.isPending) answer.mutate(submission)
  }

  useEffect(() => {
    questionControlRef.current = {
      pickIndex(index: number) {
        const target = options[index]
        if (!target || answer.isPending) return false
        setSelectedOption(target.value)
        if (answer.error) answer.reset()
        return true
      },
      submit: submitAnswer,
    }
    return () => {
      questionControlRef.current = null
    }
  })

  return (
    <div data-slot="inbox-question-panel" className="inbox-answer">
      <form
        className="flex flex-col"
        onSubmit={(event) => {
          event.preventDefault()
          submitAnswer()
        }}
      >
        {hasOptions ? (
          <FactoryQuestionOptions
            options={options}
            selectedValue={selectedOption}
            disabled={answer.isPending}
            onSelect={(value) => {
              setSelectedOption(value)
              if (answer.error) answer.reset()
            }}
          />
        ) : (
          <FreeAnswerTextarea
            replyRef={replyRef}
            draft={draft}
            disabled={answer.isPending}
            onChange={(next) => {
              setDraft(next)
              if (answer.error) answer.reset()
            }}
            onSubmitShortcut={submitAnswer}
          />
        )}
        <QuestionFooterBar
          hasOptions={hasOptions}
          draft={draft}
          submission={submission}
          pending={answer.isPending}
          noteContainerRef={noteContainerRef}
          secondaryActions={secondaryActions}
          onDraftChange={(next) => {
            setDraft(next)
            if (answer.error) answer.reset()
          }}
        />
        {answer.error && (
          <div className="mt-3">
            <Notice
              error={answer.error}
              retry={answer.variables ? () => answer.mutate(answer.variables) : undefined}
            />
          </div>
        )}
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
  onReplied: (label?: string) => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const [draft, setDraft] = useState('')
  const [submissionId, setSubmissionId] = useState<string>()
  const reply = useMutation({
    mutationFn: ({ text, requestId }: { text: string; requestId: string }) =>
      api.replyToThread(threadId, account, text, requestId),
    onSuccess: async (_, { text }) => {
      setDraft('')
      setSubmissionId(undefined)
      await onReplied(text)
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
      className="inbox-answer flex flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        submitDraft()
      }}
    >
      <FreeAnswerTextarea
        replyRef={replyRef}
        draft={draft}
        disabled={reply.isPending}
        onChange={(next) => {
          setDraft(next)
          setSubmissionId(undefined)
          if (reply.error) reply.reset()
        }}
        onSubmitShortcut={submitDraft}
      />
      <div className="inbox-foot">
        <div className="inbox-foot-actions">
          {secondaryActions}
          <Button type="submit" variant="primary" disabled={reply.isPending || !draft.trim()}>
            {reply.isPending ? t('Submitting…') : t('Send', { ns: 'threads' })}
          </Button>
        </div>
      </div>
      {reply.error && (
        <div className="mt-3">
          <Notice
            error={reply.error}
            retry={reply.variables ? () => reply.mutate(reply.variables) : undefined}
          />
        </div>
      )}
    </form>
  )
}
