import { useTranslation } from 'react-i18next'
import { lazy, Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Bot, Chat, Detail, Environment } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ChevronRight, GitPullRequest, MessagesSquare } from 'lucide-react'
import { Notice, ThreadLink, useDirectory, type OpenView } from './controls'
import { ArtifactSummaryList, type ArtifactListRow } from './InspectorFilesTab'
import { pages } from './commandRegistryBuilders'
import { ThreadInspectorTabs } from './ThreadInspectorTabs'
import {
  INSPECTOR_TAB_ID,
  WorkAreaTabs,
  artifactToWorkAreaTab,
  fileToWorkAreaTab,
  useWorkAreaState,
  type WorkAreaAction,
  type WorkAreaFileEntry,
  type WorkAreaState,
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
  const { query: list } = useDirectory(scope, filters)
  const rows = (list.data ?? [])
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
  const { query: list, rows } = useDirectory(scope, { search, state: 'all', pullState: 'all' })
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
  onSelectArtifact,
}: {
  scope: string
  open: OpenView
  route: OpenView
  env?: Environment
  chat: { error: unknown; data?: Chat }
  onSelectArtifact: (artifact: ArtifactListRow) => void
}) {
  const artifacts = !chat.error && chat.data ? Object.values(chat.data.artifacts) : []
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
      {artifacts.length > 0 && (
        <section data-slot="bot-artifacts" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">产物</h3>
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

function ContextPanelSurface({
  scope,
  threadId,
  bot,
  env,
  chat,
  history,
  summary,
  open,
  route,
  workArea,
  dispatchWorkArea,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  env?: Environment
  chat: { error: unknown; data?: Chat }
  history: { error: unknown; data?: Detail }
  summary: boolean
  open: OpenView
  route: OpenView
  workArea: WorkAreaState
  dispatchWorkArea: (action: WorkAreaAction) => void
}) {
  const { t } = useTranslation('shell')
  const isThreadInspector = Boolean(summary && threadId && !history.error && history.data)
  const activeWorkAreaTab =
    workArea.activeId === INSPECTOR_TAB_ID
      ? null
      : (workArea.tabs.find((tab) => tab.id === workArea.activeId) ?? null)
  const openWorkAreaTab = (tab: WorkAreaTab) => dispatchWorkArea({ type: 'open', tab })
  const openArtifactRow = (artifact: ArtifactListRow) => openWorkAreaTab(artifactToWorkAreaTab(artifact))
  const openFileRow = (file: WorkAreaFileEntry) => openWorkAreaTab(fileToWorkAreaTab(file))

  return (
    <>
      {!isThreadInspector && (
        <div className="flex items-center flex-wrap gap-1.5">
          {pages
            .filter(([id]) => ['threads', 'pulls', 'environments'].includes(id))
            .map(([id, label, Symbol]) => (
              <Button
                key={id}
                variant="outline"
                aria-label={t('Open {{page}}', { page: t(label) })}
                onClick={() => open(id)}
              >
                <Symbol aria-hidden="true" />
                {t(label)}
              </Button>
            ))}
        </div>
      )}
      {workArea.tabs.length > 0 && (
        <WorkAreaTabs
          tabs={workArea.tabs}
          activeId={workArea.activeId}
          onSelect={(id) => dispatchWorkArea({ type: 'select', id })}
          onClose={(id) => dispatchWorkArea({ type: 'close', id })}
          onCloseOthers={(id) => dispatchWorkArea({ type: 'closeOthers', id })}
          onCloseAll={() => dispatchWorkArea({ type: 'closeAll' })}
        />
      )}
      {summary &&
        bot &&
        !isThreadInspector &&
        (activeWorkAreaTab ? (
          <Suspense
            fallback={
              <p role="status" className="text-xs text-muted-foreground">
                {t('Loading…', { ns: 'inspector' })}
              </p>
            }
          >
            <WorkAreaArtifactPane scope={scope} tab={activeWorkAreaTab} />
          </Suspense>
        ) : (
          <BotSummarySection
            scope={scope}
            open={open}
            route={route}
            env={env}
            chat={chat}
            onSelectArtifact={openArtifactRow}
          />
        ))}
      {isThreadInspector && history.data && threadId && (
        <ThreadInspectorTabs
          scope={scope}
          threadId={threadId}
          history={history.data}
          activeWorkAreaTab={activeWorkAreaTab}
          onReturnToInspector={() => dispatchWorkArea({ type: 'select', id: INSPECTOR_TAB_ID })}
          onOpenWorkAreaTab={openWorkAreaTab}
          onOpenArtifact={openArtifactRow}
          onOpenFile={openFileRow}
        />
      )}
    </>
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
  workAreaRequest,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  route: OpenView
  tabs: { id: string; label: string }[]
  summary: boolean
  workAreaRequest?: { seq: number; tab: WorkAreaTab }
}) {
  const [term, setTerm] = useState('')
  const workAreaKey = scope + ':' + (threadId ?? bot?.id ?? '')
  const [workArea, dispatchWorkArea] = useWorkAreaState(workAreaKey, workAreaRequest)
  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })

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
          <ContextPanelSurface
            scope={scope}
            threadId={threadId}
            bot={bot}
            env={env}
            chat={chat}
            history={history}
            summary={summary}
            open={open}
            route={route}
            workArea={workArea}
            dispatchWorkArea={dispatchWorkArea}
          />
        )}
      </div>
    </aside>
  )
}
