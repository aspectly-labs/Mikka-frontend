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
        <h1 className="text-center text-xl font-medium">双重验证</h1>
        {expired ? (
          <p role="alert">本次验证已失效，请重新登录。</p>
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
              {backup ? '一次性备用码' : '验证器中的 6 位验证码'}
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
                  ? '备用码无效或已使用。'
                  : reason === 'INVALID_CODE'
                    ? '验证码无效，请输入最新验证码。'
                    : describeError(action.error)}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={action.isPending}>
              验证并登录
            </Button>
            {totp && (
              <Button
                disabled={action.isPending}
                onClick={() => {
                  action.reset()
                  setBackup(!backup)
                }}
              >
                {backup ? '使用验证器' : '使用备用码'}
              </Button>
            )}
          </form>
        )}
        <Button disabled={action.isPending} onClick={back}>
          返回登录
        </Button>
      </section>
    </main>
  )
}
