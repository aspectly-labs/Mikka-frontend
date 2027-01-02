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

function DecisionOptionProsCons(p: { pros?: readonly string[]; cons?: readonly string[]; open: boolean }) {
  const { t } = useTranslation('threads')
  const proItems = p.pros ?? []
  const conItems = p.cons ?? []
  if (proItems.length === 0 && conItems.length === 0) return null

  return (
    <span data-slot="decision-pros-cons" data-open={p.open ? '' : undefined} className="decision-opt-more">
      <span className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
        {proItems.map((entry, idx) => (
          <span
            key={`pro-${idx}`}
            data-sign="pro"
            className="decision-opt-line flex items-baseline gap-2 text-xs leading-relaxed text-muted-foreground"
          >
            <span aria-hidden="true" className="w-2.5 shrink-0 text-center font-medium text-status-success">
              +
            </span>
            <span className="sr-only">{t('Pro')}: </span>
            <span className="min-w-0 whitespace-normal wrap-anywhere">{entry}</span>
          </span>
        ))}
        {conItems.map((entry, idx) => (
          <span
            key={`con-${idx}`}
            data-sign="con"
            className="decision-opt-line flex items-baseline gap-2 text-xs leading-relaxed text-muted-foreground"
          >
            <span aria-hidden="true" className="w-2.5 shrink-0 text-center font-medium text-muted-foreground">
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

export function DecisionOptionRow(p: {
  option: Omit<DecisionOption, 'id'> & { preview?: string }
  index: number
  selected: boolean
  disabled?: boolean
  onSelect: () => void
  onMove?: (key: string) => boolean
}) {
  const { t } = useTranslation('threads')
  const hasKeycap = !!p.onMove && p.index < 5

  return (
    <div
      data-slot="decision-option"
      data-selected={p.selected ? '' : undefined}
      data-recommended={p.option.recommended ? '' : undefined}
      className="decision-opt"
    >
      <Button
        variant="ghost"
        disabled={p.disabled}
        aria-pressed={p.selected}
        aria-keyshortcuts={hasKeycap ? String(p.index + 1) : undefined}
        onKeyDown={(event) => {
          const unmodified = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
          else if (unmodified && p.onMove?.(event.key)) event.preventDefault()
        }}
        onClick={p.onSelect}
      >
        <span className="flex w-full min-w-0 items-start gap-3">
          <span className="decision-opt-num shrink-0" aria-hidden="true">
            {hasKeycap ? <Kbd aria-hidden>{String(p.index + 1)}</Kbd> : <span>{p.index + 1}</span>}
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-sm font-medium whitespace-pre-wrap wrap-anywhere text-foreground">
                {p.option.label}
              </span>
              {p.option.recommended && (
                <span
                  data-slot="decision-recommended"
                  className="inline-flex shrink-0 items-center rounded-sm bg-status-working/10 px-1.5 py-0.5 text-xs font-medium text-status-working"
                >
                  {t('Recommended')}
                </span>
              )}
            </span>
            {p.option.description && (
              <span className="text-xs whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                {p.option.description}
              </span>
            )}
            {p.option.preview && (
              <code className="text-xs whitespace-pre-wrap wrap-anywhere">{p.option.preview}</code>
            )}
            <DecisionOptionProsCons pros={p.option.pros} cons={p.option.cons} open={p.selected} />
          </span>
        </span>
      </Button>
    </div>
  )
}

function DecisionPromptBody(p: {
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
          {p.question.title}
        </p>
        {p.question.prompt && p.question.prompt !== p.question.title && (
          <p data-slot="decision-prompt" className="text-xs leading-5 text-muted-foreground wrap-anywhere">
            {p.question.prompt}
          </p>
        )}
      </div>
      {p.question.options.length > 0 && (
        <div
          data-slot="decision-options"
          role="group"
          aria-label={p.question.title}
          className="decision-options flex flex-col gap-0.5"
        >
          {p.question.options.map((option, index) => (
            <DecisionOptionRow
              key={option.id}
              option={option}
              index={index}
              selected={p.activeOptions.includes(option)}
              disabled={p.disabled}
              onMove={(key) => p.onMove(index, key)}
              onSelect={() => p.onSelect(option)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function DecisionCollapsedBar(p: {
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
      aria-label={p.kindLabel}
      data-slot="decision-card"
      data-collapsed=""
      className="decision-card mx-auto w-full max-w-4xl px-4 pb-2"
    >
      <div className="decision-collapsed flex items-center justify-between gap-2 rounded-xl border border-border/80 bg-card px-3.5 py-1.5 text-xs shadow-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
          <span className="shrink-0 font-medium tabular-nums text-foreground">
            {t('{{count, number}} decisions waiting', { count: p.count })}
          </span>
          <span className="min-w-0 truncate text-muted-foreground">{p.title}</span>
        </div>
        <span className="decision-collapsed-action shrink-0">
          <Button variant="ghost" disabled={p.disabled} onClick={p.onResume}>
            {t('Resume')}
          </Button>
        </span>
      </div>
    </div>
  )
}

function DecisionHeader(p: {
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
      <span
        data-slot="decision-kind"
        className="inline-flex shrink-0 items-center rounded-sm bg-status-attention/10 px-1.5 py-0.5 text-xs font-medium text-status-attention"
      >
        {p.kindLabel}
      </span>
      {p.count > 1 && (
        <div data-slot="decision-pager" className="decision-pager inline-flex items-center gap-1">
          <Button
            variant="icon"
            aria-label={t('Previous question')}
            title={t('Previous question')}
            disabled={p.disabled}
            onClick={p.onPrev}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span data-slot="decision-pager-count" className="text-xs tabular-nums text-muted-foreground">
            {t('{{current, number}} of {{total, number}}', { current: p.safeIndex + 1, total: p.count })}
          </span>
          <Button
            variant="icon"
            aria-label={t('Next question')}
            title={t('Next question')}
            disabled={p.disabled}
            onClick={p.onNext}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      )}
    </div>
  )
}

function DecisionFooter(p: {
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
  const {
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
  } = p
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
