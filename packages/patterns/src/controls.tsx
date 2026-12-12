import { useEffect, useState, type ReactNode } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, describeError, type Environment } from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown, Laptop, Moon, Sun, Origami, RefreshCw } from 'lucide-react'

export function Logo({ large = false }: { large?: boolean }) {
  return (
    <span data-large={large} className="brand">
      <Origami aria-hidden />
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
  const [theme, setTheme] = useState(() => localStorage.getItem('mikka:appearance') ?? 'system')
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark))
    localStorage.setItem('mikka:appearance', theme)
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

export function Auth({ close, done }: { close: () => void; done: () => void }) {
  const [signup, setSignup] = useState(false)
  const mutation = useMutation({
    gcTime: 0,
    mutationFn: (form: HTMLFormElement) => {
      const data = new FormData(form)
      return api.authenticate(
        String(data.get('email')),
        String(data.get('password')),
        signup ? String(data.get('name')).trim() : undefined,
      )
    },
    onSuccess: done,
  })
  return (
    <Modal title={signup ? '创建 Mikka 账号' : '登录 Mikka'} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          mutation.mutate(event.currentTarget)
        }}
      >
        {signup && (
          <label>
            姓名
            <Input name="name" autoComplete="name" required maxLength={80} />
          </label>
        )}
        <label>
          邮箱
          <Input type="email" name="email" autoComplete="email" required />
        </label>
        <label>
          密码
          <Input
            name="password"
            type="password"
            minLength={8}
            maxLength={128}
            required
            autoComplete={signup ? 'new-password' : 'current-password'}
          />
        </label>
        {mutation.isError && (
          <p role="alert" className="text-destructive">
            {signup ? '请检查邮箱和密码，或直接登录' : '登录失败，请检查邮箱和密码'}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={mutation.isPending}>
          {signup ? '创建账号' : '登录'}
        </Button>
        <Button
          disabled={mutation.isPending}
          onClick={() => {
            mutation.reset()
            setSignup(!signup)
          }}
        >
          {signup ? '已有账号，去登录' : '注册账号'}
        </Button>
      </form>
    </Modal>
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
