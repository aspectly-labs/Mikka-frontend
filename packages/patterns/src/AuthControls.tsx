import { useTranslation } from 'react-i18next'
import { LanguagePicker } from './Language'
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
import { AgentBrandMark } from './ProviderMark'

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
  const { t } = useTranslation('auth')
  const { signup, step, pending, needsChallenge, credentials, email, setEmail, edit, change, begin } = login
  const passwordStep = step === 'password'
  const sso = step === 'sso'
  const secondFactor =
    credentials.error instanceof ApiError && credentials.error.code === 'TWO_FACTOR_REQUIRED' && isDesktop()
  return (
    <>
      {signup && (
        <label className="grid gap-2">
          {t('Name')}
          <Input name="name" autoComplete="name" required maxLength={80} onChange={edit} />
        </label>
      )}
      {passwordStep ? (
        <Button disabled={pending} onClick={() => change('email')}>
          <span className="truncate">{email}</span>
          {t('Change')}
        </Button>
      ) : (
        <label className="grid gap-2">
          {sso ? t('Work email') : t('Email')}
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
          {t('Password')}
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
            {t('Forgot password?')}
          </a>
        ) : (
          <Link to="/forgot-password">{t('Forgot password?')}</Link>
        ))}
      {secondFactor ? (
        <Button disabled={pending} onClick={() => begin('sign-in')}>
          {t('Complete two-factor authentication in your browser')}
        </Button>
      ) : (
        credentials.isError && (
          <p role="alert" className="text-destructive">
            {signup
              ? t('Check your email and password, or sign in instead.')
              : t('Sign-in failed. Check your email and password.')}
          </p>
        )
      )}
      <Button type="submit" variant="primary" disabled={pending || needsChallenge}>
        {signup ? t('Create account') : passwordStep ? t('Sign in') : t('Continue', { ns: 'common' })}
        <ArrowRight />
      </Button>
      <Button disabled={pending} onClick={() => change(signup || sso ? 'email' : 'signup')}>
        {sso ? t('Back to sign-in') : signup ? t('Already have an account? Sign in') : t('Sign up')}
      </Button>
      {login.siteKey && !pending && <SignupChallenge siteKey={login.siteKey} onToken={login.setToken} />}
    </>
  )
}

export function Auth(props: LoginProps) {
  const { t } = useTranslation('auth')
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
            <h1 className="text-xl font-medium">{t('Sign in to a self-hosted server')}</h1>
            <Button
              variant="primary"
              disabled={login.isPending}
              onClick={() => login.mutate(api.remoteLogin())}
            >
              {t('Sign in with your browser')}
            </Button>
            <Notice error={login.error} />
          </>
        )}
        {config.error && <Notice error={config.error} retry={config.refetch} />}
        {selector}
        <LanguagePicker />
        {props.back && <Button onClick={props.back}>{t('Back to current account')}</Button>}
      </main>
    )
  if (config.isPending) return <main role="status">{t('Opening Mikka…')}</main>
  const providers = config.data
  return <LoginForm loginProps={props} key={providers.serverUrl} providers={providers} selector={selector} />
}

type FormProps = { loginProps: LoginProps; providers: Methods; selector: ReactNode }

function LoginForm({ loginProps: props, providers, selector }: FormProps) {
  const { t } = useTranslation('auth')
  const { done, back } = props
  const login = useLogin(props, providers)
  const { credentials, pending, step, signup, begin, change } = login
  if (credentials.data && typeof credentials.data !== 'string')
    return <TwoFactor methods={credentials.data.twoFactorMethods} done={done} back={login.edit} />
  const { emailEnabled, githubEnabled, googleEnabled } = providers
  const title =
    step === 'sso'
      ? t('Enterprise single sign-on')
      : signup
        ? t('Create a Mikka account')
        : step === 'password'
          ? t('Enter your password')
          : back
            ? t('Add account')
            : t('Sign in to Mikka')
  return (
    <main className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 px-5 py-5 sm:px-8 sm:py-6 lg:px-10">
        <div className="inline-flex items-center gap-2 text-lg font-semibold">
          <Logo />
          Mikka
        </div>
        <LanguagePicker />
        {back && (
          <Button disabled={pending} onClick={back}>
            {t('Back to current account')}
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
              <p role="alert">{t('Email sign-in is disabled on this server.')}</p>
            )}
            {step !== 'password' && step !== 'sso' && (
              <>
                {githubEnabled && (
                  <Button disabled={pending} onClick={() => begin('github')}>
                    <AgentBrandMark brand="github" />
                    {t('Sign in with GitHub')}
                  </Button>
                )}
                {googleEnabled && (
                  <Button disabled={pending} onClick={() => begin('google')}>
                    <AgentBrandMark brand="google" />
                    {t('Sign in with Google')}
                  </Button>
                )}
                <Button disabled={pending} onClick={() => change('sso')}>
                  {isDesktop() ? t('Sign in via browser') : t('Enterprise single sign-on')}
                </Button>
              </>
            )}
            {login.external.isError && (
              <p role="alert">{t('Unable to start sign-in. Check your sign-in method and try again.')}</p>
            )}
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
  const { t } = useTranslation('auth')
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
          {target === 'desktop' ? t('Sign in to Mikka Desktop') : t('Connect to Mikka Web')}
        </h1>
        <p className="break-all">{account.user.email}</p>
        {confirm.isError && <p role="alert">{t('Unable to verify this account. Refresh the page.')}</p>}
        <Button
          data-testid={target + '-continue'}
          variant="primary"
          disabled={confirm.isPending}
          onClick={() => confirm.mutate()}
        >
          {t('Continue with this account')}
        </Button>
        <Button disabled={confirm.isPending} onClick={change}>
          {t('Use another account')}
        </Button>
        <LanguagePicker />
      </section>
    </main>
  )
}

const DeviceAuthorization = lazy(() =>
  import('./DeviceAuthorization').then((m) => ({ default: m.DeviceAuthorization })),
)
const OAuthConsent = lazy(() => import('./OAuthConsent').then((m) => ({ default: m.OAuthConsent })))

function Loading() {
  const { t } = useTranslation()
  return (
    <p role="status" className="p-6 text-muted-foreground">
      {t('Loading…')}
    </p>
  )
}

export const LOADING_FALLBACK = <Loading />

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
