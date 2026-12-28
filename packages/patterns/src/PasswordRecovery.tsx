import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './Language'
import { i18n } from '@mikka/i18n'
import { useLayoutEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ApiError, describeError, recoverPassword } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Logo, usePersonalPreferences } from './controls'

function recoveryMessage(error: unknown) {
  const t = i18n.getFixedT(null, 'auth')
  if (error instanceof ApiError) {
    if (error.status === 503) return t('Password reset is unavailable. Try again later.')
    if (error.status === 403) return t('Request declined. Try again from the original site.')
    if (error.code === 'PASSWORD_TOO_SHORT' || error.code === 'PASSWORD_TOO_LONG')
      return t('Passwords must have 8 to 128 characters.')
  }
  return describeError(error)
}

type Props = { reset?: boolean; verificationFailed?: boolean }

export default function PasswordRecovery({ reset, verificationFailed }: Props) {
  const { t } = useTranslation('auth')
  usePersonalPreferences()
  const [token] = useState(() => {
    if (!reset) return
    const query = new URLSearchParams(location.search)
    const tokens = query.getAll('token')
    if (!query.has('error') && tokens.length === 1 && tokens[0].length <= 4096) return tokens[0].trim()
  })
  const navigate = useNavigate()
  useLayoutEffect(() => {
    if (reset || verificationFailed) void navigate({ replace: true, state: true, resetScroll: false })
  }, [navigate, reset, verificationFailed])
  const [mismatch, setMismatch] = useState(false)
  const action = useMutation({
    gcTime: 0,
    retry: false,
    onSuccess: (_, form: HTMLFormElement) => form.reset(),
    mutationFn: (form: HTMLFormElement) => {
      const fields = new FormData(form)
      return recoverPassword(
        token
          ? { token, newPassword: String(fields.get('newPassword')) }
          : { email: String(fields.get('email')).trim() },
      )
    },
  })
  const invalid =
    verificationFailed ||
    (reset && (!token || (action.error instanceof ApiError && action.error.code === 'INVALID_TOKEN')))
  return (
    <main className="flex min-h-dvh items-center justify-center px-5">
      <section className="flex w-full max-w-84 flex-col gap-6">
        <div className="inline-flex items-center justify-center gap-2 text-lg font-semibold">
          <Logo />
          Mikka
        </div>
        <h1 className="text-center text-xl font-medium">
          {verificationFailed ? t('Verify email') : reset ? t('Reset password') : t('Recover password')}
        </h1>
        {invalid ? (
          <>
            <p role="alert">
              {verificationFailed
                ? t('This email verification link is invalid or expired.')
                : t('This reset link is invalid or expired.')}
            </p>
            <Link to="/forgot-password" reloadDocument>
              {verificationFailed ? t('Recover password') : t('Request another reset link')}
            </Link>
          </>
        ) : action.isSuccess ? (
          <p role="status">
            {reset
              ? t('Password reset. Sign in with your new password.')
              : t('Request received. If an account exists for this email, check your inbox and spam folder.')}
          </p>
        ) : (
          <form
            className="grid gap-4"
            method="post"
            onSubmit={(event) => {
              event.preventDefault()
              if (action.isPending) return
              const form = event.currentTarget
              if (reset && form.newPassword.value !== form.confirmation.value) {
                setMismatch(true)
                return
              }
              action.mutate(form)
            }}
          >
            {reset ? (
              ['newPassword', 'confirmation'].map((name) => (
                <label key={name} className="grid gap-2">
                  {name === 'newPassword'
                    ? t('New password (8 to 128 characters)')
                    : t('Confirm new password')}
                  <Input
                    type="password"
                    autoComplete="new-password"
                    name={name}
                    minLength={8}
                    maxLength={128}
                    required
                    onChange={() => setMismatch(false)}
                  />
                </label>
              ))
            ) : (
              <label className="grid gap-2">
                {t('Email')}
                <Input type="email" autoComplete="email" name="email" required />
              </label>
            )}
            {(mismatch || action.error) && (
              <p role="alert" className="text-destructive">
                {mismatch ? t('Passwords do not match.') : recoveryMessage(action.error)}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={action.isPending}>
              {reset ? t('Save new password') : t('Request reset link')}
            </Button>
          </form>
        )}
        <Link to="/sign-in" reloadDocument>
          {t('Back to sign-in')}
        </Link>
        <LanguagePicker />
      </section>
    </main>
  )
}
