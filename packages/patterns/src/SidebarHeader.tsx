import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { Account, UserWorkStatus } from '@mikka/client'
import { Button, DropdownMenu, KbdGroup } from '@mikka/ui'
import {
  Bot as BotIcon,
  Check,
  ChevronDown,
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

export type StateFilter = 'all' | UserWorkStatus
type MenuItems = ComponentProps<typeof DropdownMenu>['items']
type SidebarProps = { account: Account; ctrl: WorkspaceController }

const PRIMARY_NAV_PAGES = pages.filter(
  ([id]) => id === 'tasks' || id === 'pulls' || id === 'automations' || id === 'environments',
)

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

function factoryItems(ctrl: WorkspaceController): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  return [
    {
      kind: 'group',
      id: 'factory-group',
      label: t('Factories'),
      items: [
        {
          kind: 'radio-group',
          id: 'factory-radio',
          value: ctrl.activeFactoryId,
          onValueChange: (next) => ctrl.setActiveFactoryId(next),
          items: [
            { id: 'all', label: t('All factories') },
            ...ctrl.list.map((bot) => {
              const envName = ctrl.envs.find((e) => e.id === bot.environmentId)?.name
              return {
                id: bot.id,
                label: envName ? (
                  <span className="block min-w-0">
                    <span className="block truncate">{bot.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{envName}</span>
                  </span>
                ) : (
                  bot.name
                ),
              }
            }),
          ],
        },
      ],
    },
    { kind: 'separator', id: 'sep-factory' },
    { id: 'new-factory', icon: <Plus />, label: t('New factory'), action: () => ctrl.setModal('bot') },
  ]
}

export function phases() {
  const t = i18n.getFixedT(null, 'shell')
  return { working: t('Working'), waiting: t('Waiting for a reply'), idle: t('Idle'), failed: t('Failed') }
}

export function workStatusLabels(): Record<UserWorkStatus, string> {
  const t = i18n.getFixedT(null, 'shell')
  return {
    working: t('Working'),
    waiting: t('Waiting'),
    needs_you: t('Needs you'),
    done: t('Done'),
    blocked: t('Blocked'),
    archived: t('Archived'),
  }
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
      <h2 className="flex-1 text-xs font-medium text-muted-foreground">{t('Recents')}</h2>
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
                items: Object.entries({ all: t('All'), ...workStatusLabels() }).map(([id, label]) => ({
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

export function SidebarHeader(props: SidebarProps & { pending: number }) {
  const { t } = useTranslation('shell')
  const { account, ctrl, pending } = props
  const activeFactoryLabel =
    ctrl.activeFactoryId === 'all' || !ctrl.activeFactoryBot ? t('All factories') : ctrl.activeFactoryBot.name
  return (
    <>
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
        {!ctrl.narrow && <SidebarToggle ctrl={ctrl} />}
      </div>
      <div className="mt-1">
        <DropdownMenu
          label={`${t('Switch factory')}: ${activeFactoryLabel}`}
          title={activeFactoryLabel}
          disabled={ctrl.session.isPending}
          items={factoryItems(ctrl)}
        >
          <BotIcon aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate font-medium">{activeFactoryLabel}</span>
          <ChevronDown aria-hidden="true" />
        </DropdownMenu>
      </div>
      <div className="mt-1 flex flex-col border-b pb-1">
        <Button
          variant="row"
          aria-current={ctrl.active === 'new' ? 'page' : undefined}
          onClick={ctrl.startThread}
        >
          <SquarePen aria-hidden="true" />
          <span className="truncate">{t('New thread')}</span>
        </Button>
        <Button
          variant="row"
          title={pending ? t('Inbox · {{count, number}} pending', { count: pending }) : t('Inbox')}
          aria-label={pending ? t('Inbox · {{count, number}} pending', { count: pending }) : undefined}
          aria-current={ctrl.active === 'inbox' ? 'page' : undefined}
          onClick={() => void ctrl.select('inbox')}
        >
          <Inbox aria-hidden="true" />
          <span className="truncate">{t('Inbox')}</span>
          {pending > 0 && (
            <span
              data-slot="inbox-count-pill"
              className="ml-auto shrink-0 rounded-full bg-foreground/10 px-1.5 text-xs font-medium tabular-nums text-foreground"
            >
              {pending}
            </span>
          )}
        </Button>
        {PRIMARY_NAV_PAGES.map(([id, title, Symbol]) => (
          <Button
            key={id}
            variant="row"
            title={t(title)}
            aria-label={t(title)}
            aria-current={ctrl.active === id ? 'page' : undefined}
            onClick={() => void ctrl.select(id)}
          >
            <Symbol aria-hidden="true" />
            <span className="truncate">{t(title)}</span>
          </Button>
        ))}
      </div>
    </>
  )
}

export function SidebarFooter({
  email,
  busy,
  open,
  signOut,
}: {
  email: string
  busy: boolean
  open: OpenView
  signOut: () => void
}) {
  const { t } = useTranslation('shell')
  return (
    <div className="flex items-center border-t pt-1">
      <DropdownMenu
        label={`${t('Account menu')}: ${email}`}
        title={email}
        variant="row"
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
        <span className="min-w-0 flex-1 truncate">{email}</span>
      </DropdownMenu>
    </div>
  )
}
