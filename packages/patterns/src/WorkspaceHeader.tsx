import { useTranslation } from 'react-i18next'
import { lazy, Suspense, type ReactNode } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { serverLink, type Account, type Bot, type Connection, type Detail } from '@mikka/client'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { Button, Input, Modal } from '@mikka/ui'
import { RefreshCw } from 'lucide-react'
import { CommandPalette } from './CommandPalette'
import { ConversationPanes } from './ConversationPanes'
import { CreateResource, Notice, type PersonalPreferencesController } from './controls'
import { ThreadScreen } from './ThreadScreen'
import { SEED_DRAFT, type TabState, type WorkspaceController } from './useWorkspaceController'
import type { Drafts } from './workspaceDrafts'
import { SidebarToggle } from './SidebarHeader'
import { WorkspaceTabBar } from './WorkspaceTabBar'
import { isWorkAreaAccessDenied } from './workAreaModel'

const RenameFactory = lazy(() => import('./RenameFactory'))

export function WorkspaceConversation({
  visible,
  scope,
  account,
  drafts,
  ctrl,
}: {
  visible: boolean
  scope: string
  account: Account
  drafts: Drafts
  ctrl: WorkspaceController
}) {
  const { t } = useTranslation('shell')
  function conversation(key: string) {
    return (
      <ThreadScreen
        key={key}
        scope={scope}
        account={account}
        bot={key === ctrl.chatKey ? ctrl.bot : undefined}
        bots={ctrl.list}
        threadId={key.startsWith('thread:') ? key.slice(7) : undefined}
        draft={drafts[key] ?? SEED_DRAFT}
        update={ctrl.edit(key)}
      />
    )
  }
  const active = visible && (ctrl.bot || ctrl.threadId) ? ctrl.chatKey : undefined
  const owners = new Set(ctrl.workAreas.owners)
  if (active) owners.add(active)

  return (
    <>
      {[...owners].map((owner) => {
        const threadId = owner.startsWith('thread:') ? owner.slice(7) : undefined
        const bot = ctrl.bots.data?.find((item) => 'bot:' + item.id === owner)
        if (!threadId && (!bot || isWorkAreaAccessDenied(ctrl.bots.error))) return null
        return (
          <ConversationPanes
            key={owner}
            owner={owner}
            active={owner === active}
            workAreas={ctrl.workAreas}
            account={account}
            scope={scope}
            workspaceId={account.workspace.id}
            bot={bot}
            threadId={threadId}
            inspectPull={ctrl.inspectPull}
            environments={ctrl.envs}
            narrow={ctrl.narrow}
            open={ctrl.select}
            commandBridge={ctrl.paneCommands}
            conversation={conversation}
          />
        )
      })}
      {visible &&
        !active &&
        !ctrl.bots.error &&
        (ctrl.bots.isPending ? (
          <p role="status" className="m-auto">
            {t('Loading Bot…')}
          </p>
        ) : (
          conversation(ctrl.chatKey)
        ))}
    </>
  )
}

export function LogoutForm({ form }: { form: WorkspaceController['logoutForm'] }) {
  const signInBase = useRouter().basepath.replace(/\/$/, '')
  return (
    <form ref={form} method="post" hidden>
      <Input type="hidden" name="callbackURL" value={serverLink(signInBase + '/sign-in?login=1')} />
    </form>
  )
}

export function LiveUpdateNotice({ scope, connection }: { scope: string; connection: Connection }) {
  const { t } = useTranslation('shell')
  const client = useQueryClient()
  if (connection === 'connected' || connection === 'connecting') return null
  return (
    <div role="status" className="flex justify-center items-center gap-2 text-xs text-muted-foreground">
      {connection === 'offline' ? t('Connection lost. Reconnecting…') : t('Live updates are unavailable')}
      <Button onClick={() => void client.invalidateQueries({ queryKey: [scope] })}>
        <RefreshCw />
        {t('Refresh')}
      </Button>
    </div>
  )
}

export function WorkspaceHeader({
  scope,
  ctrl,
  trailing,
}: {
  scope: string
  ctrl: WorkspaceController
  trailing?: ReactNode
}) {
  const { tabs, active, recent, replace } = ctrl
  return (
    <>
      <header className="flex h-10 pointer-coarse:h-11 shrink-0 items-center gap-1.5 px-2">
        {(ctrl.narrow || !ctrl.sidebar) && <SidebarToggle ctrl={ctrl} />}
        <WorkspaceTabBar
          active={active}
          tabs={tabs}
          replace={replace}
          recent={recent}
          select={(view) => void ctrl.selectTab(view)}
          title={ctrl.title}
        />
        {trailing}
      </header>
      {ctrl.workAreas.confirmation}
      <LiveUpdateNotice scope={scope} connection={ctrl.connection} />
      <LogoutForm form={ctrl.logoutForm} />
      {ctrl.modal !== 'workspace' && <Notice error={ctrl.session.error} />}
      <Notice error={ctrl.bots.error} retry={ctrl.bots.refetch} />
      <Notice error={ctrl.environments.error} retry={ctrl.environments.refetch} />
    </>
  )
}

type WorkspaceModalsProps = {
  scope: string
  preferences: PersonalPreferencesController
  tabState: TabState
  ctrl: WorkspaceController
  nav: ReactNode
  account: Account
}

function WorkspacePaletteModal({
  scope,
  preferences,
  ctrl,
}: {
  scope: string
  preferences: PersonalPreferencesController
  ctrl: WorkspaceController
}) {
  const threadDetail = ctrl.threadId
    ? ctrl.client.getQueryData<Detail>([scope, 'thread', ctrl.threadId])
    : undefined
  const hasPane = Boolean(ctrl.paneCommands.current.toggleInspector)
  const canStop = Boolean(ctrl.paneCommands.current.stopActive)
  const activeThread = ctrl.threadId
    ? {
        canStop,
        hasRuns: Boolean(threadDetail?.thread.latestRunId),
      }
    : ctrl.bot
      ? { canStop, hasRuns: false }
      : undefined
  return (
    <CommandPalette
      key={ctrl.activeFactoryId}
      botId={ctrl.activeFactoryBot?.id}
      workspace={ctrl.workspace}
      scope={scope}
      bots={ctrl.factories}
      tabs={ctrl.tabs.map((id) => ({ id, label: ctrl.title(id) }))}
      shortcuts={ctrl.shortcuts}
      dark={preferences.theme === 'dark' || (preferences.theme === 'system' && preferences.dark)}
      diffView={preferences.diffView}
      activeThread={activeThread}
      close={ctrl.close}
      createThread={() => ctrl.createThread()}
      toggleSidebar={ctrl.toggleSidebar}
      toggleInspector={hasPane ? () => ctrl.paneCommands.current.toggleInspector?.() : undefined}
      selectInspectorTab={
        ctrl.threadId && hasPane ? (tab) => ctrl.paneCommands.current.selectInspectorTab?.(tab) : undefined
      }
      stopThread={canStop ? () => ctrl.paneCommands.current.stopActive?.() : undefined}
      copyThreadLink={ctrl.threadId ? ctrl.copyCurrentUrl : undefined}
      toggleDiffView={ctrl.threadId ? ctrl.toggleDiffView : undefined}
      closeTab={() => ctrl.runMenu({ type: 'tab.close' })}
      nextTab={() => ctrl.runMenu({ type: 'tab.next' })}
      previousTab={() => ctrl.runMenu({ type: 'tab.previous' })}
      toggleTheme={ctrl.toggleTheme}
      openSettings={() => void ctrl.select('settings')}
      openView={ctrl.select}
      selectTab={ctrl.selectTab}
      selectFactory={ctrl.selectFactory}
      openSettingsSection={ctrl.openSettingsSection}
    />
  )
}

export function WorkspaceModals({ account, scope, preferences, tabState, ctrl, nav }: WorkspaceModalsProps) {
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
      {ctrl.modal === 'palette' && !ctrl.factoryResolving && (
        <WorkspacePaletteModal scope={scope} preferences={preferences} ctrl={ctrl} />
      )}
      {ctrl.modal === 'nav' && (
        <Modal closeLabel={t('Close')} title={t('Workspace navigation')} side="left" close={ctrl.close}>
          {nav}
        </Modal>
      )}
      {ctrl.modal === 'factoryName' && ctrl.activeFactoryBot && (
        <Suspense fallback={null}>
          <RenameFactory
            key={ctrl.activeFactoryBot.id}
            scope={scope}
            workspace={account.workspace}
            factory={ctrl.activeFactoryBot}
            close={ctrl.close}
          />
        </Suspense>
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
          key={scope + ':' + ctrl.modal}
          kind={ctrl.modal}
          workspace={ctrl.workspace}
          environments={ctrl.environments}
          close={ctrl.close}
          created={(created) => {
            if (created) {
              ctrl.client.setQueryData<Bot[]>([scope, 'bots'], (prev) =>
                prev ? (prev.some((b) => b.id === created.id) ? prev : [...prev, created]) : [created],
              )
            }
            void ctrl.client.invalidateQueries({ queryKey: [scope, 'bots'] })
            void ctrl.client.invalidateQueries({ queryKey: [scope, 'environments'] })
          }}
          done={(created) => {
            if (created) ctrl.selectFactory(created.id)
            else ctrl.close()
          }}
        />
      )}
    </>
  )
}
