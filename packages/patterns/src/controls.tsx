import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  describeError,
  isUpgradeRequired,
  type Cursor,
  type Environment,
  type ThreadRow,
} from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown, Laptop, Moon, Sun, RefreshCw, ArrowRight, Check, Copy } from 'lucide-react'

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export function useReportZone(scope: string) {
  const client = useQueryClient()
  useEffect(() => {
    let last = ''
    const controller = new AbortController()
    const report = async () => {
      const current = localZone()
      if (current === last || document.hidden) return
      last = current
      try {
        await api.reportZone(current, controller.signal)
        if (!controller.signal.aborted) await client.invalidateQueries({ queryKey: [scope, 'zone'] })
      } catch {
        last = ''
      }
    }
    void report()
    window.addEventListener('focus', report)
    window.addEventListener('online', report)
    document.addEventListener('visibilitychange', report)
    return () => {
      controller.abort()
      window.removeEventListener('focus', report)
      window.removeEventListener('online', report)
      document.removeEventListener('visibilitychange', report)
    }
  }, [client, scope])
}

export type ChatFont = 'sans' | 'mono' | 'serif'
export type DiffView = 'unified' | 'split'

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    if (value && (allowed as readonly string[]).includes(value)) return value as T
  } catch {
    /* Storage can be disabled by the browser. */
  }
  return fallback
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Keep preference in memory when storage is blocked. */
  }
}

export function useDisplayPreferences() {
  const [chatFont, setChatFontState] = useState<ChatFont>(() =>
    readStored('mikka:chat-font', ['sans', 'mono', 'serif'] as const, 'sans'),
  )
  const [diffView, setDiffViewState] = useState<DiffView>(() =>
    readStored('mikka:diff-view', ['unified', 'split'] as const, 'unified'),
  )

  useEffect(() => {
    document.documentElement.dataset.chatFont = chatFont
    document.documentElement.dataset.diffView = diffView
  }, [chatFont, diffView])

  useEffect(() => {
    const sync = () => {
      setChatFontState(readStored('mikka:chat-font', ['sans', 'mono', 'serif'] as const, 'sans'))
      setDiffViewState(readStored('mikka:diff-view', ['unified', 'split'] as const, 'unified'))
    }
    window.addEventListener('mikka:prefs', sync)
    return () => window.removeEventListener('mikka:prefs', sync)
  }, [])

  function setChatFont(next: ChatFont) {
    document.documentElement.dataset.chatFont = next
    writeStored('mikka:chat-font', next)
    setChatFontState(next)
    window.dispatchEvent(new Event('mikka:prefs'))
  }

  function setDiffView(next: DiffView) {
    document.documentElement.dataset.diffView = next
    writeStored('mikka:diff-view', next)
    setDiffViewState(next)
    window.dispatchEvent(new Event('mikka:prefs'))
  }

  return { chatFont, setChatFont, diffView, setDiffView }
}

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
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  if (!error) return null
  const upgrade = isUpgradeRequired(error)
  const requestId = error instanceof ApiError ? error.requestId : ''
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
      <span>{describeError(error)}</span>
      {upgrade ? (
        <Button variant="primary" onClick={() => window.location.reload()}>
          <RefreshCw />
          刷新页面
        </Button>
      ) : (
        retry && (
          <Button onClick={retry}>
            <RefreshCw />
            重试
          </Button>
        )
      )}
      {requestId && (
        <Button
          variant="outline"
          aria-label={copied ? '已复制请求编号' : '复制请求编号'}
          onClick={() => {
            setCopyFailed(false)
            navigator.clipboard.writeText(requestId).then(
              () => {
                setCopied(true)
                setTimeout(() => setCopied(false), 1500)
              },
              () => setCopyFailed(true),
            )
          }}
        >
          {copied ? <Check /> : <Copy />}
          <span className="text-xs">{copied ? '已复制' : 'ID: ' + requestId}</span>
        </Button>
      )}
      {copyFailed && <span className="text-xs">复制失败</span>}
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
            {signup && (
              <label className="grid gap-2">
                姓名
                <Input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={80}
                  onChange={() => setIntentKey(crypto.randomUUID())}
                />
              </label>
            )}
            {passwordStep ? (
              <Button
                disabled={mutation.isPending}
                onClick={() => {
                  mutation.reset()
                  setIntentKey(crypto.randomUUID())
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
                  onChange={(e) => {
                    setEmail(e.currentTarget.value)
                    setIntentKey(crypto.randomUUID())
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
                  onChange={() => setIntentKey(crypto.randomUUID())}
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
                setIntentKey(crypto.randomUUID())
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
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())
  const create = useMutation({
    mutationFn: async (name: string) =>
      isBot
        ? api.createBot(workspace, name, environment, intentKey)
        : api.createEnvironment(workspace, name, intentKey),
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
        <label className="grid gap-2">
          名称
          <Input
            name="name"
            required
            pattern=".*\S.*"
            maxLength={isBot ? 40 : 120}
            onChange={() => {
              setIntentKey(crypto.randomUUID())
              create.reset()
            }}
          />
        </label>
        {isBot && (
          <div className="flex items-center justify-between">
            <span>环境</span>
            {environments.length ? (
              <Picker
                label="选择环境"
                value={environment ?? ''}
                items={environments.map((e) => ({ id: e.id, label: e.name }))}
                change={(next) => {
                  setEnvironment(next)
                  setIntentKey(crypto.randomUUID())
                }}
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
