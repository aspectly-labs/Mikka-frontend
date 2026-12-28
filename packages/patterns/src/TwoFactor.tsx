import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './Language'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, ApiError, describeError } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Logo } from './controls'

type Props = {
  methods: readonly string[]
  done: (userId: string) => Promise<void>
  back: () => void
}

export default function TwoFactor({ methods, done, back }: Props) {
  const { t } = useTranslation('auth')
  const totp = methods.includes('totp')
  const [backup, setBackup] = useState(!totp)
  const action = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: (form: HTMLFormElement) => {
      const code = String(new FormData(form).get('code')).trim()
      form.reset()
      return api.verifyTwoFactor(backup ? 'backup-code' : 'totp', code)
    },
    onSuccess: done,
  })
  const reason = action.error instanceof ApiError ? action.error.code : ''
  const expired = reason === 'INVALID_TWO_FACTOR_COOKIE' || reason === 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE'
  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <section className="grid w-full max-w-84 gap-5">
        <div className="inline-flex items-center justify-center gap-2 text-lg font-semibold">
          <Logo /> Mikka
        </div>
        <h1 className="text-center text-xl font-medium">{t('Two-factor authentication')}</h1>
        {expired ? (
          <p role="alert">{t('Verification expired. Sign in again.')}</p>
        ) : (
          <form
            className="grid gap-4"
            method="post"
            onSubmit={(event) => {
              event.preventDefault()
              if (!action.isPending) action.mutate(event.currentTarget)
            }}
          >
            <label className="grid gap-2">
              {backup ? t('One-time backup code') : t('6-digit code from your authenticator')}
              <Input
                key={backup ? 'backup' : 'totp'}
                name="code"
                type={backup ? 'password' : 'text'}
                autoComplete="one-time-code"
                pattern={backup ? undefined : '[0-9]{6}'}
                required
                autoFocus
              />
            </label>
            {action.error && (
              <p role="alert" className="text-destructive">
                {reason === 'INVALID_BACKUP_CODE'
                  ? t('This backup code is invalid or has already been used.')
                  : reason === 'INVALID_CODE'
                    ? t('Invalid code. Enter the latest code.')
                    : describeError(action.error)}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={action.isPending}>
              {t('Verify and sign in')}
            </Button>
            {totp && (
              <Button
                disabled={action.isPending}
                onClick={() => {
                  action.reset()
                  setBackup(!backup)
                }}
              >
                {backup ? t('Use authenticator') : t('Use backup code')}
              </Button>
            )}
          </form>
        )}
        <Button disabled={action.isPending} onClick={back}>
          {t('Back to sign-in')}
        </Button>
        <LanguagePicker />
      </section>
    </main>
  )
}
