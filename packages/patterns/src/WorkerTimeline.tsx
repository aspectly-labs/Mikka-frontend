import { Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FactoryPublicStage as FactoryStage } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock,
  ExternalLink,
  FileText,
  UserCheck,
} from 'lucide-react'
import { WorkerMark } from './WorkerMark'
import {
  factoryStageLabel,
  formatWorkerDuration,
  workerDisplayName,
  workerTraceLabel,
  workerStatusLabel,
  type WorkerRunStep,
} from './FactoryProjection'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { AgentBrandMark, harnessBrand } from './ProviderMark'

export function WorkerRoleBadge({ step }: { step: WorkerRunStep | null }) {
  if (!step) return null
  if (!step.runId && step.stage === 'handoff') return <UserCheck aria-hidden="true" />
  return <WorkerMark role={step.role ?? step.stage} working={step.tone === 'working' && !!step.runId} />
}

function StageSummaryLine({ step, duration }: { step: WorkerRunStep; duration: string | null }) {
  const { t } = useTranslation('factory')
  if (step.tone === 'working' || step.status === 'pending') return null
  const stageName = factoryStageLabel(step.stage)
  const detail =
    step.tone === 'success'
      ? duration
        ? t('Completed in {{duration}}', { duration })
        : t('Completed')
      : workerStatusLabel(step.status)
  return (
    <div data-slot="worker-stage-summary" className="flex flex-wrap items-center gap-2 pl-2 pt-0.5 text-xs">
      <span className="font-semibold text-foreground">{stageName}</span>
      <span className="tabular-nums text-muted-foreground">{detail}</span>
      {step.tone === 'success' && (
        <span aria-hidden="true" className="inline-flex text-status-success">
          <CircleCheck />
        </span>
      )}
      {step.tone === 'destructive' && (
        <span aria-hidden="true" className="inline-flex text-destructive">
          <CircleAlert />
        </span>
      )}
      {step.tone === 'attention' && (
        <span aria-hidden="true" className="inline-flex text-status-attention">
          <CircleAlert />
        </span>
      )}
    </div>
  )
}

function WorkerStepTimelineItem({
  step,
  selected,
  onSelectStep,
  onOpenArtifact,
}: {
  step: WorkerRunStep
  selected: boolean
  onSelectStep?: (stepId: string) => void
  onOpenArtifact: (artifactId: string) => void
}) {
  const { t } = useTranslation('factory')
  const duration = formatWorkerDuration(step.durationMs)
  const runtime = [step.agentName, step.harness, step.model].filter(Boolean).join(' · ')
  const chips = step.artifacts.filter((art) => art.artifactId || art.url)
  const name = step.runId ? workerDisplayName(step) : factoryStageLabel(step.stage)
  const rowContent = (
    <>
      <WorkerRoleBadge step={step} />
      <span className="shrink-0 font-semibold text-foreground">{name}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{step.title}</span>
      {onSelectStep && (
        <span aria-hidden="true" className="shrink-0 text-muted-foreground">
          <ChevronRight />
        </span>
      )}
    </>
  )

  return (
    <li data-slot="worker-run-step" data-stage-id={step.stage} className="flex flex-col gap-1.5 py-1 text-xs">
      <Disclosure
        defaultOpen
        trigger={
          <span className="inline-flex min-w-0 items-center gap-2 text-muted-foreground">
            <span className="truncate">
              {step.runId && step.startedAt
                ? t('Launched {{count, number}} worker', { count: 1 })
                : workerStatusLabel(step.status)}
            </span>
          </span>
        }
      >
        <div className="ml-2 mt-1 flex flex-col gap-1 border-l pl-3">
          {onSelectStep ? (
            <Button variant="row" aria-pressed={selected} onClick={() => onSelectStep(step.id)}>
              {rowContent}
            </Button>
          ) : (
            <div className="flex items-center gap-2.5 py-1">{rowContent}</div>
          )}
        </div>
      </Disclosure>

      {(duration || runtime || chips.length > 0 || step.tone === 'working') && (
        <div data-slot="worker-worked-disclosure" className="w-fit max-w-full">
          <Disclosure
            trigger={
              <span className="truncate tabular-nums text-muted-foreground">{workerTraceLabel(step)}</span>
            }
          >
            <div className="ml-2 mt-1 flex flex-col gap-2 border-l pl-3 pb-1 text-xs">
              {runtime && (
                <p className="flex items-center gap-1.5 text-muted-foreground wrap-anywhere">
                  {step.harnessId && <AgentBrandMark brand={harnessBrand(step.harnessId)} />}
                  {runtime}
                </p>
              )}
              {chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {chips.map((art) =>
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
              )}
            </div>
          </Disclosure>
        </div>
      )}

      <StageSummaryLine step={step} duration={duration} />
    </li>
  )
}

export function WorkerRunTimeline({
  scope,
  runs,
  selectedStepId,
  onSelectStep,
}: {
  scope: string
  runs: readonly WorkerRunStep[]
  selectedStepId?: string | null
  onSelectStep?: (stepId: string) => void
}) {
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  if (runs.length === 0) return null

  return (
    <div data-slot="worker-run-timeline" className="flex flex-col gap-2">
      <ol data-slot="worker-run-steps" className="flex flex-col gap-3">
        {runs.map((step) => (
          <WorkerStepTimelineItem
            key={step.id}
            step={step}
            selected={selectedStepId === step.id}
            onSelectStep={onSelectStep}
            onOpenArtifact={setSelectedArtifactId}
          />
        ))}
      </ol>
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
    </div>
  )
}

export function resolveActiveThreadStatus(
  stage: FactoryStage | null,
  workerRuns: readonly WorkerRunStep[],
): { stage: FactoryStage | null; activeStep: WorkerRunStep | null } {
  if (stage === 'completed' || stage === 'cancelled') return { stage: null, activeStep: null }
  const latest = workerRuns.findLast((run) => !stage || run.stage === stage)
  if (latest?.tone === 'working' && latest.runId && !latest.endedAt)
    return { stage: latest.stage, activeStep: latest }
  return {
    stage: latest && latest.tone !== 'working' && latest.status !== 'pending' ? null : stage,
    activeStep: null,
  }
}

export function ThreadStatusStrip({
  stage,
  stopping,
  queued = false,
  activeStep,
  onSelectStep,
}: {
  stage: FactoryStage | null
  stopping: boolean
  queued?: boolean
  activeStep: WorkerRunStep | null
  onSelectStep: (stepId: string) => void
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const effectiveStage = stage ?? activeStep?.stage ?? null
  const stageLabel = effectiveStage ? factoryStageLabel(effectiveStage) : null
  const duration = activeStep ? formatWorkerDuration(activeStep.durationMs) : null
  const statusLabel = stopping
    ? t('Stopping…', { ns: 'threads' })
    : queued
      ? t('Queued')
      : stageLabel && duration
        ? t('{{stage}} in progress · {{duration}} elapsed', { stage: stageLabel, duration })
        : stageLabel
          ? t('{{stage}} in progress', { stage: stageLabel })
          : t('Working…', { ns: 'threads' })
  const workerName = activeStep ? workerDisplayName(activeStep) : null

  return (
    <div
      data-slot="thread-status-strip"
      className="mb-2 flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-1.5 text-xs shadow-sm"
    >
      <div role="status" className="flex min-w-0 items-center gap-2 font-medium text-foreground">
        {stopping || queued ? (
          <Clock aria-hidden="true" />
        ) : (
          <WorkerMark role={activeStep?.role ?? effectiveStage} working={effectiveStage !== 'handoff'} />
        )}
        <span className="truncate tabular-nums">{statusLabel}</span>
      </div>
      {!queued && activeStep && workerName && (
        <Button
          variant="outline"
          aria-label={t('Inspect worker') + ': ' + workerName}
          onClick={() => onSelectStep(activeStep.id)}
        >
          {activeStep.harnessId && <AgentBrandMark brand={harnessBrand(activeStep.harnessId)} />}
          <span className="truncate font-medium">{workerName}</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
