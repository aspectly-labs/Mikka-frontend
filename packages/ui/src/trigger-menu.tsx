import { useMemo, useRef, useState } from 'react'
import {
  createTriggerMenuController,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerDefinition,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'

type SendKey = 'enter' | 'modEnter'
type Choice = {
  value: string
  label: string
  description?: string
  hint?: string
  group?: string
  kind?: string
  keywords?: string[]
}

function renderItem(trigger: string | null, item: Choice) {
  return (
    <TriggerMenuItem
      key={item.value}
      value={item.value}
      label={item.label}
      keywords={item.keywords}
      className="choice"
    >
      <div data-slot="trigger-choice" className="flex min-w-0 flex-1 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1 truncate">
          <span className="shrink-0 text-muted-foreground">{trigger}</span>
          <span className="truncate font-medium">{item.label}</span>
          {item.hint && <span className="shrink-0 text-xs text-muted-foreground">{item.hint}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {item.description && (
            <span className="max-w-40 truncate text-xs text-muted-foreground">{item.description}</span>
          )}
          {item.group && (
            <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {item.group}
            </span>
          )}
        </span>
      </div>
    </TriggerMenuItem>
  )
}

function extractClipboardFiles(clipboard: DataTransfer | null): File[] {
  if (!clipboard) return []
  const out: File[] = []
  if (clipboard.items) {
    for (const item of clipboard.items) {
      if (item.kind !== 'file') continue
      const file = item.getAsFile()
      if (file) out.push(file)
    }
  }
  if (!out.length && clipboard.files?.length) {
    for (const file of clipboard.files) out.push(file)
  }
  return out
}

type PromptInputTextareaProps = {
  label: string
  inputRef?: React.Ref<HTMLTextAreaElement>
  maxLength?: number
  text: string
  change: (text: string) => void
  readOnly?: boolean
  placeholder: string
  commands?: Choice[]
  mentions?: Choice[]
  mentionLoader?: (query: string, signal: AbortSignal) => Promise<Choice[]>
  mention?: (start: number, id: string, label: string) => void
  onSelectMention?: (start: number, item: Choice) => void
  onSelectCommand?: (item: Choice) => boolean | void
  onTriggerOpen?: (trigger: string) => void
  onAlternateSend?: () => void
  onPasteFiles?: (files: File[]) => void
  sendKey: SendKey
  controls?: (open: (trigger: string) => void) => React.ReactNode
}

// PromptInputTextarea keyboard handling adapted from Vercel AI Elements (Apache-2.0).
// Retain the shared trigger controller, configurable send chord and IME safeguards.
export function PromptInputTextarea(props: PromptInputTextareaProps) {
  const { label, text, change, readOnly, placeholder, commands, mentions, mentionLoader, sendKey } = props
  const menu = useRef(false)
  const lastCompositionEndAt = useRef<number | null>(null)
  const [controller] = useState(createTriggerMenuController)
  const triggers = useMemo<TriggerDefinition[]>(() => {
    const list: TriggerDefinition[] = []
    if (commands?.length) list.push({ char: '/', boundary: 'start', items: commands })
    if (mentionLoader) {
      list.push({ char: '@', spaces: 2, items: (query, { signal }) => mentionLoader(query, signal) })
    } else if (mentions?.length) {
      list.push({ char: '@', items: mentions })
    }
    return list
  }, [commands, mentions, mentionLoader])
  return (
    <>
      <TriggerMenu
        controller={controller}
        triggers={triggers}
        onOpenChange={(open, details) => {
          menu.current = open
          if (open && details.trigger) props.onTriggerOpen?.(details.trigger)
        }}
        onSelect={(value, details) => {
          const { start } = details.match
          const item = details.item as TriggerMenuDataItem & Choice
          const itemLabel = item.label ?? String(value)
          const choice: Choice = { ...item, value: String(value), label: itemLabel }
          if (details.trigger === '/') {
            if (props.onSelectCommand?.(choice) === true) {
              details.preventDefault()
              details.insert('')
              return
            }
            details.insert('/' + itemLabel + ' ')
            return
          }
          details.insert(details.trigger + itemLabel + ' ')
          if (details.trigger === '@') {
            props.onSelectMention?.(start, choice)
            if (!choice.kind || choice.kind === 'bot') props.mention?.(start, String(value), itemLabel)
          }
        }}
      >
        <TriggerMenuInput
          ref={props.inputRef}
          name="message"
          data-slot="prompt-input-textarea"
          value={text}
          aria-label={label}
          rows={1}
          maxLength={props.maxLength}
          readOnly={readOnly}
          placeholder={placeholder}
          className="resize-none max-h-52 leading-6 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 bg-transparent px-2.5 py-2 text-base aria-invalid:ring-3 md:text-sm field-sizing-content flex min-h-10 w-full outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
          onChange={(event) => change(event.currentTarget.value)}
          onPaste={(event) => {
            if (readOnly || !props.onPasteFiles) return
            const files = extractClipboardFiles(event.clipboardData)
            if (files.length) {
              event.preventDefault()
              props.onPasteFiles(files)
            }
          }}
          onCompositionEnd={(event) => {
            lastCompositionEndAt.current = event.nativeEvent.timeStamp
          }}
          onKeyDown={(event) => {
            if (event.defaultPrevented) return
            if (
              props.onAlternateSend &&
              canAlternateSend(event.nativeEvent, menu.current, lastCompositionEndAt.current, sendKey)
            ) {
              event.preventDefault()
              props.onAlternateSend()
              return
            }
            if (canSend(event.nativeEvent, menu.current, lastCompositionEndAt.current, sendKey)) {
              event.preventDefault()
              const form = event.currentTarget.form
              const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]')
              if (button && !button.disabled) form?.requestSubmit(button)
            }
          }}
        />
        <div className="sr-only">
          <TriggerMenuStatus />
        </div>
        <TriggerMenuContent side="top" align="start" className="popup">
          <TriggerMenuList>
            {(state) => (state.items as Choice[]).map((item) => renderItem(state.trigger, item))}
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
      {props.controls?.((trigger) => void controller.open({ trigger }))}
    </>
  )
}

const IME_SAFARI_TIMESTAMP_WINDOW_MS = 50

function isEnterReady(event: KeyboardEvent, menu: boolean, lastCompositionEndAt: number | null) {
  return (
    event.key === 'Enter' &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    !event.altKey &&
    !event.repeat &&
    !menu &&
    (lastCompositionEndAt === null ||
      Math.abs(event.timeStamp - lastCompositionEndAt) >= IME_SAFARI_TIMESTAMP_WINDOW_MS)
  )
}

function canAlternateSend(
  event: KeyboardEvent,
  menu: boolean,
  lastCompositionEndAt: number | null,
  sendKey: SendKey,
) {
  if (!isEnterReady(event, menu, lastCompositionEndAt)) return false
  const mod = event.ctrlKey || event.metaKey
  return sendKey === 'enter' ? mod && !event.shiftKey : mod && event.shiftKey
}

function canSend(event: KeyboardEvent, menu: boolean, lastCompositionEndAt: number | null, sendKey: SendKey) {
  return (
    isEnterReady(event, menu, lastCompositionEndAt) &&
    !event.shiftKey &&
    (sendKey === 'enter' || event.ctrlKey || event.metaKey)
  )
}
