import { lazy, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { api, type browserLogin, isDesktop, registerFromDesktop, serverOrigin } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ArrowRight } from 'lucide-react'
import { Invitation, Logo, Notice, usePersonalPreferences } from './controls'

declare const __MIKKA_TURNSTILE_SITE_KEY__: string

const SignupChallenge = lazy(() => import('./SignupChallenge'))
const TwoFactor = lazy(() => import('./TwoFactor'))

function renderAuthFields(
  signup: boolean,
  passwordStep: boolean,
  email: string,
  pending: boolean,
  needsChallenge: boolean,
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
      {passwordStep &&
        !signup &&
        (isDesktop() ? (
          <a href={serverOrigin() + '/mikka/forgot-password'} target="_blank" rel="noreferrer">
            忘记密码？
          </a>
        ) : (
          <Link to="/forgot-password">忘记密码？</Link>
        ))}
      {error && (
        <p role="alert" className="text-destructive">
          {signup ? '请检查邮箱和密码，或直接登录' : '登录失败，请检查邮箱和密码'}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending || needsChallenge}>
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
  const [token, setToken] = useState<string | null>(null)
  const siteKey = signup && !isDesktop() && __MIKKA_TURNSTILE_SITE_KEY__
  const needsChallenge = !!siteKey && !token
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
        token ?? undefined,
      )
    },
    onSuccess: (result) => {
      if (typeof result === 'string') return done(result)
    },
  })
  if (mutation.data && typeof mutation.data !== 'string')
    return (
      <TwoFactor
        methods={mutation.data.twoFactorMethods}
        done={done}
        back={() => {
          mutation.reset()
          setIntentKey(crypto.randomUUID())
        }}
      />
    )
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
              if (mutation.isPending || needsChallenge) return
              if (!passwordStep && !signup) setPasswordStep(true)
              else mutation.mutate(event.currentTarget)
            }}
          >
            {renderAuthFields(
              signup,
              passwordStep,
              email,
              mutation.isPending || registration.isPending,
              needsChallenge,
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
            {siteKey && !mutation.isPending && <SignupChallenge siteKey={siteKey} onToken={setToken} />}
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

const DeviceAuthorization = lazy(() =>
  import('./DeviceAuthorization').then((m) => ({ default: m.DeviceAuthorization })),
)
const OAuthConsent = lazy(() => import('./OAuthConsent').then((m) => ({ default: m.OAuthConsent })))

export const LOADING_FALLBACK = (
  <p role="status" className="p-6 text-muted-foreground">
    正在加载…
  </p>
)

type Login = Exclude<ReturnType<typeof browserLogin>, null | { kind: 'invalid' }>

export function BrowserLogin({ login, register }: { login: Login; register: boolean }) {
  usePersonalPreferences()
  const [another, setAnother] = useState(login.kind === 'confirm' && login.addAccount)
  const base = useRouter().basepath.replace(/\/$/, '')
  const expected = useRef<string | null>(null)
  const client = useQueryClient()
  const identity = useQuery({
    queryKey: ['browserIdentity'],
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const session = await api.handoffSession(signal)
      signal.throwIfAborted()
      if (expected.current && expected.current !== session?.user.id)
        throw new Error('The active account did not match the login response')
      expected.current = null
      return session
    },
  })
  useEffect(() => {
    if (login.kind === 'login' && identity.isSuccess && identity.data) location.replace(base + login.path)
  }, [base, login.kind, login.path, identity.isSuccess, identity.data])
  if (identity.error) return <Notice error={identity.error} retry={identity.refetch} />
  if (identity.isPending) return LOADING_FALLBACK
  if (login.kind === 'invite')
    return (
      <Invitation
        key={identity.data?.session.id}
        invite={login}
        base={base}
        email={identity.data?.user.email}
      />
    )
  if (identity.data && (login.kind === 'device' || login.kind === 'consent')) {
    const Approval = login.kind === 'device' ? DeviceAuthorization : OAuthConsent
    return <Approval key={identity.data.session.id} account={identity.data} search={login.search} />
  }
  if (identity.data && !another)
    return login.kind === 'confirm' ? (
      <DesktopConfirmation account={identity.data} path={login.path} change={() => setAnother(true)} />
    ) : null
  async function signedIn(user: string) {
    expected.current = user
    setAnother(false)
    client.setQueryData(['account'], null)
    await client.resetQueries({ queryKey: ['browserIdentity'] })
  }
  return <Auth done={signedIn} register={register} />
}
