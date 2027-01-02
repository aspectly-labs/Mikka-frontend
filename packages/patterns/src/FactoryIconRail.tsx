import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { Account } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { Check, Home, LogOut, Plus, Settings, UserPlus } from 'lucide-react'
import { Icon, Logo } from './controls'
import { PaletteTrigger } from './SidebarHeader'
import type { WorkspaceController } from './useWorkspaceController'

type MenuItems = ComponentProps<typeof DropdownMenu>['items']

export function workspaceChoices(account: Account, session: WorkspaceController['session']): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  return account.accounts.flatMap((owner) =>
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
          if (!selected) session.mutate({ id: w.id, accountId: owner.id })
        },
      }
    }),
  )
}

function workspaceItems(account: Account, ctrl: WorkspaceController): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  return [
    ...workspaceChoices(account, ctrl.session),
    { kind: 'separator', id: 'sep-ws' },
    { id: 'create', icon: <Plus />, label: t('Create workspace'), action: ctrl.openCreateWorkspace },
    { id: 'add', icon: <UserPlus />, label: t('Add account'), action: () => ctrl.setModal('account') },
  ]
}

export function FactoryIconRail({ account, ctrl }: { account: Account; ctrl: WorkspaceController }) {
  const { t } = useTranslation('shell')
  const email = account.accounts[0].email
  const busy = ctrl.session.isPending
  return (
    <nav
      aria-label={t('Factories')}
      data-slot="factory-rail"
      className="factory-rail flex shrink-0 flex-col items-center justify-between border-r py-2"
    >
      <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto">
        <DropdownMenu
          label={t('Switch workspace')}
          title={account.workspace.name}
          variant="icon"
          side="right"
          align="start"
          disabled={busy}
          items={workspaceItems(account, ctrl)}
        >
          <Logo />
        </DropdownMenu>
        <span aria-hidden="true" className="w-5 shrink-0 border-b" />
        <Button
          variant="icon"
          aria-label={t('Home')}
          title={t('Home')}
          aria-pressed={!ctrl.factoryResolving && ctrl.activeFactoryId === 'all'}
          onClick={ctrl.selectHome}
        >
          <Home aria-hidden="true" />
        </Button>
        {ctrl.factories.map((bot) => {
          const envName = ctrl.envs.find((e) => e.id === bot.environmentId)?.name
          const label = envName ? `${bot.name} · ${envName}` : bot.name
          const monogram = ([...bot.name.trim()][0] ?? 'F').toUpperCase()
          return (
            <Button
              key={bot.id}
              variant="icon"
              aria-label={label}
              title={label}
              aria-pressed={ctrl.activeFactoryId === bot.id}
              onClick={() => ctrl.selectFactory(bot.id)}
            >
              <span
                aria-hidden="true"
                data-slot="factory-avatar"
                className="flex size-7 items-center justify-center rounded-md border bg-card text-xs font-semibold text-foreground"
              >
                {monogram}
              </span>
            </Button>
          )
        })}
        <Icon label={t('New factory')} action={() => ctrl.setModal('bot')}>
          <Plus aria-hidden="true" />
        </Icon>
      </div>
      <div className="flex w-full shrink-0 flex-col items-center gap-1.5 pt-2">
        <PaletteTrigger ctrl={ctrl} compact />
        <Button
          variant="icon"
          aria-label={t('Settings')}
          title={t('Settings')}
          aria-current={ctrl.active === 'settings' ? 'page' : undefined}
          onClick={() => void ctrl.select('settings')}
        >
          <Settings aria-hidden="true" />
        </Button>
        <DropdownMenu
          label={`${t('Account menu')}: ${email}`}
          title={email}
          variant="icon"
          side="right"
          align="end"
          disabled={busy}
          items={[
            {
              id: 'settings',
              icon: <Settings />,
              label: t('Settings'),
              action: () => void ctrl.select('settings'),
            },
            { kind: 'separator', id: 'sep-account' },
            {
              id: 'logout',
              icon: <LogOut />,
              label: t('Sign out', { ns: 'personal' }),
              destructive: true,
              action: () => ctrl.session.mutate(undefined),
            },
          ]}
        >
          <span
            aria-hidden="true"
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-xs font-medium text-foreground"
          >
            {email[0]?.toUpperCase()}
          </span>
        </DropdownMenu>
      </div>
    </nav>
  )
}
