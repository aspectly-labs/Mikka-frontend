import { useTranslation } from 'react-i18next'
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, threadMessages, type Detail, type FactoryActivityData } from '@mikka/client'
import { AgentLanesTrail, projectFactoryAgentsToLanes } from './AgentLanesTrail'
import { Button } from '@mikka/ui'
import { ChevronRight, History } from 'lucide-react'
import { StagePill, useFactoryActivity, useThreadFactory } from './FactoryFlow'
import { Notice } from './controls'
import {
  activityStageLabel,
  artifactKindLabel,
  formatInboxTime,
  resolveStageState,
  workerRunTone,
  workerStatusLabel,
} from './FactoryProjection'
import { EventToneDot } from './WorkerTimeline'
import { InspectorPullsSection } from './InspectorPullsTab'
import { ArtifactChips } from './WorkAreaTabs'
import { artifactTabId, imageTabId, inferArtifactPreviewKind, type WorkAreaTab } from './workAreaModel'

type ActivityArtifact = FactoryActivityData['artifacts'][number]

function toOverviewWorkAreaTab(
  taskId: string,
  artifact: ActivityArtifact,
  fallbackLabel: string,
): WorkAreaTab | null {
  if (artifact.kind === 'pull_request') return null
  if ('captureId' in artifact) {
    if (artifact.kind !== 'image') return null
    return {
      id: imageTabId(artifact.captureId),
      kind: 'image',
      title: artifact.title || fallbackLabel,
      taskId,
      captureId: artifact.captureId,
      contentType: artifact.contentType,
      size: artifact.size,
      createdAt: artifact.createdAt,
    }
  }
  return {
    id: artifactTabId(artifact.artifactId) + ':v' + artifact.version,
    kind: 'artifact',
    artifactId: artifact.artifactId,
    title: (artifact.title || fallbackLabel) + ' · v' + artifact.version,
    artifactKind: artifact.format === 'html' ? 'html' : 'markdown',
    recorded: { version: artifact.version, title: artifact.title || fallbackLabel },
    updatedAt: artifact.createdAt,
    format: artifact.format,
  }
}

function OverviewArtifactsSection({
  activity,
  onOpenWorkAreaTab,
}: {
  activity: FactoryActivityData
  onOpenWorkAreaTab: (tab: WorkAreaTab) => void
}) {
  const { t } = useTranslation('factory')
  const items = activity.artifacts
    .map((art) => {
      const tab = toOverviewWorkAreaTab(activity.task.id, art, artifactKindLabel(art.kind))
      if (!tab) return null
      const previewKind =
        tab.kind === 'image'
          ? 'image'
          : tab.kind === 'artifact'
            ? inferArtifactPreviewKind(
                tab.recorded?.title ?? tab.title,
                tab.artifactKind ?? 'markdown',
                tab.format,
              )
            : 'document'
      return {
        key: art.id,
        title: tab.title,
        previewKind,
        onOpen: () => onOpenWorkAreaTab(tab),
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
  if (!items.length) return null
  return (
    <section data-slot="overview-artifacts" className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{t('Artifacts', { ns: 'inspector' })}</h3>
      <ArtifactChips items={items} slot="overview-artifact-chips" />
    </section>
  )
}

export function FactoryActivityTimeline({
  activity,
  onSelectWorker,
  onOpenWorkAreaTab,
}: {
  activity: FactoryActivityData
  onSelectWorker?: (id: string) => void
  onOpenWorkAreaTab?: (tab: WorkAreaTab) => void
}) {
  const { t, i18n } = useTranslation('factory')
  const language = i18n.language
  const entries = useMemo(() => {
    void language
    const steps = new Map(activity.timeline.attempts.map((step) => [step.id, step]))
    const artifacts = new Map(activity.artifacts.map((art) => [art.id, art]))
    const records = activity.events.length ? activity.events : activity.timeline.attempts
    return records.map((entry) => {
      if ('evidenceKind' in entry) {
        const kind = artifactKindLabel(entry.evidenceKind)
        const art = artifacts.get(entry.sourceId)
        const tab =
          entry.factoryTaskId === activity.task.id &&
          art &&
          art.kind === entry.evidenceKind &&
          art.attemptId === entry.attemptId &&
          art.runId === entry.runId &&
          (!('artifactId' in art) || (art.artifactId === entry.artifactId && art.version === entry.version))
            ? toOverviewWorkAreaTab(activity.task.id, art, kind)
            : null
        return {
          id: entry.id,
          title: tab?.title ?? (entry.title ? kind + ' · ' + entry.title : kind),
          open: tab && onOpenWorkAreaTab ? () => onOpenWorkAreaTab(tab) : undefined,
          at: entry.at,
          tone: 'success' as const,
        }
      }
      const step =
        'attemptId' in entry
          ? entry.factoryTaskId === activity.task.id && entry.attemptId && steps.get(entry.attemptId)
          : entry
      return {
        id: entry.id,
        open:
          step && step.runId === entry.runId && onSelectWorker ? () => onSelectWorker(step.id) : undefined,
        title:
          activityStageLabel(entry.stage) +
          ' · ' +
          (('title' in entry && entry.title) || workerStatusLabel(entry.status)),
        at: 'at' in entry ? entry.at : (entry.startedAt ?? entry.createdAt ?? ''),
        tone: entry.status === 'cancelled' ? ('destructive' as const) : workerRunTone(entry.status),
      }
    })
  }, [activity, language, onSelectWorker, onOpenWorkAreaTab])

  if (!entries.length) return <p className="text-xs text-muted-foreground">{t('No stage history yet')}</p>
  return (
    <ol data-slot="factory-activity-timeline" className="flex flex-col gap-2 border-l pl-3">
      {entries.map((entry) => {
        const content = (
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs">
            <EventToneDot tone={entry.tone} />
            <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
            {entry.at && (
              <time dateTime={entry.at} className="shrink-0 tabular-nums text-muted-foreground">
                {formatInboxTime(entry.at, language)}
              </time>
            )}
            {entry.open && <ChevronRight aria-hidden="true" />}
          </span>
        )
        return (
          <li key={entry.id} className="min-w-0">
            {entry.open ? (
              <Button variant="row" title={entry.title} onClick={entry.open}>
                {content}
              </Button>
            ) : (
              <div className="px-2.5 py-1.5">{content}</div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function InspectorOverviewTab({
  scope,
  threadId,
  history,
  onSelectWorker,
  onOpenWorkAreaTab,
}: {
  scope: string
  threadId: string
  history: Detail
  onSelectWorker?: (id: string) => void
  onOpenWorkAreaTab?: (tab: WorkAreaTab) => void
}) {
  const { t } = useTranslation('factory')
  const owned = history.thread.ownedByCurrentUser
  const { serverFlow, flow } = useThreadFactory(scope, history.thread, 'inspector')
  const pulls = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled: owned && !!history.thread.latestRunId,
    refetchOnMount: false,
  })
  const activityQuery = useFactoryActivity(scope, serverFlow)
  const toolCount = useMemo(
    () => threadMessages(history).reduce((sum, row) => sum + row.tools.length, 0),
    [history],
  )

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
        <OverviewArtifactsSection activity={activityQuery.data} onOpenWorkAreaTab={onOpenWorkAreaTab} />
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
            <>
              <AgentLanesTrail
                workers={projectFactoryAgentsToLanes(activityQuery.data.agents)}
                onSelectWorker={onSelectWorker}
              />
              <FactoryActivityTimeline
                activity={activityQuery.data}
                onSelectWorker={onSelectWorker}
                onOpenWorkAreaTab={onOpenWorkAreaTab}
              />
            </>
          )}
          {!activityQuery.error && activityQuery.data === null && (
            <p className="text-xs text-muted-foreground">{t('No activity yet')}</p>
          )}
        </section>
      )}
      {owned && history.thread.latestRunId && (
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
