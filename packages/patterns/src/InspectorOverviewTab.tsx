import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Detail, type FactoryActivityData, type FactoryPublicStage, type Pull } from '@mikka/client'
import { History } from 'lucide-react'
import { Notice } from './controls'
import { factoryStageLabel, projectWarpFactory, type PullsReadState } from './FactoryProjection'
import { InspectorPullsSection } from './InspectorPullsTab'

const ACTIVITY_STAGE_LABELS: Record<string, string> = {
  triage: '分诊',
  clarify: '澄清',
  spec: '方案',
  implement: '实现',
  execute: '实现',
  review: '审阅',
  approval: '验收',
  publish: '发布',
  monitor: '监控',
  handoff: '交给你',
  completed: '完成',
  cancelled: '已取消',
}

const ACTIVITY_STATUS_LABELS: Record<string, string> = {
  pending: '等待中',
  running: '进行中',
  waiting: '等待回应',
  passed: '已通过',
  failed: '失败',
  blocked: '阻塞',
  cancelled: '已取消',
  revoked: '已撤销',
}

const EVIDENCE_KIND_LABELS: Record<string, string> = {
  plan: '方案文档',
  acceptance: '验收报告',
  document: '文档',
  image: '截图',
  video: '录屏',
  pull_request: '拉取请求',
}

const ACTIVE_THREAD_STATUSES = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])

function formatActivityTime(iso?: string | null): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  const hour = String(parsed.getHours()).padStart(2, '0')
  const minute = String(parsed.getMinutes()).padStart(2, '0')
  return month + '-' + day + ' ' + hour + ':' + minute
}

function StageBadge({
  stage,
  working,
  needsYou,
}: {
  stage: FactoryPublicStage
  working: boolean
  needsYou?: string
}) {
  const label = factoryStageLabel(stage)
  if (stage === 'cancelled' || needsYou === '执行失败')
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  if (needsYou)
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  if (working)
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  if (stage === 'completed')
    return (
      <span
        data-slot="inspector-stage-badge"
        className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  return (
    <span
      data-slot="inspector-stage-badge"
      className="inline-flex items-center rounded-md border bg-card px-2 py-0.5 text-xs font-medium text-foreground"
    >
      {label}
    </span>
  )
}

function FactoryActivityTimeline({ activity }: { activity: FactoryActivityData }) {
  const entries = useMemo(() => {
    if (activity.events.length > 0) {
      return activity.events.map((event) => {
        if (event.kind === 'factory_gate') {
          const stageLabel = ACTIVITY_STAGE_LABELS[event.stage] ?? event.stage
          const statusLabel = ACTIVITY_STATUS_LABELS[event.status] ?? event.status
          return {
            id: event.id,
            title: stageLabel + ' · ' + statusLabel,
            at: event.at,
            tone:
              event.status === 'failed' || event.status === 'cancelled'
                ? ('error' as const)
                : event.status === 'waiting' || event.status === 'blocked'
                  ? ('attention' as const)
                  : event.status === 'passed'
                    ? ('success' as const)
                    : ('working' as const),
          }
        }
        const kindLabel = EVIDENCE_KIND_LABELS[event.evidenceKind] ?? event.evidenceKind
        return {
          id: event.id,
          title: event.title ? kindLabel + ' · ' + event.title : kindLabel,
          at: event.at,
          tone: 'success' as const,
        }
      })
    }
    return activity.timeline.attempts.map((attempt) => {
      const stageLabel = factoryStageLabel(attempt.stage)
      const statusLabel = ACTIVITY_STATUS_LABELS[attempt.status] ?? attempt.status
      return {
        id: attempt.id,
        title: attempt.title ? stageLabel + ' · ' + attempt.title : stageLabel + ' · ' + statusLabel,
        at: attempt.startedAt ?? attempt.createdAt ?? '',
        tone:
          attempt.status === 'failed' || attempt.status === 'cancelled'
            ? ('error' as const)
            : attempt.status === 'waiting' || attempt.status === 'blocked'
              ? ('attention' as const)
              : attempt.status === 'passed'
                ? ('success' as const)
                : ('working' as const),
      }
    })
  }, [activity])

  if (!entries.length) return <p className="text-xs text-muted-foreground">暂无阶段流转记录</p>
  return (
    <ol data-slot="factory-activity-timeline" className="flex flex-col gap-2 border-l pl-3">
      {entries.map((entry) => (
        <li key={entry.id} className="flex items-start justify-between gap-2 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {entry.tone === 'error' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
            ) : entry.tone === 'attention' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
            ) : entry.tone === 'success' ? (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
            ) : (
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
            )}
            <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
          </div>
          {entry.at && (
            <time dateTime={entry.at} className="shrink-0 tabular-nums text-muted-foreground">
              {formatActivityTime(entry.at)}
            </time>
          )}
        </li>
      ))}
    </ol>
  )
}

export function InspectorOverviewTab({
  scope,
  threadId,
  history,
  owned,
  workspaceId,
  pulls,
  pullsError,
  pullsPending,
  refetchPulls,
}: {
  scope: string
  threadId: string
  history: Detail
  owned: boolean
  workspaceId?: string
  pulls: Pull[] | null | undefined
  pullsError: unknown
  pullsPending: boolean
  refetchPulls: () => void
}) {
  const directFactoryTaskId = history.thread.factoryTaskId ?? undefined
  const directIssueId = history.thread.issueId
  const threadIssueQuery = useQuery({
    queryKey: [scope, 'threadIssue', threadId],
    queryFn: ({ signal }) => api.threadIssue(threadId, signal),
    enabled: owned && !directFactoryTaskId && directIssueId === undefined,
    retry: false,
  })
  const issueId = directIssueId ?? (!threadIssueQuery.error ? threadIssueQuery.data : null) ?? undefined
  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', issueId],
    queryFn: ({ signal }) => api.taskPresentationForIssue(workspaceId!, issueId!, signal),
    enabled: owned && !directFactoryTaskId && Boolean(issueId && workspaceId),
    retry: false,
  })
  const factoryTaskId = directFactoryTaskId ?? presentation.data?.factoryTaskId ?? undefined
  const factoryFlowQuery = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: owned && Boolean(factoryTaskId),
    retry: false,
  })
  const activityQuery = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: owned && Boolean(factoryTaskId),
    retry: false,
  })
  const toolCount = history.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const pullsState: PullsReadState =
    !owned || pullsError || pulls === null ? 'unavailable' : pullsPending ? 'loading' : 'ready'
  const serverFlow =
    (!factoryFlowQuery.error ? factoryFlowQuery.data : null) ??
    (!activityQuery.error ? activityQuery.data?.task : null) ??
    null
  const flow = projectWarpFactory(
    history,
    pullsError ? null : pulls,
    pullsState,
    serverFlow,
    presentation.error ? null : presentation.data,
  )
  const working = Boolean(flow.working || ACTIVE_THREAD_STATUSES.has(history.thread.status))

  return (
    <div data-slot="inspector-overview" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
        <h2 className="font-semibold wrap-anywhere">{history.thread.detail.name || '工作线程'}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StageBadge stage={flow.stage} working={working} needsYou={flow.needsYou} />
          {flow.needsYou && <span>{flow.needsYou}</span>}
          {toolCount > 0 && <span>工具调用 {toolCount} 次</span>}
        </div>
      </div>
      {owned && factoryTaskId && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <History aria-hidden="true" />
            <h3>Warp Factory 动态</h3>
          </div>
          <Notice error={activityQuery.error} retry={activityQuery.refetch} />
          {activityQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在加载流程记录…
            </p>
          )}
          {!activityQuery.error && activityQuery.data && (
            <FactoryActivityTimeline activity={activityQuery.data} />
          )}
          {!activityQuery.error && activityQuery.data === null && (
            <p className="text-xs text-muted-foreground">暂无流程动态</p>
          )}
        </section>
      )}
      {owned && (
        <InspectorPullsSection
          scope={scope}
          threadId={threadId}
          pulls={pulls}
          pullsError={pullsError}
          pullsPending={pullsPending}
          refetchPulls={refetchPulls}
        />
      )}
    </div>
  )
}
