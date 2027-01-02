import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useCallback, type ReactNode } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { serverLink, type Account, type Bot, type Connection, type Detail } from '@mikka/client'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { Button, Input, Modal } from '@mikka/ui'
import { RefreshCw } from 'lucide-react'
import type { Draft } from './Composer'
import { ConversationPanes } from './ConversationPanes'
import { Notice, type PersonalPreferencesController } from './controls'
import { resolveTabLabels } from './desktopMenuCommands'
import { ThreadScreen } from './ThreadScreen'
import type { TabState, WorkspaceController } from './useWorkspaceController'
import { useDraft, useDraftTabTitlesKey, type DraftStore } from './workspaceDrafts'
import { SidebarToggle } from './SidebarHeader'
import { WorkspaceTabBar } from './WorkspaceTabBar'
import { isWorkAreaAccessDenied } from './workAreaModel'

const RenameFactory = lazy(() => import('./RenameFactory'))
const CommandPalette = lazy(() => import('./CommandPalette').then((m) => ({ default: m.CommandPalette })))
const CreateResource = lazy(() => import('./CreateResource'))
const CreateWorkspaceModal = lazy(() => import('./CreateWorkspaceModal'))

function useWorkspaceTabLabels(scope: string, ctrl: WorkspaceController) {
  useDraftTabTitlesKey(ctrl.draftStore, ctrl.tabs)
  return resolveTabLabels(
    ctrl.tabs,
    ctrl.draftStore.getAll(),
    ctrl.homeFactory,
    ctrl.factories,
    scope,
    ctrl.client,
  )
}

function BoundThreadScreen({
  draftKey,
  draftStore,
  scope,
  account,
  bot,
  bots,
  threadId,
}: {
  draftKey: string
  draftStore: DraftStore
  scope: string
  account: Account
  bot?: Bot
  bots: Bot[]
  threadId?: string
}) {
  const draft = useDraft(draftStore, draftKey)
  const update = useCallback(
    (patch: Partial<Draft>, completedId?: string) => draftStore.update(draftKey, patch, completedId),
    [draftStore, draftKey],
  )
  return (
    <ThreadScreen
      scope={scope}
      account={account}
      bot={bot}
      bots={bots}
      threadId={threadId}
      draft={draft}
      update={update}
    />
  )
}

export function WorkspaceConversation({
  visible,
  scope,
  account,
  ctrl,
}: {
  visible: boolean
  scope: string
  account: Account
  ctrl: WorkspaceController
}) {
  const { t } = useTranslation('shell')
  function conversation(key: string) {
    return (
      <BoundThreadScreen
        key={key}
        draftKey={key}
        draftStore={ctrl.draftStore}
        scope={scope}
        account={account}
        bot={key === ctrl.chatKey ? ctrl.bot : undefined}
        bots={ctrl.list}
        threadId={key.startsWith('thread:') ? key.slice(7) : undefined}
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

function WorkspaceHeaderTabs({ scope, ctrl }: { scope: string; ctrl: WorkspaceController }) {
  const labels = useWorkspaceTabLabels(scope, ctrl)
  return (
    <WorkspaceTabBar
      active={ctrl.active}
      replace={ctrl.replace}
      recent={ctrl.recent}
      select={(view) => void ctrl.selectTab(view)}
      labels={labels}
      factories={ctrl.factories}
    />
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
  return (
    <>
      <header className="flex h-10 pointer-coarse:h-11 shrink-0 items-center gap-1.5 px-2">
        {(ctrl.narrow || !ctrl.sidebar) && <SidebarToggle ctrl={ctrl} />}
        <WorkspaceHeaderTabs scope={scope} ctrl={ctrl} />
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
  const tabLabels = useWorkspaceTabLabels(scope, ctrl)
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
      tabs={tabLabels}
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
        <Suspense fallback={null}>
          <WorkspacePaletteModal scope={scope} preferences={preferences} ctrl={ctrl} />
        </Suspense>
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
        <Suspense fallback={null}>
          <CreateWorkspaceModal session={ctrl.session} close={ctrl.close} />
        </Suspense>
      )}
      {(ctrl.modal === 'environment' || ctrl.modal === 'bot') && (
        <Suspense fallback={null}>
          <CreateResource
            key={scope + ':' + ctrl.modal}
            kind={ctrl.modal}
            scope={scope}
            workspace={ctrl.workspace}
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
        </Suspense>
      )}
    </>
  )
}
