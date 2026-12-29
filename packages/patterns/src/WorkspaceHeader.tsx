import { useTranslation } from 'react-i18next'
import { Suspense, useState, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { isDesktop } from '@mikka/client'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { Button, Input, Modal } from '@mikka/ui'
import { RefreshCw } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { CreateResource, Notice, type PersonalPreferencesController } from './controls'
import type { TabState, WorkspaceController } from './useWorkspaceController'
import { PaletteTrigger, SidebarToggle } from './SidebarHeader'
import { WorkspaceTabBar } from './WorkspaceTabBar'

export function WorkspaceHeader({
  scope,
  tabState,
  ctrl,
  trailing,
}: {
  scope: string
  tabState: TabState
  ctrl: WorkspaceController
  trailing?: ReactNode
}) {
  const { t } = useTranslation('shell')
  // Selecting a draft in the strip must keep the tab and its keyboard focus mounted.
  const [keepTabs, setKeepTabs] = useState(false)
  const compact =
    !keepTabs &&
    !ctrl.narrow &&
    ctrl.sidebar &&
    !isDesktop() &&
    ctrl.active === 'new' &&
    !tabState.recent &&
    tabState.tabs.every((id) => id === 'home' || id === 'new')
  return (
    <>
      {!compact ? (
        <header className="flex h-10 pointer-coarse:h-11 shrink-0 items-center gap-1 pr-2">
          {(ctrl.narrow || !ctrl.sidebar) && <SidebarToggle ctrl={ctrl} />}
          <WorkspaceTabBar
            active={ctrl.active}
            tabs={tabState.tabs}
            replace={tabState.replace}
            recent={tabState.recent}
            select={(view) => {
              if (view === 'new') setKeepTabs(true)
              void ctrl.select(view)
            }}
            title={ctrl.title}
            add={() => ctrl.createThread()}
          />
          {trailing}
          {!ctrl.narrow && !ctrl.sidebar && <PaletteTrigger ctrl={ctrl} />}
        </header>
      ) : (
        trailing && (
          <div className="flex shrink-0 items-center justify-end px-2 pt-2 empty:hidden">{trailing}</div>
        )
      )}
      {ctrl.connection !== 'connected' && ctrl.connection !== 'connecting' && (
        <div role="status" className="flex justify-center items-center gap-2 text-xs text-muted-foreground">
          {ctrl.connection === 'offline'
            ? t('Connection lost. Reconnecting…')
            : t('Live updates are unavailable')}
          <Button onClick={() => void ctrl.client.invalidateQueries({ queryKey: [scope] })}>
            <RefreshCw />
            {t('Refresh')}
          </Button>
        </div>
      )}
      <form ref={ctrl.logoutForm} method="post" hidden>
        <Input type="hidden" name="callbackURL" value={location.origin + '/mikka/sign-in?login=1'} />
      </form>
      {ctrl.modal !== 'workspace' && <Notice error={ctrl.session.error} />}
      <Notice error={ctrl.bots.error} retry={ctrl.bots.refetch} />
      <Notice error={ctrl.environments.error} retry={ctrl.environments.refetch} />
    </>
  )
}

export function WorkspaceModals({
  scope,
  preferences,
  tabState,
  ctrl,
  nav,
}: {
  scope: string
  preferences: PersonalPreferencesController
  tabState: TabState
  ctrl: WorkspaceController
  nav: ReactNode
}) {
  const { t } = useTranslation('shell')
  const navigate = useNavigate()
  const artifact = tabState.resource?.artifact
  return (
    <>
      {artifact && (
        <Suspense fallback={<p role="status">{t('Opening file…')}</p>}>
          <ArtifactDetailDrawer
            key={artifact}
            scope={scope}
            artifactId={artifact}
            close={() => void navigate({ to: '/', search: { view: ctrl.active }, replace: true })}
          />
        </Suspense>
      )}
      {ctrl.modal === 'palette' && (
        <CommandPalette
          workspace={ctrl.workspace}
          scope={scope}
          bots={ctrl.list}
          tabs={tabState.tabs.map((id) => ({ id, label: ctrl.title(id) }))}
          shortcuts={ctrl.shortcuts}
          dark={preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark)}
          close={ctrl.close}
          createThread={() => ctrl.createThread()}
          toggleSidebar={ctrl.toggleSidebar}
          toggleTheme={ctrl.toggleTheme}
          openSettings={() => void ctrl.select('settings')}
          openView={ctrl.select}
          openSettingsSection={ctrl.openSettingsSection}
        />
      )}
      {ctrl.modal === 'nav' && (
        <Modal closeLabel={t('Close')} title={t('Workspace navigation')} side="left" close={ctrl.close}>
          {nav}
        </Modal>
      )}
      {ctrl.modal === 'workspace' && (
        <Modal closeLabel={t('Close')} title={t('Create workspace')} close={ctrl.close}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name')).trim()
              if (name && !ctrl.session.isPending) ctrl.session.mutate({ name, key: ctrl.workspaceIntentKey })
            }}
          >
            <label className="grid gap-2">
              {t('Workspace name')}
              <Input
                name="name"
                required
                maxLength={120}
                disabled={ctrl.session.isPending}
                onChange={() => {
                  ctrl.setWorkspaceIntentKey(crypto.randomUUID())
                  ctrl.session.reset()
                }}
              />
            </label>
            <Notice error={ctrl.session.error} />
            <Button variant="primary" type="submit" disabled={ctrl.session.isPending}>
              {t('Create')}
            </Button>
          </form>
        </Modal>
      )}
      {(ctrl.modal === 'environment' || ctrl.modal === 'bot') && (
        <CreateResource
          kind={ctrl.modal}
          workspace={ctrl.workspace}
          environments={ctrl.envs}
          close={ctrl.close}
          done={(botId) => {
            void ctrl.client.invalidateQueries({ queryKey: [scope, 'bots'] })
            void ctrl.client.invalidateQueries({ queryKey: [scope, 'environments'] })
            ctrl.close()
            if (botId) ctrl.select('bot:' + botId)
          }}
        />
      )}
    </>
  )
}
