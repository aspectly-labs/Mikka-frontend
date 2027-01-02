import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { OpenView } from './viewNavigation'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Cursor, type ThreadRow } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { Laptop, Moon, Sun } from 'lucide-react'
import { Notice, reloadOrUpdate } from './Notice'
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

export { Notice, reloadOrUpdate }

export { linkId, linkedResource, openView, useViewLink, type OpenView } from './viewNavigation'

const noThreads: ThreadRow[] = []
const directoryRows = ({ pages }: { pages: { items: ThreadRow[] }[] }) => pages.flatMap((page) => page.items)

export function useDirectory(scope: string, filters?: Parameters<typeof api.directory>[2], enabled = true) {
  const query = useInfiniteQuery({
    enabled,
    queryKey: [scope, 'directory', { search: '', state: 'all', pullState: 'all', ...filters }],
    select: directoryRows,
    initialPageParam: null as Cursor,
    queryFn: ({ signal, pageParam }) => api.directory(pageParam, signal, filters),
    getNextPageParam: ({ cursor }, _pages, _last, seen) =>
      cursor && !seen.some((prior) => prior?.id === cursor.id && prior.kind === cursor.kind)
        ? cursor
        : undefined,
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
