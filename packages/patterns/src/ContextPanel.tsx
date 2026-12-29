import { factoryDirectoryFilters } from './directoryProjection'
import { useTranslation } from 'react-i18next'
import {
  lazy,
  Suspense,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Bot, Chat, Detail, Environment } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ChevronRight, GitPullRequest, MessagesSquare } from 'lucide-react'
import { ConfirmActionModal, Notice, ThreadLink, useDirectory, type OpenView } from './controls'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import { ArtifactSummaryList, type ArtifactListRow } from './InspectorFilesTab'
import { WorkerStepPane } from './WorkerStepPane'
import { ThreadInspectorTabs } from './ThreadInspectorTabs'
import { closingWorkAreaEdits, isWorkAreaAccessDenied, type WorkAreaCloseAction } from './workAreaModel'
import {
  INSPECTOR_TAB_ID,
  WorkAreaTabs,
  artifactToWorkAreaTab,
  fileToWorkAreaTab,
  useWorkAreaState,
  type WorkAreaFileEntry,
  type WorkAreaTab,
} from './WorkAreaTabs'

const WorkAreaArtifactPane = lazy(() => import('./WorkAreaArtifactPane'))

export {
  DiffViewPresentation,
  threadFileStatusLabel,
  toSplitDiffRows,
  type DiffHunk,
  type DiffLine,
  type DiffLineKind,
  type ParsedDiffFile,
  type SplitDiffRow,
} from './DiffViewer'
export { formatUptime, resolveSandboxLifecycleAction, threadMachineStateLabel } from './SandboxInspector'
export {
  changedFilesToDiffFiles,
  changedFileToDiffFile,
  extractStandaloneDiffChunks,
  extractThreadDiffs,
  parseUnifiedDiff,
  splitTextAndDiffs,
} from './diffParsing'
export { DiffViewSection, observeDiffView, readDocumentDiffView, useDiffView } from './InspectorDiffTab'
export { summarizeThreadGitStatus, type ThreadGitStatusSummary } from './InspectorFilesTab'
export { pullState } from './InspectorPullsTab'

function WorkspaceLinks({
  scope,
  botId,
  open,
  pulls,
}: {
  scope: string
  botId: string
  open: OpenView
  pulls: boolean
}) {
  const { t } = useTranslation('shell')
  const filters = pulls
    ? { search: '', state: 'all', pullState: 'open', botId }
    : factoryDirectoryFilters(botId)
  const { query: list } = useDirectory(scope, filters)
  const rows = (list.data ?? [])
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.workStatus === 'needs_you'))
    .slice(0, 4)
  return (
    <section className="flex flex-col gap-1">
      <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
        {pulls ? <GitPullRequest aria-hidden="true" /> : <MessagesSquare aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-medium">{pulls ? t('Open PRs') : t('Needs you')}</span>
        <span className="text-muted-foreground">
          <ChevronRight aria-hidden="true" />
        </span>
      </Button>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="pl-9 pt-1 pb-2 text-xs text-muted-foreground">
          {pulls ? t('No open PRs') : t('No threads waiting for a reply')}
        </p>
      )}
      {list.isSuccess &&
        rows.map((item) => (
          <ThreadLink
            key={item.directoryId}
            item={item}
            open={pulls ? () => open({ threadId: item.threadId, inspectPull: true }) : open}
          >
            <span className="truncate">
              {pulls ? item.pulls?.find((p) => p.state === 'open')?.title || item.title : item.title}
            </span>
          </ThreadLink>
        ))}
      {list.hasNextPage && rows.length < 4 && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          {t('Load more')}
        </Button>
      )}
    </section>
  )
}

function BotSummarySection({
  botId,
  scope,
  open,
  env,
  chat,
  onSelectArtifact,
}: {
  scope: string
  open: OpenView
  botId: string
  env?: Environment
  chat: { error: unknown; data?: Chat }
  onSelectArtifact: (artifact: ArtifactListRow) => void
}) {
  const { t } = useTranslation('shell')
  const artifacts = !chat.error && chat.data ? Object.values(chat.data.artifacts) : []
  return (
    <>
      <WorkspaceLinks botId={botId} scope={scope} open={open} pulls={false} />
      <WorkspaceLinks botId={botId} scope={scope} open={open} pulls />
      {env && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Environment')}</h3>
          <div className="flex flex-col gap-1 rounded-lg border bg-card p-3">
            <p className="font-medium wrap-anywhere">{env.name}</p>
            {env.repositoryKeys.map((repo) => (
              <p key={repo} className="text-xs text-muted-foreground break-all">
                {formatRepositoryLabel(repo)}
              </p>
            ))}
          </div>
        </section>
      )}
      {artifacts.length > 0 && (
        <section data-slot="bot-artifacts" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Artifacts')}</h3>
          <ArtifactSummaryList
            scope={scope}
            resetKey={scope + ':' + (chat.data?.botId ?? '')}
            items={artifacts}
            slot="bot-artifacts-list"
            onSelectArtifact={onSelectArtifact}
          />
        </section>
      )}
    </>
  )
}

// The responsive layout can replace its whole panel. Keep the editor owners above it
// and subscribe to the current tab only from the visible panel.
function createArtifactView() {
  let view: ReactNode = null
  const listeners = new Set<() => void>()
  return {
    read: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    show(next: ReactNode) {
      view = next
      for (const listener of listeners) listener()
    },
  }
}

export function useContextPanelState(scope: string, visible: boolean, threadId?: string, bot?: Bot) {
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const isThreadInspector = Boolean(threadId && !history.error && history.data)
  const source = threadId ? history : chat
  const denied = isWorkAreaAccessDenied(source.error)

  const [workArea, dispatchWorkArea] = useWorkAreaState(
    JSON.stringify(
      threadId
        ? [scope, 'thread', threadId, denied, history.data?.thread.ownedByCurrentUser]
        : [scope, 'bot', bot?.id, denied],
    ),
    visible,
  )
  const activeWorkAreaTab =
    workArea.activeId === INSPECTOR_TAB_ID
      ? null
      : (workArea.tabs.find((tab) => tab.id === workArea.activeId) ?? null)
  const artifactView = useMemo(createArtifactView, [workArea.resetKey])
  return {
    chat,
    history,
    isThreadInspector,
    workArea,
    dispatchWorkArea,
    activeWorkAreaTab,
    artifactView,
    activeArtifact:
      visible && source.isSuccess && activeWorkAreaTab?.kind === 'artifact' ? activeWorkAreaTab : null,
  }
}

type PanelState = ReturnType<typeof useContextPanelState>

export function WorkAreaArtifacts({ scope, state }: { scope: string; state: PanelState }) {
  const { workArea, activeArtifact, artifactView } = state
  return workArea.tabs.map(
    (tab) =>
      tab.kind === 'artifact' && (
        <Suspense key={tab.id} fallback={null}>
          <WorkAreaArtifactPane
            scope={scope}
            tab={tab}
            dispatch={state.dispatchWorkArea}
            show={tab === activeArtifact ? artifactView.show : undefined}
          />
        </Suspense>
      ),
  )
}

function ActiveArtifact({ view }: { view: PanelState['artifactView'] }) {
  const { t } = useTranslation('inspector')
  const body = useSyncExternalStore(view.subscribe, view.read)
  return (
    body ?? (
      <p role="status" className="text-xs text-muted-foreground">
        {t('Loading…')}
      </p>
    )
  )
}

function focusPanelSelection(panel: RefObject<HTMLElement | null>) {
  requestAnimationFrame(() => {
    const current = panel.current?.querySelector<HTMLElement>(
      '[data-slot="work-area-tab"] [aria-current="page"], [role="tab"][aria-selected="true"]',
    )
    const target = current ?? panel.current
    target?.focus({ preventScroll: true })
  })
}

function WorkAreaTabControls({ state, panel }: { state: PanelState; panel: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation('inspector')
  const { workArea, dispatchWorkArea } = state
  const [pending, setPending] = useState<WorkAreaCloseAction | null>(null)
  const drafts = pending ? closingWorkAreaEdits(workArea.tabs, pending) : []
  if (pending && !drafts.length) setPending(null)

  function finish(action: WorkAreaCloseAction | null) {
    setPending(null)
    if (action) dispatchWorkArea(action)
    focusPanelSelection(panel)
  }

  function requestClose(action: WorkAreaCloseAction) {
    const edits = closingWorkAreaEdits(workArea.tabs, action)
    if (edits.some((tab) => tab.edit === 'saving')) return
    if (edits.length) setPending(action)
    else finish(action)
  }

  return (
    <>
      <WorkAreaTabs
        tabs={workArea.tabs}
        activeId={workArea.activeId}
        onSelect={(id) => dispatchWorkArea({ type: 'select', id })}
        onClose={(id) => requestClose({ type: 'close', id })}
        onCloseOthers={(id) => requestClose({ type: 'closeOthers', id })}
        onCloseAll={() => requestClose({ type: 'closeAll' })}
      />
      {pending && drafts.length > 0 && (
        <ConfirmActionModal
          slot="work-area-discard-confirm"
          title={t('Discard unsaved changes?')}
          description={t('You will lose your edits to the following documents.')}
          confirmLabel={t('Discard and close')}
          pendingLabel={t('Saving…')}
          isPending={drafts.some((tab) => tab.edit === 'saving')}
          banner={
            <ul className="flex flex-col gap-1 text-sm wrap-anywhere">
              {drafts.map((tab) => (
                <li key={tab.id}>{tab.title}</li>
              ))}
            </ul>
          }
          onCancel={() => finish(null)}
          onConfirm={() => finish(pending)}
        />
      )}
    </>
  )
}

export function ContextPanel({
  state,
  scope,
  threadId,
  bot,
  environments,
  open,
  selectedWorkerStepId,
  stepAction,
  onCloseWorkerStep,
  onSelectWorker,
}: {
  state: PanelState
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  selectedWorkerStepId?: string | null
  stepAction: 'close' | 'back' | 'none'
  onCloseWorkerStep?: () => void
  onSelectWorker?: (id: string) => void
}) {
  const { t } = useTranslation('shell')
  const panel = useRef<HTMLElement>(null)
  const env = environments.find((e) => e.id === bot?.environmentId)
  const { chat, history, isThreadInspector, workArea, dispatchWorkArea, activeWorkAreaTab } = state
  const openWorkAreaTab = (tab: WorkAreaTab) => dispatchWorkArea({ type: 'open', tab })
  const openArtifactRow = (artifact: ArtifactListRow) => openWorkAreaTab(artifactToWorkAreaTab(artifact))
  const openFileRow = (file: WorkAreaFileEntry) => openWorkAreaTab(fileToWorkAreaTab(file))

  const step =
    isThreadInspector && history.data && selectedWorkerStepId && onCloseWorkerStep ? (
      <WorkerStepPane
        key={selectedWorkerStepId}
        scope={scope}
        history={history.data}
        stepId={selectedWorkerStepId}
        headerAction={stepAction}
        onBack={() => {
          onCloseWorkerStep()
          if (stepAction === 'back') focusPanelSelection(panel)
        }}
      />
    ) : null

  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={t('Context')}
      data-slot="context-panel"
      data-step={step ? '' : undefined}
      className="workspace-nav capy-scroll h-full overflow-y-auto data-step:flex data-step:min-h-0 data-step:flex-col data-step:overflow-hidden data-step:bg-background"
    >
      {step}
      <div hidden={!!step} className="flex flex-col gap-4 p-3">
        {!step && workArea.tabs.length > 0 && (
          <WorkAreaTabControls key={workArea.resetKey} state={state} panel={panel} />
        )}
        {state.activeArtifact && <ActiveArtifact view={state.artifactView} />}
        {bot && !threadId && !activeWorkAreaTab && (
          <BotSummarySection
            botId={bot.id}
            scope={scope}
            open={open}
            env={env}
            chat={chat}
            onSelectArtifact={openArtifactRow}
          />
        )}
        {!step && isThreadInspector && history.data && threadId && (
          <ThreadInspectorTabs
            scope={scope}
            threadId={threadId}
            history={history.data}
            activeWorkAreaTab={activeWorkAreaTab}
            onReturnToInspector={() => dispatchWorkArea({ type: 'select', id: INSPECTOR_TAB_ID })}
            onSelectWorker={onSelectWorker}
            onOpenWorkAreaTab={openWorkAreaTab}
            onOpenArtifact={openArtifactRow}
            onOpenFile={openFileRow}
          />
        )}
        {threadId &&
          !bot &&
          !isThreadInspector &&
          (history.error ? (
            <p className="text-xs text-muted-foreground">{t('Thread unavailable', { ns: 'common' })}</p>
          ) : (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Loading…', { ns: 'common' })}
            </p>
          ))}
      </div>
    </aside>
  )
}
