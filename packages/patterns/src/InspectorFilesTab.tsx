import { lazy, Suspense, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type ThreadGitStatus } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Code2, FileText, FolderOpen, GitBranch, RefreshCw } from 'lucide-react'
import { artifactKindLabel, formatArtifactTitle } from './artifactHelpers'
import { Icon, Notice } from './controls'
import { FileStatusBadge } from './DiffViewer'

const ArtifactDetailDrawer = lazy(() => import('./ArtifactDetailDrawer'))

export type ArtifactListRow = {
  id: string
  title: string
  kind: string
  latestVersion: number
}

export function ArtifactSummaryRows({
  items,
  slot,
  onSelect,
}: {
  items: readonly ArtifactListRow[]
  slot: string
  onSelect: (artifactId: string) => void
}) {
  return (
    <ul data-slot={slot} className="flex flex-col divide-y rounded-lg border bg-card">
      {items.map((item) => (
        <li key={item.id}>
          <Button variant="row" onClick={() => onSelect(item.id)}>
            {item.kind === 'html' ? <Code2 aria-hidden="true" /> : <FileText aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate font-medium">{formatArtifactTitle(item.title)}</span>
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {artifactKindLabel(item.kind)}
            </span>
            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">v{item.latestVersion}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

export function ArtifactSummaryList({
  scope,
  resetKey,
  items,
  slot,
}: {
  scope: string
  resetKey: string
  items: readonly ArtifactListRow[]
  slot: string
}) {
  const [prevKey, setPrevKey] = useState(resetKey)
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  if (resetKey !== prevKey) {
    setPrevKey(resetKey)
    setSelectedArtifactId(null)
  }
  return (
    <>
      <ArtifactSummaryRows items={items} slot={slot} onSelect={setSelectedArtifactId} />
      {selectedArtifactId && (
        <Suspense fallback={null}>
          <ArtifactDetailDrawer
            key={selectedArtifactId}
            scope={scope}
            artifactId={selectedArtifactId}
            close={() => setSelectedArtifactId(null)}
          />
        </Suspense>
      )}
    </>
  )
}

const OFFLINE_GIT_REASON_LABELS = {
  machine_unavailable: '沙箱未运行，显示已保留快照信息',
  checkout_unavailable: '工作树暂不可用，显示已保留信息',
  no_live_checkout: '无实时工作树，显示已保留信息',
} as const

export type ThreadGitStatusSummary = {
  availability: 'online' | 'offline'
  branchLabel: string
  detached: boolean
  shortSha: string | null
  clean: boolean | null
  dirtyCount: number
  stagedCount: number
  untrackedCount: number
  conflictedCount: number
  truncated: boolean
  ahead: number | null
  behind: number | null
  upstreamLabel: string | null
  offlineReasonLabel: string | null
}

export function summarizeThreadGitStatus(status: ThreadGitStatus): ThreadGitStatusSummary | null {
  if (!status) return null
  if (status.availability === 'online') {
    const dirtyCount = status.entries.length
    const upstream = status.branch.upstream
    return {
      availability: 'online',
      branchLabel: status.branch.branch || (status.branch.detached ? '游离 HEAD' : '未知分支'),
      detached: status.branch.detached,
      shortSha: status.commitSha.slice(0, 7),
      clean: dirtyCount === 0 && !status.truncated,
      dirtyCount,
      stagedCount: status.entries.filter((e) => e.index !== null).length,
      untrackedCount: status.entries.filter((e) => e.untracked).length,
      conflictedCount: status.entries.filter((e) => e.conflicted).length,
      truncated: status.truncated,
      ahead: upstream ? upstream.ahead : null,
      behind: upstream ? upstream.behind : null,
      upstreamLabel: upstream ? upstream.remote + '/' + upstream.branch : null,
      offlineReasonLabel: null,
    }
  }
  return {
    availability: 'offline',
    branchLabel: status.branch || '未知分支',
    detached: false,
    shortSha: status.commitSha ? status.commitSha.slice(0, 7) : null,
    clean: null,
    dirtyCount: 0,
    stagedCount: 0,
    untrackedCount: 0,
    conflictedCount: 0,
    truncated: false,
    ahead: null,
    behind: null,
    upstreamLabel: null,
    offlineReasonLabel: OFFLINE_GIT_REASON_LABELS[status.reason],
  }
}

export function ThreadGitStatusSection({
  scope,
  runId,
  enabled,
}: {
  scope: string
  runId?: string
  enabled: boolean
}) {
  const gitStatusQuery = useQuery({
    queryKey: [scope, 'threadGitStatus', runId],
    queryFn: ({ signal }) => api.threadGitStatus(runId!, signal),
    enabled: enabled && Boolean(runId),
    retry: false,
  })
  const summary = useMemo(
    () =>
      !gitStatusQuery.error && gitStatusQuery.data ? summarizeThreadGitStatus(gitStatusQuery.data) : null,
    [gitStatusQuery.error, gitStatusQuery.data],
  )
  return (
    <>
      <Notice error={gitStatusQuery.error} retry={gitStatusQuery.refetch} />
      {gitStatusQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取 Git 状态…
        </p>
      )}
      {!gitStatusQuery.error && summary && (
        <div
          data-slot="thread-git-status"
          data-git-availability={summary.availability}
          className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <GitBranch aria-hidden="true" />
              <span data-slot="thread-git-branch" className="truncate font-mono" title={summary.branchLabel}>
                {summary.branchLabel}
              </span>
            </div>
            {summary.availability === 'online' ? (
              summary.clean ? (
                <span
                  data-slot="thread-git-clean-badge"
                  className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-success"
                >
                  工作区干净
                </span>
              ) : (
                <span
                  data-slot="thread-git-dirty-badge"
                  className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-status-attention"
                >
                  {summary.dirtyCount} 个未提交变更{summary.truncated ? '+' : ''}
                </span>
              )
            ) : (
              <span
                data-slot="thread-git-offline-badge"
                className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground"
              >
                离线快照
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-2">
            {summary.shortSha && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">当前提交</dt>
                <dd className="truncate font-mono text-foreground">{summary.shortSha}</dd>
              </div>
            )}
            {summary.availability === 'online' && summary.ahead !== null && summary.behind !== null && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">同步状态</dt>
                <dd data-slot="thread-git-sync" className="tabular-nums text-foreground">
                  {summary.ahead === 0 && summary.behind === 0
                    ? '与上游一致'
                    : '领先 ' + summary.ahead + ' · 落后 ' + summary.behind}
                </dd>
              </div>
            )}
            {summary.availability === 'online' && summary.upstreamLabel && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">上游分支</dt>
                <dd className="truncate font-mono text-foreground" title={summary.upstreamLabel}>
                  {summary.upstreamLabel}
                </dd>
              </div>
            )}
            {summary.availability === 'online' && !summary.clean && (
              <div className="flex flex-col gap-0.5">
                <dt className="text-muted-foreground">变更明细</dt>
                <dd data-slot="thread-git-counts" className="tabular-nums text-foreground">
                  {'已暂存 ' +
                    summary.stagedCount +
                    ' · 未跟踪 ' +
                    summary.untrackedCount +
                    (summary.conflictedCount > 0 ? ' · 冲突 ' + summary.conflictedCount : '')}
                </dd>
              </div>
            )}
          </dl>
          {summary.offlineReasonLabel && (
            <p className="text-muted-foreground">{summary.offlineReasonLabel}</p>
          )}
        </div>
      )}
    </>
  )
}

function ThreadArtifactsSection({
  scope,
  runId,
  enabled,
}: {
  scope: string
  runId: string
  enabled: boolean
}) {
  const artifactsQuery = useQuery({
    queryKey: [scope, 'runArtifacts', runId],
    queryFn: ({ signal }) => api.listRunArtifacts(runId, signal),
    enabled,
    retry: false,
  })
  const items = artifactsQuery.data ?? []
  return (
    <section data-slot="inspector-artifacts" className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <FileText aria-hidden="true" />
          <h3>产物</h3>
          {artifactsQuery.isSuccess && items.length > 0 && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-xs text-muted-foreground">
              {items.length}
            </span>
          )}
        </div>
        <Icon
          label="刷新产物列表"
          action={() => void artifactsQuery.refetch()}
          disabled={artifactsQuery.isFetching}
        >
          <RefreshCw aria-hidden="true" />
        </Icon>
      </div>
      <Notice error={artifactsQuery.error} retry={() => void artifactsQuery.refetch()} />
      {artifactsQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取产物列表…
        </p>
      )}
      {!artifactsQuery.error && artifactsQuery.isSuccess && items.length === 0 && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          当前线程暂无产物
        </p>
      )}
      {!artifactsQuery.error && items.length > 0 && (
        <ArtifactSummaryList scope={scope} resetKey={runId} items={items} slot="thread-artifacts-list" />
      )}
    </section>
  )
}

export function InspectorFilesTab({
  scope,
  owned,
  latestRunId,
  active,
  data,
  error,
  isPending,
  isFetching,
  refetch,
}: {
  scope: string
  owned: boolean
  latestRunId?: string
  active: boolean
  data: Awaited<ReturnType<typeof api.threadFiles>> | undefined
  error: unknown
  isPending: boolean
  isFetching: boolean
  refetch: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <section data-slot="inspector-files" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <FolderOpen aria-hidden="true" />
            <h3>变更文件</h3>
            {data &&
              (data.source === 'live' ? (
                <span className="rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-status-success">
                  实时工作区
                </span>
              ) : (
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
                  执行报告
                </span>
              ))}
          </div>
          {owned && latestRunId && (
            <Icon label="刷新文件列表" action={refetch} disabled={isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          )}
        </div>
        {!owned ? (
          <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
            非本人线程，暂不支持查看文件列表
          </p>
        ) : (
          <>
            <Notice error={error} retry={refetch} />
            {isPending && (
              <p role="status" className="text-xs text-muted-foreground">
                正在读取文件列表…
              </p>
            )}
            {!error && data === null && (
              <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
                暂时无法读取当前线程的文件列表
              </p>
            )}
            {!error && data && data.files.length === 0 && (
              <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
                当前线程暂无变更文件
              </p>
            )}
            {!error && data && data.files.length > 0 && (
              <ul data-slot="thread-files-list" className="flex flex-col divide-y rounded-lg border bg-card">
                {data.files.map((file, idx) => (
                  <li
                    key={file.path + ':' + file.status + ':' + idx}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <code className="min-w-0 flex-1 truncate text-foreground" title={file.path}>
                      {file.path}
                    </code>
                    <FileStatusBadge status={file.status} />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      {owned && latestRunId && <ThreadArtifactsSection scope={scope} runId={latestRunId} enabled={active} />}
    </div>
  )
}
