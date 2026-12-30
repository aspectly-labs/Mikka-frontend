import { useMemo, useRef, useState } from 'react'
import {
  createTriggerMenuController,
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuInput,
  TriggerMenuItem,
  TriggerMenuList,
  TriggerMenuStatus,
  type TriggerMenuDataItem,
} from '@ui-sdk/react/trigger-menu'
type SendKey = 'enter' | 'modEnter'
type Choice = { value: string; label: string; description?: string }
// PromptInputTextarea keyboard handling adapted from Vercel AI Elements (Apache-2.0).
// Retain the shared trigger controller, configurable send chord and IME safeguards.
export function PromptInputTextarea({
  label,
  text,
  change,
  readOnly,
  placeholder,
  commands,
  mentions,
  mention,
  sendKey,
  controls,
  inputRef,
  maxLength,
}: {
  label: string
  inputRef?: React.Ref<HTMLTextAreaElement>
  maxLength?: number
  text: string
  change: (text: string) => void
  readOnly?: boolean
  placeholder: string
  commands?: Choice[]
  mentions?: Choice[]
  mention?: (start: number, id: string, label: string) => void
  sendKey: SendKey
  controls?: (open: (trigger: string) => void) => React.ReactNode
}) {
  const menu = useRef(false)
  const lastCompositionEndAt = useRef<number | null>(null)
  const [controller] = useState(createTriggerMenuController)
  const triggers = useMemo(
    () => [
      ...(commands?.length ? [{ char: '/', boundary: 'start' as const, items: commands }] : []),
      ...(mentions?.length ? [{ char: '@', items: mentions }] : []),
    ],
    [commands, mentions],
  )
  return (
    <>
      <TriggerMenu
        controller={controller}
        triggers={triggers}
        onOpenChange={(open) => {
          menu.current = open
        }}
        onSelect={(value, details) => {
          const { start } = details.match
          const label = details.item.label ?? String(value)
          details.insert(details.trigger + label + ' ')
          if (details.trigger === '@') mention?.(start, String(value), label)
        }}
      >
        <TriggerMenuInput
          ref={inputRef}
          name="message"
          data-slot="prompt-input-textarea"
          value={text}
          aria-label={label}
          rows={1}
          maxLength={maxLength}
          readOnly={readOnly}
          placeholder={placeholder}
          className="resize-none max-h-52 leading-6 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 bg-transparent px-2.5 py-2 text-base aria-invalid:ring-3 md:text-sm field-sizing-content flex min-h-10 w-full outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
          onChange={(event) => change(event.currentTarget.value)}
          onCompositionEnd={(event) => {
            lastCompositionEndAt.current = event.nativeEvent.timeStamp
          }}
          onKeyDown={(event) => {
            if (
              canSend(event.nativeEvent, menu.current, lastCompositionEndAt.current, sendKey) &&
              !event.defaultPrevented
            ) {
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
            {(state) =>
              (state.items as (TriggerMenuDataItem & { description?: string })[]).map((item) => (
                <TriggerMenuItem key={item.value} value={item.value} label={item.label} className="choice">
                  <span>{state.trigger}</span>
                  {item.label}
                  {item.description && (
                    <span className="truncate text-xs text-muted-foreground">{item.description}</span>
                  )}
                </TriggerMenuItem>
              ))
            }
          </TriggerMenuList>
        </TriggerMenuContent>
      </TriggerMenu>
      {controls?.((trigger) => void controller.open({ trigger }))}
    </>
  )
}
const IME_SAFARI_TIMESTAMP_WINDOW_MS = 50
function canSend(event: KeyboardEvent, menu: boolean, lastCompositionEndAt: number | null, sendKey: SendKey) {
  return (
    event.key === 'Enter' &&
    !event.isComposing &&
    event.keyCode !== 229 &&
    !event.shiftKey &&
    (sendKey === 'enter' || event.ctrlKey || event.metaKey) &&
    !event.repeat &&
    !menu &&
    (lastCompositionEndAt === null ||
      Math.abs(event.timeStamp - lastCompositionEndAt) >= IME_SAFARI_TIMESTAMP_WINDOW_MS)
  )
}
