import { useState, useRef, useMemo, type ReactNode } from 'react'
import { ImagePicker, MessageInput, Button } from '@mikka/ui'
import { ArrowUp, AtSign, ImagePlus, Square, X, Slash, type LucideIcon } from 'lucide-react'
import type { Bot, Submission, Command, ThreadStart } from '@mikka/client'
import { Icon, Logo } from './controls'

type Extras = Pick<Submission, 'image' | 'mentions'>
export type Draft = Extras & {
  text: string
  submissionId?: string
  dispatch?: Submission['dispatch']
  pendingDispatch?: Submission
  awaitingReceipt?: boolean
  withTask?: boolean
  outcome?: 'answer' | 'delivery'
  machineId?: string
  agentId?: string
  model?: ThreadStart['model']
  repositoryKey?: string
  pendingStart?: ThreadStart
  createdThreadId?: string
}
export function Composer({
  draft,
  update,
  welcome,
  submit,
  commands,
  bots,
  model,
  stop,
  disabled,
  sendDisabled,
  working,
  examples,
  allowImages,
  placeholder,
  tools,
}: {
  draft: Draft
  update: (patch: Partial<Draft>) => void
  welcome: boolean
  submit: (extras: Extras) => void
  commands?: Command[]
  bots?: Bot[]
  model?: ReactNode
  stop?: () => void
  disabled?: boolean
  sendDisabled?: boolean
  working?: boolean
  examples?: readonly (readonly [string, LucideIcon, string])[]
  allowImages?: boolean
  placeholder?: string
  tools?: ReactNode
}) {
  const { image, text, mentions = [] } = draft
  const [imageError, setImageError] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)

  function moveMentions(next: string) {
    const delta = next.length - text.length
    const caret = input.current?.selectionStart ?? next.length
    let end = text.length
    while (end > 0 && end + delta > caret && text[end - 1] === next[end + delta - 1]) end--
    let start = 0
    while (start < end && start < end + delta && text[start] === next[start]) start++
    return mentions.flatMap((item) => {
      if (item.end <= start) return [item]
      if (item.start < end) return []
      return [{ ...item, start: item.start + delta, end: item.end + delta }]
    })
  }

  const [reading, setReading] = useState(false)
  const actions = useMemo(
    () => commands?.map((c) => ({ value: c.name, label: c.name, description: c.description })),
    [commands],
  )
  const choices = useMemo(() => bots?.map((bot) => ({ value: bot.id, label: bot.name })), [bots])
  function attach(blob: File) {
    setImageError('')
    update({ image: undefined })
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 1024 * 1024) {
      setImageError('请选择 1 MB 以内的 PNG、JPEG 或 WebP 图片')
      return
    }
    const reader = new FileReader()
    setReading(true)
    reader.onloadend = () => setReading(false)
    reader.onload = () => update({ image: { mediaType: blob.type, data: String(reader.result) } })
    reader.onerror = () => setImageError('无法读取图片')
    reader.readAsDataURL(blob)
  }
  const ready = !disabled && !sendDisabled && !working && !reading && !!text.trim() && text.length <= 10000
  function send() {
    if (!ready) return
    const offset = text.length - text.trimStart().length
    submit({
      image,
      mentions: mentions
        .filter((m) => text.slice(m.start, m.end) === '@' + m.label)
        .map((m) => ({ ...m, start: m.start - offset, end: m.end - offset })),
    })
  }
  return (
    <div
      data-welcome={welcome || undefined}
      data-launch={!!tools || undefined}
      className="mx-auto w-full max-w-4xl px-4 pb-4 pt-2 data-welcome:my-auto data-launch:px-0"
    >
      {welcome && (
        <div className="mb-6 flex items-center justify-center gap-2">
          <Logo />
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">今天要处理什么？</h1>
        </div>
      )}
      <div className="rounded-2xl border border-input bg-card p-2 shadow-sm focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/10">
        {image && !working && (
          <div className="flex gap-2">
            <img className="size-16 rounded-md object-cover" src={image.data} alt="待发送的图片" />
            <Icon label="移除图片" action={() => update({ image: undefined })}>
              <X />
            </Icon>
          </div>
        )}

        <MessageInput
          inputRef={input}
          text={text}
          change={(next) => update({ text: next, mentions: moveMentions(next) })}
          readOnly={disabled || working}
          placeholder={placeholder ?? '输入消息…'}
          commands={actions}
          mentions={choices}
          send={send}
          mention={(start, id, label) =>
            update({
              mentions: [
                ...moveMentions(input.current?.value ?? text).filter((m) => m.start !== start),
                { kind: 'bot', id, label, start, end: start + label.length + 1 },
              ],
            })
          }
          controls={(open) => (
            <div className="flex flex-wrap items-center gap-1 pt-1">
              {tools}
              {allowImages && (
                <ImagePicker
                  select={attach}
                  disabled={disabled || working || reading}
                  reject={() => setImageError('请选择 1 MB 以内的 PNG、JPEG 或 WebP 图片')}
                >
                  <ImagePlus />
                </ImagePicker>
              )}
              {!!choices?.length && (
                <Icon label="提及 Bot" action={() => open('@')} disabled={disabled || working}>
                  <AtSign />
                </Icon>
              )}
              {!!actions?.length && (
                <Icon label="命令" action={() => open('/')} disabled={disabled || working || !!text}>
                  <Slash />
                </Icon>
              )}
              <div className="flex flex-1 min-w-0 items-center gap-1 basis-56">
                <div className="flex flex-1 min-w-0 justify-end">{model}</div>
                {working && stop ? (
                  <Button variant="send" aria-label="停止" disabled={disabled} onClick={stop}>
                    <Square />
                  </Button>
                ) : (
                  <Button aria-label="发送" variant="send" disabled={!ready} onClick={send}>
                    <ArrowUp />
                  </Button>
                )}
              </div>
            </div>
          )}
        />
        {imageError && (
          <p role="alert" className="text-destructive">
            {imageError}
          </p>
        )}
      </div>
      {examples && !working && (
        <div
          className="composer-examples mt-4 flex flex-wrap justify-center gap-2 aria-hidden:invisible"
          aria-hidden={!!text || !!image || disabled}
        >
          {examples.map(([label, Symbol, prompt]) => (
            <Button
              key={label}
              variant="outline"
              title={prompt}
              aria-label={label}
              disabled={disabled || !!text || !!image}
              onClick={() => {
                update({ text: prompt })
                input.current?.focus()
              }}
            >
              <Symbol />
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
