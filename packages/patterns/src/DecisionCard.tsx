import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Clock, Send, Sparkles } from 'lucide-react'
import { Button, Disclosure, Input, Kbd } from '@mikka/ui'
import {
  clampDecisionIndex,
  DECISION_KIND_KEYS,
  useDecisionKeyboard,
  type DecisionOption,
  type DecisionPrompt,
} from './decisionHelpers'

export {
  clampDecisionIndex,
  resolveDecisionShortcut,
  toDecisionPrompt,
  type DecisionKind,
  type DecisionOption,
  type DecisionPrompt,
  type DecisionShortcutAction,
} from './decisionHelpers'

function DecisionOptionRow({
  option,
  index,
  disabled,
  onSelect,
}: {
  option: DecisionOption
  index: number
  disabled?: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation('threads')
  const hasKeycap = index < 5
  const hasProsCons = Boolean(option.pros?.length || option.cons?.length)
  return (
    <div
      data-slot="decision-option"
      data-recommended={option.recommended ? '' : undefined}
      className="decision-option flex flex-col gap-1"
    >
      <Button
        variant="outline"
        disabled={disabled}
        aria-keyshortcuts={hasKeycap ? String(index + 1) : undefined}
        onClick={onSelect}
      >
        {hasKeycap && <Kbd aria-hidden>{String(index + 1)}</Kbd>}
        <span className="flex min-w-0 flex-1 flex-col text-left">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-foreground whitespace-normal wrap-anywhere">
              {option.label}
            </span>
            {option.recommended && (
              <span
                data-slot="decision-recommended"
                className="inline-flex shrink-0 items-center rounded-full bg-status-working/10 px-2 py-0.5 text-xs font-medium text-status-working"
              >
                {t('Recommended')}
              </span>
            )}
          </span>
          {option.description && (
            <span className="text-xs font-normal text-muted-foreground whitespace-normal wrap-anywhere">
              {option.description}
            </span>
          )}
        </span>
      </Button>
      {hasProsCons && (
        <div data-slot="decision-pros-cons" className="decision-pros-cons pl-2">
          <Disclosure trigger={<span>{t('Pros & cons')}</span>}>
            <div className="mt-1 flex flex-col gap-1.5 border-l pl-3 pb-1 text-xs">
              {Boolean(option.pros?.length) && (
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-diff-add-fg">{t('Pros')}</span>
                  <ul className="flex flex-col gap-0.5 text-muted-foreground">
                    {option.pros?.map((entry, idx) => (
                      <li key={idx} className="wrap-anywhere">
                        + {entry}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {Boolean(option.cons?.length) && (
                <div className="flex flex-col gap-0.5">
                  <span className="font-medium text-diff-remove-fg">{t('Cons')}</span>
                  <ul className="flex flex-col gap-0.5 text-muted-foreground">
                    {option.cons?.map((entry, idx) => (
                      <li key={idx} className="wrap-anywhere">
                        - {entry}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Disclosure>
        </div>
      )}
    </div>
  )
}

function DecisionCollapsedBar({
  kindLabel,
  count,
  title,
  disabled,
  onResume,
}: {
  kindLabel: string
  count: number
  title: string
  disabled?: boolean
  onResume: () => void
}) {
  const { t } = useTranslation('threads')
  return (
    <div
      role="region"
      aria-label={kindLabel}
      data-slot="decision-card"
      data-collapsed=""
      className="decision-card mx-auto w-full max-w-4xl px-4 pb-1"
    >
      <div className="flex items-center justify-between gap-2 rounded-xl border border-input bg-card px-3 py-2 text-xs shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center text-status-attention">
            <Clock aria-hidden="true" />
          </span>
          <span className="shrink-0 font-medium text-foreground">
            {t('{{count, number}} decisions waiting', { count })}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{title}</span>
        </div>
        <Button variant="outline" disabled={disabled} onClick={onResume}>
          {t('Resume')}
        </Button>
      </div>
    </div>
  )
}

function DecisionHeader({
  kindLabel,
  safeIndex,
  count,
  disabled,
  onPrev,
  onNext,
  onDefer,
}: {
  kindLabel: string
  safeIndex: number
  count: number
  disabled?: boolean
  onPrev: () => void
  onNext: () => void
  onDefer: () => void
}) {
  const { t } = useTranslation('threads')
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <span className="inline-flex shrink-0 items-center text-status-working">
          <Sparkles aria-hidden="true" />
        </span>
        <span data-slot="decision-kind" className="font-medium text-foreground">
          {kindLabel}
        </span>
        {count > 1 && (
          <div data-slot="decision-pager" className="decision-pager inline-flex items-center gap-1">
            <Button
              variant="icon"
              aria-label={t('Previous question')}
              title={t('Previous question')}
              disabled={disabled}
              onClick={onPrev}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span data-slot="decision-pager-count" className="tabular-nums text-muted-foreground">
              {t('{{current, number}} of {{total, number}}', { current: safeIndex + 1, total: count })}
            </span>
            <Button
              variant="icon"
              aria-label={t('Next question')}
              title={t('Next question')}
              disabled={disabled}
              onClick={onNext}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
      <Button variant="ghost" disabled={disabled} onClick={onDefer}>
        <span>{t('Later')}</span>
        <Kbd aria-hidden>Esc</Kbd>
      </Button>
    </div>
  )
}

function DecisionFooter({
  allowCustom,
  draft,
  disabled,
  maxKeycap,
  showPager,
  onChange,
  onSubmit,
}: {
  allowCustom: boolean
  draft: string
  disabled?: boolean
  maxKeycap: number
  showPager: boolean
  onChange: (value: string) => void
  onSubmit: (trimmed: string) => void
}) {
  const { t } = useTranslation('threads')
  return (
    <>
      {allowCustom && (
        <form
          data-slot="decision-custom-form"
          className="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const trimmed = draft.trim()
            if (trimmed && !disabled) onSubmit(trimmed)
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              value={draft}
              onChange={(event) => onChange(event.currentTarget.value)}
              placeholder={t('Write a custom reply…')}
              aria-label={t('Custom reply')}
              maxLength={4000}
              disabled={disabled}
            />
          </div>
          <Button type="submit" variant="primary" disabled={disabled || !draft.trim()}>
            <Send aria-hidden="true" />
            {t('Send')}
          </Button>
        </form>
      )}
      <div
        data-slot="decision-shortcuts"
        className="hidden sm:flex flex-wrap items-center gap-2 pointer-coarse:hidden text-xs text-muted-foreground"
      >
        {maxKeycap > 0 && (
          <span className="inline-flex items-center gap-1">
            {maxKeycap === 1 ? (
              <Kbd>1</Kbd>
            ) : (
              <>
                <Kbd>1</Kbd>
                <span>–</span>
                <Kbd>{String(maxKeycap)}</Kbd>
              </>
            )}{' '}
            {t('Choose option')}
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <Kbd>Esc</Kbd> {t('Later')}
        </span>
        {showPager && (
          <span className="inline-flex items-center gap-1">
            <Kbd>[</Kbd>
            <Kbd>]</Kbd> {t('Switch question')}
          </span>
        )}
      </div>
    </>
  )
}

function DecisionPromptBody({
  question,
  disabled,
  onSelect,
}: {
  question: DecisionPrompt
  disabled?: boolean
  onSelect: (option: DecisionOption) => void
}) {
  return (
    <>
      <div className="flex flex-col gap-1">
        <p data-slot="decision-title" className="text-sm font-medium text-foreground wrap-anywhere">
          {question.title}
        </p>
        {question.prompt && question.prompt !== question.title && (
          <p data-slot="decision-prompt" className="text-xs leading-5 text-muted-foreground wrap-anywhere">
            {question.prompt}
          </p>
        )}
      </div>
      {question.options.length > 0 && (
        <div data-slot="decision-options" className="flex flex-col gap-2">
          {question.options.map((option, index) => (
            <DecisionOptionRow
              key={option.id}
              option={option}
              index={index}
              disabled={disabled}
              onSelect={() => onSelect(option)}
            />
          ))}
        </div>
      )}
    </>
  )
}

export type DecisionCardProps = {
  questions: readonly DecisionPrompt[]
  activeIndex?: number
  onActiveIndexChange?: (index: number) => void
  collapsed?: boolean
  defaultCollapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  disabled?: boolean
  onSelectOption: (question: DecisionPrompt, option: DecisionOption) => void
  onSubmitCustomReply?: (question: DecisionPrompt, text: string) => void
  onDefer?: (question: DecisionPrompt) => void
}

export function DecisionCard({
  questions,
  activeIndex,
  onActiveIndexChange,
  collapsed: controlledCollapsed,
  defaultCollapsed = false,
  onCollapsedChange,
  disabled,
  onSelectOption,
  onSubmitCustomReply,
  onDefer,
}: DecisionCardProps) {
  const { t } = useTranslation('threads')
  const containerRef = useRef<HTMLDivElement>(null)
  const [internalIndex, setInternalIndex] = useState(0)
  const [internalCollapsed, setInternalCollapsed] = useState(defaultCollapsed)
  const [customDraft, setCustomDraft] = useState('')
  const count = questions.length
  const safeIndex = clampDecisionIndex(activeIndex ?? internalIndex, count)
  const current = count > 0 ? questions[safeIndex] : undefined
  const currentId = current?.id ?? null
  const [prevQuestionId, setPrevQuestionId] = useState<string | null>(currentId)

  if (currentId !== prevQuestionId) {
    setPrevQuestionId(currentId)
    setCustomDraft('')
    if (prevQuestionId === null && currentId !== null) setInternalCollapsed(defaultCollapsed)
  }

  const isCollapsed = controlledCollapsed ?? internalCollapsed
  const setIndex = (next: number) => {
    const clamped = clampDecisionIndex(next, count)
    setInternalIndex(clamped)
    onActiveIndexChange?.(clamped)
    setCustomDraft('')
  }
  const setCollapsed = (next: boolean) => {
    setInternalCollapsed(next)
    onCollapsedChange?.(next)
  }
  const deferCurrent = () => {
    setCollapsed(true)
    if (current) onDefer?.(current)
  }
  const prevQuestion = () => setIndex(safeIndex === 0 ? count - 1 : safeIndex - 1)
  const nextQuestion = () => setIndex((safeIndex + 1) % count)

  useDecisionKeyboard(Boolean(current && !isCollapsed && !disabled), containerRef, {
    current,
    count,
    onSelectOption,
    onDefer: deferCurrent,
    onPrev: prevQuestion,
    onNext: nextQuestion,
  })

  if (!current) return null
  const kindLabel = t(DECISION_KIND_KEYS[current.kind ?? 'option'])
  if (isCollapsed) {
    return (
      <DecisionCollapsedBar
        kindLabel={kindLabel}
        count={count}
        title={current.title}
        disabled={disabled}
        onResume={() => setCollapsed(false)}
      />
    )
  }

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={kindLabel}
      data-slot="decision-card"
      className="decision-card mx-auto w-full max-w-4xl px-4 pb-1"
    >
      <div className="flex flex-col gap-3 rounded-2xl border border-input bg-card p-3.5 shadow-sm">
        <DecisionHeader
          kindLabel={kindLabel}
          safeIndex={safeIndex}
          count={count}
          disabled={disabled}
          onPrev={prevQuestion}
          onNext={nextQuestion}
          onDefer={deferCurrent}
        />
        <DecisionPromptBody
          question={current}
          disabled={disabled}
          onSelect={(option) => onSelectOption(current, option)}
        />
        <DecisionFooter
          allowCustom={Boolean(current.allowCustomReply !== false && onSubmitCustomReply)}
          draft={customDraft}
          disabled={disabled}
          maxKeycap={Math.min(5, current.options.length)}
          showPager={count > 1}
          onChange={setCustomDraft}
          onSubmit={(trimmed) => {
            onSubmitCustomReply?.(current, trimmed)
            setCustomDraft('')
          }}
        />
      </div>
    </div>
  )
}
