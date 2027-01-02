import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import { lazy, Suspense, useCallback, useState } from 'react'
import { useLocation } from '@tanstack/react-router'
import type { BlueprintThreadReturn } from './BlueprintLayout'
import type { Account } from '@mikka/client'
import { LOADING_FALLBACK } from './AuthControls'
import type { Draft } from './Composer'
import { Notice, type PersonalPreferencesController } from './controls'
import type { ScheduleActions, TabState, WorkspaceController } from './useWorkspaceController'
import { useDraft } from './workspaceDrafts'
import { LinkedThread } from './WorkspaceLink'
import { WorkspaceConversation } from './WorkspaceHeader'

const EnvironmentList = lazy(() => import('./EnvironmentList').then((m) => ({ default: m.EnvironmentList })))
const NewThread = lazy(() => import('./NewThread').then((m) => ({ default: m.NewThread })))
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })))
const Inbox = lazy(() => import('./Inbox'))
const Directory = lazy(() => import('./Directory').then((m) => ({ default: m.Directory })))
const Planning = lazy(() => import('./Planning').then((m) => ({ default: m.Planning })))
const FactoryBlueprintView = lazy(() => import('./FactoryBlueprintView'))

type ShellWorkspaceProps = {
  scope: string
  account: Account
  ctrl: WorkspaceController
}

function WorkspaceSettings({
  scope,
  account,
  ctrl,
  preferences,
  tabState,
}: ShellWorkspaceProps & {
  preferences: PersonalPreferencesController
  tabState: TabState
}) {
  return (
    <Suspense fallback={LOADING_FALLBACK}>
      <Settings
        key={ctrl.activeFactoryId}
        selectSection={ctrl.openSettingsSection}
        account={account}
        scope={scope}
        preferences={preferences}
        initialSection={tabState.settingsSection}
        initialWorker={tabState.settingsWorker}
        factory={ctrl.factoryResolving ? undefined : ctrl.activeFactoryBot}
        bots={ctrl.list}
        environments={ctrl.envs}
        create={() => ctrl.setModal('environment')}
        createBot={() => ctrl.setModal('bot')}
        switchTo={(id, accountId) => ctrl.session.mutate({ id, accountId })}
        createWorkspace={ctrl.openCreateWorkspace}
        addAccount={() => ctrl.setModal('account')}
        signOut={() => ctrl.session.mutate(undefined)}
      />
    </Suspense>
  )
}

function WorkspaceEnvironments({ scope, account, ctrl }: ShellWorkspaceProps) {
  return (
    <div className="capy-scroll h-full">
      <div className="mx-auto max-w-3xl px-6">
        <Suspense fallback={LOADING_FALLBACK}>
          <EnvironmentList
            environments={ctrl.envs}
            create={() => ctrl.setModal('environment')}
            scope={scope}
            workspaceId={account.workspace.id}
          />
        </Suspense>
      </div>
    </div>
  )
}

function WorkspaceNewThread({ scope, account, ctrl }: ShellWorkspaceProps) {
  const draftKey = ctrl.chatKey
  const draft = useDraft(ctrl.draftStore, draftKey)
  const update = useCallback(
    (patch: Partial<Draft>, completedId?: string) => ctrl.draftStore.update(draftKey, patch, completedId),
    [ctrl.draftStore, draftKey],
  )
  return (
    <Suspense fallback={LOADING_FALLBACK}>
      <NewThread
        key={ctrl.active}
        account={account}
        scope={scope}
        environments={ctrl.envs}
        activeFactory={ctrl.activeFactoryBot}
        openSettings={ctrl.openSettingsSection}
        draftKey={ctrl.active}
        selectFactory={ctrl.changeDraftFactory}
        factories={ctrl.factories}
        createFactory={() => ctrl.setModal('bot')}
        editor={{ draft, update, open: ctrl.select }}
      />
    </Suspense>
  )
}

type WorkspaceScreenProps = ShellWorkspaceProps & {
  preferences: PersonalPreferencesController
  scheduleActions: ScheduleActions
  tabState: TabState
}

export function WorkspaceScreen(props: WorkspaceScreenProps) {
  const { scope, account, ctrl } = props
  const page = useWorkspacePage(props)
  return (
    <>
      <WorkspaceConversation scope={scope} account={account} ctrl={ctrl} visible={page === null} />
      {page}
    </>
  )
}

function MissingFactory({ home }: { home: () => void }) {
  const { t } = useTranslation('shell')
  return (
    <div className="m-auto flex flex-col gap-2">
      <p role="alert">{t('This factory is unavailable.')}</p>
      <Button variant="outline" onClick={home}>
        {t('Home')}
      </Button>
    </div>
  )
}

function useWorkspacePage({
  scope,
  account,
  preferences,
  scheduleActions,
  tabState,
  ctrl,
}: WorkspaceScreenProps) {
  const { active } = ctrl
  const entry = useLocation({ select: (location) => location.state.__TSR_key })
  const [lastThread, setLastThread] = useState<{ key: string; snapshot: BlueprintThreadReturn }>()
  const key = scope + ':' + ctrl.activeFactoryId + ':' + entry
  if (tabState.resource?.directoryId)
    return <LinkedThread scope={scope} directoryId={tabState.resource.directoryId} />
  if (tabState.target.issue && tabState.target.task.isError)
    return <Notice error={tabState.target.task.error} retry={tabState.target.task.refetch} />
  if (ctrl.factoryMissing) return <MissingFactory home={ctrl.selectHome} />
  if (active === 'settings')
    return (
      <WorkspaceSettings
        scope={scope}
        account={account}
        ctrl={ctrl}
        preferences={preferences}
        tabState={tabState}
      />
    )
  if (
    ctrl.factoryResolving &&
    (['factory', 'inbox', 'tasks', 'automations', 'new'].includes(active) || active.startsWith('new:'))
  )
    return LOADING_FALLBACK
  if (active === 'new' || active.startsWith('new:'))
    return <WorkspaceNewThread scope={scope} account={account} ctrl={ctrl} />
  if (active === 'tasks' || active === 'automations')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Planning
          key={active}
          factory={ctrl.activeFactoryBot}
          account={account}
          scope={scope}
          environments={ctrl.envs}
          open={ctrl.select}
          bots={ctrl.list}
          automation={active === 'automations' ? scheduleActions : undefined}
        />
      </Suspense>
    )
  if (active === 'threads' || active === 'pulls')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Directory
          scope={scope}
          pulls={active === 'pulls'}
          open={ctrl.select}
          activeFactory={ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryBot}
          bots={ctrl.factories}
          focusSearchSeq={ctrl.threadsSearchFocusSeq}
          onSearchFocused={ctrl.clearThreadsSearchFocus}
          ready={!ctrl.factoryResolving}
          onClearFactory={ctrl.activeFactoryId === 'all' ? undefined : () => ctrl.openAll(active)}
        />
      </Suspense>
    )
  if (active === 'environments') return <WorkspaceEnvironments scope={scope} account={account} ctrl={ctrl} />
  if (active === 'inbox' || active === 'suggestions')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <Inbox
          scope={scope}
          workspace={ctrl.workspace}
          account={account}
          open={ctrl.select}
          botId={ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryId}
          suggestions={active === 'suggestions'}
        />
      </Suspense>
    )
  if (active === 'factory')
    return (
      <Suspense fallback={LOADING_FALLBACK}>
        <FactoryBlueprintView
          key={ctrl.activeFactoryId}
          threadHistory={{
            previous: lastThread?.key === key ? lastThread.snapshot : undefined,
            remember: (snapshot) => setLastThread({ key, snapshot }),
          }}
          botId={ctrl.activeFactoryId === 'all' ? undefined : ctrl.activeFactoryId}
          scope={scope}
          workspaceId={ctrl.workspace}
          open={ctrl.select}
          openWorkers={(id) => ctrl.openSettingsSection('workers', id)}
        />
      </Suspense>
    )
  return null
}
