import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useInboxThreadReply } from './useInboxThreadReply'
import type { Account, FactoryPendingQuestion } from '@mikka/client'
import { Button, Input, Textarea } from '@mikka/ui'
import { Notice } from './controls'
import { SendFailure, lostConnection } from './SendFailure'
import { useComposerOnline } from './Composer'
import { preventRepeatedEnter, selectAnswer, selectedAnswerText } from './decisionHelpers'
import { useFactoryAnswer } from './FactoryHandoffCards'
import type { DecisionScope } from './factoryDecision'
import { formatQuestionAnswerSubmission } from './FactoryProjection'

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
    <div
      data-slot="inbox-options"
      role="group"
      aria-label={t('Answer question')}
      className="inbox-options flex flex-col gap-0.5 rounded-xl border bg-card p-1 shadow-xs"
    >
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
            <span className="flex w-full min-w-0 items-start gap-3">
              <span aria-hidden="true" className="inbox-opt-num shrink-0">
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-start gap-2">
                  <span className="min-w-0 line-clamp-2 text-sm font-medium text-foreground" dir="auto">
                    {opt.label}
                  </span>
                  {opt.recommended && (
                    <span
                      className="shrink-0 rounded-sm bg-status-working/10 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-status-working"
                      data-tone="recommended"
                    >
                      {t('Recommended')}
                    </span>
                  )}
                </span>
                {opt.description && (
                  <span className="line-clamp-2 text-xs text-muted-foreground" dir="auto">
                    {opt.description}
                  </span>
                )}
                {hasDetails && (
                  <span
                    className="inbox-opt-more"
                    data-open={isSelected || undefined}
                    aria-hidden={!isSelected}
                  >
                    <span className="flex min-h-0 flex-col overflow-hidden">
                      {pros.map((line) => (
                        <span
                          key={'p:' + line}
                          className="inbox-opt-line flex gap-2 text-xs leading-relaxed text-muted-foreground"
                        >
                          <span aria-hidden="true" className="shrink-0 text-center font-medium opacity-70">
                            +
                          </span>
                          <span className="sr-only">{t('Pro:')} </span>
                          <span dir="auto">{line}</span>
                        </span>
                      ))}
                      {cons.map((line) => (
                        <span
                          key={'c:' + line}
                          className="inbox-opt-line flex gap-2 text-xs leading-relaxed text-muted-foreground"
                        >
                          <span aria-hidden="true" className="shrink-0 text-center font-medium opacity-70">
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
  draft,
  disabled,
  onChange,
  onSubmitShortcut,
}: {
  draft: string
  disabled: boolean
  onChange: (next: string) => void
  onSubmitShortcut: () => void
}) {
  const { t } = useTranslation('factory')
  return (
    <Textarea
      aria-keyshortcuts="R /"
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
  secondaryActions,
  onDraftChange,
}: {
  hasOptions: boolean
  draft: string
  submission: string
  pending: boolean
  disabled: boolean
  secondaryActions: ReactNode
  onDraftChange: (next: string) => void
}) {
  const { t } = useTranslation(['factory', 'threads'])
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 md:flex-nowrap">
      {hasOptions && (
        <div className="inbox-reply-box min-w-0 basis-full flex-1 md:basis-auto">
          <Input
            aria-keyshortcuts="R /"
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
      <div className="inbox-foot-actions ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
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
  secondaryActions: ReactNode
  onAnswered: (taskId: string, label?: string) => Promise<void>
}) {
  const { t } = useTranslation('factory')
  if (loading || error || !question?.question) {
    return (
      <div className="mt-6 flex flex-col gap-3 md:mt-8">
        {loading && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading questions…')}
          </p>
        )}
        <Notice error={error} retry={retryLoad} />
        <div className="mt-4 flex flex-wrap items-center gap-2 md:flex-nowrap">
          <div className="inbox-foot-actions ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            {secondaryActions}
          </div>
        </div>
      </div>
    )
  }
  return (
    <FactoryQuestionReplyForm
      key={question.reference.questionId + ':' + question.reference.questionRevision}
      decision={decision}
      busy={busy}
      question={question}
      secondaryActions={secondaryActions}
      onAnswered={(label) => onAnswered(taskId, label)}
    />
  )
}

function FactoryQuestionReplyForm({
  decision,
  busy,
  question,
  secondaryActions,
  onAnswered,
}: {
  decision: DecisionScope
  busy: boolean
  question: FactoryPendingQuestion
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
  const answer = useFactoryAnswer(
    decision,
    question,
    async (text) => {
      setDraft('')
      await onAnswered(text)
    },
    busy,
  )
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
    if (!disabled) answer.send(submission)
  }

  return (
    <div data-slot="inbox-question-panel" className="mt-6 md:mt-8">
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
          secondaryActions={secondaryActions}
          onDraftChange={changeDraft}
        />
        {answer.error && (
          <div className="mt-3">
            <Notice error={answer.error} retry={answer.retry} />
          </div>
        )}
      </form>
    </div>
  )
}

export function ThreadReplyDecision({
  expectedLatestRunId,
  expectedTurnId,
  decision,
  busy,
  threadId,
  account,
  secondaryActions,
  refreshThread,
}: {
  decision: DecisionScope
  busy: boolean
  threadId: string
  expectedLatestRunId?: string
  expectedTurnId?: string
  account: Account
  secondaryActions: ReactNode
  refreshThread: (label?: string) => Promise<void>
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const online = useComposerOnline()
  const reply = useInboxThreadReply(
    decision,
    threadId,
    account,
    busy,
    refreshThread,
    expectedLatestRunId,
    expectedTurnId,
  )
  return (
    <form
      data-slot="inbox-thread-reply"
      className="mt-6 flex flex-col md:mt-8"
      onSubmit={(event) => {
        event.preventDefault()
        reply.submit()
      }}
    >
      <FreeAnswerTextarea
        draft={reply.draft}
        disabled={reply.disabled}
        onChange={reply.edit}
        onSubmitShortcut={reply.submit}
      />
      <div className="mt-4 flex flex-wrap items-center gap-2 md:flex-nowrap">
        <div className="inbox-foot-actions ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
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
          {lostConnection(reply.error) && reply.retry ? (
            <SendFailure online={online} retry={reply.retry} />
          ) : (
            <Notice error={reply.error} retry={reply.retry} />
          )}
        </div>
      )}
    </form>
  )
}
