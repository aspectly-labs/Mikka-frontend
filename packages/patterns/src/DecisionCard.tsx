import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button, Input, Kbd } from '@mikka/ui'
import {
  DECISION_KIND_KEYS,
  preventRepeatedEnter,
  useDecisionState,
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

function DecisionOptionProsCons({
  pros,
  cons,
  open,
}: {
  pros?: readonly string[]
  cons?: readonly string[]
  open: boolean
}) {
  const { t } = useTranslation('threads')
  const proItems = pros ?? []
  const conItems = cons ?? []
  if (proItems.length === 0 && conItems.length === 0) return null

  return (
    <span data-slot="decision-pros-cons" data-open={open ? '' : undefined} className="decision-opt-more">
      <span className="decision-opt-more-inner">
        {proItems.map((entry, idx) => (
          <span key={`pro-${idx}`} data-sign="pro" className="decision-opt-line">
            <span aria-hidden="true" className="decision-opt-sign">
              +
            </span>
            <span className="sr-only">{t('Pro')}: </span>
            <span className="min-w-0 whitespace-normal wrap-anywhere">{entry}</span>
          </span>
        ))}
        {conItems.map((entry, idx) => (
          <span key={`con-${idx}`} data-sign="con" className="decision-opt-line">
            <span aria-hidden="true" className="decision-opt-sign">
              –
            </span>
            <span className="sr-only">{t('Con')}: </span>
            <span className="min-w-0 whitespace-normal wrap-anywhere">{entry}</span>
          </span>
        ))}
      </span>
    </span>
  )
}

export function DecisionOptionRow({
  option,
  index,
  selected,
  disabled,
  onSelect,
  onMove,
}: {
  option: Omit<DecisionOption, 'id'> & { preview?: string }
  index: number
  selected: boolean
  disabled?: boolean
  onSelect: () => void
  onMove?: (key: string) => boolean
}) {
  const { t } = useTranslation('threads')
  const hasKeycap = !!onMove && index < 5

  return (
    <div
      data-slot="decision-option"
      data-selected={selected ? '' : undefined}
      data-recommended={option.recommended ? '' : undefined}
      className="decision-opt"
    >
      <Button
        variant="ghost"
        disabled={disabled}
        aria-pressed={selected}
        aria-keyshortcuts={hasKeycap ? String(index + 1) : undefined}
        onKeyDown={(event) => {
          const unmodified = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
          else if (unmodified && onMove?.(event.key)) event.preventDefault()
        }}
        onClick={onSelect}
      >
        <span className="decision-opt-grid">
          <span className="decision-opt-num" aria-hidden="true">
            {hasKeycap ? <Kbd aria-hidden>{String(index + 1)}</Kbd> : <span>{index + 1}</span>}
          </span>
          <span className="decision-opt-body">
            <span className="decision-opt-head">
              <span className="decision-opt-title whitespace-pre-wrap wrap-anywhere">{option.label}</span>
              {option.recommended && (
                <span data-slot="decision-recommended" className="decision-rec-badge shrink-0">
                  {t('Recommended')}
                </span>
              )}
            </span>
            {option.description && (
              <span className="decision-opt-summary whitespace-pre-wrap wrap-anywhere">
                {option.description}
              </span>
            )}
            {option.preview && (
              <code className="text-xs whitespace-pre-wrap wrap-anywhere">{option.preview}</code>
            )}
            <DecisionOptionProsCons pros={option.pros} cons={option.cons} open={selected} />
          </span>
        </span>
      </Button>
    </div>
  )
}

function DecisionPromptBody({
  question,
  activeOptions,
  disabled,
  onSelect,
  onMove,
}: {
  question: DecisionPrompt
  activeOptions: readonly DecisionOption[]
  disabled?: boolean
  onSelect: (option: DecisionOption) => void
  onMove: (index: number, key: string) => boolean
}) {
  return (
    <div className="capy-scroll flex max-h-48 flex-col gap-1 overflow-y-auto overscroll-contain">
      <div className="flex flex-col gap-0.5 px-1">
        <p data-slot="decision-title" className="text-sm font-medium leading-5 text-foreground wrap-anywhere">
          {question.title}
        </p>
        {question.prompt && question.prompt !== question.title && (
          <p data-slot="decision-prompt" className="text-xs leading-5 text-muted-foreground wrap-anywhere">
            {question.prompt}
          </p>
        )}
      </div>
      {question.options.length > 0 && (
        <div
          data-slot="decision-options"
          role="group"
          aria-label={question.title}
          className="decision-options flex flex-col gap-0.5"
        >
          {question.options.map((option, index) => (
            <DecisionOptionRow
              key={option.id}
              option={option}
              index={index}
              selected={activeOptions.includes(option)}
              disabled={disabled}
              onMove={(key) => onMove(index, key)}
              onSelect={() => onSelect(option)}
            />
          ))}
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
      className="decision-card mx-auto w-full max-w-4xl px-4 pb-2"
    >
      <div className="decision-collapsed flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-1.5 text-xs shadow-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
          <span className="shrink-0 font-medium tabular-nums text-foreground">
            {t('{{count, number}} decisions waiting', { count })}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{title}</span>
        </div>
        <span className="decision-collapsed-action shrink-0">
          <Button variant="ghost" disabled={disabled} onClick={onResume}>
            {t('Resume')}
          </Button>
        </span>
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
}: {
  kindLabel: string
  safeIndex: number
  count: number
  disabled?: boolean
  onPrev: () => void
  onNext: () => void
}) {
  const { t } = useTranslation('threads')
  return (
    <div className="flex items-center justify-between gap-2 px-1">
      <span data-slot="decision-kind" className="decision-kind-badge">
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
          <span data-slot="decision-pager-count" className="text-xs tabular-nums text-muted-foreground">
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
  )
}

function DecisionFooter({
  allowCustom,
  draft,
  hasSelectedOption,
  disabled,
  maxKeycap,
  showPager,
  onChange,
  onDefer,
  onSubmitCustom,
  onSubmitSelected,
}: {
  allowCustom: boolean
  draft: string
  hasSelectedOption: boolean
  disabled?: boolean
  maxKeycap: number
  showPager: boolean
  onChange: (value: string) => void
  onDefer: () => void
  onSubmitCustom: (trimmed: string) => void
  onSubmitSelected: () => void
}) {
  const { t } = useTranslation('threads')
  const trimmed = draft.trim()
  const canSend = Boolean((allowCustom && trimmed) || (hasSelectedOption && draft.length === 0))

  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <form
        data-slot="decision-custom-form"
        className="decision-foot flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (disabled) return
          if (allowCustom && trimmed) onSubmitCustom(trimmed)
          else if (hasSelectedOption && draft.length === 0) onSubmitSelected()
        }}
      >
        {allowCustom && (
          <div className="decision-reply min-w-28 flex-1">
            <Input
              value={draft}
              onKeyDown={preventRepeatedEnter}
              onChange={(event) => onChange(event.currentTarget.value)}
              placeholder={t('Or tell it something else…')}
              aria-label={t('Custom reply')}
              maxLength={4000}
              disabled={disabled}
            />
          </div>
        )}
        <div className="decision-foot-actions ml-auto flex shrink-0 items-center gap-1.5">
          <Button variant="ghost" aria-keyshortcuts="Escape" disabled={disabled} onClick={onDefer}>
            <span>{t('Later')}</span>
          </Button>
          {(allowCustom || hasSelectedOption) && (
            <Button
              type="submit"
              variant="primary"
              disabled={disabled || !canSend}
              onKeyDown={preventRepeatedEnter}
            >
              <span>{t('Submit reply', { ns: 'factory' })}</span>
            </Button>
          )}
        </div>
      </form>
      <div
        data-slot="decision-shortcuts"
        className="decision-shortcuts hidden sm:flex flex-wrap items-center gap-3 px-1 pointer-coarse:hidden text-xs text-muted-foreground"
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
    </div>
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
  pending?: boolean
  onSelectOption: (question: DecisionPrompt, option: DecisionOption) => void
  onSubmitCustomReply?: (question: DecisionPrompt, text: string) => void
  onEdit?: () => void
  onDefer?: (question: DecisionPrompt) => void
}

export function DecisionCard(props: DecisionCardProps) {
  const { t } = useTranslation('threads')
  const { onSelectOption, onSubmitCustomReply } = props
  const disabled = props.disabled || props.pending
  const state = useDecisionState({ ...props, disabled })
  const { current, count, safeIndex, activeOptions } = state

  if (!current) return null
  const kindLabel = current.multiSelect
    ? t('Select one or more')
    : t(DECISION_KIND_KEYS[current.kind ?? 'option'])
  if (state.isCollapsed) {
    return (
      <DecisionCollapsedBar
        kindLabel={kindLabel}
        count={count}
        title={current.title}
        disabled={disabled}
        onResume={() => state.setCollapsed(false)}
      />
    )
  }

  return (
    <div
      ref={state.containerRef}
      role="region"
      aria-label={kindLabel}
      data-slot="decision-card"
      className="decision-card mx-auto w-full max-w-4xl px-4 pb-2"
    >
      <div className="decision-surface flex flex-col gap-2.5 rounded-2xl border border-border/80 bg-card p-3 shadow-sm">
        <DecisionHeader
          kindLabel={kindLabel}
          safeIndex={safeIndex}
          count={count}
          disabled={props.disabled}
          onPrev={state.prevQuestion}
          onNext={state.nextQuestion}
        />
        <DecisionPromptBody
          question={current}
          activeOptions={activeOptions}
          disabled={disabled}
          onMove={state.moveOption}
          onSelect={(option) => {
            state.pick(option, !current.multiSelect)
            if (!current.multiSelect) onSelectOption(current, option)
          }}
        />
        <DecisionFooter
          allowCustom={Boolean(current.allowCustomReply !== false && onSubmitCustomReply)}
          draft={state.customDraft}
          hasSelectedOption={state.picked && (!current.multiSelect || Boolean(onSubmitCustomReply))}
          disabled={disabled}
          maxKeycap={Math.min(5, current.options.length)}
          showPager={count > 1}
          onChange={state.setCustomDraft}
          onDefer={state.deferCurrent}
          onSubmitCustom={(trimmed) => onSubmitCustomReply?.(current, trimmed)}
          onSubmitSelected={() => {
            if (current.multiSelect) onSubmitCustomReply?.(current, state.selectedText)
            else if (activeOptions[0]) onSelectOption(current, activeOptions[0])
          }}
        />
      </div>
    </div>
  )
}
