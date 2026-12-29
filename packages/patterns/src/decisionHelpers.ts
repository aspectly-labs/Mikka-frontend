import { useEffect, useRef } from 'react'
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

export function clampDecisionIndex(index: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(Math.max(0, Math.trunc(index)), total - 1)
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
    })),
    allowCustomReply: true,
  }
}

export function resolveDecisionShortcut(
  event: {
    key: string
    defaultPrevented?: boolean
    isComposing?: boolean
    keyCode?: number
    metaKey?: boolean
    ctrlKey?: boolean
    altKey?: boolean
  },
  inEditable: boolean,
  optionCount: number,
  questionCount: number,
): DecisionShortcutAction | null {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return null
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  if (event.key === 'Escape') return { type: 'defer' }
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
      const target = event.target as HTMLElement | null
      const inEditable = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]'),
      )
      const action = resolveDecisionShortcut(event, inEditable, state.current.options.length, state.count)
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
  }, [listening])
}
