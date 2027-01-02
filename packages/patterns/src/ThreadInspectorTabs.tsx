import { lazy, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  isDesktop,
  loadDesktopShell,
  loadThreadTelemetry,
  type Detail,
  type ThreadSummary,
} from '@mikka/client'
import { SectionTabs } from '@mikka/ui'
import { changedFilesToDiffFiles } from './diffParsing'
import { useThreadFactory } from './FactoryFlow'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'
import { InspectorDiffTab } from './InspectorDiffTab'
import { InspectorFilesTab, ThreadGitStatusSection, ThreadGitSummaryStrip } from './InspectorFilesTab'
import { InspectorOverviewTab } from './InspectorOverviewTab'
import { OpenInIdeMenu } from './OpenInIdeMenu'
import { resolveWorkspaceOpenTarget } from './openInIdeModel'
import { SandboxInspector } from './SandboxInspector'
import { ThreadTelemetryBadge } from './ThreadTelemetryBadge'
import type { ArtifactListRow, InspectorTabId, WorkAreaFileEntry, WorkAreaTab } from './workAreaModel'

const AgentReview = lazy(() => import('./AgentReview'))
const WorkAreaPreview = lazy(() => import('./WorkAreaFilePreview'))

export type ThreadInspectorTabsProps = {
  workspaceId: string
  scope: string
  threadId: string
  history: Detail
  activeWorkAreaTab: WorkAreaTab | null
  requestedTab?: { tab: InspectorTabId; seq: number } | null
  onReturnToInspector: () => void
  onSelectWorker?: (id: string) => void
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
  onOpenArtifact: (artifact: ArtifactListRow) => void
  onOpenFile: (file: WorkAreaFileEntry) => void
}

function useThreadWorkspaceOpenTarget(
  scope: string,
  latestRunId: string | null,
  owned: boolean,
  summaryQueryData: ThreadSummary | null | undefined,
) {
  const desktopApp = isDesktop() && globalThis.location?.host === 'app'
  const machineDetailQuery = useQuery({
    queryKey: [scope, 'threadMachineDetail', latestRunId],
    queryFn: ({ signal }) => api.threadMachineDetail(latestRunId!, signal),
    enabled: owned && Boolean(latestRunId),
    retry: false,
  })
  const gitStatusQuery = useQuery({
    queryKey: [scope, 'threadGitStatus', latestRunId],
    queryFn: ({ signal }) => api.threadGitStatus(latestRunId!, signal),
    enabled: owned && Boolean(latestRunId),
    retry: false,
  })
  const desktopQuery = useQuery({
    queryKey: [scope, 'desktopShellCapabilities'],
    queryFn: async () => {
      const shell = await loadDesktopShell()
      const available = shell.hasDesktopShell()
      const device = available ? await shell.localDeviceStatus() : null
      return { available, platform: shell.desktopPlatform(), device }
    },
    enabled: desktopApp && owned && Boolean(latestRunId),
    staleTime: 30_000,
    retry: false,
  })
  const desktopShellAvailable = !desktopQuery.error && Boolean(desktopQuery.data?.available)
  const localDeviceId = !desktopQuery.error ? (desktopQuery.data?.device?.deviceId ?? null) : null
  const deviceReposQuery = useQuery({
    queryKey: [scope, 'deviceRepositories', localDeviceId],
    queryFn: async ({ signal }) =>
      (await loadThreadTelemetry()).threadTelemetryApi.deviceRepositories(localDeviceId!, signal),
    enabled: desktopShellAvailable && owned && Boolean(localDeviceId),
    staleTime: 30_000,
    retry: false,
  })
  return useMemo(
    () =>
      resolveWorkspaceOpenTarget({
        desktopShellAvailable,
        platform: !desktopQuery.error ? (desktopQuery.data?.platform ?? null) : null,
        localDeviceId,
        machineDetail: !machineDetailQuery.error ? machineDetailQuery.data : null,
        threadSummary: summaryQueryData ?? null,
        gitStatus: !gitStatusQuery.error ? gitStatusQuery.data : null,
        deviceRepos: !deviceReposQuery.error ? deviceReposQuery.data?.repositories : undefined,
      }),
    [
      desktopShellAvailable,
      desktopQuery.error,
      desktopQuery.data,
      localDeviceId,
      machineDetailQuery.error,
      machineDetailQuery.data,
      summaryQueryData,
      gitStatusQuery.error,
      gitStatusQuery.data,
      deviceReposQuery.error,
      deviceReposQuery.data,
    ],
  )
}

function useThreadInspectorData(
  workspaceId: string,
  scope: string,
  threadId: string,
  history: Detail,
  inspectorTab: InspectorTabId,
  activeWorkAreaTab: WorkAreaTab | null,
) {
  const owned = Boolean(history.thread.ownedByCurrentUser)
  const latestRunId = history.thread.latestRunId
  const { status, stopping } = history.thread
  const { issueId, serverFlow } = useThreadFactory(scope, history.thread, 'inspector')
  const target =
    owned && latestRunId && issueId && status === 'running' && !stopping && serverFlow?.stage === 'implement'
      ? { workspaceId, issueId, runId: latestRunId }
      : null
  const summaryQuery = useQuery({
    queryKey: [scope, 'threadSummary', threadId],
    queryFn: async ({ signal }) =>
      (await loadThreadTelemetry()).threadTelemetryApi.threadSummary(threadId, signal),
    enabled: owned && Boolean(latestRunId),
    retry: false,
  })
  const workspaceTarget = useThreadWorkspaceOpenTarget(
    scope,
    latestRunId,
    owned,
    !summaryQuery.error ? summaryQuery.data : undefined,
  )
  const filesQuery = useQuery({
    queryKey: [scope, 'threadFiles', latestRunId],
    queryFn: ({ signal }) => api.threadFiles(latestRunId!, signal),
    enabled: owned && Boolean(latestRunId) && inspectorTab === 'files' && !activeWorkAreaTab,
    retry: false,
  })
  const changesQuery = useQuery({
    queryKey: [scope, 'threadChanges', threadId, latestRunId, history.thread.status],
    queryFn: ({ signal }) => api.threadChanges(threadId, signal),
    enabled:
      owned &&
      !!latestRunId &&
      ((!activeWorkAreaTab && !target && inspectorTab === 'diff') || activeWorkAreaTab?.kind === 'file'),
    retry: false,
  })
  const { i18n } = useTranslation()
  const checkpointDiffs = useMemo(
    () =>
      owned && !changesQuery.error && changesQuery.data?.state === 'ready'
        ? changedFilesToDiffFiles(changesQuery.data.changes.files)
        : [],
    [owned, changesQuery.error, changesQuery.data, i18n.language],
  )
  const diffBadge = checkpointDiffs.length || undefined
  return {
    target,
    owned,
    latestRunId,
    summaryQuery,
    workspaceTarget,
    filesQuery,
    changesQuery,
    checkpointDiffs,
    diffBadge,
  }
}

function useInspectorTabItems({
  scope,
  threadId,
  history,
  inspectorTab,
  data,
  onSelectWorker,
  onOpenWorkAreaTab,
  onOpenArtifact,
  onOpenFile,
}: {
  scope: string
  threadId: string
  history: Detail
  inspectorTab: InspectorTabId
  data: ReturnType<typeof useThreadInspectorData>
  onSelectWorker?: (id: string) => void
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
  onOpenArtifact: (artifact: ArtifactListRow) => void
  onOpenFile: (file: WorkAreaFileEntry) => void
}) {
  const { t } = useTranslation('shell')
  const { target, owned, latestRunId, filesQuery, changesQuery, checkpointDiffs, diffBadge } = data
  const threadRunning = !history.thread.stopping && ACTIVE_THREAD_STATUSES.has(history.thread.status)
  const overview = {
    value: 'overview',
    label: t('Overview'),
    content: (
      <InspectorOverviewTab
        scope={scope}
        threadId={threadId}
        history={history}
        onSelectWorker={onSelectWorker}
        onOpenWorkAreaTab={onOpenWorkAreaTab}
      />
    ),
  }
  if (!latestRunId) return [overview]
  return [
    overview,
    {
      value: 'diff',
      label: t('Changes'),
      badge: diffBadge,
      content: (
        <div className="flex flex-col gap-3">
          <ThreadGitSummaryStrip
            scope={scope}
            runId={latestRunId}
            enabled={owned && inspectorTab === 'diff'}
          />
          {target ? (
            <Suspense fallback={<p role="status">{t('Loading…', { ns: 'inspector' })}</p>}>
              <AgentReview
                key={scope + ':' + latestRunId}
                scope={scope}
                target={target}
                threadId={threadId}
              />
            </Suspense>
          ) : (
            <InspectorDiffTab
              owned={owned}
              changesData={changesQuery.data}
              changesError={changesQuery.error}
              changesLoading={changesQuery.isLoading}
              refetchChanges={() => void changesQuery.refetch()}
              checkpointDiffs={checkpointDiffs}
            />
          )}
        </div>
      ),
    },
    {
      value: 'files',
      label: t('Files'),
      badge: filesQuery.data?.files.length || undefined,
      content: (
        <InspectorFilesTab
          scope={scope}
          owned={owned}
          latestRunId={latestRunId}
          active={inspectorTab === 'files'}
          working={ACTIVE_THREAD_STATUSES.has(history.thread.status)}
          data={filesQuery.data}
          error={filesQuery.error}
          isPending={filesQuery.isPending}
          isFetching={filesQuery.isFetching}
          refetch={() => void filesQuery.refetch()}
          onSelectFile={onOpenFile}
          onSelectArtifact={onOpenArtifact}
        />
      ),
    },
    {
      value: 'setup',
      label: t('Sandbox'),
      content: (
        <SandboxInspector
          scope={scope}
          threadId={threadId}
          latestRunId={latestRunId}
          owned={owned}
          active={inspectorTab === 'setup'}
          chunks={history.chunks}
          threadRunning={threadRunning}
          footer={
            <ThreadGitStatusSection
              scope={scope}
              runId={latestRunId}
              enabled={owned && inspectorTab === 'setup'}
            />
          }
        />
      ),
    },
  ]
}

export default function ThreadInspectorTabs({
  workspaceId,
  scope,
  threadId,
  history,
  activeWorkAreaTab,
  requestedTab,
  onReturnToInspector,
  onSelectWorker,
  onOpenWorkAreaTab,
  onOpenArtifact,
  onOpenFile,
}: ThreadInspectorTabsProps) {
  const { t } = useTranslation('inspector')
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  const [handledTabSeq, setHandledTabSeq] = useState<number | null>(null)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
    setHandledTabSeq(requestedTab?.seq ?? null)
  } else if (requestedTab && requestedTab.seq !== handledTabSeq) {
    setHandledTabSeq(requestedTab.seq)
    setInspectorTab(history.thread.latestRunId ? requestedTab.tab : 'overview')
  }
  const data = useThreadInspectorData(workspaceId, scope, threadId, history, inspectorTab, activeWorkAreaTab)

  const items = useInspectorTabItems({
    scope,
    threadId,
    history,
    inspectorTab,
    data,
    onSelectWorker,
    onOpenWorkAreaTab,
    onOpenArtifact,
    onOpenFile,
  })
  if (activeWorkAreaTab?.kind === 'artifact') return null
  if (activeWorkAreaTab) {
    return (
      <Suspense
        fallback={
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading…')}
          </p>
        }
      >
        <WorkAreaPreview
          key={activeWorkAreaTab.id}
          scope={scope}
          tab={activeWorkAreaTab}
          diffFile={
            activeWorkAreaTab.kind === 'file'
              ? data.checkpointDiffs.find((file) => file.path === activeWorkAreaTab.path)
              : undefined
          }
          workspaceTarget={data.workspaceTarget}
          tooLarge={data.owned && data.changesQuery.data?.state === 'tooLarge'}
          changesLoading={data.owned && data.changesQuery.isLoading}
          changesError={data.owned ? data.changesQuery.error : undefined}
          refetchChanges={() => void data.changesQuery.refetch()}
          onOpenDiffTab={() => {
            setInspectorTab('diff')
            onReturnToInspector()
          }}
        />
      </Suspense>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {data.owned && data.latestRunId && (
        <div
          data-slot="thread-inspector-toolbar"
          className="flex flex-wrap items-center justify-between gap-2 empty:hidden"
        >
          <ThreadTelemetryBadge
            scope={scope}
            threadId={threadId}
            latestRunId={data.latestRunId}
            owned={data.owned}
            detail={history}
            summary={!data.summaryQuery.error ? data.summaryQuery.data : null}
            summaryError={data.summaryQuery.error}
            refetchSummary={() => void data.summaryQuery.refetch()}
          />
          <OpenInIdeMenu target={data.workspaceTarget} />
        </div>
      )}
      <SectionTabs
        label={t('Thread inspector', { ns: 'shell' })}
        activation="manual"
        value={inspectorTab}
        onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
        items={items}
      />
    </div>
  )
}
