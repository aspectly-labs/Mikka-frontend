import { lazy, Suspense } from 'react'
import type { UseTranslationResponse } from 'react-i18next'
import { Button, ImagePicker, KbdGroup } from '@mikka/ui'
import { PromptInputFooter, PromptInputSubmit, PromptInputTools } from './ai-elements/prompt-input'
import { AtSign, ImagePlus, Paperclip, Slash, type LucideIcon } from 'lucide-react'
import { CHAT_FILE_BUFFERED_MAX_BYTES, CHAT_FILE_MAX_COUNT } from '@mikka/client'
import type { shortcutHint } from './usePersonalPreferences'
import { Icon } from './controls'
import { SendFailure } from './SendFailure'
import { appendTranscript, ComposerDictationButton } from './ComposerDictation'
import { IMAGE_ERROR, type ComposerController, type ComposerProps } from './useComposerController'

const LazyDeliverySplit = lazy(() =>
  import('./ComposerPowerLazy').then((m) => ({ default: m.ComposerDeliverySplit })),
)

type Translate = UseTranslationResponse<'threads', undefined>['t']
type ActiveReply = 'send' | 'steer' | 'queue' | undefined
type ShortcutHint = ReturnType<typeof shortcutHint>

export type ComposerCharCount = {
  count: number
  limit: number
  label: string
  overLimit: boolean
}

function submitLabel(t: Translate, activeReply: ActiveReply) {
  if (activeReply === 'queue') return t('Queue')
  return activeReply === 'steer' ? t('Steer', { ns: 'factory' }) : t('Send')
}

export function messagePlaceholder(t: Translate, activeReply: ActiveReply) {
  if (activeReply === 'queue') return t('Add a message for the next step…')
  return activeReply === 'steer' ? t('Follow up or steer…', { ns: 'factory' }) : t('Write a message…')
}

export function ComposerToolbar({
  props,
  ctrl,
  open,
  sendShortcut,
  alternateLabels,
}: {
  props: ComposerProps
  ctrl: ComposerController
  open: (trigger: string) => void
  sendShortcut?: string
  alternateLabels: readonly string[]
}) {
  const { t, readOnly, reading, ready } = ctrl
  const { online, disabled, working, activeReply, alternateReply, stop, model, context, draft } = props
  const { allowImages, attachmentScope, workspaceId, bots, threadFiles } = props
  const controlsDisabled = disabled || props.controlsDisabled || !online
  const hasMentions = Boolean(workspaceId || bots?.length || threadFiles?.length)
  return (
    <PromptInputFooter>
      <PromptInputTools>
        {allowImages && (
          <ImagePicker
            label={t('Add image')}
            select={ctrl.attachSingleImage}
            disabled={readOnly || reading}
            reject={() => ctrl.setToolError(t(IMAGE_ERROR))}
          >
            <ImagePlus aria-hidden="true" />
          </ImagePicker>
        )}
        {attachmentScope && (
          <ImagePicker
            label={t('Attach files')}
            multiple
            accept=""
            maxFiles={CHAT_FILE_MAX_COUNT}
            maxSize={CHAT_FILE_BUFFERED_MAX_BYTES}
            select={(file) => ctrl.attachmentState.addFiles([file])}
            selectMany={ctrl.attachmentState.addFiles}
            disabled={readOnly}
            reject={() => ctrl.setToolError(t('File exceeds the size limit.'))}
          >
            <Paperclip aria-hidden="true" />
          </ImagePicker>
        )}
        {hasMentions && (
          <Icon
            label={workspaceId ? t('Mention context') : t('Mention a bot')}
            action={() => open('@')}
            disabled={readOnly}
          >
            <AtSign aria-hidden="true" />
          </Icon>
        )}
        {ctrl.actions.length > 0 && (
          <Icon
            label={t('Commands')}
            action={() => {
              ctrl.setSlashOpened(true)
              open('/')
            }}
            disabled={readOnly || !!draft.text}
          >
            <Slash aria-hidden="true" />
          </Icon>
        )}
        <ComposerDictationButton
          active={ctrl.dictating}
          setActive={ctrl.setDictating}
          disabled={readOnly || !online}
          onTranscript={(spoken) => {
            props.update({ text: appendTranscript(draft.text, spoken) })
            ctrl.input.current?.focus()
          }}
          onError={ctrl.setToolError}
        />
      </PromptInputTools>
      <div className="flex flex-1 min-w-0 items-center gap-1 basis-56">
        <div
          data-launch={!!context || undefined}
          className="flex min-w-0 flex-1 flex-wrap items-center text-muted-foreground wrap-anywhere justify-end data-launch:justify-start"
        >
          {model}
        </div>
        {working && stop && (
          <PromptInputSubmit status="streaming" label={t('Stop')} disabled={controlsDisabled} onStop={stop}>
            {activeReply && t('Stop')}
          </PromptInputSubmit>
        )}
        {(!working || !stop || activeReply) && (
          <div data-slot="composer-delivery-split" className="inline-flex items-center gap-0.5">
            <PromptInputSubmit
              status="ready"
              label={submitLabel(t, activeReply)}
              shortcut={sendShortcut}
              disabled={!ready}
            >
              {activeReply === 'queue' && t('Queue')}
            </PromptInputSubmit>
            {working && alternateReply && (
              <Suspense fallback={null}>
                <LazyDeliverySplit
                  activeReply={activeReply}
                  ready={ready}
                  alternateLabels={alternateLabels}
                  onPrimary={() => ctrl.dispatchSubmit()}
                  onAlternate={() => ctrl.dispatchSubmit(alternateReply)}
                />
              </Suspense>
            )}
          </div>
        )}
      </div>
    </PromptInputFooter>
  )
}

export function ComposerMeta({
  t,
  online,
  working,
  activeReply,
  retrySend,
  charCount,
  hints,
}: {
  t: Translate
  online: boolean
  working?: boolean
  activeReply: ActiveReply
  retrySend?: () => void
  charCount: ComposerCharCount | null
  hints?: { send?: ShortcutHint; newline: ShortcutHint }
}) {
  if (retrySend) return <SendFailure online={online} retry={retrySend} />
  const showHints = Boolean(hints && (!working || activeReply))
  if (online && !showHints && !charCount) return null
  return (
    <div data-slot="composer-meta" className="flex items-center justify-between gap-2 px-2">
      {!online && (
        <span role="status" className="mt-1.5 text-xs text-muted-foreground">
          {working && !activeReply
            ? t('You’re offline.')
            : t('You’re offline. Send your message when you’re back online.')}
        </span>
      )}
      {online && showHints && hints && (
        <span
          data-slot="composer-shortcut-hint"
          className="mt-1.5 hidden sm:flex items-center gap-1 pointer-coarse:hidden text-xs text-muted-foreground"
        >
          {hints.send && (
            <>
              <KbdGroup keys={hints.send.labels} /> {submitLabel(t, activeReply)} ·{' '}
            </>
          )}
          <KbdGroup keys={hints.newline.labels} /> {t('New line')}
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

export function ComposerExamples({
  examples,
  disabled,
  hasContent,
  onPick,
}: {
  examples: readonly (readonly [string, LucideIcon, string])[]
  disabled?: boolean
  hasContent: boolean
  onPick: (prompt: string) => void
}) {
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
