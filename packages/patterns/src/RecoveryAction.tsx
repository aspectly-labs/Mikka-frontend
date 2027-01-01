import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

export type Recovery = 'models' | 'computers' | 'access_denied'

export function RecoveryAction({ action }: { action: Recovery }) {
  const { t } = useTranslation('threads')
  if (action === 'access_denied') return <span>{t('Check model access with the account owner.')}</span>
  return (
    <Link
      to="/"
      search={{ view: 'settings', section: action }}
      className="font-medium underline underline-offset-4"
    >
      {t(action === 'models' ? 'Open model settings' : 'Open device settings')}
    </Link>
  )
}
