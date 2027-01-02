import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError, describeError, isUpgradeRequired, requireDesktopUpdate } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, CircleAlert, Copy, RefreshCw } from 'lucide-react'

export function reloadOrUpdate() {
  const update = requireDesktopUpdate()
  if (!update) return window.location.reload()
  // boundary-fallback: desktop update IPC may resolve without opening the native gate or reject
  void update.then(
    () => {
      if (!document.hidden) window.location.reload()
    },
    () => window.location.reload(),
  )
}

export function Notice({
  error,
  retry,
  sendFailure,
}: {
  error: unknown
  retry?: () => void
  sendFailure?: boolean
}) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  if (!error) return null
  const upgrade = isUpgradeRequired(error)
  const requestId = error instanceof ApiError ? error.requestId : ''
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
      {sendFailure && <CircleAlert aria-hidden="true" />}
      <span>{describeError(error)}</span>
      {upgrade ? (
        <Button variant="primary" onClick={reloadOrUpdate}>
          <RefreshCw />
          {t('Refresh page')}
        </Button>
      ) : (
        retry && (
          <Button onClick={retry}>
            <RefreshCw />
            {t('Retry')}
          </Button>
        )
      )}
      {requestId && (
        <Button
          variant="outline"
          aria-label={copied ? t('Request ID copied') : t('Copy request ID')}
          onClick={() => {
            setCopyFailed(false)
            navigator.clipboard.writeText(requestId).then(
              () => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              },
              () => setCopyFailed(true),
            )
          }}
        >
          {copied ? <Check /> : <Copy />}
          <span className="text-xs">{copied ? t('Copied') : 'ID: ' + requestId}</span>
        </Button>
      )}
      {copyFailed && <span className="text-xs">{t('Copy failed')}</span>}
    </div>
  )
}
