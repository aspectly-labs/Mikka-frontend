import { Suspense, type ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { Button, Input, KbdGroup, Modal } from '@mikka/ui'
import { PanelLeft, RefreshCw, Search } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { CreateResource, Icon, Notice, type PersonalPreferencesController } from './controls'
import type { TabState, WorkspaceController } from './useWorkspaceController'
import { shortcutHint } from './usePersonalPreferences'
import { WorkspaceTabBar } from './WorkspaceTabBar'

export function WorkspaceHeader({
  scope,
  tabState,
  ctrl,
}: {
  scope: string
  tabState: TabState
  ctrl: WorkspaceController
}) {
  const binding = ctrl.shortcuts['search.open']
  const search = binding ? shortcutHint(binding) : undefined
  return (
    <>
      <header className="flex h-10 pointer-coarse:h-11 shrink-0 items-center bg-sidebar sm:px-1 sm:gap-0.5 border-b">
        <Icon label="工作区导航" action={ctrl.toggleSidebar}>
          <PanelLeft />
        </Icon>
        <WorkspaceTabBar
          active={ctrl.active}
          tabs={tabState.tabs}
          replace={tabState.replace}
          recent={tabState.recent}
          select={ctrl.select}
          title={ctrl.title}
          add={() => ctrl.select('new:' + crypto.randomUUID())}
        />
        <div className="hidden shrink-0 pointer-coarse:hidden md:flex">
          <Button
            variant="ghost"
            aria-label="命令面板"
            title="命令面板"
            aria-keyshortcuts={search?.aria}
            onClick={() => ctrl.setModal('palette')}
          >
            <Search aria-hidden="true" />
            {search && <KbdGroup keys={search.labels} aria-hidden />}
          </Button>
        </div>
      </header>
      {ctrl.connection !== 'connected' && ctrl.connection !== 'connecting' && (
        <div role="status" className="flex justify-center items-center gap-2 text-xs text-muted-foreground">
          {ctrl.connection === 'offline' ? '连接中断，正在重连' : '实时更新暂不可用'}
          <Button onClick={() => void ctrl.client.invalidateQueries({ queryKey: [scope] })}>
            <RefreshCw />
            刷新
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
  const navigate = useNavigate()
  const artifact = tabState.resource?.artifact
  return (
    <>
      {artifact && (
        <Suspense fallback={<p role="status">正在打开文件…</p>}>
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
        <Modal title="工作区导航" side="left" close={ctrl.close}>
          {nav}
        </Modal>
      )}
      {ctrl.modal === 'workspace' && (
        <Modal title="创建工作区" close={ctrl.close}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name')).trim()
              if (name && !ctrl.session.isPending) ctrl.session.mutate({ name, key: ctrl.workspaceIntentKey })
            }}
          >
            <label className="grid gap-2">
              工作区名称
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
              创建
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
