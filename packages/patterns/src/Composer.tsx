import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useContext, useState, useRef, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { ImagePicker, KbdGroup, MessageInput, Button } from '@mikka/ui'
import { ArrowUp, AtSign, ImagePlus, Square, X, Slash, type LucideIcon } from 'lucide-react'
import { ApiError, type Bot, type Submission, type Command, type ThreadStart } from '@mikka/client'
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
export type DispatchRequest = { state: 'draft' | 'pending' | 'accepted'; input: Submission }
export type Draft = Extras & {
  text: string
  submissionId?: string
  environmentId?: string
  factoryId?: string | null
  dispatchAgent?: NonNullable<Submission['dispatch']>['agent']
  taskDispatch?: DispatchRequest | { state: 'confirmed'; identifier: string; botId: string }
  machineId?: string
  agentId?: string
  model?: ThreadStart['model']
  repositoryKey?: string
  pendingStart?: ThreadStart
  createdThreadId?: string
}

// Only a definitive rejection of the initial request allows editing the draft.
export function submissionRejected(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![408, 429].includes(error.status)
  )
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

const IMAGE_ERROR = 'Choose a PNG, JPEG or WebP image up to 1 MB.'
type ImageError = typeof IMAGE_ERROR | 'Could not read the image.'
type Translate = UseTranslationResponse<'threads', undefined>['t']

function readImageAttachment(
  blob: File,
  setReading: (value: boolean) => void,
  onLoad: (image: NonNullable<Submission['image']>) => void,
  onError: (message: ImageError) => void,
) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(blob.type) || blob.size > 1024 * 1024) {
    onError(IMAGE_ERROR)
    return
  }
  const reader = new FileReader()
  setReading(true)
  reader.onloadend = () => setReading(false)
  reader.onload = () => onLoad({ mediaType: blob.type, data: String(reader.result) })
  reader.onerror = () => onError('Could not read the image.')
  reader.readAsDataURL(blob)
}

function renderComposerToolbar(
  t: Translate,
  props: ComposerProps,
  reading: boolean,
  ready: boolean,
  onAttach: (file: File) => void,
  onImageReject: () => void,
  onOpenTrigger: (trigger: '@' | '/') => void,
  onSend: () => void,
  sendShortcut: string,
) {
  const { context, model, working, allowSteer, stop, allowImages, bots, commands, draft } = props
  const stopDisabled = props.disabled || (working && !props.online)
  const toolDisabled = props.disabled || working
  return (
    <div className="flex flex-wrap items-center gap-1 pt-1">
      {allowImages && (
        <ImagePicker
          label={t('Add image')}
          select={onAttach}
          disabled={toolDisabled || reading}
          reject={onImageReject}
        >
          <ImagePlus aria-hidden="true" />
        </ImagePicker>
      )}
      {!!bots?.length && (
        <Icon label={t('Mention a bot')} action={() => onOpenTrigger('@')} disabled={toolDisabled}>
          <AtSign aria-hidden="true" />
        </Icon>
      )}
      {!!commands?.length && (
        <Icon label={t('Commands')} action={() => onOpenTrigger('/')} disabled={toolDisabled || !!draft.text}>
          <Slash aria-hidden="true" />
        </Icon>
      )}
      <div className="flex flex-1 min-w-0 items-center gap-1 basis-56">
        <div
          data-launch={!!context || undefined}
          className="flex min-w-0 flex-1 flex-wrap items-center text-muted-foreground wrap-anywhere justify-end data-launch:justify-start"
        >
          {model}
        </div>
        {working && stop && (
          <Button
            variant={allowSteer ? 'outline' : 'send'}
            aria-label={allowSteer ? undefined : t('Stop')}
            disabled={stopDisabled}
            onClick={stop}
          >
            <Square aria-hidden="true" />
            {allowSteer && t('Stop')}
          </Button>
        )}
        {(!working || !stop || allowSteer) && (
          <Button
            aria-label={working && allowSteer ? t('Steer', { ns: 'factory' }) : t('Send')}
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
  t: Translate,
  online: boolean,
  working: boolean | undefined,
  allowSteer: boolean | undefined,
  charCount: ComposerCharCount | null,
  hints?: ReturnType<typeof shortcutHint>[],
) {
  const showHints = Boolean(hints && (!working || allowSteer))
  if (online && !showHints && !charCount) return null
  return (
    <div data-slot="composer-meta" className="flex items-center justify-between gap-2 px-2">
      {!online && (
        <span role="status" className="mt-1.5 text-xs text-muted-foreground">
          {working && !allowSteer
            ? t('You’re offline.')
            : t('You’re offline. Send your message when you’re back online.')}
        </span>
      )}
      {online && showHints && hints && (
        <span
          data-slot="composer-shortcut-hint"
          className="mt-1.5 hidden sm:flex items-center gap-1 pointer-coarse:hidden text-xs text-muted-foreground"
        >
          <KbdGroup keys={hints[0].labels} />{' '}
          {working && allowSteer ? t('Steer', { ns: 'factory' }) : t('Send')} ·{' '}
          <KbdGroup keys={hints[1].labels} /> {t('New line')}
        </span>
      )}
      {charCount &&
        (charCount.overLimit ? (
          <span
            role="alert"
            data-slot="composer-char-count"
            data-over="true"
            className="mt-1.5 ml-auto shrink-0 text-xs font-medium text-destructive tabular-nums"
          >
            {charCount.label}
          </span>
        ) : (
          <span
            data-slot="composer-char-count"
            className="mt-1.5 ml-auto shrink-0 text-xs text-muted-foreground tabular-nums"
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

function renderComposerAttachment(t: Translate, data: string, onRemove: () => void) {
  return (
    <div data-slot="composer-attachments" className="flex flex-wrap items-center gap-2 px-1.5 pb-2 pt-0.5">
      <div
        data-slot="composer-attachment"
        className="inline-flex items-center gap-1.5 rounded-lg border bg-muted/50 p-1"
      >
        <img className="size-12 shrink-0 rounded-md object-cover" src={data} alt={t('Attached image')} />
        <Icon label={t('Remove image')} action={onRemove}>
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
  allowSteer?: boolean
  examples?: readonly (readonly [string, LucideIcon, string])[]
  allowImages?: boolean
  placeholder?: string
  context?: ReactNode
  dock?: ReactNode
}

export function Composer(props: ComposerProps) {
  const { t } = useTranslation('threads')
  const { online, draft, update, welcome, submit, commands, bots, disabled, sendDisabled } = props
  const { working, allowSteer, examples, placeholder, context, dock } = props
  const sendKey = useContext(SendKeyContext)
  const hints = messageKeys[sendKey].map((binding) => shortcutHint(binding))
  const { image, text, mentions = [] } = draft
  const [imageError, setImageError] = useState<ImageError>()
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
    setImageError(undefined)
    update({ image: undefined })
    readImageAttachment(blob, setReading, (loaded) => update({ image: loaded }), setImageError)
  }
  const readOnly = Boolean(disabled || (working && !allowSteer))
  const ready =
    online && !readOnly && !sendDisabled && !reading && !!text.trim() && text.length <= COMPOSER_MAX_LENGTH
  const send = () => {
    if (ready) submit({ image, mentions: trimMentionsForSubmit(text, mentions) })
  }
  return (
    <div
      data-slot="composer"
      data-welcome={welcome || undefined}
      data-launch={!!context || undefined}
      className="mx-auto w-full max-w-3xl px-4 pb-4 pt-2 data-welcome:my-auto data-launch:p-0"
    >
      {welcome && (
        <div className="mb-6 flex items-center justify-center gap-2">
          <Logo />
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {t('What would you like to work on today?')}
          </h1>
        </div>
      )}
      {context && <div className="mb-2 flex flex-wrap items-center text-muted-foreground">{context}</div>}
      {dock}
      <div
        data-launch={!!context || undefined}
        className="rounded-2xl data-launch:rounded-lg border border-input bg-card p-2 shadow-sm focus-within:border-ring focus-within:ring-1 focus-within:ring-ring"
      >
        {image && !working && renderComposerAttachment(t, image.data, () => update({ image: undefined }))}
        <MessageInput
          label={t('Message')}
          inputRef={input}
          sendKey={sendKey}
          text={text}
          change={(next) => update({ text: next, mentions: moveMentions(next) })}
          readOnly={readOnly}
          placeholder={placeholder ?? t('Write a message…')}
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
              t,
              props,
              reading,
              ready,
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
            {t(imageError)}
          </p>
        )}
      </div>
      {renderComposerMeta(
        t,
        online,
        working,
        allowSteer,
        getComposerCharCount(text.length),
        context ? undefined : hints,
      )}
      {examples &&
        !working &&
        renderComposerExamples(examples, disabled, Boolean(text || image), (prompt) => {
          update({ text: prompt })
          input.current?.focus()
        })}
    </div>
  )
}
