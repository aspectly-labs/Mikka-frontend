import { useTranslation } from 'react-i18next'
import { Check, CircleAlert, Copy } from 'lucide-react'
import { ApiError } from '@mikka/client'
import { Button } from '@mikka/ui'
import { useCopyFeedback } from './useCopyFeedback'

export function lostConnection(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof DOMException && error.name === 'TimeoutError') ||
    (error instanceof ApiError && error.status === 0)
  )
}

export function SendFailure({ online, retry }: { online: boolean; retry: () => void }) {
  const { t } = useTranslation(['threads', 'common'])
  return (
    <div
      role="alert"
      data-slot="send-failure"
      className="flex items-center justify-end gap-1 text-xs text-destructive"
    >
      <CircleAlert aria-hidden="true" />
      {online ? t('Connection lost') : t('You’re offline.')}
      <Button variant="ghost" disabled={!online} onClick={retry} type="button">
        {t('Retry', { ns: 'common' })}
      </Button>
    </div>
  )
}

export function UnconfirmedMessage({ text }: { text: string }) {
  const { t } = useTranslation('threads')
  const { copy, state, statusText } = useCopyFeedback()
  const copyText = text.replace(/^(?:\[mikka-file:[^\]]+\]\s*)+/, '').trim() || text
  return (
    <>
      <span
        role="img"
        aria-label={t('Delivery not confirmed')}
        title={t('Delivery not confirmed')}
        className="inline-flex shrink-0 text-destructive"
      >
        <CircleAlert aria-hidden="true" />
      </span>
      {state === 'failed' ? (
        <span role="status" className="text-destructive">
          {statusText}
        </span>
      ) : (
        <span role="status" className="sr-only">
          {statusText}
        </span>
      )}
      <Button
        type="button"
        variant="icon"
        aria-label={t('Copy message')}
        title={t('Copy message')}
        onClick={() => void copy(copyText)}
      >
        {state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
    </>
  )
}
