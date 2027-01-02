import { lazy, Suspense, useContext } from 'react'
import { Button, PromptInputTextarea } from '@mikka/ui'
import { PromptInput, PromptInputBody } from './ai-elements/prompt-input'
import { messageKeys, SendKeyContext, shortcutHint } from './usePersonalPreferences'
import { Logo, Notice } from './controls'
import { ComposerAttachmentChips } from './ComposerAttachments'
import { ComposerExamples, ComposerMeta, ComposerToolbar, messagePlaceholder } from './ComposerToolbar'
import {
  COMPOSER_MAX_LENGTH,
  getComposerCharCount,
  useComposerController,
  type ComposerProps,
} from './useComposerController'

export { submissionRejected, useComposerOnline } from './composerShared'
export type { ComposerAttachment } from './ComposerAttachments'
export type { ComposerCharCount } from './ComposerToolbar'
export type { ComposerSlashAction, ComposerSlashCapabilities } from './composerTriggers'
export {
  COMPOSER_MAX_LENGTH,
  COMPOSER_WARN_LENGTH,
  getComposerCharCount,
  shiftMentions,
  trimMentionsForSubmit,
  type ComposerProps,
  type Draft,
} from './useComposerController'

const LazySlashSources = lazy(() =>
  import('./ComposerPowerLazy').then((m) => ({ default: m.ComposerSlashSources })),
)

function ComposerSlashMount({
  props,
  ctrl,
}: {
  props: ComposerProps
  ctrl: ReturnType<typeof useComposerController>
}) {
  if (!ctrl.slashOpened) return null
  return (
    <Suspense fallback={null}>
      <LazySlashSources
        scope={props.scope}
        workspaceId={props.workspaceId}
        botId={props.botId}
        threadCommandTarget={props.threadCommandTarget}
        commands={props.commands}
        skillsProp={props.skills}
        automationsProp={props.automations}
        capabilities={ctrl.slashCapabilities}
        onReady={ctrl.onSlashReady}
      />
    </Suspense>
  )
}

function useComposerShortcuts({ online, disabled, sendDisabled }: ComposerProps) {
  const sendKey = useContext(SendKeyContext)
  const [send, newline] = messageKeys[sendKey]
  const hints = {
    send: online && !disabled && !sendDisabled ? shortcutHint(send) : undefined,
    newline: shortcutHint(newline),
  }
  const alternateHint = shortcutHint(sendKey === 'enter' ? 'Mod+Enter' : 'Mod+Shift+Enter')
  return { sendKey, hints, alternateHint }
}

export function Composer(props: ComposerProps) {
  const { online, draft, update, welcome, disabled, working, activeReply, alternateReply } = props
  const { examples, placeholder, context, dock, review, attachmentScope } = props
  const { sendKey, hints, alternateHint } = useComposerShortcuts(props)
  const { image, attachments = [], text } = draft
  const ctrl = useComposerController(props)
  const retrySend = ctrl.dictating ? undefined : props.retrySend
  const canDropFiles = Boolean(!ctrl.readOnly && (attachmentScope || props.allowImages))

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
            {ctrl.t('What would you like to work on today?')}
          </h1>
        </div>
      )}
      {!!props.retryError && (
        <Notice sendFailure error={props.retryError} retry={online ? retrySend : undefined} />
      )}
      {dock}
      {!ctrl.readOnly && review && (
        <div role="status" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {!review.error && ctrl.t('The conversation changed while you were drafting.')}
          <Button onClick={review.confirm}>{ctrl.t('Use draft here')}</Button>
        </div>
      )}
      <ComposerSlashMount props={props} ctrl={ctrl} />
      <PromptInput
        files={image ? [{ type: 'file', mediaType: image.mediaType, url: image.data }] : []}
        onDropFiles={canDropFiles ? ctrl.handleIncomingFiles : undefined}
        dropLabel={canDropFiles ? ctrl.t('Drop files to attach') : undefined}
        onSubmit={({ text: message }) => {
          if (ctrl.ready && message === text) ctrl.dispatchSubmit()
        }}
      >
        <PromptInputBody>
          <ComposerAttachmentChips
            fileStatus={ctrl.fileStatus}
            image={image}
            attachments={attachments}
            onRemoveImage={() => update({ image: undefined })}
            disabled={ctrl.readOnly}
            onRetryAttachment={
              !ctrl.attachmentState.changedTarget ? ctrl.attachmentState.retryAttachment : undefined
            }
            onRemoveAttachment={ctrl.attachmentState.removeAttachment}
          />
          <PromptInputTextarea
            label={ctrl.t('Message')}
            inputRef={ctrl.input}
            maxLength={COMPOSER_MAX_LENGTH}
            sendKey={sendKey}
            text={text}
            change={(next) => update({ text: next, mentions: ctrl.moveMentions(next) })}
            readOnly={ctrl.readOnly}
            placeholder={placeholder ?? messagePlaceholder(ctrl.t, activeReply)}
            commands={ctrl.actions}
            mentions={ctrl.staticMentions}
            mentionLoader={ctrl.mentionLoader}
            onSelectMention={ctrl.handleSelectMention}
            onSelectCommand={ctrl.handleSelectCommand}
            onTriggerOpen={(trigger) => {
              if (trigger === '/') ctrl.setSlashOpened(true)
            }}
            onAlternateSend={
              working && alternateReply ? () => ctrl.dispatchSubmit(alternateReply) : undefined
            }
            onPasteFiles={canDropFiles ? ctrl.handleIncomingFiles : undefined}
            controls={(open) => (
              <ComposerToolbar
                props={props}
                ctrl={ctrl}
                open={open}
                sendShortcut={hints.send?.aria}
                alternateLabels={alternateHint.labels}
              />
            )}
          />
          {ctrl.toolError && (
            <p role="alert" className="px-2 pt-1 text-xs text-destructive">
              {ctrl.toolError}
            </p>
          )}
        </PromptInputBody>
      </PromptInput>
      {context && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1 text-muted-foreground">{context}</div>
      )}
      <ComposerMeta
        t={ctrl.t}
        online={online}
        working={working}
        activeReply={activeReply}
        retrySend={props.retryError ? undefined : retrySend}
        charCount={getComposerCharCount(ctrl.payloadLength)}
        hints={context || disabled ? undefined : hints}
      />
      {examples && !working && (
        <ComposerExamples
          examples={examples}
          disabled={disabled}
          hasContent={Boolean(text || image || attachments.length)}
          onPick={(prompt) => {
            update({ text: prompt })
            ctrl.input.current?.focus()
          }}
        />
      )}
    </div>
  )
}

export default Composer
