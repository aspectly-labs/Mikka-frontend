import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, nativeAnswer, type NativeQuestion } from '@mikka/client'
import { PromptInputTextarea } from '@mikka/ui'
import { PromptInputSubmit } from './ai-elements/prompt-input'
import { useComposerOnline } from './Composer'
import { Notice, useIntentKey } from './controls'
import { DecisionOptionRow } from './DecisionCard'
import {
  clampDecisionIndex,
  EDITABLE_SELECTOR,
  resolveDecisionShortcut,
  resolveOptionMoveIndex,
  selectAnswer,
} from './decisionHelpers'
import { shortcutIsReserved } from './shortcutGuards'
import { SendKeyContext } from './usePersonalPreferences'
import type { WorkThreadState } from './useWorkThread'

type Props = {
  target: NonNullable<WorkThreadState['native']>
  refresh: () => Promise<void>
  stopping: boolean
}
type Draft = { selected: string[]; other: string }

export default function NativeQuestions(props: Props) {
  const { scope, threadId, runId, requests } = props.target
  return requests.map((request) => {
    const key = JSON.stringify([scope, threadId, runId, request.method, request.requestId])
    return <QuestionForm key={key} context={props} request={request} />
  })
}

function focusQuestionOption(form: HTMLFormElement | null, qIdx: number, optIdx = 0) {
  const group = form?.querySelector<HTMLElement>(`[data-question-index="${qIdx}"]`)
  const btn = group?.querySelectorAll<HTMLElement>('[data-slot="decision-option"] [data-slot="button"]')?.[
    optIdx
  ]
  ;(btn ?? group?.querySelector<HTMLElement>('textarea'))?.focus()
}

function useNativeQuestionKeyboard(
  disabled: boolean,
  formRef: React.RefObject<HTMLFormElement | null>,
  state: {
    questions: NativeQuestion['params']['questions']
    method: NativeQuestion['method']
    pickOption: (i: number, optIdx: number, multiple: boolean, advance: boolean) => void
  },
) {
  const ref = useRef(state)
  ref.current = state
  useEffect(() => {
    if (disabled || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      const el = typeof Element !== 'undefined' && event.target instanceof Element ? event.target : null
      const inCard = Boolean(el && formRef.current?.contains(el))
      if (!inCard) return
      const inEditable = Boolean(
        el && (el.closest(EDITABLE_SELECTOR) || (el as HTMLElement).isContentEditable),
      )
      const qIdx = clampDecisionIndex(
        Number(el?.closest('[data-question-index]')?.getAttribute('data-question-index') ?? 0),
        ref.current.questions.length,
      )
      const field = ref.current.questions[qIdx]
      const action = resolveDecisionShortcut(
        event,
        inEditable,
        field?.options?.length ?? 0,
        ref.current.questions.length,
        inCard,
      )
      if (!action || action.type === 'defer' || shortcutIsReserved()) return
      event.preventDefault()
      if (action.type === 'select') {
        const multiple = ref.current.method === 'AskUserQuestion' && field.multiSelect === true
        ref.current.pickOption(qIdx, action.optionIndex, multiple, true)
      } else if (action.type === 'prev') {
        const count = ref.current.questions.length
        focusQuestionOption(formRef.current, qIdx === 0 ? count - 1 : qIdx - 1)
      } else if (action.type === 'next') {
        focusQuestionOption(formRef.current, (qIdx + 1) % ref.current.questions.length)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, formRef])
}

function NativeQuestionField({
  field,
  index,
  claude,
  previews,
  draft,
  disabled,
  sendKey,
  onPickOption,
  onMoveOption,
  onChangeOther,
}: {
  field: NativeQuestion['params']['questions'][number]
  index: number
  claude: boolean
  previews?: (string | undefined)[]
  draft: Draft
  disabled: boolean
  sendKey: 'enter' | 'modEnter'
  onPickOption: (optIdx: number, multiple: boolean) => void
  onMoveOption: (optIdx: number, key: string, multiple: boolean) => boolean
  onChangeOther: (other: string, multiple: boolean) => void
}) {
  const { t } = useTranslation(['threads', 'factory'])
  const { header, question, options } = field
  const multiple = claude && field.multiSelect === true
  const { selected, other } = draft
  return (
    <div
      data-question-index={index}
      role="group"
      aria-label={question}
      className="flex min-w-0 flex-col gap-1"
    >
      {header && (
        <p dir="auto" className="text-xs whitespace-pre-wrap text-muted-foreground wrap-anywhere">
          {header}
        </p>
      )}
      <p dir="auto" className="font-medium whitespace-pre-wrap wrap-anywhere">
        {question}
      </p>
      {multiple && <span className="text-xs text-muted-foreground">{t('Select one or more')}</span>}
      {options?.map(({ label, description }, j) => (
        <DecisionOptionRow
          key={j}
          index={j}
          option={{ label, description, preview: previews?.[j] }}
          disabled={disabled}
          selected={selected.includes(String(j))}
          onMove={(key) => onMoveOption(j, key, multiple)}
          onSelect={() => onPickOption(j, multiple)}
        />
      ))}
      {(claude || field.isOther === true || !options?.length) && (
        <div className="rounded-lg border focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
          <PromptInputTextarea
            label={question}
            placeholder={
              options?.length ? t('Or tell it something else…') : t('Write your answer…', { ns: 'factory' })
            }
            text={other}
            readOnly={disabled}
            sendKey={sendKey}
            change={(next) => onChangeOther(next, multiple)}
          />
        </div>
      )}
    </div>
  )
}

function QuestionForm({ context, request }: { context: Props; request: NativeQuestion }) {
  const { target, stopping, refresh } = context
  const { account, scope, threadId, runId } = target
  const { method, requestId } = request
  const { questions } = request.params
  const { t } = useTranslation(['threads', 'factory'])
  const online = useComposerOnline()
  const sendKey = useContext(SendKeyContext)
  const client = useQueryClient()
  const intents = useIntentKey()
  const formRef = useRef<HTMLFormElement>(null)
  const [drafts, setDrafts] = useState<Draft[]>(() => questions.map(() => ({ selected: [], other: '' })))
  const values = questions.map((q, i) => {
    const { selected, other } = drafts[i]
    const labels = q.options?.filter((_, j) => selected.includes(String(j))).map((o) => o.label) ?? []
    return other ? [...labels, other] : labels
  })
  const mutationKey = [scope, 'nativeAnswer', threadId, runId, method, requestId]
  const pending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: () =>
      api.replyToThread(threadId, account, nativeAnswer(request, values), intents.keyFor(requestId), runId),
    onSettled: refresh,
  })
  const disabled = stopping || pending || reply.isSuccess
  const ready = !disabled && online && values.every((v) => v.length)
  const submit = () => {
    if (ready && !client.isMutating({ mutationKey })) reply.mutate()
  }
  const edit = (i: number, next: Draft) => {
    intents.clear(requestId)
    reply.reset()
    setDrafts((prev) => prev.with(i, next))
  }
  const pickOption = (i: number, optIdx: number, multiple: boolean, advance: boolean) => {
    const id = String(optIdx)
    const { selected, other } = drafts[i]
    if (multiple || !selected.includes(id))
      edit(i, { selected: selectAnswer(selected, id, multiple), other: multiple ? other : '' })
    if (advance && !multiple && i + 1 < questions.length) focusQuestionOption(formRef.current, i + 1)
  }
  useNativeQuestionKeyboard(disabled, formRef, { questions, method, pickOption })

  const claude = method === 'AskUserQuestion'
  const label = t('Answer question', { ns: 'factory' })
  return (
    <form
      ref={formRef}
      data-slot="native-question"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {questions.map((field, i) => (
        <NativeQuestionField
          key={i}
          field={field}
          index={i}
          claude={claude}
          previews={claude ? request.params.questions[i].options.map((o) => o.preview) : undefined}
          draft={drafts[i]}
          disabled={disabled}
          sendKey={sendKey}
          onPickOption={(optIdx, multiple) => pickOption(i, optIdx, multiple, false)}
          onMoveOption={(optIdx, key, multiple) => {
            const nextIdx = resolveOptionMoveIndex(optIdx, field.options?.length ?? 0, key)
            if (nextIdx < 0 || nextIdx === optIdx) return false
            if (!multiple) pickOption(i, nextIdx, false, false)
            focusQuestionOption(formRef.current, i, nextIdx)
            return true
          }}
          onChangeOther={(other, multiple) =>
            edit(i, { selected: multiple ? drafts[i].selected : [], other })
          }
        />
      ))}
      <div className="flex justify-end">
        {reply.error ? (
          <Notice error={reply.error} retry={ready ? submit : undefined} />
        ) : (
          <PromptInputSubmit status="ready" label={label} disabled={!ready}>
            {label}
          </PromptInputSubmit>
        )}
      </div>
    </form>
  )
}
