import { Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FactoryPublicStage as FactoryStage } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import {
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Code2,
  ExternalLink,
  FileText,
  LoaderCircle,
  Search,
  Wrench,
  X,
} from 'lucide-react'
import {
  factoryStageLabel,
  formatWorkerDuration,
  workerDisplayName,
  workerSlug,
  workerStatusLabel,
  type WorkerRunStep,
} from './FactoryProjection'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { AgentBrandMark, harnessBrand } from './ProviderMark'

function roleIcon(role: WorkerRunStep['role'] | null | undefined, stage: FactoryStage | undefined) {
  if (role === 'implement' || stage === 'implement') return <Code2 />
  if (role === 'plan' || stage === 'spec') return <FileText />
  if (role === 'review' || stage === 'review') return <Search />
  if (role === 'fix') return <Wrench />
  return <Bot />
}

export function WorkerRoleBadge({
  step,
  alwaysRole,
}: {
  step: Pick<WorkerRunStep, 'role' | 'stage' | 'tone'> | null
  alwaysRole?: boolean
}) {
  if (!alwaysRole && step?.tone === 'success') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-diff-add-bg text-diff-add-fg"
      >
        <Check />
      </span>
    )
  }
  if (!alwaysRole && step?.tone === 'destructive') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-diff-remove-bg text-diff-remove-fg"
      >
        <X />
      </span>
    )
  }
  if (!alwaysRole && step?.tone === 'attention') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-status-attention"
      >
        <CircleAlert />
      </span>
    )
  }
  const icon = roleIcon(step?.role, step?.stage)
  if (step?.role === 'plan' || step?.stage === 'spec') {
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-status-attention"
      >
        {icon}
      </span>
    )
  }
  if (
    step?.role === 'implement' ||
    step?.stage === 'implement' ||
    step?.role === 'review' ||
    step?.stage === 'review' ||
    step?.role === 'fix'
  ) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-status-working"
      >
        {icon}
      </span>
    )
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
    >
      {icon}
    </span>
  )
}

function StageSummaryIcon({ stage }: { stage: FactoryStage }) {
  const icon = roleIcon(null, stage)
  if (stage === 'spec')
    return (
      <span aria-hidden="true" className="inline-flex text-status-attention">
        {icon}
      </span>
    )
  if (stage === 'implement' || stage === 'review')
    return (
      <span aria-hidden="true" className="inline-flex text-status-working">
        {icon}
      </span>
    )
  return (
    <span aria-hidden="true" className="inline-flex text-muted-foreground">
      {icon}
    </span>
  )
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
      <StageSummaryIcon stage={step.stage} />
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
  const { t } = useTranslation(['factory', 'threads'])
  const duration = formatWorkerDuration(step.durationMs)
  const runtime = [step.agentName, step.harness, step.model].filter(Boolean).join(' · ')
  const chips = step.artifacts.filter((art) => art.artifactId || art.url)
  const slug = workerSlug(step)
  const rowContent = (
    <>
      <WorkerRoleBadge step={step} />
      <span className="shrink-0 font-semibold text-foreground">{slug}</span>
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
            <Bot aria-hidden="true" />
            <span className="truncate">{t('Launched {{count, number}} worker', { count: 1 })}</span>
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
              <span className="truncate tabular-nums text-muted-foreground">
                {duration ? t('Worked for {{duration}}', { duration }) : t('Working…', { ns: 'threads' })}
              </span>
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
  const liveStage = stage && stage !== 'completed' && stage !== 'cancelled' ? stage : null
  let activeStep: WorkerRunStep | null = null
  let latestForStage: WorkerRunStep | null = null
  for (const run of workerRuns) {
    if (run.tone === 'working') activeStep = run
    if (liveStage && run.stage === liveStage) latestForStage = run
  }
  if (activeStep) return { stage: liveStage ?? activeStep.stage, activeStep }
  if (!liveStage || latestForStage?.tone === 'success') return { stage: null, activeStep: null }
  return { stage: liveStage, activeStep: null }
}

export function ThreadStatusStrip({
  stage,
  stopping,
  activeStep,
  onSelectStep,
}: {
  stage: FactoryStage | null
  stopping: boolean
  activeStep: WorkerRunStep | null
  onSelectStep: (stepId: string) => void
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const effectiveStage = stage ?? activeStep?.stage ?? null
  const stageLabel = effectiveStage ? factoryStageLabel(effectiveStage) : null
  const duration = activeStep ? formatWorkerDuration(activeStep.durationMs) : null
  const statusLabel = stopping
    ? t('Stopping…', { ns: 'threads' })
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
        <span aria-hidden="true" className="inline-flex shrink-0 animate-spin text-status-working">
          <LoaderCircle />
        </span>
        <span className="truncate tabular-nums">{statusLabel}</span>
      </div>
      {activeStep && workerName && (
        <Button
          variant="outline"
          aria-label={t('Inspect worker') + ': ' + workerName}
          onClick={() => onSelectStep(activeStep.id)}
        >
          <span
            aria-hidden="true"
            className="inline-flex size-4 shrink-0 items-center justify-center rounded bg-muted text-status-working"
          >
            {roleIcon(activeStep.role, activeStep.stage)}
          </span>
          <span className="truncate font-medium">{workerName}</span>
          <ChevronRight aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}
