import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useQuery } from '@tanstack/react-query'
import { api, type ThreadGitStatus } from '@mikka/client'
import { AlertTriangle, FileText, FolderOpen, GitBranch, RefreshCw } from 'lucide-react'
import { ArtifactSummaryRows } from './ArtifactSummaryRows'
import { Icon, Notice } from './controls'
import { FileStatusBadge } from './DiffViewer'
import { formatRepositoryLabel } from './EnvironmentDetailDrawer'
import { ChangedFilesView } from './WorkAreaFileTree'
import type { ArtifactListRow, WorkAreaFileEntry } from './workAreaModel'

const OFFLINE_GIT_REASON_KEYS = {
  machine_unavailable: 'Sandbox stopped. Showing snapshot.',
  checkout_unavailable: 'Worktree offline. Showing saved info.',
  no_live_checkout: 'No live worktree. Showing saved info.',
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
      branchLabel:
        status.branch.branch ||
        i18n.t(status.branch.detached ? 'Detached HEAD' : 'Unknown branch', { ns: 'inspector' }),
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
    branchLabel: status.branch || i18n.t('Unknown branch', { ns: 'inspector' }),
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
    offlineReasonLabel: i18n.t(OFFLINE_GIT_REASON_KEYS[status.reason], { ns: 'inspector' }),
  }
}

function GitStatusBadge({ summary }: { summary: ThreadGitStatusSummary }) {
  const { t } = useTranslation('inspector')
  if (summary.availability !== 'online') {
    return (
      <span
        data-slot="thread-git-offline-badge"
        className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground"
      >
        {t('Offline snapshot')}
      </span>
    )
  }
  if (summary.clean) {
    return (
      <span
        data-slot="thread-git-clean-badge"
        className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {t('Clean working tree')}
      </span>
    )
  }
  return (
    <span
      data-slot="thread-git-dirty-badge"
      className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium tabular-nums text-status-attention"
    >
      {summary.truncated
        ? t('{{count, number}}+ uncommitted changes', { count: summary.dirtyCount })
        : t('{{count, number}} uncommitted changes', { count: summary.dirtyCount })}
    </span>
  )
}

function useThreadGitStatus(scope: string, runId: string, enabled: boolean) {
  const { i18n: currentI18n } = useTranslation('inspector')
  const query = useQuery({
    queryKey: [scope, 'threadGitStatus', runId],
    queryFn: ({ signal }) => api.threadGitStatus(runId, signal),
    enabled: enabled && Boolean(runId),
    retry: false,
  })
  const summary = useMemo(
    () => (!query.error && query.data ? summarizeThreadGitStatus(query.data) : null),
    [query.error, query.data, currentI18n.language],
  )
  return { query, summary }
}

function GitStatusHeader({ summary }: { summary: ThreadGitStatusSummary }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
        <GitBranch aria-hidden="true" />
        <span data-slot="thread-git-branch" className="truncate font-mono" title={summary.branchLabel}>
          {summary.branchLabel}
        </span>
      </div>
      <GitStatusBadge summary={summary} />
    </div>
  )
}

export function ThreadGitSummaryStrip({
  scope,
  runId,
  enabled,
}: {
  scope: string
  runId: string
  enabled: boolean
}) {
  const { query, summary } = useThreadGitStatus(scope, runId, enabled)
  if (query.error) return <Notice error={query.error} retry={query.refetch} />
  if (!summary) return null
  return (
    <div
      data-slot="thread-git-summary"
      data-git-availability={summary.availability}
      className="rounded-lg border bg-card px-2.5 py-1.5 text-xs"
    >
      <GitStatusHeader summary={summary} />
    </div>
  )
}

function ThreadGitStatusCard({ summary }: { summary: ThreadGitStatusSummary }) {
  const { t } = useTranslation('inspector')
  return (
    <div
      data-slot="thread-git-status"
      data-git-availability={summary.availability}
      className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-xs"
    >
      <GitStatusHeader summary={summary} />
      <dl className="grid grid-cols-2 gap-2">
        {summary.shortSha && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Commit')}</dt>
            <dd className="truncate font-mono text-foreground">{summary.shortSha}</dd>
          </div>
        )}
        {summary.availability === 'online' && summary.ahead !== null && summary.behind !== null && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Sync')}</dt>
            <dd data-slot="thread-git-sync" className="tabular-nums text-foreground">
              {summary.ahead === 0 && summary.behind === 0
                ? t('Up to date')
                : t('Ahead {{ahead, number}} · Behind {{behind, number}}', {
                    ahead: summary.ahead,
                    behind: summary.behind,
                  })}
            </dd>
          </div>
        )}
        {summary.availability === 'online' && summary.upstreamLabel && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Upstream')}</dt>
            <dd className="truncate font-mono text-foreground" title={summary.upstreamLabel}>
              {summary.upstreamLabel}
            </dd>
          </div>
        )}
        {summary.availability === 'online' && !summary.clean && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Changes')}</dt>
            <dd data-slot="thread-git-counts" className="tabular-nums text-foreground">
              {summary.conflictedCount > 0
                ? t(
                    'Staged {{staged, number}} · Untracked {{untracked, number}} · Conflicted {{conflicted, number}}',
                    {
                      staged: summary.stagedCount,
                      untracked: summary.untrackedCount,
                      conflicted: summary.conflictedCount,
                    },
                  )
                : t('Staged {{staged, number}} · Untracked {{untracked, number}}', {
                    staged: summary.stagedCount,
                    untracked: summary.untrackedCount,
                  })}
            </dd>
          </div>
        )}
      </dl>
      {summary.offlineReasonLabel && <p className="text-muted-foreground">{summary.offlineReasonLabel}</p>}
    </div>
  )
}

export function ThreadGitStatusSection({
  scope,
  runId,
  enabled,
}: {
  scope: string
  runId: string
  enabled: boolean
}) {
  const { t } = useTranslation('inspector')
  const { query: gitStatusQuery, summary } = useThreadGitStatus(scope, runId, enabled)
  return (
    <>
      <Notice error={gitStatusQuery.error} retry={gitStatusQuery.refetch} />
      {gitStatusQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading Git status…')}
        </p>
      )}
      {!gitStatusQuery.error && summary && <ThreadGitStatusCard summary={summary} />}
    </>
  )
}

function ThreadArtifactsSection({
  scope,
  runId,
  enabled,
  onSelectArtifact,
}: {
  scope: string
  runId: string
  enabled: boolean
  onSelectArtifact: (artifact: ArtifactListRow) => void
}) {
  const { t } = useTranslation('inspector')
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
          <h3>{t('Artifacts')}</h3>
          {artifactsQuery.isSuccess && items.length > 0 && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-xs text-foreground">
              {items.length}
            </span>
          )}
        </div>
        <Icon
          label={t('Refresh artifacts')}
          action={() => void artifactsQuery.refetch()}
          disabled={artifactsQuery.isFetching}
        >
          <RefreshCw aria-hidden="true" />
        </Icon>
      </div>
      <Notice error={artifactsQuery.error} retry={() => void artifactsQuery.refetch()} />
      {artifactsQuery.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading artifacts…')}
        </p>
      )}
      {!artifactsQuery.error && artifactsQuery.isSuccess && items.length === 0 && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('No artifacts in this thread')}
        </p>
      )}
      {!artifactsQuery.error && items.length > 0 && (
        <ArtifactSummaryRows items={items} slot="thread-artifacts-list" onSelect={onSelectArtifact} />
      )}
    </section>
  )
}

function ThreadFilesContent(props: {
  data: NonNullable<Awaited<ReturnType<typeof api.threadFiles>>>
  scoped: boolean
  onSelectFile?: (file: WorkAreaFileEntry) => void
}) {
  const { t } = useTranslation('inspector')
  const { data, scoped, onSelectFile } = props
  const unavailable = data.unavailable ?? []
  return (
    <>
      {unavailable.length > 0 && (
        <div
          role="status"
          data-slot="thread-files-unavailable"
          className="flex flex-col gap-1 rounded-lg border border-status-attention bg-card p-2 text-xs"
        >
          <div className="flex items-center gap-1.5 font-medium text-status-attention">
            <AlertTriangle aria-hidden="true" />
            <span>{t('Some repositories unavailable')}</span>
          </div>
          <p className="break-all text-muted-foreground">
            {unavailable.map(formatRepositoryLabel).join(', ')}
          </p>
        </div>
      )}
      {data.files.length === 0 && unavailable.length === 0 && (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('No changed files in this thread')}
        </p>
      )}
      {data.files.length > 0 &&
        (scoped ? (
          <ul data-slot="thread-files-list" className="flex flex-col divide-y rounded-lg border bg-card">
            {data.files.map(({ repositoryKey, path, status }) => (
              <li key={(repositoryKey ?? '') + ':' + path} className="flex items-center gap-2 p-2 text-xs">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5 break-all">
                  {repositoryKey && (
                    <span className="text-muted-foreground">{formatRepositoryLabel(repositoryKey)}</span>
                  )}
                  <code>{path}</code>
                </div>
                <FileStatusBadge status={status} />
              </li>
            ))}
          </ul>
        ) : (
          <ChangedFilesView files={data.files} onSelectFile={onSelectFile} />
        ))}
    </>
  )
}

export function InspectorFilesTab(props: {
  scope: string
  owned: boolean
  latestRunId: string
  active: boolean
  working: boolean
  data: Awaited<ReturnType<typeof api.threadFiles>> | undefined
  error: unknown
  isPending: boolean
  isFetching: boolean
  refetch: () => void
  onSelectFile?: (file: WorkAreaFileEntry) => void
  onSelectArtifact: (artifact: ArtifactListRow) => void
}) {
  const { scope, owned, latestRunId, active, working, data: response, error, isPending, isFetching } = props
  const { refetch, onSelectFile, onSelectArtifact } = props
  const { t } = useTranslation('inspector')
  const data =
    working && response?.source === 'report' && !response.files.length && !response.unavailable?.length
      ? null
      : response
  const scoped = Boolean(
    data?.files.some((file) => file.repositoryKey !== undefined) || data?.unavailable?.length,
  )
  return (
    <div className="flex flex-col gap-4">
      {owned && latestRunId && data && !scoped && (
        <ThreadGitSummaryStrip scope={scope} runId={latestRunId} enabled={active} />
      )}
      <section data-slot="inspector-files" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <FolderOpen aria-hidden="true" />
            <h3>{t('Changed files')}</h3>
            {data &&
              (data.source === 'live' ? (
                <span className="rounded-md border bg-card px-1.5 py-0.5 text-xs font-medium text-status-success">
                  {t('Live workspace')}
                </span>
              ) : (
                <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
                  {t('Execution report')}
                </span>
              ))}
          </div>
          {owned && latestRunId && (
            <Icon label={t('Refresh files')} action={refetch} disabled={isFetching}>
              <RefreshCw aria-hidden="true" />
            </Icon>
          )}
        </div>
        {!owned ? (
          <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
            {t('File list is owner-only')}
          </p>
        ) : (
          <>
            <Notice error={error} retry={refetch} />
            {isPending && (
              <p role="status" className="text-xs text-muted-foreground">
                {t('Loading files…')}
              </p>
            )}
            {!error && data === null && (
              <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
                {t('File list unavailable')}
              </p>
            )}
            {!error && data && <ThreadFilesContent data={data} scoped={scoped} onSelectFile={onSelectFile} />}
          </>
        )}
      </section>
      {owned && latestRunId && (
        <ThreadArtifactsSection
          scope={scope}
          runId={latestRunId}
          enabled={active}
          onSelectArtifact={onSelectArtifact}
        />
      )}
    </div>
  )
}
