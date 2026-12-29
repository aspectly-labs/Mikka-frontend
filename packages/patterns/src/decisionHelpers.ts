import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import type { FactoryPendingQuestion } from '@mikka/client'

export type DecisionKind = 'clarification' | 'option' | 'handoff'

export type DecisionOption = {
  id: string
  label: string
  description?: string
  recommended?: boolean
  pros?: readonly string[]
  cons?: readonly string[]
}

export type DecisionPrompt = {
  id: string
  title: string
  prompt: string
  kind?: DecisionKind
  options: readonly DecisionOption[]
  allowCustomReply?: boolean
}

export type DecisionShortcutAction =
  | { type: 'select'; optionIndex: number }
  | { type: 'defer' }
  | { type: 'prev' }
  | { type: 'next' }

export const DECISION_KIND_KEYS = {
  clarification: 'Clarification',
  option: 'Decision',
  handoff: 'Handoff',
} as const satisfies Record<DecisionKind, string>

const OPEN_OVERLAY_SELECTOR =
  'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
const EDITABLE_SELECTOR = 'input, textarea, select, [role="textbox"]'

export function clampDecisionIndex(index: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(Math.max(0, Math.trunc(index)), total - 1)
}

export function resolveDefaultOptionId(question: DecisionPrompt | undefined): string | null {
  if (!question || question.options.length === 0) return null
  return question.options.find((opt) => opt.recommended)?.id ?? question.options[0].id
}

export function resolveOptionMoveIndex(currentIdx: number, count: number, key: string): number {
  if (count <= 0) return -1
  const last = count - 1
  if (key === 'ArrowDown') return Math.min(last, currentIdx + 1)
  if (key === 'ArrowUp') return Math.max(0, currentIdx - 1)
  if (key === 'Home') return 0
  if (key === 'End') return last
  return -1
}

export function toDecisionPrompt(question: FactoryPendingQuestion): DecisionPrompt {
  return {
    id: question.questionId,
    title: question.header || question.question,
    prompt: question.question,
    kind: question.type === 'decision' ? 'option' : 'clarification',
    options: question.options.map((opt) => ({
      id: opt.value,
      label: opt.label,
      description: opt.description || undefined,
      recommended: opt.recommended,
      pros: opt.pros,
      cons: opt.cons,
    })),
    allowCustomReply: true,
  }
}

export function preventRepeatedEnter(event: ReactKeyboardEvent<HTMLElement>) {
  if (
    event.key === 'Enter' &&
    (event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)
  )
    event.preventDefault()
}

export function resolveDecisionShortcut(
  event: {
    key: string
    defaultPrevented?: boolean
    repeat?: boolean
    isComposing?: boolean
    keyCode?: number
    metaKey?: boolean
    ctrlKey?: boolean
    altKey?: boolean
  },
  inEditable: boolean,
  optionCount: number,
  questionCount: number,
  inCard = false,
): DecisionShortcutAction | null {
  if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229) return null
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  if (event.key === 'Escape') return !inEditable || inCard ? { type: 'defer' } : null
  if (inEditable) return null
  if (/^[1-5]$/.test(event.key)) {
    const optionIndex = Number(event.key) - 1
    if (optionIndex < optionCount) return { type: 'select', optionIndex }
  }
  if (questionCount > 1 && event.key === '[') return { type: 'prev' }
  if (questionCount > 1 && event.key === ']') return { type: 'next' }
  return null
}

export function useDecisionKeyboard(
  listening: boolean,
  containerRef: RefObject<HTMLDivElement | null>,
  handlers: {
    current?: DecisionPrompt
    count: number
    onSelectOption: (question: DecisionPrompt, option: DecisionOption) => void
    onDefer: () => void
    onPrev: () => void
    onNext: () => void
  },
) {
  const ref = useRef(handlers)
  ref.current = handlers
  useEffect(() => {
    if (!listening || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      const state = ref.current
      if (!state.current) return
      if (typeof document !== 'undefined') {
        if (document.documentElement?.dataset?.recordingShortcut === 'true') return
        if (document.querySelector?.(OPEN_OVERLAY_SELECTOR)) return
      }
      const el = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null
      const inEditable = Boolean(
        el && (el.closest(EDITABLE_SELECTOR) || (el as HTMLElement).isContentEditable),
      )
      const inCard = Boolean(el && containerRef.current?.contains(el))
      const action = resolveDecisionShortcut(
        event,
        inEditable,
        state.current.options.length,
        state.count,
        inCard,
      )
      if (!action) return
      event.preventDefault()
      if (action.type === 'defer') state.onDefer()
      else if (action.type === 'select')
        state.onSelectOption(state.current, state.current.options[action.optionIndex])
      else if (action.type === 'prev') state.onPrev()
      else if (action.type === 'next') state.onNext()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [listening, containerRef])
}

export function useDecisionState({
  questions,
  activeIndex,
  onActiveIndexChange,
  collapsed: controlledCollapsed,
  defaultCollapsed = false,
  onCollapsedChange,
  disabled,
  onEdit,
  onDefer,
}: {
  questions: readonly DecisionPrompt[]
  activeIndex?: number
  onActiveIndexChange?: (index: number) => void
  collapsed?: boolean
  defaultCollapsed?: boolean
  onCollapsedChange?: (collapsed: boolean) => void
  disabled?: boolean
  onEdit?: () => void
  onDefer?: (question: DecisionPrompt) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [internalIndex, setInternalIndex] = useState(0)
  const [internalCollapsed, setInternalCollapsed] = useState(defaultCollapsed)
  const [customDraft, setCustomDraft] = useState('')
  const count = questions.length
  const safeIndex = clampDecisionIndex(activeIndex ?? internalIndex, count)
  const current = count > 0 ? questions[safeIndex] : undefined
  const currentId = current?.id ?? null
  const defaultOptionId = resolveDefaultOptionId(current)
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null)
  const [prevQuestionId, setPrevQuestionId] = useState<string | null>(currentId)

  if (currentId !== prevQuestionId) {
    setPrevQuestionId(currentId)
    setCustomDraft('')
    setSelectedOptionId(null)
    if (prevQuestionId === null && currentId !== null) setInternalCollapsed(defaultCollapsed)
  }

  const isCollapsed = controlledCollapsed ?? internalCollapsed
  const setIndex = (next: number) => {
    const clamped = clampDecisionIndex(next, count)
    setInternalIndex(clamped)
    onActiveIndexChange?.(clamped)
    setCustomDraft('')
    setSelectedOptionId(null)
    onEdit?.()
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
    onSelectOption: (_, option) => {
      setSelectedOptionId(option.id)
      onEdit?.()
    },
    onDefer: deferCurrent,
    onPrev: prevQuestion,
    onNext: nextQuestion,
  })

  const activeOption = current?.options.find((opt) => opt.id === (selectedOptionId ?? defaultOptionId))

  const moveOption = (currentIdx: number, key: string) => {
    if (!current) return false
    const nextIdx = resolveOptionMoveIndex(currentIdx, current.options.length, key)
    if (nextIdx < 0 || nextIdx === currentIdx) return false
    setSelectedOptionId(current.options[nextIdx].id)
    onEdit?.()
    containerRef.current
      ?.querySelectorAll<HTMLElement>('[data-slot="decision-option"] [data-slot="button"]')
      ?.[nextIdx]?.focus()
    return true
  }

  return {
    containerRef,
    count,
    safeIndex,
    current,
    isCollapsed,
    customDraft,
    setCustomDraft: (value: string) => {
      setCustomDraft(value)
      onEdit?.()
    },
    setCollapsed,
    setSelectedOptionId,
    activeOption,
    picked: selectedOptionId !== null,
    deferCurrent,
    prevQuestion,
    nextQuestion,
    moveOption,
  }
}
