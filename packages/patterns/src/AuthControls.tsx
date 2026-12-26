import { lazy, useEffect, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  api,
  ApiError,
  type browserLogin,
  browserSignIn,
  isDesktop,
  type Provider,
  serverControls,
  selectedWebServer,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ArrowRight } from 'lucide-react'
import { Invitation, Logo, Notice, usePersonalPreferences } from './controls'

declare const __MIKKA_TURNSTILE_SITE_KEY__: string

const SignupChallenge = lazy(() => import('./SignupChallenge'))
const Servers = lazy(() => import('./Servers'))
const TwoFactor = lazy(() => import('./TwoFactor'))

type Step = 'email' | 'password' | 'signup' | 'sso'
type LoginProps = {
  done: (user: string) => Promise<void>
  back?: () => void
  register?: boolean
  provider?: Provider
  siteOnly?: boolean
}

type Methods = Awaited<ReturnType<typeof api.signInConfig>>
function useLogin({ done, back, register, provider }: LoginProps, providers: Methods) {
  const [step, setStep] = useState<Step>(register ? 'signup' : 'email')
  const [email, setEmail] = useState('')
  const [token, setToken] = useState<string | null>(null)
  const [intent, setIntent] = useState(() => crypto.randomUUID())
  const signup = step === 'signup' && providers.emailEnabled
  const siteKey = signup && !isDesktop() && __MIKKA_TURNSTILE_SITE_KEY__
  const external = useMutation({
    mutationFn: (method: Provider | 'sso' | 'sign-up' | 'sign-in') => {
      if (method === 'sign-up' || method === 'sign-in') return browserSignIn(method, !!back)
      if (method === 'sso') return api.providerLogin({ email: email.trim() }, intent + '-sso')
      if (isDesktop()) return browserSignIn('sign-in', !!back, method)
      return api.providerLogin({ provider: method }, intent + '-' + method)
    },
  })
  const started = useRef(false)
  const begin = external.mutate
  useEffect(() => {
    if (!provider || !providers[provider === 'github' ? 'githubEnabled' : 'googleEnabled'] || started.current)
      return
    started.current = true
    begin(provider)
  }, [begin, provider, providers])
  const credentials = useMutation({
    gcTime: 0,
    mutationFn: (form: HTMLFormElement) => {
      const data = new FormData(form)
      return api.authenticate(
        email.trim(),
        String(data.get('password')),
        signup ? String(data.get('name')).trim() : undefined,
        intent,
        token ?? undefined,
      )
    },
    onSuccess: (result) => {
      if (typeof result === 'string') return done(result)
    },
  })
  const pending = credentials.isPending || external.isPending
  const needsChallenge = !!siteKey && !token
  function edit() {
    setIntent(crypto.randomUUID())
    credentials.reset()
    external.reset()
  }
  function change(next: Step) {
    if (isDesktop() && next === 'signup') return begin('sign-up')
    if (isDesktop() && next === 'sso') return begin('sign-in')
    edit()
    setStep(next)
  }
  function submit(form: HTMLFormElement) {
    if (pending || needsChallenge) return
    if (step === 'sso') return begin('sso')
    if (!providers.emailEnabled) return
    if (step === 'email') return change('password')
    credentials.mutate(form)
  }
  return {
    serverUrl: providers.serverUrl,
    step,
    signup,
    email,
    setEmail,
    edit,
    change,
    submit,
    begin,
    siteKey,
    setToken,
    needsChallenge,
    pending,
    credentials,
    external,
  }
}

function Credentials({ login }: { login: ReturnType<typeof useLogin> }) {
  const { signup, step, pending, needsChallenge, credentials, email, setEmail, edit, change, begin } = login
  const passwordStep = step === 'password'
  const sso = step === 'sso'
  const secondFactor =
    credentials.error instanceof ApiError && credentials.error.code === 'TWO_FACTOR_REQUIRED' && isDesktop()
  return (
    <>
      {signup && (
        <label className="grid gap-2">
          姓名
          <Input name="name" autoComplete="name" required maxLength={80} onChange={edit} />
        </label>
      )}
      {passwordStep ? (
        <Button disabled={pending} onClick={() => change('email')}>
          <span className="truncate">{email}</span>更改
        </Button>
      ) : (
        <label className="grid gap-2">
          {sso ? '工作邮箱' : '邮箱'}
          <Input
            type="email"
            name="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              setEmail(e.currentTarget.value)
              edit()
            }}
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
            onChange={edit}
          />
        </label>
      )}
      {passwordStep &&
        (isDesktop() ? (
          <a href={login.serverUrl + '/forgot-password'} target="_blank" rel="noreferrer">
            忘记密码？
          </a>
        ) : (
          <Link to="/forgot-password">忘记密码？</Link>
        ))}
      {secondFactor ? (
        <Button disabled={pending} onClick={() => begin('sign-in')}>
          在浏览器中完成双重验证
        </Button>
      ) : (
        credentials.isError && (
          <p role="alert" className="text-destructive">
            {signup ? '请检查邮箱和密码，或直接登录' : '登录失败，请检查邮箱和密码'}
          </p>
        )
      )}
      <Button type="submit" variant="primary" disabled={pending || needsChallenge}>
        {signup ? '创建账号' : passwordStep ? '登录' : '继续'}
        <ArrowRight />
      </Button>
      <Button disabled={pending} onClick={() => change(signup || sso ? 'email' : 'signup')}>
        {sso ? '返回登录' : signup ? '已有账号，去登录' : '注册账号'}
      </Button>
      {login.siteKey && !pending && <SignupChallenge siteKey={login.siteKey} onToken={login.setToken} />}
    </>
  )
}

export function Auth(props: LoginProps) {
  const remote = props.siteOnly ? null : selectedWebServer()
  const config = useQuery({
    queryKey: ['signInConfig'],
    queryFn: ({ signal }) => api.signInConfig(signal),
    enabled: !remote,
  })
  const login = useMutation({ mutationFn: (attempt: Promise<void>) => attempt })
  const servers = !props.siteOnly && serverControls()
  const selector = servers && <Servers servers={servers} />
  if (remote || config.error)
    return (
      <main className="mx-auto flex min-h-dvh max-w-84 flex-col justify-center gap-4 p-6">
        {remote && (
          <>
            <h1 className="text-xl font-medium">登录自托管服务器</h1>
            <Button
              variant="primary"
              disabled={login.isPending}
              onClick={() => login.mutate(api.remoteLogin())}
            >
              使用浏览器登录
            </Button>
            <Notice error={login.error} />
          </>
        )}
        {config.error && <Notice error={config.error} retry={config.refetch} />}
        {selector}
        {props.back && <Button onClick={props.back}>返回当前账号</Button>}
      </main>
    )
  if (config.isPending) return <main role="status">正在打开 Mikka…</main>
  const providers = config.data
  return <LoginForm loginProps={props} key={providers.serverUrl} providers={providers} selector={selector} />
}

type FormProps = { loginProps: LoginProps; providers: Methods; selector: ReactNode }

function LoginForm({ loginProps: props, providers, selector }: FormProps) {
  const { done, back } = props
  const login = useLogin(props, providers)
  const { credentials, pending, step, signup, begin, change } = login
  if (credentials.data && typeof credentials.data !== 'string')
    return <TwoFactor methods={credentials.data.twoFactorMethods} done={done} back={login.edit} />
  const { emailEnabled, githubEnabled, googleEnabled } = providers
  const title =
    step === 'sso'
      ? '企业单点登录'
      : signup
        ? '创建 Mikka 账号'
        : step === 'password'
          ? '输入密码'
          : back
            ? '添加账号'
            : '登录 Mikka'
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between px-5 py-5 sm:px-8 sm:py-6 lg:px-10">
        <div className="inline-flex items-center gap-2 text-lg font-semibold">
          <Logo />
          Mikka
        </div>
        {back && (
          <Button disabled={pending} onClick={back}>
            返回当前账号
          </Button>
        )}
      </header>
      <section className="flex flex-1 items-center justify-center px-5 pt-6 pb-24">
        <div className="flex w-full max-w-84 flex-col gap-6">
          <h1 className="text-center text-xl font-medium">{title}</h1>
          <form
            className="grid grid-cols-1 gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              login.submit(event.currentTarget)
            }}
          >
            {emailEnabled || step === 'sso' ? (
              <Credentials login={login} />
            ) : (
              <p role="alert">此服务器未启用邮箱登录。</p>
            )}
            {step !== 'password' && step !== 'sso' && (
              <>
                {githubEnabled && (
                  <Button disabled={pending} onClick={() => begin('github')}>
                    使用 GitHub 登录
                  </Button>
                )}
                {googleEnabled && (
                  <Button disabled={pending} onClick={() => begin('google')}>
                    使用 Google 登录
                  </Button>
                )}
                <Button disabled={pending} onClick={() => change('sso')}>
                  {isDesktop() ? '在浏览器中登录' : '企业单点登录'}
                </Button>
              </>
            )}
            {login.external.isError && <p role="alert">无法启动登录，请核对登录方式后重试。</p>}
          </form>
          {!pending && selector}
        </div>
      </section>
    </main>
  )
}

function AccountConfirmation({
  target,
  account,
  path,
  change,
}: {
  target: 'desktop' | 'web'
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
        <h1 className="text-xl font-medium">
          {target === 'desktop' ? '登录 Mikka 桌面端' : '连接 Mikka 网页端'}
        </h1>
        <p className="break-all">{account.user.email}</p>
        {confirm.isError && <p role="alert">无法确认此账号，请刷新页面。</p>}
        <Button
          data-testid={target + '-continue'}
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

export function BrowserLogin({ login, register, base }: { login: Login; register: boolean; base: string }) {
  usePersonalPreferences()
  const desktop = login.kind === 'confirm' && login.target === 'desktop' ? login : undefined
  const [another, setAnother] = useState(!!desktop?.addAccount)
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
    if (login.kind === 'login' && identity.isSuccess && identity.data) location.replace(login.path)
  }, [login.kind, login.path, identity.isSuccess, identity.data])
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
      <AccountConfirmation
        target={login.target}
        account={identity.data}
        path={login.path}
        change={() => setAnother(true)}
      />
    ) : null
  async function signedIn(user: string) {
    expected.current = user
    setAnother(false)
    client.setQueryData(['account'], null)
    await client.resetQueries({ queryKey: ['browserIdentity'] })
  }
  return <Auth siteOnly done={signedIn} register={register} provider={desktop?.provider} />
}
