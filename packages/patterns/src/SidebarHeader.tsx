import type { ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { UserWorkStatus } from '@mikka/client'
import { Button, DropdownMenu, KbdGroup } from '@mikka/ui'
import { Bot, SquarePen, ChevronDown, Command, Inbox, PanelLeft, Pencil, Plus, Search } from 'lucide-react'
import { Icon } from './controls'
import { shortcutHint } from './usePersonalPreferences'
import type { WorkspaceController } from './useWorkspaceController'
import { pages } from './commandRegistryBuilders'

export type StateFilter = 'all' | UserWorkStatus
type MenuItems = ComponentProps<typeof DropdownMenu>['items']
type NavPageId = (typeof pages)[number][0]

export const FACTORY_NAV_IDS: readonly NavPageId[] = ['threads', 'factory', 'automations']
export const HOME_NAV_IDS: readonly NavPageId[] = ['threads', 'automations']
const NAV_PAGE_MAP = new Map(pages.map((entry) => [entry[0], entry]))

function factoryItems(ctrl: WorkspaceController): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  return [
    {
      kind: 'group',
      id: 'factory-group',
      label: ctrl.workspaceName,
      items: [
        {
          kind: 'radio-group',
          id: 'factory-radio',
          value: ctrl.activeFactoryId,
          onValueChange: (next) => {
            if (next === 'all') ctrl.selectHome()
            else ctrl.selectFactory(next)
          },
          items: [
            { id: 'all', label: t('Home') },
            ...ctrl.factories.map((bot) => {
              const envName = ctrl.factories.some((f) => f.id !== bot.id && f.name === bot.name)
                ? ctrl.envs.find((e) => e.id === bot.environmentId)?.name
                : undefined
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
    ...(ctrl.activeFactoryBot
      ? [
          {
            id: 'rename-factory',
            icon: <Pencil />,
            label: t('Rename factory'),
            action: () => ctrl.setModal('factoryName'),
          },
        ]
      : []),
    { id: 'new-factory', icon: <Plus />, label: t('New factory'), action: () => ctrl.setModal('bot') },
  ]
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

export function pullStateLabels() {
  const t = i18n.getFixedT(null, 'shell')
  return {
    open: t('Open', { context: 'pr' }),
    draft: t('Draft'),
    merged: t('Merged'),
    closed: t('Closed'),
  }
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
      <Command aria-hidden="true" />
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

function InboxNavRow({ ctrl, pending }: { ctrl: WorkspaceController; pending: number }) {
  const { t } = useTranslation('shell')
  return (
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
  )
}

export function SidebarHeader({ ctrl, pending }: { ctrl: WorkspaceController; pending: number }) {
  const { t } = useTranslation('shell')
  const factoryBot = ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryBot
  const activeContextLabel = ctrl.factoryResolving
    ? t('Loading…', { ns: 'common' })
    : (factoryBot?.name ?? t('Home'))
  const isBotChatActive =
    !!factoryBot &&
    (ctrl.active === 'bot:' + factoryBot.id || (ctrl.active === 'home' && factoryBot.id === ctrl.homeBot?.id))
  const navIds = factoryBot ? FACTORY_NAV_IDS : HOME_NAV_IDS
  return (
    <>
      <div className="flex items-center min-h-11">
        <div className="min-w-0 flex-1">
          <DropdownMenu
            label={`${t('Switch factory')}: ${activeContextLabel}`}
            title={activeContextLabel}
            disabled={ctrl.session.isPending}
            items={factoryItems(ctrl)}
          >
            <span className="min-w-0 flex-1 truncate font-medium">{activeContextLabel}</span>
            <ChevronDown aria-hidden="true" />
          </DropdownMenu>
        </div>
        <Icon label={t('Search threads')} action={ctrl.openThreadsSearch}>
          <Search aria-hidden="true" />
        </Icon>
        {!ctrl.narrow && <SidebarToggle ctrl={ctrl} />}
      </div>
      <div className="mt-1 flex flex-col border-b pb-1">
        {factoryBot && (
          <Button
            variant="row"
            aria-current={isBotChatActive ? 'page' : undefined}
            onClick={() => void ctrl.select('bot:' + factoryBot.id)}
          >
            <Bot aria-hidden="true" />
            <span className="truncate">{t('Bot')}</span>
          </Button>
        )}
        {factoryBot && (
          <Button
            variant="row"
            aria-current={ctrl.active === 'new' || ctrl.active.startsWith('new:') ? 'page' : undefined}
            onClick={ctrl.createThread}
          >
            <SquarePen aria-hidden="true" />
            <span className="truncate">{t('New chat')}</span>
          </Button>
        )}
        <InboxNavRow ctrl={ctrl} pending={pending} />
        {navIds.map((id) => {
          const entry = NAV_PAGE_MAP.get(id)
          if (!entry) return null
          const [, title, Symbol] = entry
          return (
            <Button
              key={id}
              variant="row"
              title={t(title)}
              aria-label={t(title)}
              aria-current={
                ctrl.active === id || (id === 'threads' && ctrl.active === 'pulls') ? 'page' : undefined
              }
              onClick={() => void ctrl.select(id)}
            >
              <Symbol aria-hidden="true" />
              <span className="truncate">{t(title)}</span>
            </Button>
          )
        })}
      </div>
    </>
  )
}
