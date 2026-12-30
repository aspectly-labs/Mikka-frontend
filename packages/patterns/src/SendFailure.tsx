import { useTranslation } from 'react-i18next'
import { CircleAlert } from 'lucide-react'
import { ApiError } from '@mikka/client'
import { Button } from '@mikka/ui'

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
