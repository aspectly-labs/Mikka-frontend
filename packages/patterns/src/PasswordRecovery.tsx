import { useLayoutEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ApiError, describeError, recoverPassword } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Logo, usePersonalPreferences } from './controls'

function recoveryMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 503) return '密码重置服务暂不可用，请稍后再试。'
    if (error.status === 403) return '请求未被接受，请从原站点重试。'
    if (error.code === 'PASSWORD_TOO_SHORT' || error.code === 'PASSWORD_TOO_LONG')
      return '密码长度应为 8 至 128 个字符。'
  }
  return describeError(error)
}

type Props = { reset?: boolean; verificationFailed?: boolean }

export default function PasswordRecovery({ reset, verificationFailed }: Props) {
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
          {verificationFailed ? '验证邮箱' : reset ? '重置密码' : '找回密码'}
        </h1>
        {invalid ? (
          <>
            <p role="alert">{verificationFailed ? '邮箱验证链接无效或已过期。' : '重置链接无效或已过期。'}</p>
            <Link to="/forgot-password" reloadDocument>
              {verificationFailed ? '找回密码' : '重新申请重置链接'}
            </Link>
          </>
        ) : action.isSuccess ? (
          <p role="status">
            {reset
              ? '密码已重置，请使用新密码重新登录。'
              : '请求已处理。如果该邮箱对应可用账号，请查看收件箱和垃圾邮件。'}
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
                  {name === 'newPassword' ? '新密码（8 至 128 个字符）' : '确认新密码'}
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
                邮箱
                <Input type="email" autoComplete="email" name="email" required />
              </label>
            )}
            {(mismatch || action.error) && (
              <p role="alert" className="text-destructive">
                {mismatch ? '两次输入的密码不一致。' : recoveryMessage(action.error)}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={action.isPending}>
              {reset ? '保存新密码' : '申请重置链接'}
            </Button>
          </form>
        )}
        <Link to="/sign-in" reloadDocument>
          返回登录
        </Link>
      </section>
    </main>
  )
}
