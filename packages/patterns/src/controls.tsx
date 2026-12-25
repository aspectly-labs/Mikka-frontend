import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  describeError,
  isUpgradeRequired,
  type Cursor,
  type Environment,
  type PersonalSettingsPatch,
  type ThreadRow,
} from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown, Laptop, Moon, Sun, RefreshCw, ArrowRight, Check, Copy } from 'lucide-react'

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export function useIntentKey() {
  const keys = useRef<Map<string, string>>(new Map())
  return {
    keyFor(intent: string) {
      let existing = keys.current.get(intent)
      if (!existing) {
        existing = crypto.randomUUID()
        keys.current.set(intent, existing)
      }
      return existing
    },
    clear(intent: string) {
      keys.current.delete(intent)
    },
  }
}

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

export type ThemeMode = 'system' | 'light' | 'dark'
export type ChatFont = 'default' | 'sans' | 'system' | 'readable'
export type DiffView = 'unified' | 'split'

export const SHORTCUT_ACTIONS = [
  { action: 'search.open', label: '搜索线程与工作区', defaultBinding: 'Mod+KeyK', editable: true },
  { action: 'settings.open', label: '打开设置', defaultBinding: 'Mod+Comma', editable: false },
  { action: 'sidebar.toggle', label: '切换左侧导航栏', defaultBinding: 'Mod+KeyB', editable: true },
  { action: 'task.create', label: '新建线程', defaultBinding: 'KeyC', editable: false },
  { action: 'theme.toggle', label: '切换浅色与深色模式', defaultBinding: 'KeyD', editable: false },
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]['action']

const CODE_LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
}

export function formatShortcut(binding: string) {
  if (!binding) return '已禁用'
  return binding
    .split('+')
    .map((part) => {
      if (part === 'Mod') return 'Cmd/Ctrl'
      if (part.startsWith('Key')) return part.slice(3)
      if (part.startsWith('Digit')) return part.slice(5)
      return CODE_LABELS[part] ?? part
    })
    .join(' + ')
}

const RESERVED_CODES = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'MetaLeft',
  'MetaRight',
  'AltLeft',
  'AltRight',
  'Escape',
  'Tab',
  'Enter',
  'Space',
  'Backspace',
  'Delete',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'F5',
])

export function eventToShortcut(event: {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}): string | null {
  if (!event.code || RESERVED_CODES.has(event.code)) return null
  const mod = event.metaKey || event.ctrlKey
  if (mod && event.code === 'KeyR') return null
  const validCode =
    /^Key[A-Z]$/.test(event.code) ||
    /^Digit\d$/.test(event.code) ||
    /^F(?:[1-9]|1[0-2])$/.test(event.code) ||
    Object.hasOwn(CODE_LABELS, event.code)
  if (!validCode) return null
  const parts: string[] = []
  if (mod) parts.push('Mod')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  parts.push(event.code)
  return parts.join('+')
}

export function matchesShortcut(
  event: { code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  binding: string,
) {
  if (!binding) return false
  const parts = binding.split('+')
  const code = parts.pop()
  if (!code || event.code !== code) return false
  const wantMod = parts.includes('Mod')
  const wantAlt = parts.includes('Alt')
  const wantShift = parts.includes('Shift')
  return (
    (event.metaKey || event.ctrlKey) === wantMod && event.altKey === wantAlt && event.shiftKey === wantShift
  )
}

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key) as T | null
    if (value && allowed.includes(value)) return value
  } catch {
    // boundary-fallback: browser localStorage can throw when storage is disabled or blocked
  }
  return fallback
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // boundary-fallback: browser localStorage can throw on quota exceeded or blocked storage
  }
}

const THEMES: readonly ThemeMode[] = ['system', 'light', 'dark']
const FONTS: readonly ChatFont[] = ['default', 'sans', 'system', 'readable']
const DIFFS: readonly DiffView[] = ['unified', 'split']

export function usePersonalPreferences(scope?: string, workspaceId?: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const dark = useMedia('(prefers-color-scheme:dark)')
  const [localTheme, setLocalTheme] = useState<ThemeMode>(() =>
    readStored('mikka:appearance', THEMES, 'system'),
  )
  const [localFont, setLocalFont] = useState<ChatFont>(() => readStored('mikka:chat-font', FONTS, 'default'))
  const [localDiff, setLocalDiff] = useState<DiffView>(() => readStored('mikka:diff-view', DIFFS, 'unified'))
  const [localShortcuts, setLocalShortcuts] = useState<Partial<Record<ShortcutAction, string>>>({})

  const queryKey = [scope ?? 'anon', 'personalSettings']
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.personalSettings(workspaceId!, signal),
    enabled: Boolean(scope && workspaceId),
    retry: false,
  })

  const values = query.data?.values
  const serverTheme = values?.appearanceColorScheme?.value
  const serverFont = values?.chatFont?.value
  const serverDiff = values?.diffView?.value

  const [optimistic, setOptimistic] = useState<{
    theme?: ThemeMode
    chatFont?: ChatFont
    diffView?: DiffView
    shortcuts?: Partial<Record<ShortcutAction, string>>
  }>({})

  const confirmedTheme: ThemeMode =
    typeof serverTheme === 'string' && THEMES.includes(serverTheme as ThemeMode)
      ? (serverTheme as ThemeMode)
      : localTheme

  const confirmedFont: ChatFont =
    typeof serverFont === 'string' && FONTS.includes(serverFont as ChatFont)
      ? (serverFont as ChatFont)
      : localFont

  const confirmedDiff: DiffView =
    typeof serverDiff === 'string' && DIFFS.includes(serverDiff as DiffView)
      ? (serverDiff as DiffView)
      : localDiff

  const theme: ThemeMode = optimistic.theme ?? confirmedTheme
  const chatFont: ChatFont = optimistic.chatFont ?? confirmedFont
  const diffView: DiffView = optimistic.diffView ?? confirmedDiff

  const shortcuts = Object.fromEntries(
    SHORTCUT_ACTIONS.map(({ action, defaultBinding }) => {
      const opt = optimistic.shortcuts?.[action]
      if (opt !== undefined) return [action, opt]
      const srv = values?.['keyboardShortcuts.' + action]?.value
      if (typeof srv === 'string') return [action, srv]
      return [action, localShortcuts[action] ?? defaultBinding]
    }),
  ) as Record<ShortcutAction, string>

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark))
  }, [dark, theme])

  useEffect(() => {
    document.documentElement.dataset.chatFont = chatFont
  }, [chatFont])

  useEffect(() => {
    document.documentElement.dataset.diffView = diffView
  }, [diffView])

  useEffect(() => {
    writeStored('mikka:appearance', confirmedTheme)
  }, [confirmedTheme])

  useEffect(() => {
    writeStored('mikka:chat-font', confirmedFont)
  }, [confirmedFont])

  useEffect(() => {
    writeStored('mikka:diff-view', confirmedDiff)
  }, [confirmedDiff])

  const patch = useMutation({
    mutationFn: ({ body, intent }: { body: PersonalSettingsPatch; intent: string }) =>
      api.patchPersonalSettings(workspaceId!, body, intents.keyFor(intent)),
    onSuccess: (data, { intent }) => {
      intents.clear(intent)
      client.setQueryData(queryKey, data)
      const nextTheme = data.values.appearanceColorScheme?.value
      const nextFont = data.values.chatFont?.value
      const nextDiff = data.values.diffView?.value
      if (typeof nextTheme === 'string' && THEMES.includes(nextTheme as ThemeMode))
        setLocalTheme(nextTheme as ThemeMode)
      if (typeof nextFont === 'string' && FONTS.includes(nextFont as ChatFont))
        setLocalFont(nextFont as ChatFont)
      if (typeof nextDiff === 'string' && DIFFS.includes(nextDiff as DiffView))
        setLocalDiff(nextDiff as DiffView)
      setOptimistic({})
    },
    onError: () => setOptimistic({}),
  })

  const reset = useMutation({
    mutationFn: (group: 'appearance' | 'keyboard_shortcuts') =>
      api.resetPersonalSettings(workspaceId!, group, intents.keyFor('reset:' + group)),
    onSuccess: (data, group) => {
      intents.clear('reset:' + group)
      client.setQueryData(queryKey, data)
      setOptimistic({})
      if (group === 'appearance') {
        setLocalTheme('system')
        setLocalFont('default')
        setLocalDiff('unified')
      } else {
        setLocalShortcuts({})
      }
    },
  })

  function setTheme(next: ThemeMode) {
    if (workspaceId) {
      setOptimistic((prev) => ({ ...prev, theme: next }))
      patch.mutate({ body: { appearanceColorScheme: next }, intent: 'pref:theme:' + next })
    } else {
      setLocalTheme(next)
    }
  }

  function setChatFont(next: ChatFont) {
    if (workspaceId) {
      setOptimistic((prev) => ({ ...prev, chatFont: next }))
      patch.mutate({ body: { chatFont: next }, intent: 'pref:font:' + next })
    } else {
      setLocalFont(next)
    }
  }

  function setDiffView(next: DiffView) {
    if (workspaceId) {
      setOptimistic((prev) => ({ ...prev, diffView: next }))
      patch.mutate({ body: { diffView: next }, intent: 'pref:diff:' + next })
    } else {
      setLocalDiff(next)
    }
  }

  function setShortcut(action: ShortcutAction, binding: string) {
    if (workspaceId) {
      setOptimistic((prev) => ({ ...prev, shortcuts: { ...prev.shortcuts, [action]: binding } }))
      patch.mutate({
        body: { ['keyboardShortcuts.' + action]: binding },
        intent: 'pref:key:' + action + ':' + binding,
      })
    } else {
      setLocalShortcuts((prev) => ({ ...prev, [action]: binding }))
    }
  }

  function resetGroup(group: 'appearance' | 'keyboard_shortcuts') {
    if (workspaceId) reset.mutate(group)
    else if (group === 'appearance') {
      setLocalTheme('system')
      setLocalFont('default')
      setLocalDiff('unified')
    } else {
      setLocalShortcuts({})
    }
  }

  return {
    theme,
    dark,
    chatFont,
    diffView,
    shortcuts,
    setTheme,
    setChatFont,
    setDiffView,
    setShortcut,
    resetGroup,
    isPending: patch.isPending || reset.isPending,
    error: patch.error ?? reset.error ?? (query.error && scope && workspaceId ? query.error : null),
    refetch: query.refetch,
  }
}

export type PersonalPreferencesController = ReturnType<typeof usePersonalPreferences>

export function AppearanceSwitch({
  theme,
  setTheme,
  disabled,
}: {
  theme: ThemeMode
  setTheme: (next: ThemeMode) => void
  disabled?: boolean
}) {
  return (
    <div className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground">
      {(
        [
          ['system', '系统', Laptop],
          ['light', '浅色', Sun],
          ['dark', '深色', Moon],
        ] as const
      ).map(([key, label, Symbol]) => (
        <Button key={key} disabled={disabled} aria-pressed={theme === key} onClick={() => setTheme(key)}>
          <Symbol />
          {label}
        </Button>
      ))}
    </div>
  )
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
