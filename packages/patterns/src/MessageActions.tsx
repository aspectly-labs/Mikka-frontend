import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, GitBranch, History, Link2, Quote, RotateCcw } from 'lucide-react'
import { Button } from '@mikka/ui'
import { useCopyFeedback } from './useCopyFeedback'

export type MessageActionsProps = {
  text: string
  onRetry?: () => void
  retryDisabled?: boolean
  linkUrl?: string
  onFork?: () => void
  forkDisabled?: boolean
  onBranch?: () => void
  branchDisabled?: boolean
  onRestoreCheckpoint?: () => void
  restoreDisabled?: boolean
}

function ActionIconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button variant="icon" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      {children}
    </Button>
  )
}

export function MessageActions({
  text,
  onRetry,
  retryDisabled,
  linkUrl,
  onFork,
  forkDisabled,
  onBranch,
  branchDisabled,
  onRestoreCheckpoint,
  restoreDisabled,
}: MessageActionsProps) {
  const { t } = useTranslation('threads')
  const textCopy = useCopyFeedback('text')
  const linkCopy = useCopyFeedback('link')
  const [lastKind, setLastKind] = useState<'text' | 'link'>('text')

  if (!text && !onRetry && !linkUrl && !onFork && !onBranch && !onRestoreCheckpoint) return null

  const active = lastKind === 'link' && linkCopy.state ? linkCopy : textCopy
  const copied = active.state === 'copied'
  const failed = active.state === 'failed'
  const textCopied = textCopy.state === 'copied'
  const linkCopied = linkCopy.state === 'copied'

  return (
    <div
      data-slot="message-actions"
      data-copied={copied ? '' : undefined}
      data-failed={failed ? '' : undefined}
      className="message-actions flex items-center gap-0.5"
    >
      {text && (
        <ActionIconButton
          label={t('Copy reply')}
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
        </ActionIconButton>
      )}
      {onRetry && (
        <ActionIconButton label={t('Retry', { ns: 'common' })} disabled={retryDisabled} onClick={onRetry}>
          <RotateCcw aria-hidden="true" />
        </ActionIconButton>
      )}
      {onBranch && (
        <ActionIconButton label={t('Branch from here')} disabled={branchDisabled} onClick={onBranch}>
          <GitBranch aria-hidden="true" />
        </ActionIconButton>
      )}
      {onFork && (
        <ActionIconButton label={t('Quote in new thread')} disabled={forkDisabled} onClick={onFork}>
          <Quote aria-hidden="true" />
        </ActionIconButton>
      )}
      {onRestoreCheckpoint && (
        <ActionIconButton
          label={t('Restore checkpoint')}
          disabled={restoreDisabled}
          onClick={onRestoreCheckpoint}
        >
          <History aria-hidden="true" />
        </ActionIconButton>
      )}
      {linkUrl && (
        <ActionIconButton
          label={t('Copy link', { ns: 'shell' })}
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
        </ActionIconButton>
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
