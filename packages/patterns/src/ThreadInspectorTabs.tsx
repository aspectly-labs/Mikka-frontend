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

const WorkAreaArtifactPane = lazy(() => import('./WorkAreaArtifactPane'))

type InspectorTabId = 'overview' | 'diff' | 'files' | 'setup'

export type ThreadInspectorTabsProps = {
  scope: string
  threadId: string
  history: Detail
  activeWorkAreaTab: WorkAreaTab | null
  onReturnToInspector: () => void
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
    enabled: owned && (inspectorTab === 'diff' || activeWorkAreaTab?.kind === 'file'),
    retry: false,
  })
  const threadDiffs = useMemo(() => extractThreadDiffs(history), [history])
  const checkpointDiffs = useMemo(
    () =>
      changesQuery.data?.state === 'ready' ? changedFilesToDiffFiles(changesQuery.data.changes.files) : [],
    [changesQuery.data],
  )
  const diffBadge =
    owned && changesQuery.data?.state === 'ready'
      ? changesQuery.data.changes.files.length
      : owned && changesQuery.data?.state === 'tooLarge'
        ? undefined
        : threadDiffs.length
  return { owned, latestRunId, filesQuery, changesQuery, threadDiffs, checkpointDiffs, diffBadge }
}

function buildInspectorTabItems({
  scope,
  threadId,
  history,
  inspectorTab,
  data,
  onOpenWorkAreaTab,
  onOpenArtifact,
  onOpenFile,
}: {
  scope: string
  threadId: string
  history: Detail
  inspectorTab: InspectorTabId
  data: ReturnType<typeof useThreadInspectorData>
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
  onOpenArtifact: (artifact: ArtifactListRow) => void
  onOpenFile: (file: WorkAreaFileEntry) => void
}) {
  const { owned, latestRunId, filesQuery, changesQuery, threadDiffs, checkpointDiffs, diffBadge } = data
  return [
    {
      value: 'overview',
      label: '总览',
      content: (
        <InspectorOverviewTab
          scope={scope}
          threadId={threadId}
          history={history}
          onOpenWorkAreaTab={onOpenWorkAreaTab}
        />
      ),
    },
    {
      value: 'diff',
      label: '变更',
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
      label: '文件',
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
      label: '沙箱',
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

  if (activeWorkAreaTab) {
    return (
      <Suspense
        fallback={
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading…')}
          </p>
        }
      >
        <WorkAreaArtifactPane
          scope={scope}
          tab={activeWorkAreaTab}
          diffFiles={data.checkpointDiffs.length > 0 ? data.checkpointDiffs : data.threadDiffs}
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
      label="线程检查器"
      activation="manual"
      value={inspectorTab}
      onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
      items={buildInspectorTabItems({
        scope,
        threadId,
        history,
        inspectorTab,
        data,
        onOpenWorkAreaTab,
        onOpenArtifact,
        onOpenFile,
      })}
    />
  )
}
