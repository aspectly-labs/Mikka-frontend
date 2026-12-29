import { useTranslation } from 'react-i18next'
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Bot, type Chat, type Detail, type Environment } from '@mikka/client'
import { Button, SectionTabs } from '@mikka/ui'
import { ChevronRight, GitPullRequest, MessagesSquare } from 'lucide-react'
import { Notice, ThreadLink, useDirectory, type OpenView } from './controls'
import { changedFilesToDiffFiles, extractThreadDiffs } from './diffParsing'
import { InspectorDiffTab } from './InspectorDiffTab'
import { ArtifactSummaryList, InspectorFilesTab, ThreadGitStatusSection } from './InspectorFilesTab'
import { InspectorOverviewTab } from './InspectorOverviewTab'
import { SandboxInspector } from './SandboxInspector'
import { WorkerStepPane } from './WorkerStepPane'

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

type InspectorTabId = 'overview' | 'diff' | 'files' | 'setup'

function WorkspaceLinks({ scope, open, pulls }: { scope: string; open: OpenView; pulls: boolean }) {
  const { t } = useTranslation('shell')
  const filters = { search: '', state: pulls ? 'all' : 'waiting', pullState: pulls ? 'open' : 'all' }
  const { query: list } = useDirectory(scope, filters)
  const rows = (list.data ?? [])
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.state === 'waiting'))
    .slice(0, 4)
  return (
    <section className="flex flex-col gap-1">
      <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
        {pulls ? <GitPullRequest aria-hidden="true" /> : <MessagesSquare aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-medium">
          {pulls ? t('Open PRs') : t('Waiting for a reply')}
        </span>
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
          <ThreadLink key={item.directoryId} item={item} open={open}>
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
  scope,
  open,
  env,
  chat,
}: {
  scope: string
  open: OpenView
  env?: Environment
  chat: { error: unknown; data?: Chat }
}) {
  const { t } = useTranslation('shell')
  const artifacts = !chat.error && chat.data ? Object.values(chat.data.artifacts) : []
  return (
    <>
      <WorkspaceLinks scope={scope} open={open} pulls={false} />
      <WorkspaceLinks scope={scope} open={open} pulls />
      {env && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Environment')}</h3>
          <div className="flex flex-col gap-1 rounded-lg border bg-card p-3">
            <p className="font-medium wrap-anywhere">{env.name}</p>
            {env.repositoryKeys.map((repo) => (
              <p key={repo} className="text-xs text-muted-foreground break-all">
                {repo}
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
          />
        </section>
      )}
    </>
  )
}

type ThreadInspectorTabsProps = {
  scope: string
  threadId: string
  history: Detail
  selectedWorkerStepId?: string | null
  onCloseWorkerStep?: () => void
}

function ThreadInspectorTabs({
  scope,
  threadId,
  history,
  selectedWorkerStepId,
  onCloseWorkerStep,
}: ThreadInspectorTabsProps) {
  const { t, i18n } = useTranslation('shell')
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
  }
  const owned = Boolean(history.thread.ownedByCurrentUser)
  const latestRunId = history.thread.latestRunId
  const showingStep = Boolean(selectedWorkerStepId && onCloseWorkerStep)
  const filesQuery = useQuery({
    queryKey: [scope, 'threadFiles', latestRunId],
    queryFn: ({ signal }) => api.threadFiles(latestRunId, signal),
    enabled: !showingStep && owned && Boolean(latestRunId) && inspectorTab === 'files',
    retry: false,
  })
  const changesQuery = useQuery({
    queryKey: [scope, 'threadChanges', threadId],
    queryFn: ({ signal }) => api.threadChanges(threadId, signal),
    enabled: !showingStep && owned && inspectorTab === 'diff',
    retry: false,
  })
  const language = i18n.language
  const threadDiffs = useMemo(() => {
    void language
    return extractThreadDiffs(history)
  }, [history, language])
  const checkpointDiffs = useMemo(() => {
    void language
    return changesQuery.data?.state === 'ready'
      ? changedFilesToDiffFiles(changesQuery.data.changes.files)
      : []
  }, [changesQuery.data, language])
  const diffBadge =
    owned && changesQuery.data?.state === 'ready'
      ? changesQuery.data.changes.files.length
      : owned && changesQuery.data?.state === 'tooLarge'
        ? undefined
        : threadDiffs.length

  if (showingStep && selectedWorkerStepId && onCloseWorkerStep) {
    return (
      <WorkerStepPane
        key={selectedWorkerStepId}
        scope={scope}
        history={history}
        stepId={selectedWorkerStepId}
        onBack={onCloseWorkerStep}
      />
    )
  }

  const overview = <InspectorOverviewTab scope={scope} threadId={threadId} history={history} />
  const diff = (
    <InspectorDiffTab
      owned={owned}
      changesData={changesQuery.data}
      changesError={changesQuery.error}
      changesLoading={changesQuery.isLoading}
      refetchChanges={() => void changesQuery.refetch()}
      checkpointDiffs={checkpointDiffs}
      threadDiffs={threadDiffs}
    />
  )
  const files = (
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
    />
  )
  const setup = (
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
  )
  return (
    <SectionTabs
      label={t('Thread inspector')}
      activation="manual"
      value={inspectorTab}
      onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
      items={[
        { value: 'overview', label: t('Overview'), content: overview },
        { value: 'diff', label: t('Changes'), badge: diffBadge, content: diff },
        { value: 'files', label: t('Files'), badge: filesQuery.data?.files.length, content: files },
        { value: 'setup', label: t('Sandbox'), content: setup },
      ]}
    />
  )
}

export function ContextPanel({
  scope,
  threadId,
  bot,
  environments,
  open,
  selectedWorkerStepId,
  onCloseWorkerStep,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  selectedWorkerStepId?: string | null
  onCloseWorkerStep?: () => void
}) {
  const { t } = useTranslation('shell')
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const isThreadInspector = Boolean(threadId && !history.error && history.data)

  return (
    <aside
      aria-label={t('Context')}
      data-slot="context-panel"
      className="workspace-nav capy-scroll h-full overflow-y-auto"
    >
      <div className="flex flex-col gap-4 p-3">
        {bot && <BotSummarySection scope={scope} open={open} env={env} chat={chat} />}
        {isThreadInspector && history.data && threadId && (
          <ThreadInspectorTabs
            scope={scope}
            threadId={threadId}
            history={history.data}
            selectedWorkerStepId={selectedWorkerStepId}
            onCloseWorkerStep={onCloseWorkerStep}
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
