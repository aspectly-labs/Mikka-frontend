import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, isDesktop, registerFromDesktop } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ArrowRight } from 'lucide-react'
import { Logo, Notice } from './controls'

function renderAuthFields(
  signup: boolean,
  passwordStep: boolean,
  email: string,
  pending: boolean,
  error: boolean,
  onEmailChange: (next: string) => void,
  onResetEmail: () => void,
  onFieldChange: () => void,
  onToggleMode: () => void,
) {
  return (
    <>
      {signup && (
        <label className="grid gap-2">
          姓名
          <Input name="name" autoComplete="name" required maxLength={80} onChange={onFieldChange} />
        </label>
      )}
      {passwordStep ? (
        <Button disabled={pending} onClick={onResetEmail}>
          <span className="truncate">{email}</span>更改
        </Button>
      ) : (
        <label className="grid gap-2">
          邮箱
          <Input
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => onEmailChange(e.currentTarget.value)}
            required
          />
        </label>
      )}
      {(signup || passwordStep) && (
        <label className="grid gap-2">
          密码
          <Input
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            required
            autoComplete={signup ? 'new-password' : 'current-password'}
            autoFocus={passwordStep}
            onChange={onFieldChange}
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {signup ? '请检查邮箱和密码，或直接登录' : '登录失败，请检查邮箱和密码'}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending}>
        {signup ? '创建账号' : passwordStep ? '登录' : '继续'}
        <ArrowRight />
      </Button>
      <Button disabled={pending} onClick={onToggleMode}>
        {signup ? '已有账号，去登录' : '注册账号'}
      </Button>
    </>
  )
}

export function Auth({
  done,
  back,
  register = false,
}: {
  done: (user: string) => Promise<void>
  back?: () => void
  register?: boolean
}) {
  const config = useQuery({
    queryKey: ['signInConfig'],
    queryFn: ({ signal }) => api.signInConfig(signal),
  })
  const [signup, setSignup] = useState(register)
  const registration = useMutation({ mutationFn: () => registerFromDesktop(Boolean(back)) })
  const [email, setEmail] = useState('')
  const [passwordStep, setPasswordStep] = useState(false)
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (form: HTMLFormElement) => {
      const data = new FormData(form)
      return api.authenticate(
        email.trim(),
        String(data.get('password')),
        signup ? String(data.get('name')).trim() : undefined,
        intentKey,
      )
    },
    onSuccess: done,
  })
  if (config.error) return <Notice error={config.error} retry={config.refetch} />
  if (config.isPending) return <main role="status">正在打开 Mikka…</main>
  if (!config.data.emailEnabled)
    return (
      <main role="alert">
        此服务器未启用邮箱登录。
        {back && <Button onClick={back}>返回当前账号</Button>}
      </main>
    )
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8 sm:py-6 lg:px-10">
        <div className="inline-flex items-center gap-2 text-lg font-semibold">
          <Logo />
          Mikka
        </div>
        {back && (
          <Button disabled={mutation.isPending} onClick={back}>
            返回当前账号
          </Button>
        )}
      </header>
      <section className="flex flex-1 items-center justify-center px-5 pt-6 pb-24">
        <div className="flex w-full max-w-84 flex-col gap-6">
          <h1 className="text-center text-xl font-medium">
            {signup ? '创建 Mikka 账号' : passwordStep ? '输入密码' : back ? '添加账号' : '登录 Mikka'}
          </h1>
          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (mutation.isPending) return
              if (!passwordStep && !signup) setPasswordStep(true)
              else mutation.mutate(event.currentTarget)
            }}
          >
            {renderAuthFields(
              signup,
              passwordStep,
              email,
              mutation.isPending || registration.isPending,
              mutation.isError,
              (next) => {
                setEmail(next)
                setIntentKey(crypto.randomUUID())
              },
              () => {
                mutation.reset()
                setIntentKey(crypto.randomUUID())
                setPasswordStep(false)
              },
              () => setIntentKey(crypto.randomUUID()),
              () => {
                mutation.reset()
                setIntentKey(crypto.randomUUID())
                setPasswordStep(false)
                if (isDesktop()) registration.mutate()
                else setSignup(!signup)
              },
            )}
            {registration.isError && <p role="alert">无法打开浏览器，请重试。</p>}
          </form>
        </div>
      </section>
    </main>
  )
}

export function DesktopConfirmation({
  account,
  path,
  change,
}: {
  account: NonNullable<Awaited<ReturnType<typeof api.handoffSession>>>
  path: string
  change: () => void
}) {
  const confirm = useMutation({
    mutationFn: async () => {
      const current = await api.handoffSession()
      if (current?.user.id !== account.user.id || current.session.id !== account.session.id)
        throw new Error('Account changed')
      location.assign(path)
    },
  })
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section className="flex w-full max-w-84 flex-col gap-4">
        <h1 className="text-xl font-medium">登录 Mikka 桌面端</h1>
        <p className="break-all">{account.user.email}</p>
        {confirm.isError && <p role="alert">无法确认此账号，请刷新页面。</p>}
        <Button
          data-testid="desktop-continue"
          variant="primary"
          disabled={confirm.isPending}
          onClick={() => confirm.mutate()}
        >
          使用此账号继续
        </Button>
        <Button disabled={confirm.isPending} onClick={change}>
          使用其他账号
        </Button>
      </section>
    </main>
  )
}
