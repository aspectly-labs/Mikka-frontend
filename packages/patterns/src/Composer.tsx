import { useContext, useState, useRef, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { ImagePicker, KbdGroup, MessageInput, Button } from '@mikka/ui'
import { ArrowUp, AtSign, ImagePlus, Square, X, Slash, type LucideIcon } from 'lucide-react'
import type { Bot, Submission, Command, ThreadStart } from '@mikka/client'
import { messageKeys, SendKeyContext, shortcutHint } from './usePersonalPreferences'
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
type MentionItem = NonNullable<Submission['mentions']>[number]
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

function shiftMentions(text: string, next: string, caret: number, mentions: MentionItem[]): MentionItem[] {
  const delta = next.length - text.length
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

const IMAGE_ERROR = '请选择 1 MB 以内的 PNG、JPEG 或 WebP 图片'

function readImageAttachment(
  blob: File,
  setReading: (value: boolean) => void,
  onLoad: (image: NonNullable<Submission['image']>) => void,
  onError: (message: string) => void,
) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 1024 * 1024) {
    onError(IMAGE_ERROR)
    return
  }
  const reader = new FileReader()
  setReading(true)
  reader.onloadend = () => setReading(false)
  reader.onload = () => onLoad({ mediaType: blob.type, data: String(reader.result) })
  reader.onerror = () => onError('无法读取图片')
  reader.readAsDataURL(blob)
}

function renderComposerToolbar(
  tools: ReactNode,
  allowImages: boolean | undefined,
  hasMentions: boolean,
  hasCommands: boolean,
  hasText: boolean,
  disabled: boolean | undefined,
  working: boolean | undefined,
  reading: boolean,
  ready: boolean,
  model: ReactNode,
  stop: (() => void) | undefined,
  onAttach: (file: File) => void,
  onImageReject: () => void,
  onOpenTrigger: (trigger: '@' | '/') => void,
  onSend: () => void,
  sendShortcut: string,
) {
  return (
    <div className="flex flex-wrap items-center gap-1 pt-1">
      {tools}
      {allowImages && (
        <ImagePicker select={onAttach} disabled={disabled || working || reading} reject={onImageReject}>
          <ImagePlus aria-hidden="true" />
        </ImagePicker>
      )}
      {hasMentions && (
        <Icon label="提及 Bot" action={() => onOpenTrigger('@')} disabled={disabled || working}>
          <AtSign aria-hidden="true" />
        </Icon>
      )}
      {hasCommands && (
        <Icon label="命令" action={() => onOpenTrigger('/')} disabled={disabled || working || hasText}>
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
          <Button
            aria-label="发送"
            aria-keyshortcuts={sendShortcut}
            variant="send"
            disabled={!ready}
            onClick={onSend}
          >
            <ArrowUp aria-hidden="true" />
          </Button>
        )}
      </div>
    </div>
  )
}

function renderComposerMeta(
  online: boolean,
  working: boolean | undefined,
  charCount: ComposerCharCount | null,
  [send, newline]: ReturnType<typeof shortcutHint>[],
) {
  if (online && working && !charCount) return null
  return (
    <div data-slot="composer-meta" className="flex items-center justify-between gap-2 px-2 *:mt-1.5">
      {!online && (
        <span role="status" className="text-xs text-muted-foreground">
          {working ? 'You’re offline.' : 'You’re offline. Send your message when you’re back online.'}
        </span>
      )}
      {online && !working && (
        <span
          data-slot="composer-shortcut-hint"
          className="hidden sm:flex items-center gap-1 pointer-coarse:hidden text-xs text-muted-foreground"
        >
          <KbdGroup keys={send.labels} /> 发送 · <KbdGroup keys={newline.labels} /> 换行
        </span>
      )}
      {charCount &&
        (charCount.overLimit ? (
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
        ))}
    </div>
  )
}

function renderComposerExamples(
  examples: readonly (readonly [string, LucideIcon, string])[],
  disabled: boolean | undefined,
  hasContent: boolean,
  onPick: (prompt: string) => void,
) {
  return (
    <div
      className="composer-examples mt-4 flex flex-wrap justify-center gap-2 aria-hidden:invisible"
      aria-hidden={hasContent || disabled}
    >
      {examples.map(([label, Symbol, prompt]) => (
        <Button
          key={label}
          variant="outline"
          title={prompt}
          aria-label={label}
          disabled={disabled || hasContent}
          onClick={() => onPick(prompt)}
        >
          <Symbol aria-hidden="true" />
          {label}
        </Button>
      ))}
    </div>
  )
}

function trimMentionsForSubmit(text: string, mentions: MentionItem[]): MentionItem[] {
  const offset = text.length - text.trimStart().length
  return mentions
    .filter((m) => text.slice(m.start, m.end) === '@' + m.label)
    .map((m) => ({ ...m, start: m.start - offset, end: m.end - offset }))
}

function renderComposerAttachment(data: string, onRemove: () => void) {
  return (
    <div data-slot="composer-attachments" className="flex flex-wrap items-center gap-2 px-1.5 pb-2 pt-0.5">
      <div
        data-slot="composer-attachment"
        className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/50 p-1"
      >
        <img className="size-12 shrink-0 rounded-md object-cover" src={data} alt="待发送的图片" />
        <Icon label="移除图片" action={onRemove}>
          <X aria-hidden="true" />
        </Icon>
      </div>
    </div>
  )
}

// Gate user actions here. Their mutations use 'always' to prevent queued sends on reconnect.
export function useComposerOnline() {
  return useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline())
}

type ComposerProps = {
  online: boolean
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
}

export function Composer({
  online,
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
}: ComposerProps) {
  const sendKey = useContext(SendKeyContext)
  const hints = messageKeys[sendKey].map((binding) => shortcutHint(binding))
  const { image, text, mentions = [] } = draft
  const [imageError, setImageError] = useState('')
  const [reading, setReading] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const actions = useMemo(
    () => commands?.map((c) => ({ value: c.name, label: c.name, description: c.description })),
    [commands],
  )
  const choices = useMemo(() => bots?.map((bot) => ({ value: bot.id, label: bot.name })), [bots])
  const moveMentions = (next: string) =>
    shiftMentions(text, next, input.current?.selectionStart ?? next.length, mentions)
  const attach = (blob: File) => {
    setImageError('')
    update({ image: undefined })
    readImageAttachment(blob, setReading, (loaded) => update({ image: loaded }), setImageError)
  }
  const readOnly = disabled || working
  const ready =
    online && !readOnly && !sendDisabled && !reading && !!text.trim() && text.length <= COMPOSER_MAX_LENGTH
  const send = () => {
    if (ready) submit({ image, mentions: trimMentionsForSubmit(text, mentions) })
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
        {image && !working && renderComposerAttachment(image.data, () => update({ image: undefined }))}
        <MessageInput
          inputRef={input}
          sendKey={sendKey}
          text={text}
          change={(next) => update({ text: next, mentions: moveMentions(next) })}
          readOnly={readOnly}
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
          controls={(open) =>
            renderComposerToolbar(
              tools,
              allowImages,
              Boolean(choices?.length),
              Boolean(actions?.length),
              Boolean(text),
              disabled || (working && !online),
              working,
              reading,
              ready,
              model,
              stop,
              attach,
              () => setImageError(IMAGE_ERROR),
              open,
              send,
              hints[0].aria,
            )
          }
        />
        {imageError && (
          <p role="alert" className="px-2 pt-1 text-xs text-destructive">
            {imageError}
          </p>
        )}
      </div>
      {renderComposerMeta(online, working, getComposerCharCount(text.length), hints)}
      {examples &&
        !working &&
        renderComposerExamples(examples, disabled, Boolean(text || image), (prompt) => {
          update({ text: prompt })
          input.current?.focus()
        })}
    </div>
  )
}
