import { Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Detail } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { ArrowLeft, ExternalLink, FileText, GitPullRequest, Wrench } from 'lucide-react'
import { Notice } from './controls'
import { useThreadFactory } from './FactoryFlow'
import {
  formatInboxTime,
  formatWorkerDuration,
  projectWorkerStepDetail,
  reviewVerdictLabels,
  workerStatusLabel,
  type WorkerRunTone,
  type WorkerStepDetail,
} from './FactoryProjection'
import { summarizeToolTrace } from './MessageRenderer'
import { SemanticPill } from './PlanningBadges'
import { ArtifactDetailDrawer } from './WorkspaceLink'

function EventToneDot({ tone }: { tone: WorkerRunTone }) {
  if (tone === 'destructive')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
  if (tone === 'attention')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
  if (tone === 'success')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
}

function StepSummaryCard({ step, language }: { step: WorkerStepDetail; language: string }) {
  const { t } = useTranslation('factory')
  const duration = formatWorkerDuration(step.durationMs)
  const runtime = [step.agentName, step.harness, step.model, step.machineName].filter(Boolean).join(' · ')
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <h2 className="font-semibold wrap-anywhere">{step.title}</h2>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <SemanticPill slot="worker-step-status" label={workerStatusLabel(step.status)} tone={step.tone} />
        <SemanticPill slot="worker-step-stage" label={step.stageLabel} tone="neutral" />
        {step.roleLabel && step.roleLabel !== step.stageLabel && (
          <SemanticPill slot="worker-step-role" label={step.roleLabel} tone="muted" />
        )}
        {duration && <span className="tabular-nums text-muted-foreground">{duration}</span>}
      </div>
      {runtime && (
        <p data-slot="worker-step-runtime" className="text-xs text-muted-foreground wrap-anywhere">
          {runtime}
        </p>
      )}
      {(step.startedAt || step.endedAt) && (
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-muted-foreground">
          {step.startedAt && (
            <span>
              {t('Started')} · {formatInboxTime(step.startedAt, language)}
            </span>
          )}
          {step.endedAt && (
            <span>
              {t('Ended')} · {formatInboxTime(step.endedAt, language)}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function StepArtifactsSection({
  step,
  onOpenArtifact,
}: {
  step: WorkerStepDetail
  onOpenArtifact: (artifactId: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <>
      {step.documents.length > 0 && (
        <section data-slot="worker-step-artifacts" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Artifacts')}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {step.documents.map((art) =>
              art.artifactId ? (
                <Button key={art.id} variant="outline" onClick={() => onOpenArtifact(art.artifactId!)}>
                  <FileText aria-hidden="true" />
                  <span className="truncate">{art.title}</span>
                </Button>
              ) : (
                <a
                  key={art.id}
                  href={art.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-variant="outline"
                  className="btn border text-xs"
                >
                  <ExternalLink aria-hidden="true" />
                  <span className="truncate">{art.title}</span>
                </a>
              ),
            )}
          </div>
        </section>
      )}
      {step.pullRequests.length > 0 && (
        <section data-slot="worker-step-pulls" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Pull requests')}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {step.pullRequests.map((pr) => (
              <a
                key={pr.id}
                href={pr.url}
                target="_blank"
                rel="noopener noreferrer"
                data-variant="outline"
                className="btn border text-xs"
              >
                <GitPullRequest aria-hidden="true" />
                <span className="truncate">{pr.title}</span>
                <ExternalLink aria-hidden="true" />
              </a>
            ))}
          </div>
        </section>
      )}
    </>
  )
}

function StepActivityBody({
  step,
  language,
  onOpenArtifact,
}: {
  step: WorkerStepDetail
  language: string
  onOpenArtifact: (artifactId: string) => void
}) {
  const { t } = useTranslation('factory')
  const toolTrace = useMemo(() => summarizeToolTrace(step.toolNames), [step.toolNames])
  const hasDetails = Boolean(
    step.failureReason ||
    step.reviewVerdict ||
    toolTrace ||
    step.waits.length > 0 ||
    step.events.length > 0 ||
    step.documents.length > 0 ||
    step.pullRequests.length > 0,
  )
  return (
    <>
      <StepSummaryCard step={step} language={language} />
      {step.failureReason && (
        <div
          data-slot="worker-step-failure"
          className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-xs"
        >
          <h3 className="font-medium text-destructive">{t('Failure reason')}</h3>
          <p className="text-muted-foreground wrap-anywhere">{step.failureReason}</p>
        </div>
      )}
      {step.reviewVerdict && (
        <div
          data-slot="worker-step-verdict"
          className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-xs"
        >
          <h3 className="font-medium text-foreground">{t('Review')}</h3>
          <p className="text-muted-foreground">{t(reviewVerdictLabels[step.reviewVerdict])}</p>
        </div>
      )}
      {toolTrace && (
        <section data-slot="worker-step-tools" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Tool calls')}</h3>
          <div className="trace-panel">
            <Disclosure
              defaultOpen
              trigger={
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Wrench aria-hidden="true" />
                  <span className="truncate">{toolTrace.label}</span>
                </span>
              }
            >
              <ol className="mt-1.5 ml-2 flex flex-col gap-1 border-l pl-3 text-xs text-muted-foreground">
                {toolTrace.groups.map((group, idx) => (
                  <li key={idx} className="flex items-center gap-2 py-0.5">
                    <Wrench aria-hidden="true" />
                    <span className="font-mono break-all text-foreground">{group.label}</span>
                  </li>
                ))}
              </ol>
            </Disclosure>
          </div>
        </section>
      )}
      {step.waits.length > 0 && (
        <section data-slot="worker-step-waits" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Waiting history')}</h3>
          <ol className="flex flex-col gap-1.5 text-xs">
            {step.waits.map((wait) => {
              const waitDuration = formatWorkerDuration(wait.durationMs)
              return (
                <li key={wait.id} className="flex items-center justify-between gap-2">
                  <span className="text-foreground">{wait.label}</span>
                  {waitDuration && (
                    <span className="shrink-0 tabular-nums text-muted-foreground">{waitDuration}</span>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      )}
      {step.events.length > 0 && (
        <section data-slot="worker-step-events" className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Stage events')}</h3>
          <ol className="flex flex-col gap-2 border-l pl-3">
            {step.events.map((event) => (
              <li key={event.id} className="flex items-start justify-between gap-2 text-xs">
                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                  <EventToneDot tone={event.tone} />
                  <span className="min-w-0 flex-1 truncate text-foreground">{event.title}</span>
                </div>
                {event.at && (
                  <time dateTime={event.at} className="shrink-0 tabular-nums text-muted-foreground">
                    {formatInboxTime(event.at, language)}
                  </time>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <StepArtifactsSection step={step} onOpenArtifact={onOpenArtifact} />
      {!hasDetails && <p className="text-xs text-muted-foreground">{t('No details recorded yet')}</p>}
    </>
  )
}

export function WorkerStepPane({
  scope,
  history,
  stepId,
  onBack,
}: {
  scope: string
  history: Detail
  stepId: string
  onBack: () => void
}) {
  const { t, i18n } = useTranslation('factory')
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  const { factoryTaskId, serverFlow, flowError, refetchFlow } = useThreadFactory(
    scope,
    history.thread,
    'inspector',
  )
  const activityQuery = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: !!serverFlow && !!factoryTaskId,
    retry: false,
  })
  const language = i18n.language
  const step = useMemo(() => {
    void language
    return projectWorkerStepDetail(
      serverFlow && !activityQuery.error ? activityQuery.data : null,
      stepId,
      history,
    )
  }, [serverFlow, activityQuery.error, activityQuery.data, stepId, history, language])

  return (
    <section data-slot="worker-step-pane" aria-label={t('Step details')} className="flex flex-col gap-3">
      <Button variant="row" onClick={onBack}>
        <ArrowLeft aria-hidden="true" />
        <span>{t('Back to inspector')}</span>
      </Button>
      {flowError ? (
        <Notice error={flowError} retry={refetchFlow} />
      ) : activityQuery.error ? (
        <Notice error={activityQuery.error} retry={activityQuery.refetch} />
      ) : activityQuery.isLoading ? (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading activity…')}
        </p>
      ) : !step ? (
        <p className="text-xs text-muted-foreground">{t('Step unavailable')}</p>
      ) : (
        <StepActivityBody step={step} language={language} onOpenArtifact={setSelectedArtifactId} />
      )}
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
    </section>
  )
}
