import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { useInfiniteQuery, useMutation } from '@tanstack/react-query'
import { api, describeError, type Cursor, type Environment, type ThreadRow } from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown, Laptop, Moon, Sun, RefreshCw, ArrowRight } from 'lucide-react'

export function Logo() {
  return (
    <span className="brand">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="100%">
        <path d="M3 6H9V12L3 18V6ZM9 12L15 6H21V18L15 12L9 18V12Z" />
      </svg>
    </span>
  )
}
export function Icon({
  children,
  label,
  action,
  pressed,
  disabled,
}: {
  children: ReactNode
  label: string
  action: () => void
  pressed?: boolean
  disabled?: boolean
}) {
  return (
    <Button
      variant="icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={action}
      disabled={disabled}
    >
      {children}
    </Button>
  )
}
export function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
      {describeError(error)}
      {retry && (
        <Button onClick={retry}>
          <RefreshCw />
          重试
        </Button>
      )}
    </div>
  )
}
export type OpenView = (target: string | ThreadRow) => Promise<void>

// Sidebar and conversation panes share the same latest selection across historical lookups.
export function openView(selection: RefObject<number>, show: (view: string) => void): OpenView {
  return async (target) => {
    const request = ++selection.current
    const view =
      typeof target === 'string'
        ? target
        : 'thread:' + (target.threadId ?? (await api.resolveThreadId(target.directoryId)))
    if (request === selection.current) show(view)
  }
}

export function useDirectory(scope: string, filters?: Parameters<typeof api.directory>[2]) {
  return useInfiniteQuery({
    queryKey: [scope, 'directory', filters],
    initialPageParam: null as Cursor,
    queryFn: ({ signal, pageParam }) => api.directory(pageParam, signal, filters),
    getNextPageParam: (page) => page.cursor ?? undefined,
  })
}

export function ThreadLink({
  item,
  open,
  active,
  title,
  children,
}: {
  item: ThreadRow
  open: OpenView
  active?: string
  title?: string
  children: ReactNode
}) {
  const lookup = useMutation({ mutationFn: (row: ThreadRow) => open(row) })
  return (
    <>
      <Button
        variant="row"
        title={title}
        aria-current={item.threadId && active === 'thread:' + item.threadId ? 'page' : undefined}
        disabled={lookup.isPending}
        onClick={() => (item.threadId ? void open(item) : lookup.mutate(item))}
      >
        {children}
      </Button>
      <Notice error={lookup.error} />
    </>
  )
}
export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}
export function useAppearance() {
  const dark = useMedia('(prefers-color-scheme:dark)')
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('mikka:appearance') ?? 'system'
    } catch {
      return 'system'
    }
  })
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark))
    try {
      localStorage.setItem('mikka:appearance', theme)
    } catch {
      // The current page can still apply the selected theme.
    }
  }, [dark, theme])
  return (
    <div className="flex flex-wrap items-center gap-1">
      {(
        [
          ['system', '系统', Laptop],
          ['light', '浅色', Sun],
          ['dark', '深色', Moon],
        ] as const
      ).map(([key, label, Symbol]) => (
        <Button key={key} aria-pressed={theme === key} onClick={() => setTheme(key)}>
          <Symbol />
          {label}
        </Button>
      ))}
    </div>
  )
}

export function Auth({ done, back }: { done: (user: string) => Promise<void>; back?: () => void }) {
  const [signup, setSignup] = useState(false)
  const [email, setEmail] = useState('')
  const [passwordStep, setPasswordStep] = useState(false)
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (form: HTMLFormElement) => {
      const data = new FormData(form)
      return api.authenticate(
        email.trim(),
        String(data.get('password')),
        signup ? String(data.get('name')).trim() : undefined,
      )
    },
    onSuccess: done,
  })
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
        <div className="w-full max-w-84 space-y-6">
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
            {signup && (
              <label className="grid gap-2">
                姓名
                <Input name="name" autoComplete="name" required maxLength={80} />
              </label>
            )}
            {passwordStep ? (
              <Button
                disabled={mutation.isPending}
                onClick={() => {
                  mutation.reset()
                  setPasswordStep(false)
                }}
              >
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
                  onChange={(e) => setEmail(e.currentTarget.value)}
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
                />
              </label>
            )}
            {mutation.isError && (
              <p role="alert" className="text-destructive">
                {signup ? '请检查邮箱和密码，或直接登录' : '登录失败，请检查邮箱和密码'}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={mutation.isPending}>
              {signup ? '创建账号' : passwordStep ? '登录' : '继续'}
              <ArrowRight />
            </Button>
            <Button
              disabled={mutation.isPending}
              onClick={() => {
                mutation.reset()
                setPasswordStep(false)
                setSignup(!signup)
              }}
            >
              {signup ? '已有账号，去登录' : '注册账号'}
            </Button>
          </form>
        </div>
      </section>
    </main>
  )
}

export function CreateResource({
  kind,
  workspace,
  environments,
  close,
  done,
}: {
  kind: 'bot' | 'environment'
  workspace: string
  environments: Environment[]
  close: () => void
  done: (bot?: string) => void
}) {
  const isBot = kind === 'bot'
  const title = isBot ? '新建 Bot' : '新建工作区环境'
  const [environment, setEnvironment] = useState(environments[0]?.id)
  const create = useMutation({
    mutationFn: async (name: string) =>
      isBot ? api.createBot(workspace, name, environment) : api.createEnvironment(workspace, name),
    onSuccess: (value) => done(isBot ? value.id : undefined),
  })
  return (
    <Modal title={title} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const name = String(new FormData(event.currentTarget).get('name')).trim()
          if (name) create.mutate(name)
        }}
      >
        <label>
          名称
          <Input name="name" required pattern=".*\S.*" maxLength={isBot ? 40 : 120} />
        </label>
        {isBot && (
          <div className="flex items-center justify-between">
            <span>环境</span>
            {environments.length ? (
              <Picker
                label="选择环境"
                value={environment ?? ''}
                items={environments.map((e) => ({ id: e.id, label: e.name }))}
                change={setEnvironment}
              >
                {environments.find((e) => e.id === environment)?.name}
                <ChevronDown />
              </Picker>
            ) : (
              <span className="text-muted-foreground">自动创建默认环境</span>
            )}
          </div>
        )}
        <Notice error={create.error} />
        <Button type="submit" disabled={create.isPending} variant="primary">
          创建
        </Button>
      </form>
    </Modal>
  )
}
