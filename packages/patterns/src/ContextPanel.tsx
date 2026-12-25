import { lazy, Suspense, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Bot, type Chat, type Detail, type Environment } from '@mikka/client'
import { Button, Input, SectionTabs } from '@mikka/ui'
import { ChevronRight, Code2, FileText, GitPullRequest, MessagesSquare } from 'lucide-react'
import { artifactKindLabel } from './artifactHelpers'
import { Notice, ThreadLink, useDirectory, type DiffView, type OpenView } from './controls'
import { changedFilesToDiffFiles, extractThreadDiffs } from './diffParsing'
import type { ParsedDiffFile } from './DiffViewer'
import { InspectorDiffTab } from './InspectorDiffTab'
import { InspectorFilesTab, ThreadGitStatusSection } from './InspectorFilesTab'
import { InspectorOverviewTab } from './InspectorOverviewTab'
import { pages } from './NavigationSidebar'
import { SandboxInspector } from './SandboxInspector'

const ArtifactDetailDrawer = lazy(() => import('./ArtifactDetailDrawer'))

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

function WorkspaceLinks({
  scope,
  open,
  route,
  pulls,
}: {
  scope: string
  open: OpenView
  route?: OpenView
  pulls: boolean
}) {
  const rowOpen = pulls && route ? route : open
  const filters = { search: '', state: pulls ? 'all' : 'waiting', pullState: pulls ? 'open' : 'all' }
  const list = useDirectory(scope, filters)
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.state === 'waiting'))
    .slice(0, 4)
  return (
    <section className="flex flex-col gap-1">
      <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
        {pulls ? <GitPullRequest aria-hidden="true" /> : <MessagesSquare aria-hidden="true" />}
        <span className="min-w-0 flex-1 truncate font-medium">{pulls ? '开放的 PR' : '等待回应'}</span>
        <span className="text-muted-foreground">
          <ChevronRight aria-hidden="true" />
        </span>
      </Button>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="pl-9 pt-1 pb-2 text-xs text-muted-foreground">
          {pulls ? '暂无开放的 PR' : '暂无线程等待回应'}
        </p>
      )}
      {list.isSuccess &&
        rows.map((item) => (
          <ThreadLink key={item.directoryId} item={item} open={rowOpen}>
            <span className="truncate">
              {pulls ? item.pulls?.find((p) => p.state === 'open')?.title || item.title : item.title}
            </span>
          </ThreadLink>
        ))}
      {list.hasNextPage && rows.length < 4 && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </section>
  )
}

function Results({ scope, search, open }: { scope: string; search: string; open: OpenView }) {
  const list = useDirectory(scope, { search, state: 'all', pullState: 'all' })
  const rows = list.error ? [] : (list.data?.pages.flatMap((page) => page.items) ?? [])
  return (
    <section className="flex flex-col gap-1">
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="px-2 text-xs text-muted-foreground">未找到线程</p>
      )}
      {rows.map((row) => (
        <ThreadLink key={row.directoryId} item={row} open={open}>
          <MessagesSquare aria-hidden="true" />
          <span className="truncate">{row.title || '工作线程'}</span>
        </ThreadLink>
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </section>
  )
}

function BotSummarySection({
  scope,
  open,
  route,
  env,
  chat,
}: {
  scope: string
  open: OpenView
  route: OpenView
  env?: Environment
  chat: { error: unknown; data?: Chat }
}) {
  return (
    <>
      <WorkspaceLinks scope={scope} open={open} pulls={false} />
      <WorkspaceLinks scope={scope} open={open} route={route} pulls />
      {env && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">工作环境</h3>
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
      {!chat.error && chat.data && !!Object.keys(chat.data.artifacts).length && (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">产物</h3>
          <div className="flex flex-col divide-y rounded-lg border bg-card">
            {Object.values(chat.data.artifacts).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="truncate font-medium">{a.title}</span>
                <span className="shrink-0 text-muted-foreground">v{a.latestVersion}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

type ThreadInspectorTabsProps = {
  scope: string
  threadId: string
  history: Detail
  workspaceId?: string
  diffView?: DiffView
  diffs?: ParsedDiffFile[]
}

function ThreadInspectorTabs({
  scope,
  threadId,
  history,
  workspaceId,
  diffView,
  diffs,
}: ThreadInspectorTabsProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>('overview')
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setInspectorTab('overview')
  }
  const owned = Boolean(history.thread.ownedByCurrentUser)
  const latestRunId = history.thread.latestRunId
  const machineRunId = latestRunId ?? threadId
  const list = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled: owned,
  })
  const filesQuery = useQuery({
    queryKey: [scope, 'threadFiles', latestRunId],
    queryFn: ({ signal }) => api.threadFiles(latestRunId!, signal),
    enabled: owned && Boolean(latestRunId) && inspectorTab === 'files',
    retry: false,
  })
  const changesQuery = useQuery({
    queryKey: [scope, 'threadChanges', threadId],
    queryFn: ({ signal }) => api.threadChanges(threadId, signal),
    enabled: owned && inspectorTab === 'diff',
    retry: false,
  })
  const threadDiffs = useMemo(() => (diffs ? diffs : extractThreadDiffs(history)), [diffs, history])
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

  const overview = (
    <InspectorOverviewTab
      scope={scope}
      threadId={threadId}
      history={history}
      owned={owned}
      workspaceId={workspaceId}
      pulls={list.data}
      pullsError={list.error}
      pullsPending={list.isPending}
      refetchPulls={() => void list.refetch()}
    />
  )
  const diff = (
    <InspectorDiffTab
      owned={owned}
      changesData={changesQuery.data}
      changesError={changesQuery.error}
      changesLoading={changesQuery.isLoading}
      refetchChanges={() => void changesQuery.refetch()}
      checkpointDiffs={checkpointDiffs}
      threadDiffs={threadDiffs}
      diffView={diffView}
    />
  )
  const files = (
    <InspectorFilesTab
      owned={owned}
      latestRunId={latestRunId}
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
          runId={machineRunId}
          enabled={owned && inspectorTab === 'setup'}
        />
      }
    />
  )
  return (
    <SectionTabs
      label="线程检查器"
      activation="manual"
      value={inspectorTab}
      onValueChange={(next) => setInspectorTab(next as InspectorTabId)}
      items={[
        { value: 'overview', label: '总览', content: overview },
        { value: 'diff', label: '变更', badge: diffBadge, content: diff },
        { value: 'files', label: '文件', badge: filesQuery.data?.files.length, content: files },
        { value: 'setup', label: '沙箱', content: setup },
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
  route,
  tabs,
  summary,
  diffView,
  diffs,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  route: OpenView
  tabs: { id: string; label: string }[]
  summary: boolean
  diffView?: DiffView
  diffs?: ParsedDiffFile[]
}) {
  const [term, setTerm] = useState('')
  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const accountQuery = useQuery<Account | null>({ queryKey: ['account'], enabled: false })
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const isThreadInspector = Boolean(summary && threadId && !history.error && history.data)

  return (
    <aside
      aria-label="上下文"
      data-slot="context-panel"
      className="workspace-nav capy-scroll h-full overflow-y-auto"
    >
      <div className="flex flex-col gap-4 p-3">
        <Input
          type="search"
          aria-label="查找工作线程"
          placeholder="查找工作线程"
          maxLength={120}
          value={term}
          onChange={(event) => setTerm(event.currentTarget.value)}
        />
        {matches.length > 0 && (
          <section className="flex flex-col gap-1">
            <h3 className="rounded-md bg-muted px-2 py-1 text-xs font-medium text-foreground">已打开</h3>
            {matches.map((tab) => (
              <Button key={tab.id} variant="row" onClick={() => open(tab.id)}>
                <span className="truncate">{tab.label}</span>
              </Button>
            ))}
          </section>
        )}
        {term.trim() ? (
          <Results scope={scope} search={term.trim()} open={open} />
        ) : (
          <>
            {!isThreadInspector && (
              <div className="flex items-center flex-wrap gap-1.5">
                {pages
                  .filter(([id]) => ['threads', 'pulls', 'environments'].includes(id))
                  .map(([id, label, Symbol]) => (
                    <Button key={id} variant="outline" aria-label={'打开' + label} onClick={() => open(id)}>
                      <Symbol aria-hidden="true" />
                      {label}
                    </Button>
                  ))}
              </div>
            )}
            {summary && bot && (
              <BotSummarySection scope={scope} open={open} route={route} env={env} chat={chat} />
            )}
            {isThreadInspector && history.data && threadId && (
              <ThreadInspectorTabs
                scope={scope}
                threadId={threadId}
                history={history.data}
                workspaceId={accountQuery.data?.workspace.id}
                diffView={diffView}
                diffs={diffs}
              />
            )}
          </>
        )}
      </div>
    </aside>
  )
}
