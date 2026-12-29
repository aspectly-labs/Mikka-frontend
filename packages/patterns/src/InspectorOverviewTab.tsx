import { useTranslation } from 'react-i18next'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Detail, type FactoryActivityData } from '@mikka/client'
import { Button } from '@mikka/ui'
import { FileSpreadsheet, FileText, History, Image } from 'lucide-react'
import { StagePill, useThreadFactory } from './FactoryFlow'
import { Notice } from './controls'
import { resolveStageState, stageLabels } from './FactoryProjection'
import { InspectorPullsSection } from './InspectorPullsTab'
import { artifactTabId, imageTabId, inferArtifactPreviewKind, type WorkAreaTab } from './workAreaModel'

type ActivityArtifact = FactoryActivityData['artifacts'][number]

const ACTIVITY_STAGE_LABELS = {
  ...stageLabels,
  clarify: 'Clarify',
  execute: 'Implement',
  approval: 'Approval',
  publish: 'Publish',
  monitor: 'Monitor',
} as const

const ACTIVITY_STATUS_LABELS = {
  pending: 'Pending',
  running: 'In progress',
  waiting: 'Awaiting reply',
  passed: 'Passed',
  failed: 'Failed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
  revoked: 'Revoked',
} as const

const EVIDENCE_KIND_LABELS = {
  plan: 'Plan document',
  acceptance: 'Acceptance report',
  document: 'Document',
  image: 'Screenshot',
  video: 'Recording',
  pull_request: 'Pull request',
} as const

function toOverviewWorkAreaTab(artifact: ActivityArtifact, fallbackLabel: string): WorkAreaTab | null {
  if (artifact.kind === 'pull_request') return null
  if ('captureId' in artifact) {
    if (artifact.kind !== 'image') return null
    return {
      id: imageTabId(artifact.captureId),
      kind: 'image',
      title: artifact.title || fallbackLabel,
      src: artifact.url,
      contentType: artifact.contentType,
      size: artifact.size,
      createdAt: artifact.createdAt,
    }
  }
  return {
    id: artifactTabId(artifact.artifactId),
    kind: 'artifact',
    artifactId: artifact.artifactId,
    title: artifact.title || fallbackLabel,
    artifactKind: artifact.format === 'html' ? 'html' : 'markdown',
    latestVersion: artifact.version,
    updatedAt: artifact.createdAt,
    format: artifact.format,
  }
}

function OverviewArtifactsSection({
  artifacts,
  onOpenWorkAreaTab,
}: {
  artifacts: readonly ActivityArtifact[]
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
}) {
  const { t } = useTranslation('factory')
  const items = artifacts
    .map((art) => {
      const kindKey = EVIDENCE_KIND_LABELS[art.kind as keyof typeof EVIDENCE_KIND_LABELS]
      const tab = toOverviewWorkAreaTab(art, kindKey ? t(kindKey) : t('Document'))
      return tab ? { key: art.id, tab } : null
    })
    .filter((entry): entry is { key: string; tab: WorkAreaTab } => entry !== null)
  if (!items.length) return null
  return (
    <section data-slot="overview-artifacts" className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{t('Artifacts', { ns: 'inspector' })}</h3>
      <div className="flex flex-wrap gap-1.5">
        {items.map(({ key, tab }) => {
          const preview =
            tab.kind === 'image'
              ? 'image'
              : tab.kind === 'artifact'
                ? inferArtifactPreviewKind(tab.title, tab.artifactKind ?? 'markdown', tab.format)
                : 'document'
          return (
            <Button key={key} variant="outline" onClick={() => onOpenWorkAreaTab(tab)}>
              {preview === 'image' ? (
                <Image aria-hidden="true" />
              ) : preview === 'csv' ? (
                <FileSpreadsheet aria-hidden="true" />
              ) : (
                <FileText aria-hidden="true" />
              )}
              <span className="truncate">{tab.title}</span>
            </Button>
          )
        })}
      </div>
    </section>
  )
}

function FactoryActivityTimeline({ activity }: { activity: FactoryActivityData }) {
  const { t, i18n } = useTranslation('factory')
  const date = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const entries = useMemo(() => {
    const records = activity.events.length ? activity.events : activity.timeline.attempts
    return records.map((entry) => {
      if ('evidenceKind' in entry) {
        const kindKey = EVIDENCE_KIND_LABELS[entry.evidenceKind as keyof typeof EVIDENCE_KIND_LABELS]
        const kind = kindKey ? t(kindKey) : entry.evidenceKind
        return {
          id: entry.id,
          title: entry.title ? kind + ' · ' + entry.title : kind,
          at: entry.at,
          tone: 'success' as const,
        }
      }
      const stageKey = ACTIVITY_STAGE_LABELS[entry.stage as keyof typeof ACTIVITY_STAGE_LABELS]
      const stage = stageKey ? t(stageKey) : entry.stage
      const statusKey = ACTIVITY_STATUS_LABELS[entry.status as keyof typeof ACTIVITY_STATUS_LABELS]
      const status = statusKey ? t(statusKey) : entry.status
      return {
        id: entry.id,
        title: stage + ' · ' + (('title' in entry && entry.title) || status),
        at: 'at' in entry ? entry.at : (entry.startedAt ?? entry.createdAt ?? ''),
        tone:
          entry.status === 'failed' || entry.status === 'cancelled'
            ? ('error' as const)
            : entry.status === 'waiting' || entry.status === 'blocked'
              ? ('attention' as const)
              : entry.status === 'passed'
                ? ('success' as const)
                : ('working' as const),
      }
    })
  }, [activity, t])

  if (!entries.length) return <p className="text-xs text-muted-foreground">{t('No stage history yet')}</p>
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
              {date.format(new Date(entry.at))}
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
  onOpenWorkAreaTab,
}: {
  scope: string
  threadId: string
  history: Detail
  onOpenWorkAreaTab?: (tab: WorkAreaTab) => void
}) {
  const { t } = useTranslation('factory')
  const owned = history.thread.ownedByCurrentUser
  const { factoryTaskId, serverFlow, flow } = useThreadFactory(scope, history.thread, 'inspector')
  const pulls = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled: owned,
    refetchOnMount: false,
  })
  const activityQuery = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: !!serverFlow,
    retry: false,
  })
  const toolCount = history.chunks.filter((c) => c.chunk.type === 'tool-input-start').length

  return (
    <div data-slot="inspector-overview" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
        <h2 className="font-semibold wrap-anywhere">{history.thread.detail.name || t('Thread')}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {flow.stage && (
            <span data-slot="inspector-stage-badge" className="inline-flex">
              <StagePill
                stage={flow.stage}
                current
                state={resolveStageState(flow.stage, flow)}
                failed={flow.needsYouKind === 'failed'}
              />
            </span>
          )}
          {flow.needsYou && <span>{flow.needsYou}</span>}
          {toolCount > 0 && <span>{t('{{count, number}} tool calls', { count: toolCount })}</span>}
        </div>
      </div>
      {!activityQuery.error && activityQuery.data && onOpenWorkAreaTab && (
        <OverviewArtifactsSection
          artifacts={activityQuery.data.artifacts}
          onOpenWorkAreaTab={onOpenWorkAreaTab}
        />
      )}
      {serverFlow && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <History aria-hidden="true" />
            <h3>{t('Factory activity')}</h3>
          </div>
          <Notice error={activityQuery.error} retry={activityQuery.refetch} />
          {activityQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Loading activity…')}
            </p>
          )}
          {!activityQuery.error && activityQuery.data && (
            <FactoryActivityTimeline activity={activityQuery.data} />
          )}
          {!activityQuery.error && activityQuery.data === null && (
            <p className="text-xs text-muted-foreground">{t('No activity yet')}</p>
          )}
        </section>
      )}
      {owned && (
        <InspectorPullsSection
          scope={scope}
          threadId={threadId}
          pulls={pulls.data}
          pullsError={pulls.error}
          pullsPending={pulls.isPending}
          refetchPulls={pulls.refetch}
        />
      )}
    </div>
  )
}
