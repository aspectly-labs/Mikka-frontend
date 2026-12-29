import { lazy, Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Detail } from '@mikka/client'
import { SectionTabs } from '@mikka/ui'
import { changedFilesToDiffFiles, extractThreadDiffs } from './diffParsing'
import { InspectorDiffTab } from './InspectorDiffTab'
import { InspectorFilesTab, ThreadGitStatusSection, type ArtifactListRow } from './InspectorFilesTab'
import { InspectorOverviewTab } from './InspectorOverviewTab'
import { SandboxInspector } from './SandboxInspector'
import type { WorkAreaFileEntry, WorkAreaTab } from './workAreaModel'

const WorkAreaPreview = lazy(() => import('./WorkAreaFilePreview'))

type InspectorTabId = 'overview' | 'diff' | 'files' | 'setup'

export type ThreadInspectorTabsProps = {
  scope: string
  threadId: string
  history: Detail
  activeWorkAreaTab: WorkAreaTab | null
  onReturnToInspector: () => void
  onSelectWorker?: (id: string) => void
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
  onOpenArtifact: (artifact: ArtifactListRow) => void
  onOpenFile: (file: WorkAreaFileEntry) => void
}

function useThreadInspectorData(
  scope: string,
  threadId: string,
  history: Detail,
  inspectorTab: InspectorTabId,
  activeWorkAreaTab: WorkAreaTab | null,
) {
  const owned = Boolean(history.thread.ownedByCurrentUser)
  const latestRunId = history.thread.latestRunId
  const filesQuery = useQuery({
    queryKey: [scope, 'threadFiles', latestRunId],
    queryFn: ({ signal }) => api.threadFiles(latestRunId, signal),
    enabled: owned && Boolean(latestRunId) && inspectorTab === 'files' && !activeWorkAreaTab,
    retry: false,
  })
  const changesQuery = useQuery({
    queryKey: [scope, 'threadChanges', threadId],
    queryFn: ({ signal }) => api.threadChanges(threadId, signal),
    enabled: owned && ((!activeWorkAreaTab && inspectorTab === 'diff') || activeWorkAreaTab?.kind === 'file'),
    retry: false,
  })
  const { i18n } = useTranslation()
  const threadDiffs = useMemo(() => extractThreadDiffs(history), [history, i18n.language])
  const checkpointDiffs = useMemo(
    () =>
      owned && !changesQuery.error && changesQuery.data?.state === 'ready'
        ? changedFilesToDiffFiles(changesQuery.data.changes.files)
        : [],
    [owned, changesQuery.error, changesQuery.data, i18n.language],
  )
  const diffBadge = owned ? checkpointDiffs.length || undefined : threadDiffs.length
  return { owned, latestRunId, filesQuery, changesQuery, threadDiffs, checkpointDiffs, diffBadge }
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
  const { owned, latestRunId, filesQuery, changesQuery, threadDiffs, checkpointDiffs, diffBadge } = data
  return [
    {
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
    },
    {
      value: 'diff',
      label: t('Changes'),
      badge: diffBadge,
      content: (
        <InspectorDiffTab
          owned={owned}
          changesData={changesQuery.data}
          changesError={changesQuery.error}
          changesLoading={changesQuery.isLoading}
          refetchChanges={() => void changesQuery.refetch()}
          checkpointDiffs={checkpointDiffs}
          threadDiffs={threadDiffs}
        />
      ),
    },
    {
      value: 'files',
      label: t('Files'),
      badge: filesQuery.data?.files.length,
      content: (
        <InspectorFilesTab
          scope={scope}
          owned={owned}
          latestRunId={latestRunId}
          active={inspectorTab === 'files'}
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

export function ThreadInspectorTabs({
  scope,
  threadId,
  history,
  activeWorkAreaTab,
  onReturnToInspector,
  onSelectWorker,
  onOpenWorkAreaTab,
  onOpenArtifact,
  onOpenFile,
}: ThreadInspectorTabsProps) {
  const { t } = useTranslation('inspector')
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
  }
  const data = useThreadInspectorData(scope, threadId, history, inspectorTab, activeWorkAreaTab)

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
          tab={activeWorkAreaTab}
          diffFile={
            activeWorkAreaTab.kind === 'file'
              ? data.checkpointDiffs.find((file) => file.path === activeWorkAreaTab.path)
              : undefined
          }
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
    <SectionTabs
      label={t('Thread inspector', { ns: 'shell' })}
      activation="manual"
      value={inspectorTab}
      onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
      items={items}
    />
  )
}
