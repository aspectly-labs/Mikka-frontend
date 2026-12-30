import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, nativeAnswer, type NativeQuestion } from '@mikka/client'
import { PromptInputTextarea } from '@mikka/ui'
import { PromptInputSubmit } from './ai-elements/prompt-input'
import { useComposerOnline } from './Composer'
import { Notice, useIntentKey } from './controls'
import { DecisionOptionRow } from './DecisionCard'
import { selectAnswer } from './decisionHelpers'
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
    setDrafts(drafts.with(i, next))
  }
  const label = t('Answer question', { ns: 'factory' })
  return (
    <form
      data-slot="native-question"
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      {questions.map((field, i) => {
        const { header, question, options } = field
        const claude = method === 'AskUserQuestion'
        const multiple = claude && field.multiSelect === true
        const { selected, other } = drafts[i]
        return (
          <div key={i} role="group" aria-label={question} className="flex min-w-0 flex-col gap-1">
            {header && (
              <p dir="auto" className="text-xs whitespace-pre-wrap text-muted-foreground wrap-anywhere">
                {header}
              </p>
            )}
            <p dir="auto" className="font-medium whitespace-pre-wrap wrap-anywhere">
              {question}
            </p>
            {multiple && <span className="text-xs text-muted-foreground">{t('Select one or more')}</span>}
            {options?.map(({ label, description }, j) => {
              const id = String(j)
              const preview = claude ? request.params.questions[i].options[j].preview : undefined
              return (
                <DecisionOptionRow
                  key={id}
                  index={j}
                  option={{ label, description, preview }}
                  disabled={disabled}
                  selected={selected.includes(id)}
                  onSelect={() => {
                    if (multiple || !selected.includes(id))
                      edit(i, {
                        selected: selectAnswer(selected, id, multiple),
                        other: multiple ? other : '',
                      })
                  }}
                />
              )
            })}
            {(claude || field.isOther === true || !options?.length) && (
              <div className="rounded-lg border focus-within:border-ring focus-within:ring-1 focus-within:ring-ring">
                <PromptInputTextarea
                  label={question}
                  placeholder={
                    options?.length
                      ? t('Or tell it something else…')
                      : t('Write your answer…', { ns: 'factory' })
                  }
                  text={other}
                  readOnly={disabled}
                  sendKey={sendKey}
                  change={(other) => edit(i, { selected: multiple ? selected : [], other })}
                />
              </div>
            )}
          </div>
        )
      })}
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
