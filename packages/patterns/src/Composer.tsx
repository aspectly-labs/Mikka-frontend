import { useState, useRef, useMemo, type ReactNode } from 'react'
import { ImagePicker, MessageInput, Button } from '@mikka/ui'
import { ArrowUp, AtSign, ImagePlus, Square, X, Slash, type LucideIcon } from 'lucide-react'
import type { Bot, Submission, Command, ThreadStart } from '@mikka/client'
import { Icon, Logo } from './controls'

export const COMPOSER_WARN_LENGTH = 8000
export const COMPOSER_MAX_LENGTH = 10000

export type ComposerCharCount = {
  count: number
  limit: number
  label: string
  overLimit: boolean
}

export function getComposerCharCount(length: number): ComposerCharCount | null {
  if (length <= COMPOSER_WARN_LENGTH) return null
  return {
    count: length,
    limit: COMPOSER_MAX_LENGTH,
    label: `${length} / ${COMPOSER_MAX_LENGTH}`,
    overLimit: length > COMPOSER_MAX_LENGTH,
  }
}

type Extras = Pick<Submission, 'image' | 'mentions'>
export type Draft = Extras & {
  text: string
  submissionId?: string
  dispatch?: Submission['dispatch']
  pendingDispatch?: Submission
  awaitingReceipt?: boolean
  withTask?: boolean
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
  const ready =
    !disabled && !sendDisabled && !working && !reading && !!text.trim() && text.length <= COMPOSER_MAX_LENGTH
  const charCount = getComposerCharCount(text.length)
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
      data-slot="composer"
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
          <div
            data-slot="composer-attachments"
            className="flex flex-wrap items-center gap-2 px-1.5 pb-2 pt-0.5"
          >
            <div
              data-slot="composer-attachment"
              className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/50 p-1"
            >
              <img className="size-12 shrink-0 rounded-md object-cover" src={image.data} alt="待发送的图片" />
              <Icon label="移除图片" action={() => update({ image: undefined })}>
                <X aria-hidden="true" />
              </Icon>
            </div>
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
                  <ImagePlus aria-hidden="true" />
                </ImagePicker>
              )}
              {!!choices?.length && (
                <Icon label="提及 Bot" action={() => open('@')} disabled={disabled || working}>
                  <AtSign aria-hidden="true" />
                </Icon>
              )}
              {!!actions?.length && (
                <Icon label="命令" action={() => open('/')} disabled={disabled || working || !!text}>
                  <Slash aria-hidden="true" />
                </Icon>
              )}
              <div className="flex flex-1 min-w-0 items-center gap-1 basis-56">
                <div className="flex flex-1 min-w-0 justify-end">{model}</div>
                {working && stop ? (
                  <Button variant="send" aria-label="停止" disabled={disabled} onClick={stop}>
                    <Square aria-hidden="true" />
                  </Button>
                ) : (
                  <Button aria-label="发送" variant="send" disabled={!ready} onClick={send}>
                    <ArrowUp aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          )}
        />
        {imageError && (
          <p role="alert" className="px-2 pt-1 text-xs text-destructive">
            {imageError}
          </p>
        )}
      </div>
      {(!working || charCount) &&
        (charCount ? (
          <div data-slot="composer-meta" className="mt-1.5 flex items-center justify-between gap-2 px-2">
            {!working && (
              <span
                data-slot="composer-shortcut-hint"
                className="hidden sm:inline pointer-coarse:hidden text-xs text-muted-foreground"
              >
                Enter 发送 · Shift+Enter 换行
              </span>
            )}
            {charCount.overLimit ? (
              <span
                role="alert"
                data-slot="composer-char-count"
                data-over="true"
                className="ml-auto text-xs font-medium text-destructive tabular-nums"
              >
                {charCount.label}
              </span>
            ) : (
              <span
                data-slot="composer-char-count"
                className="ml-auto text-xs text-muted-foreground tabular-nums"
              >
                {charCount.label}
              </span>
            )}
          </div>
        ) : (
          <div
            data-slot="composer-meta"
            className="mt-1.5 hidden sm:flex pointer-coarse:hidden items-center justify-between gap-2 px-2"
          >
            <span
              data-slot="composer-shortcut-hint"
              className="hidden sm:inline pointer-coarse:hidden text-xs text-muted-foreground"
            >
              Enter 发送 · Shift+Enter 换行
            </span>
          </div>
        ))}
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
              <Symbol aria-hidden="true" />
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
