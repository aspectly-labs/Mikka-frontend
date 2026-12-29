import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { useRouter } from '@tanstack/react-router'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  describeError,
  isUpgradeRequired,
  requireDesktopUpdate,
  serverLink,
  type Bot,
  type Cursor,
  type Environment,
  type ThreadRow,
} from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { ChevronDown, Laptop, Moon, Sun, RefreshCw, Check, Copy } from 'lucide-react'
import type { ThemeMode } from './usePersonalPreferences'

export {
  eventToShortcut,
  matchesShortcut,
  SHORTCUT_ACTIONS,
  useIntentKey,
  useMedia,
  usePersonalPreferences,
  type ChatFont,
  type DiffView,
  type PersonalPreferencesController,
  type ShortcutAction,
  type ThemeMode,
} from './usePersonalPreferences'

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

export function Logo() {
  return (
    <span className="brand">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="100%">
        <path d="M3 6H9V12L3 18V6ZM9 12L15 6H21V18L15 12L9 18V12Z" />
      </svg>
    </span>
  )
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

export function AppearanceSwitch({
  theme,
  setTheme,
  disabled,
}: {
  theme: ThemeMode
  setTheme: (next: ThemeMode) => void
  disabled?: boolean
}) {
  const { t } = useTranslation('personal')
  return (
    <div className="segmented inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted p-1 text-foreground">
      {(
        [
          ['system', t('System', { ns: 'common' }), Laptop],
          ['light', t('Light'), Sun],
          ['dark', t('Dark'), Moon],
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

type IconProps = {
  children: ReactNode
  label: string
  action: () => void
  pressed?: boolean
  disabled?: boolean
}
export function Icon({ children, label, action, pressed, disabled }: IconProps) {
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

export function reloadOrUpdate() {
  const update = requireDesktopUpdate()
  if (!update) return window.location.reload()
  // boundary-fallback: desktop update IPC may resolve without opening the native gate or reject
  void update.then(
    () => {
      if (!document.hidden) window.location.reload()
    },
    () => window.location.reload(),
  )
}

export function Notice({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  if (!error) return null
  const upgrade = isUpgradeRequired(error)
  const requestId = error instanceof ApiError ? error.requestId : ''
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
      <span>{describeError(error)}</span>
      {upgrade ? (
        <Button variant="primary" onClick={reloadOrUpdate}>
          <RefreshCw />
          {t('Refresh page')}
        </Button>
      ) : (
        retry && (
          <Button onClick={retry}>
            <RefreshCw />
            {t('Retry')}
          </Button>
        )
      )}
      {requestId && (
        <Button
          variant="outline"
          aria-label={copied ? t('Request ID copied') : t('Copy request ID')}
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
          <span className="text-xs">{copied ? t('Copied') : 'ID: ' + requestId}</span>
        </Button>
      )}
      {copyFailed && <span className="text-xs">{t('Copy failed')}</span>}
    </div>
  )
}

export type OpenView = (target: string | { threadId: string } | { runId: string }) => Promise<void>

export function useViewLink() {
  const router = useRouter()
  return (view: string) => serverLink(router.buildLocation({ to: '/', search: { view } }).publicHref)
}

export function linkId(value: unknown) {
  if (typeof value === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value))
    return value.toLowerCase()
}

export function linkedResource(search: Record<string, unknown>) {
  const bot = linkId(search.bot)
  const directoryId = linkId(search.thread)
  const artifact = linkId(search.artifact)
  if (directoryId) return { view: 'threads', directoryId }
  if (artifact) return { view: 'new', artifact }
  if (bot) return { view: 'bot:' + bot }
  if (linkId(search.issue)) return { view: 'tasks' }
  if (search.section === 'automations' || linkId(search.automation)) return { view: 'automations' }
  if (search.topup === 'success' || search.topup === 'cancelled') return { view: 'new' }
}

export function openView(selection: RefObject<number>, show: (view: string) => void): OpenView {
  return async (target) => {
    const request = ++selection.current
    const view =
      typeof target === 'string'
        ? target
        : 'thread:' + ('threadId' in target ? target.threadId : await api.resolveThreadId(target.runId))
    if (request === selection.current) show(view)
  }
}

const noThreads: ThreadRow[] = []
const directoryRows = ({ pages }: { pages: { items: ThreadRow[] }[] }) => pages.flatMap((page) => page.items)

export function useDirectory(scope: string, filters?: Parameters<typeof api.directory>[2], enabled = true) {
  const query = useInfiniteQuery({
    enabled,
    queryKey: [scope, 'directory', filters],
    select: directoryRows,
    initialPageParam: null as Cursor,
    queryFn: ({ signal, pageParam }) => api.directory(pageParam, signal, filters),
    getNextPageParam: (page) => page.cursor ?? undefined,
  })
  return { query, rows: query.isSuccess ? query.data : noThreads }
}

type ThreadLinkProps = {
  item: ThreadRow
  open: OpenView
  active?: string
  label?: string
  title?: string
  children: ReactNode
}

export function ThreadLink({ item, open, active, title, label, children }: ThreadLinkProps) {
  return (
    <Button
      variant="row"
      title={title}
      aria-label={label}
      aria-current={active === 'thread:' + item.threadId ? 'page' : undefined}
      onClick={() => void open(item)}
    >
      {children}
    </Button>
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
  done: (bot?: Bot) => void
}) {
  const { t } = useTranslation('shell')
  const isBot = kind === 'bot'
  const title = isBot ? t('New Bot', { ns: 'personal' }) : t('New workspace environment')
  const [environment, setEnvironment] = useState(environments[0]?.id)
  const [intentKey, setIntentKey] = useState(() => crypto.randomUUID())
  const create = useMutation({
    mutationFn: async (name: string): Promise<Bot | undefined> =>
      isBot
        ? api.createBot(workspace, name, environment, intentKey)
        : api.createEnvironment(workspace, name, intentKey).then(() => undefined),
    onSuccess: (value) => done(value),
  })
  return (
    <Modal closeLabel={t('Close')} title={title} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          const name = String(new FormData(event.currentTarget).get('name')).trim()
          if (name) create.mutate(name)
        }}
      >
        <label className="grid gap-2">
          {t('Name')}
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
            <span>{t('Environment')}</span>
            {environments.length ? (
              <Picker
                label={t('Choose environment')}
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
              <span className="text-muted-foreground">
                {t('Create the default environment automatically')}
              </span>
            )}
          </div>
        )}
        <Notice error={create.error} />
        <Button type="submit" disabled={create.isPending} variant="primary">
          {t('Create')}
        </Button>
      </form>
    </Modal>
  )
}

export function ConfirmActionModal(p: {
  slot: string
  title: string
  description: string
  confirmLabel: string
  pendingLabel: string
  isPending: boolean
  banner?: ReactNode
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const frameId = requestAnimationFrame(() => cancelRef.current?.focus())
    return () => cancelAnimationFrame(frameId)
  }, [])
  return (
    <Modal
      alert
      closeLabel={t('Close', { ns: 'shell' })}
      title={p.title}
      description={p.description}
      closeLabel={t('Close', { ns: 'shell' })}
      dismissible={!p.isPending}
      close={() => {
        if (!p.isPending) p.onCancel()
      }}
    >
      <div data-slot={p.slot} className="flex flex-col gap-3">
        {p.banner}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button ref={cancelRef} variant="outline" disabled={p.isPending} onClick={p.onCancel}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" disabled={p.isPending} onClick={p.onConfirm}>
            {p.isPending ? p.pendingLabel : p.confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

export function Invitation({
  invite,
  base,
  email,
}: {
  invite: { token: string; organization: boolean; path: string }
  base: string
  email?: string
}) {
  const { t } = useTranslation('auth')
  const { organization, token, path } = invite
  const preview = useQuery({
    queryKey: ['invitation', path],
    queryFn: ({ signal }) => api.invitation(organization, token, signal),
    gcTime: 0,
  })
  const [key] = useState(() => crypto.randomUUID())
  const accept = useMutation({
    mutationFn: () => api.acceptInvitation(organization, token, key),
  })
  const back =
    organization || document.documentElement.dataset.mikkaServerPage ? '/' : '/settings?section=members'
  if (accept.isSuccess)
    return (
      <main className="grid gap-4 p-6">
        <p role="status">{organization ? t('You joined the organization') : t('You joined the workspace')}</p>
        <Button onClick={() => location.replace(base + back)}>{t('Continue', { ns: 'common' })}</Button>
      </main>
    )
  if (preview.error) return <Notice error={preview.error} retry={preview.refetch} />
  const data = preview.data
  if (!data) return <main role="status">{t('Loading invitation…')}</main>
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <section className="flex w-full max-w-84 flex-col gap-4">
        <h1 className="text-xl font-medium">
          {t('Join {{name}}', {
            name: 'organizationName' in data ? data.organizationName : data.workspaceName,
          })}
        </h1>
        <p>
          {data.role === 'admin'
            ? t('{{name}} invited you to join as an administrator', {
                name: data.inviterName ?? t('Someone'),
              })
            : t('{{name}} invited you to join as a member', { name: data.inviterName ?? t('Someone') })}
        </p>
        {email ? (
          <>
            <p className="break-all">{email}</p>
            <Notice error={accept.error} />
            <Button variant="primary" disabled={accept.isPending} onClick={() => accept.mutate()}>
              {t('Accept invitation')}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            onClick={() => location.assign(base + '/sign-in?next=' + encodeURIComponent(path))}
          >
            {t('Sign in to join')}
          </Button>
        )}
        <Button disabled={accept.isPending} onClick={() => location.replace(base + '/')}>
          {t('Maybe later')}
        </Button>
      </section>
    </main>
  )
}
