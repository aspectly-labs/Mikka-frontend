import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { api, type Account, type FactoryPendingQuestion } from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Notice } from './controls'
import { preventRepeatedEnter, selectAnswer, selectedAnswerText } from './decisionHelpers'
import { useFactoryAnswer, type DecisionScope } from './FactoryHandoffCards'
import { formatQuestionAnswerSubmission } from './FactoryProjection'

export type QuestionKeyboardHandle = {
  pickIndex: (index: number) => boolean
}

function SelectionHint() {
  const { t } = useTranslation('threads')
  return <span className="text-xs text-muted-foreground">{t('Select one or more')}</span>
}

function FactoryQuestionOptions({
  options,
  selectedValues,
  disabled,
  onSelect,
}: {
  options: FactoryPendingQuestion['options']
  selectedValues: readonly string[]
  disabled: boolean
  onSelect: (value: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="inbox-options" role="group" aria-label={t('Answer question')} className="inbox-options">
      {options.map((opt, index) => {
        const isSelected = selectedValues.includes(opt.value)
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
        if (
          event.key === 'Enter' &&
          !event.nativeEvent.isComposing &&
          !event.repeat &&
          (event.metaKey || event.ctrlKey)
        ) {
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
  disabled,
  noteContainerRef,
  secondaryActions,
  onDraftChange,
}: {
  hasOptions: boolean
  draft: string
  submission: string
  pending: boolean
  disabled: boolean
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
            onKeyDown={preventRepeatedEnter}
            value={draft}
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            placeholder={t('Or tell it something else…')}
            aria-label={t('Or tell it something else…')}
            maxLength={4000}
            disabled={disabled}
          />
        </div>
      )}
      <div className="inbox-foot-actions">
        {secondaryActions}
        <Button
          type="submit"
          onKeyDown={preventRepeatedEnter}
          variant="primary"
          disabled={disabled || !submission || submission.length > 4000}
        >
          {pending ? t('Submitting…') : t('Send', { ns: 'threads' })}
        </Button>
      </div>
    </div>
  )
}

export function FactoryQuestionDecision({
  decision,
  busy,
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
  decision: DecisionScope
  busy: boolean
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
  if (loading || error || !question?.question) {
    return (
      <div className="inbox-answer flex flex-col gap-3">
        {loading && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading questions…')}
          </p>
        )}
        <Notice error={error} retry={retryLoad} />
        <div className="inbox-foot">
          <div className="inbox-foot-actions">{secondaryActions}</div>
        </div>
      </div>
    )
  }
  return (
    <FactoryQuestionReplyForm
      key={question.reference.questionId + ':' + question.reference.questionRevision}
      decision={decision}
      busy={busy}
      retryLoad={retryLoad}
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
  decision,
  busy,
  retryLoad,
  question,
  replyRef,
  noteContainerRef,
  questionControlRef,
  secondaryActions,
  onAnswered,
}: {
  decision: DecisionScope
  busy: boolean
  retryLoad: () => void
  question: FactoryPendingQuestion
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  questionControlRef: RefObject<QuestionKeyboardHandle | null>
  secondaryActions: ReactNode
  onAnswered: (label: string) => Promise<void>
}) {
  const { options } = question
  const hasOptions = options.length > 0
  const [selected, setSelected] = useState<string[]>(() => {
    const first = options.find((opt) => opt.recommended) ?? options[0]
    return question.multiSelect || !first ? [] : [first.value]
  })
  const [draft, setDraft] = useState('')
  const answer = useFactoryAnswer(decision, async (text) => {
    setDraft('')
    await onAnswered(text)
  })
  const disabled = busy || answer.pending || answer.sent || answer.stale
  function pickOption(value: string) {
    if (question.multiSelect || !selected.includes(value) || draft) answer.edit()
    setDraft('')
    setSelected((current) => selectAnswer(current, value, question.multiSelect))
  }
  function changeDraft(text: string) {
    setDraft(text)
    answer.edit()
  }
  const chosen = options.filter((option) => selected.includes(option.value))
  const submission = formatQuestionAnswerSubmission(selectedAnswerText(chosen), draft)
  const submitAnswer = () => {
    if (!disabled) answer.send(question, submission)
  }

  useEffect(() => {
    questionControlRef.current = {
      pickIndex(index: number) {
        const target = options[index]
        if (!target || disabled) return false
        pickOption(target.value)
        return true
      },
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
        {question.multiSelect && hasOptions && <SelectionHint />}
        {hasOptions ? (
          <FactoryQuestionOptions
            options={options}
            selectedValues={draft ? [] : selected}
            disabled={disabled}
            onSelect={pickOption}
          />
        ) : (
          <FreeAnswerTextarea
            replyRef={replyRef}
            draft={draft}
            disabled={disabled}
            onChange={changeDraft}
            onSubmitShortcut={submitAnswer}
          />
        )}
        <QuestionFooterBar
          hasOptions={hasOptions}
          draft={draft}
          submission={submission}
          pending={answer.pending}
          disabled={disabled}
          noteContainerRef={noteContainerRef}
          secondaryActions={secondaryActions}
          onDraftChange={changeDraft}
        />
        {answer.error && (
          <div className="mt-3">
            <Notice error={answer.error} retry={answer.retry ?? retryLoad} />
          </div>
        )}
      </form>
    </div>
  )
}

export function useInboxThreadReply(
  { intents, mutationKey }: DecisionScope,
  threadId: string | null | undefined,
  account: Account,
  busy: boolean,
  onReplied: (label?: string) => Promise<void>,
) {
  const [draft, setDraft] = useState('')
  const reply = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: ({ text, intent }: { text: string; intent: string }) =>
      api.replyToThread(threadId!, account, text, intents.keyFor(intent)),
    onSuccess: async (_, { text, intent }) => {
      intents.clear(intent)
      setDraft('')
      await onReplied(text)
    },
  })
  const disabled = busy || reply.isPending
  function submit() {
    const text = draft.trim()
    if (!threadId || !text || disabled) return
    reply.mutate({ text, intent: JSON.stringify([mutationKey, 'reply', text]) })
  }
  function edit(text: string) {
    setDraft(text)
    if (reply.variables) intents.clear(reply.variables.intent)
    if (reply.error) reply.reset()
  }
  return { draft, edit, submit, disabled, error: reply.error, pending: reply.isPending }
}

export function ThreadReplyDecision({
  decision,
  busy,
  threadId,
  account,
  replyRef,
  secondaryActions,
  onReplied,
}: {
  decision: DecisionScope
  busy: boolean
  threadId: string
  account: Account
  replyRef: RefObject<HTMLTextAreaElement | null>
  secondaryActions: ReactNode
  onReplied: (label?: string) => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const reply = useInboxThreadReply(decision, threadId, account, busy, onReplied)
  return (
    <form
      data-slot="inbox-thread-reply"
      className="inbox-answer flex flex-col"
      onSubmit={(event) => {
        event.preventDefault()
        reply.submit()
      }}
    >
      <FreeAnswerTextarea
        replyRef={replyRef}
        draft={reply.draft}
        disabled={reply.disabled}
        onChange={reply.edit}
        onSubmitShortcut={reply.submit}
      />
      <div className="inbox-foot">
        <div className="inbox-foot-actions">
          {secondaryActions}
          <Button
            type="submit"
            onKeyDown={preventRepeatedEnter}
            variant="primary"
            disabled={reply.disabled || !reply.draft.trim()}
          >
            {reply.pending ? t('Submitting…') : t('Send', { ns: 'threads' })}
          </Button>
        </div>
      </div>
      {reply.error && (
        <div className="mt-3">
          <Notice error={reply.error} retry={reply.submit} />
        </div>
      )}
    </form>
  )
}
