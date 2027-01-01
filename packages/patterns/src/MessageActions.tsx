import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, History, Link2, Quote, RotateCcw } from 'lucide-react'
import { Button } from '@mikka/ui'
import { useCopyFeedback } from './useCopyFeedback'

export type MessageActionsProps = {
  text: string
  onRetry?: () => void
  retryDisabled?: boolean
  linkUrl?: string
  onFork?: () => void
  forkDisabled?: boolean
  onRestoreCheckpoint?: () => void
  restoreDisabled?: boolean
}

export function MessageActions({
  text,
  onRetry,
  retryDisabled,
  linkUrl,
  onFork,
  forkDisabled,
  onRestoreCheckpoint,
  restoreDisabled,
}: MessageActionsProps) {
  const { t } = useTranslation('threads')
  const textCopy = useCopyFeedback('text')
  const linkCopy = useCopyFeedback('link')
  const [lastKind, setLastKind] = useState<'text' | 'link'>('text')

  if (!text && !onRetry && !linkUrl && !onFork && !onRestoreCheckpoint) return null

  const active = lastKind === 'link' && linkCopy.state ? linkCopy : textCopy
  const copied = active.state === 'copied'
  const failed = active.state === 'failed'
  const textCopied = textCopy.state === 'copied'
  const linkCopied = linkCopy.state === 'copied'

  const copyLabel = t('Copy reply')
  const retryLabel = t('Retry', { ns: 'common' })
  const copyLinkLabel = t('Copy link', { ns: 'shell' })
  const forkLabel = t('Quote in new thread')
  const restoreLabel = t('Restore checkpoint')

  return (
    <div
      data-slot="message-actions"
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="message-actions flex items-center gap-0.5"
    >
      {text && (
        <Button
          variant="icon"
          aria-label={copyLabel}
          title={copyLabel}
          onClick={() => {
            setLastKind('text')
            void textCopy.copy(text)
          }}
        >
          {textCopied ? (
            <span className="inline-flex items-center text-status-success">
              <Check aria-hidden="true" />
            </span>
          ) : (
            <Copy aria-hidden="true" />
          )}
        </Button>
      )}
      {onRetry && (
        <Button
          variant="icon"
          aria-label={retryLabel}
          title={retryLabel}
          disabled={retryDisabled}
          onClick={onRetry}
        >
          <RotateCcw aria-hidden="true" />
        </Button>
      )}
      {onFork && (
        <Button
          variant="icon"
          aria-label={forkLabel}
          title={forkLabel}
          disabled={forkDisabled}
          onClick={onFork}
        >
          <Quote aria-hidden="true" />
        </Button>
      )}
      {onRestoreCheckpoint && (
        <Button
          variant="icon"
          aria-label={restoreLabel}
          title={restoreLabel}
          disabled={restoreDisabled}
          onClick={onRestoreCheckpoint}
        >
          <History aria-hidden="true" />
        </Button>
      )}
      {linkUrl && (
        <Button
          variant="icon"
          aria-label={copyLinkLabel}
          title={copyLinkLabel}
          onClick={() => {
            setLastKind('link')
            void linkCopy.copy(linkUrl)
          }}
        >
          {linkCopied ? (
            <span className="inline-flex items-center text-status-success">
              <Check aria-hidden="true" />
            </span>
          ) : (
            <Link2 aria-hidden="true" />
          )}
        </Button>
      )}
      <span
        role="status"
        data-failed={failed ? '' : undefined}
        className="ml-1 text-xs text-muted-foreground data-failed:text-destructive"
      >
        {active.statusText}
      </span>
    </div>
  )
}
