import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { Account, ThreadRow } from '@mikka/client'
import { Button, DropdownMenu, KbdGroup } from '@mikka/ui'
import {
  Check,
  Inbox,
  ListFilter,
  LogOut,
  PanelLeft,
  Plus,
  Search,
  Settings,
  SquarePen,
  UserPlus,
} from 'lucide-react'
import { Icon, Logo, type OpenView } from './controls'
import { shortcutHint } from './usePersonalPreferences'
import type { WorkspaceController } from './useWorkspaceController'
import { pages } from './commandRegistryBuilders'

export type StateFilter = 'all' | ThreadRow['state']
type MenuItems = ComponentProps<typeof DropdownMenu>['items']
type SidebarProps = { account: Account; ctrl: WorkspaceController }

function workspaceItems({ account, ctrl }: SidebarProps): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  const workspaces: MenuItems = account.accounts.flatMap((owner) =>
    owner.choices.map((w) => {
      const selected = owner.id === account.currentAccountId && w.id === account.workspace.id
      return {
        id: JSON.stringify([owner.id, w.id]),
        label: (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{w.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{owner.email}</span>
              {owner.server && (
                <span className="block truncate text-xs" title={owner.server.url}>
                  {owner.server.url}
                </span>
              )}
            </span>
            {selected && <Check aria-label={t('Current workspace')} />}
          </>
        ),
        action: () => {
          if (!selected) ctrl.session.mutate({ id: w.id, accountId: owner.id })
        },
      }
    }),
  )
  return [
    ...workspaces,
    { kind: 'separator', id: 'sep-ws' },
    { id: 'create', icon: <Plus />, label: t('Create workspace'), action: ctrl.openCreateWorkspace },
    { id: 'add', icon: <UserPlus />, label: t('Add account'), action: () => ctrl.setModal('account') },
  ]
}

export function phases() {
  const t = i18n.getFixedT(null, 'shell')
  return { working: t('Working'), waiting: t('Waiting for a reply'), idle: t('Idle'), failed: t('Failed') }
}

export function ThreadFilter({
  value,
  change,
  searching,
  toggle,
}: {
  value: StateFilter
  change: (next: StateFilter) => void
  searching: boolean
  toggle: () => void
}) {
  const { t } = useTranslation('shell')
  return (
    <div className="flex items-center pl-2 mt-3">
      <h2 className="flex-1 font-medium">{t('Threads')}</h2>
      <Icon label={t('Search threads')} pressed={searching} action={toggle}>
        <Search />
      </Icon>
      <DropdownMenu
        label={t('Filter by status')}
        title={t('Filter by status')}
        variant="icon"
        align="end"
        items={[
          {
            kind: 'group',
            id: 'state-filter-group',
            label: t('Thread status'),
            items: [
              {
                kind: 'radio-group',
                id: 'state-filter-radio',
                value,
                onValueChange: (next) => change(next as StateFilter),
                items: Object.entries({ all: t('All statuses'), ...phases() }).map(([id, label]) => ({
                  id,
                  label,
                })),
              },
            ],
          },
        ]}
      >
        <ListFilter aria-hidden="true" />
      </DropdownMenu>
    </div>
  )
}

export function PaletteTrigger({ ctrl, compact }: { ctrl: WorkspaceController; compact?: boolean }) {
  const { t } = useTranslation('shell')
  const binding = ctrl.shortcuts['search.open']
  const search = binding ? shortcutHint(binding) : undefined
  return (
    <Button
      variant={compact ? 'icon' : 'ghost'}
      aria-label={t('Command palette')}
      title={t('Command palette')}
      aria-keyshortcuts={search?.aria}
      onClick={() => ctrl.setModal('palette')}
    >
      <Search aria-hidden="true" />
      {search && (
        <span data-hint={compact || undefined}>
          <KbdGroup keys={search.labels} aria-hidden />
        </span>
      )}
    </Button>
  )
}

export function SidebarToggle({ ctrl }: { ctrl: WorkspaceController }) {
  const { t } = useTranslation('shell')
  const label = t('Workspace navigation')
  return (
    <Button
      variant="icon"
      ref={ctrl.sidebarButton}
      title={label}
      aria-label={label}
      onClick={ctrl.toggleSidebar}
    >
      <PanelLeft />
    </Button>
  )
}

export function SidebarHeader(props: SidebarProps) {
  const { t } = useTranslation('shell')
  const { account, ctrl } = props
  return (
    <div className="flex items-center min-h-11">
      <div className="min-w-0 flex-1">
        <DropdownMenu
          label={t('Switch workspace')}
          title={account.workspace.name}
          disabled={ctrl.session.isPending}
          items={workspaceItems(props)}
        >
          <Logo />
          <span className="truncate font-medium">{account.workspace.name}</span>
        </DropdownMenu>
      </div>
      <PaletteTrigger ctrl={ctrl} compact />
      <Icon label={t('New thread')} action={ctrl.startThread}>
        <SquarePen />
      </Icon>
      {!ctrl.narrow && <SidebarToggle ctrl={ctrl} />}
    </div>
  )
}

export function SidebarFooter({
  email,
  active,
  busy,
  open,
  signOut,
  pending,
}: {
  email: string
  active: string
  busy: boolean
  open: OpenView
  signOut: () => void
  pending: number
}) {
  const { t } = useTranslation('shell')
  const blueprintPage = pages.find(([id]) => id === 'factory')
  const footerPages = pages.slice(3).filter(([id]) => id !== 'factory')
  const BlueprintIcon = blueprintPage?.[2]
  return (
    <div className="flex flex-col gap-1 border-t pt-1">
      {blueprintPage && BlueprintIcon && (
        <Button
          variant="row"
          aria-current={active === 'factory' ? 'page' : undefined}
          onClick={() => void open('factory')}
        >
          <BlueprintIcon aria-hidden="true" />
          <span className="truncate">{t(blueprintPage[1])}</span>
        </Button>
      )}
      <div data-slot="sidebar-utility-dock" className="flex items-center justify-between">
        <DropdownMenu
          label={t('Account menu')}
          title={email}
          variant="icon"
          side="top"
          disabled={busy}
          items={[
            { id: 'settings', icon: <Settings />, label: t('Settings'), action: () => open('settings') },
            { kind: 'separator', id: 'sep-account' },
            {
              id: 'logout',
              icon: <LogOut />,
              label: t('Sign out', { ns: 'personal' }),
              destructive: true,
              action: signOut,
            },
          ]}
        >
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-medium"
          >
            {email[0]?.toUpperCase()}
          </span>
        </DropdownMenu>
        <Button
          variant="icon"
          title={pending ? t('Inbox · {{count, number}} pending', { count: pending }) : t('Inbox')}
          aria-label={t('Inbox')}
          aria-current={active === 'inbox' ? 'page' : undefined}
          onClick={() => open('inbox')}
        >
          <Inbox />
          {pending > 0 && (
            <span className="absolute top-0 right-0 text-xs text-status-working bg-sidebar">{pending}</span>
          )}
        </Button>
        {footerPages.map(([id, title, Symbol]) => (
          <Button
            key={id}
            variant="icon"
            title={t(title)}
            aria-label={t(title)}
            aria-current={active === id ? 'page' : undefined}
            onClick={() => open(id)}
          >
            <Symbol />
          </Button>
        ))}
      </div>
    </div>
  )
}
