import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

const recoveryLabel = {
  models: 'Open model settings',
  computers: 'Open device settings',
  billing: 'View usage',
} as const

export type Recovery = keyof typeof recoveryLabel | 'access_denied'

export function RecoveryAction({ action }: { action: Recovery }) {
  const { t } = useTranslation('threads')
  if (action === 'access_denied') return <span>{t('Check model access with the account owner.')}</span>
  return (
    <span className="inline-flex">
      <Link to="/" search={{ view: 'settings', section: action }}>
        <span className="flex items-center font-medium underline underline-offset-4 pointer-coarse:min-h-11">
          {t(recoveryLabel[action])}
        </span>
      </Link>
    </span>
  )
}
