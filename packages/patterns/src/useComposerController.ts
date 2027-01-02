import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import type {
  Bot,
  Command,
  InstalledSkill,
  ModelChoice,
  Schedule,
  StructuredMention,
  StructuredMentionKind,
  Submission,
  ThreadStart,
} from '@mikka/client'
import { COMPOSER_MAX_LENGTH, formatReplyPayload } from './composerShared'
import { useComposerAttachments, type ComposerAttachment, type AttachmentTarget } from './ComposerAttachments'
import {
  buildSlashCommandChoices,
  createMentionLoader,
  parseQuickSlashSubmit,
  type ComposerSlashAction,
  type ComposerSlashCapabilities,
  type ComposerTriggerChoice,
} from './composerTriggers'

export const COMPOSER_WARN_LENGTH = 8000
export { COMPOSER_MAX_LENGTH }
export const IMAGE_ERROR = 'Choose a PNG, JPEG or WebP image up to 1 MB.'

export function getComposerCharCount(length: number) {
  if (length <= COMPOSER_WARN_LENGTH) return null
  return {
    count: length,
    limit: COMPOSER_MAX_LENGTH,
    label: `${length} / ${COMPOSER_MAX_LENGTH}`,
    overLimit: length > COMPOSER_MAX_LENGTH,
  }
}

export type ComposerExtras = Pick<Submission, 'image' | 'mentions'> & {
  attachments?: ComposerAttachment[]
}

export type Draft = ComposerExtras & {
  text: string
  submissionId?: string
  quote?: Submission['quote']
  replyTarget?: string | null
  environmentId?: string
  factoryId?: string | null
  delivery?: ThreadStart['delivery']
  needsSpec?: boolean
  foremanModel?: ThreadStart['foremanModel']
  expectedUnavailableDeviceId?: string
  modelChoice?: ModelChoice
  modelChoiceScope?: string
  repositoryKey?: string
  repositoryKeys?: string[]
  pendingStart?: ThreadStart
  createdThreadId?: string
}

export type ComposerProps = {
  online: boolean
  draft: Draft
  update: (patch: Partial<Draft>) => void
  welcome: boolean
  submit: (extras: ComposerExtras, delivery?: 'queue' | 'steer') => void
  retryError?: unknown
  retrySend?: () => void
  scope?: string
  workspaceId?: string
  botId?: string
  attachmentScope?: AttachmentTarget
  threadFiles?: readonly string[]
  threadCommandTarget?: { issueId: string | null; runId: string }
  commands?: Command[]
  skills?: readonly InstalledSkill[]
  automations?: readonly Schedule[]
  slashCapabilities?: ComposerSlashCapabilities
  onSlashAction?: (action: ComposerSlashAction) => void
  bots?: Bot[]
  model?: ReactNode
  stop?: () => void
  disabled?: boolean
  sendDisabled?: boolean
  controlsDisabled?: boolean
  review?: { error: unknown; confirm: () => void }
  working?: boolean
  activeReply?: 'send' | 'steer' | 'queue'
  alternateReply?: 'queue' | 'steer'
  examples?: readonly (readonly [string, LucideIcon, string])[]
  allowImages?: boolean
  placeholder?: string
  context?: ReactNode
  dock?: ReactNode
}

export function shiftMentions(
  text: string,
  next: string,
  caret: number,
  mentions: StructuredMention[],
): StructuredMention[] {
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

export function trimMentionsForSubmit(text: string, mentions: StructuredMention[]): StructuredMention[] {
  const offset = text.length - text.trimStart().length
  return mentions
    .filter((m) => text.slice(m.start, m.end) === '@' + m.label)
    .map((m) => ({ ...m, start: m.start - offset, end: m.end - offset }))
}

type ImageErrorKey = 'Choose a PNG, JPEG or WebP image up to 1 MB.' | 'Could not read the image.'

function readImageAttachment(
  blob: File,
  setReading: (value: boolean) => void,
  onLoad: (image: NonNullable<Submission['image']>) => void,
  onError: (message: ImageErrorKey) => void,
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

function useComposerTriggerLists(
  props: ComposerProps,
  readOnly: boolean,
  lazySlash: { choices: ComposerTriggerChoice[]; automations?: readonly Schedule[] } | null,
) {
  const { t } = useTranslation('threads')
  const { working, workspaceId, commands, bots } = props
  const slashCapabilities = useMemo<ComposerSlashCapabilities>(
    () => ({
      ...props.slashCapabilities,
      canStop:
        props.online &&
        !props.controlsDisabled &&
        Boolean(props.slashCapabilities?.canStop ?? (working && props.stop)),
      canClear: !readOnly,
    }),
    [props.slashCapabilities, working, props.stop, props.online, props.controlsDisabled, readOnly],
  )
  const actions = useMemo<ComposerTriggerChoice[]>(
    () =>
      lazySlash
        ? lazySlash.choices
        : buildSlashCommandChoices(t, {
            commands,
            skills: props.skills,
            automations: props.automations,
            capabilities: slashCapabilities,
          }),
    [lazySlash, t, commands, props.skills, props.automations, slashCapabilities],
  )
  const staticMentions = useMemo<ComposerTriggerChoice[] | undefined>(
    () => (workspaceId ? undefined : (bots ?? []).map((b) => ({ value: b.id, label: b.name, kind: 'bot' }))),
    [workspaceId, bots],
  )
  const mentionLoader = useMemo(
    () =>
      workspaceId ? createMentionLoader({ t, workspaceId, bots, threadFiles: props.threadFiles }) : undefined,
    [t, workspaceId, bots, props.threadFiles],
  )
  return { t, slashCapabilities, actions, staticMentions, mentionLoader }
}

function runComposerSlashAction(
  action: ComposerSlashAction,
  clearAttachments: () => void,
  setToolError: (msg: string | undefined) => void,
  props: ComposerProps,
) {
  if (action.kind === 'clear') {
    setToolError(undefined)
    clearAttachments()
    props.update({
      text: '',
      quote: undefined,
      image: undefined,
      attachments: undefined,
      mentions: undefined,
    })
    return
  }
  if (action.kind === 'stop') {
    if (!props.online || props.controlsDisabled || !props.stop) return
    props.stop()
    props.update({ text: '' })
    return
  }
  props.onSlashAction?.(action)
  if (action.kind === 'new' || action.kind === 'compact' || action.kind === 'side') props.update({ text: '' })
}

function selectComposerCommand(
  choice: ComposerTriggerChoice,
  automations: readonly Schedule[] | undefined,
  onAutomation: ((schedule: Schedule) => void) | undefined,
  execute: (action: ComposerSlashAction) => void,
): boolean | void {
  if (choice.kind === 'automation') {
    const schedule = automations?.find((item) => item.id === choice.value.replace(/^automation:/, ''))
    if (schedule) onAutomation?.(schedule)
    return true
  }
  if (choice.kind === 'quick-immediate') {
    if (choice.value === 'clear' || choice.value === 'stop' || choice.value === 'new') {
      execute({ kind: choice.value })
    }
    return true
  }
}

export function useComposerController(props: ComposerProps) {
  const { draft, update, working, activeReply, disabled, attachmentScope } = props
  const { image, attachments = [], text, mentions = [] } = draft
  const [toolError, setToolError] = useState<string>()
  const [dictating, setDictating] = useState(false)
  const [reading, setReading] = useState(false)
  const [slashOpened, setSlashOpened] = useState(false)
  const [lazySlash, setLazySlash] = useState<{
    choices: ComposerTriggerChoice[]
    automations?: readonly Schedule[]
  } | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!draft.quote) return
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [draft.quote])
  const readOnly = Boolean(disabled)
  const attachmentState = useComposerAttachments({
    scope: attachmentScope,
    attachments,
    onChange: (next) => update({ attachments: next.length ? next : undefined }),
    onError: setToolError,
  })
  const triggers = useComposerTriggerLists(props, readOnly, lazySlash)
  const { t, slashCapabilities } = triggers
  const moveMentions = (next: string) =>
    shiftMentions(text, next, input.current?.selectionStart ?? next.length, mentions)
  const attachSingleImage = (blob: File) => {
    setToolError(undefined)
    update({ image: undefined })
    readImageAttachment(
      blob,
      setReading,
      (loaded) => update({ image: loaded }),
      (code) => setToolError(t(code)),
    )
  }
  const handleIncomingFiles = (files: File[]) => {
    if (readOnly || !files.length) return
    if (attachmentScope) attachmentState.addFiles(files)
    else if (props.allowImages) attachSingleImage(files[0])
  }
  const readyAttachments = attachments.filter((item) => item.status === 'ready' && item.fileId)
  const submitMentions = trimMentionsForSubmit(text, mentions)
  const inlineMentions = attachmentScope?.kind === 'bot' ? undefined : submitMentions
  const payloadLength = formatReplyPayload(text.trim(), inlineMentions, readyAttachments).length
  const ready =
    props.online &&
    !readOnly &&
    (!working || !!activeReply) &&
    !props.review &&
    !props.controlsDisabled &&
    !props.sendDisabled &&
    !dictating &&
    !reading &&
    !attachmentState.changedTarget &&
    !attachmentState.uploading &&
    !attachmentState.hasErrors &&
    payloadLength > 0 &&
    payloadLength <= COMPOSER_MAX_LENGTH
  const executeSlashAction = (action: ComposerSlashAction) =>
    runComposerSlashAction(action, attachmentState.clearAll, setToolError, props)
  const dispatchSubmit = (delivery?: 'queue' | 'steer') => {
    if (!ready) return
    const quick = parseQuickSlashSubmit(text, slashCapabilities)
    if (quick) return executeSlashAction(quick)
    props.submit(
      {
        image,
        attachments: readyAttachments.length ? readyAttachments : undefined,
        mentions: submitMentions,
      },
      delivery,
    )
  }
  const handleSelectCommand = (choice: ComposerTriggerChoice) =>
    selectComposerCommand(
      choice,
      lazySlash?.automations,
      (schedule) => props.onSlashAction?.({ kind: 'automation', schedule }),
      executeSlashAction,
    )
  const handleSelectMention = (start: number, choice: ComposerTriggerChoice) => {
    const kind = (choice.kind as StructuredMentionKind | undefined) ?? 'bot'
    const id = choice.value.startsWith(`${kind}:`) ? choice.value.slice(kind.length + 1) : choice.value
    update({
      mentions: [
        ...moveMentions(input.current?.value ?? text).filter((m) => m.start !== start),
        { kind, id, label: choice.label, start, end: start + choice.label.length + 1 },
      ],
    })
  }
  return {
    ...triggers,
    input,
    readOnly,
    reading,
    dictating,
    setDictating,
    ready,
    payloadLength,
    toolError:
      attachmentState.changedTarget && !readOnly
        ? t('Remove attachments to change the destination.')
        : toolError,
    setToolError,
    slashOpened,
    setSlashOpened,
    onSlashReady: setLazySlash,
    attachmentState,
    moveMentions,
    attachSingleImage,
    handleIncomingFiles,
    dispatchSubmit,
    handleSelectCommand,
    handleSelectMention,
  }
}

export type ComposerController = ReturnType<typeof useComposerController>
