import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FactoryPublicStage as FactoryStage, Message } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ChevronRight, CircleAlert, CircleCheck, Clock, UserCheck } from 'lucide-react'
import { toEpochMs } from './toolCallHelpers'
import { WorkerMark } from './WorkerMark'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  formatWorkerDuration,
  workerDisplayName,
  workerStatusLabel,
  type FactoryProjection,
  type WorkerRunArtifact,
  type WorkerRunStep,
  type WorkerRunTone,
} from './FactoryProjection'
import { WorkerArtifactChips } from './WorkerArtifactChips'
import { AgentBrandMark, harnessBrand } from './ProviderMark'

export function EventToneDot({ tone }: { tone: WorkerRunTone | 'error' }) {
  if (tone === 'destructive' || tone === 'error')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
  if (tone === 'attention')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
  if (tone === 'success')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
}

export function WorkerRoleBadge({ step }: { step: WorkerRunStep | null }) {
  if (!step) return null
  if (!step.runId && step.stage === 'handoff') return <UserCheck aria-hidden="true" />
  return (
    <WorkerMark
      role={step.role ?? step.stage}
      working={step.tone === 'working' && !!step.runId && !step.endedAt}
    />
  )
}

function WorkerStepTimelineItem({
  step,
  selected,
  onSelectStep,
  scope,
}: {
  step: WorkerRunStep
  selected: boolean
  onSelectStep: (stepId: string) => void
  scope: string
}) {
  const { t } = useTranslation('factory')
  const runtime = [step.harness, step.model].filter(Boolean).join(' · ')
  const chips = step.artifacts
  const name = workerDisplayName(step)
  const duration = step.tone === 'success' && formatWorkerDuration(step.durationMs)
  const status = duration ? t('Completed in {{duration}}', { duration }) : workerStatusLabel(step.status)
  const hasPlan = step.role === 'plan' && chips.some((art) => art.kind === 'plan')
  const summary = !hasPlan && step.title !== name && step.title

  return (
    <li
      data-slot="worker-run-step"
      data-stage-id={step.stage}
      className="flex min-w-0 flex-wrap items-center gap-1"
    >
      <div className="min-w-0 flex-auto">
        <Button variant="row" aria-pressed={selected} onClick={() => onSelectStep(step.id)}>
          <WorkerRoleBadge step={step} />
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 py-1 text-xs text-muted-foreground">
            <span className="truncate text-sm font-medium text-foreground">{name}</span>
            {summary && <span className="min-w-0 flex-auto truncate">{summary}</span>}
            {runtime && (
              <span data-slot="worker-runtime" className="flex min-w-0 items-center gap-1">
                {step.harnessId && <AgentBrandMark brand={harnessBrand(step.harnessId)} />}
                <span className="truncate">{runtime}</span>
              </span>
            )}
            <span
              data-slot="worker-stage-summary"
              className="ml-auto inline-flex items-center gap-1 tabular-nums"
            >
              {status}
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
            </span>
          </span>
          <span aria-hidden="true" className="inline-flex text-muted-foreground">
            <ChevronRight />
          </span>
        </Button>
      </div>
      <WorkerArtifactChips scope={scope} items={chips} slot="worker-timeline-artifacts" />
    </li>
  )
}

export function WorkerRunTimeline({
  scope,
  flow,
  runs,
  messages = [],
  selectedStepId,
  onSelectStep,
}: {
  scope: string
  flow?: FactoryProjection
  runs: readonly WorkerRunStep[]
  messages?: readonly Pick<Message, 'from' | 'text'>[]
  selectedStepId?: string | null
  onSelectStep: (stepId: string) => void
}) {
  const completion = flow?.outcome === 'delivery' && flow.completion
  const merged = flow?.mergedUrl
  // Approval and publication share the public handoff stage. The decision
  // or its receipt speaks for these gates. Keep failed attempts and repairs.
  const hasDecision = flow?.needsYouKind === 'pr_review' || flow?.mergeIssue || flow?.completion
  const steps = runs.filter((step) => {
    if (step.stage !== 'handoff' || step.runId) return true
    if (step.tone === 'success') return !hasDecision && step === runs.at(-1)
    return !hasDecision || (step.status !== 'pending' && step.status !== 'waiting')
  })
  if (!steps.length && !completion) return null

  const replies = new Set<string>()
  for (const row of messages) if (row.from === 'coordinator') replies.add(row.text.trim())

  // A previous submission of the same report may have kind "document".
  // Only the timeline groups versions. The drawer uses the full attempt.
  const report = flow?.acceptance
  const documents = new Map<string, WorkerRunArtifact>()
  for (const step of steps) {
    for (const item of step.artifacts) {
      const { artifactId, version } = item
      if (!artifactId) continue
      if (artifactId === report?.artifactId) {
        if (step.runId === report.runId && version === report.version) documents.set(artifactId, item)
      } else if (version > (documents.get(artifactId)?.version ?? 0)) documents.set(artifactId, item)
    }
  }
  const pull = flow?.pullUrl ?? merged ?? flow?.mergeIssue?.url
  const chips = (step: WorkerRunStep) =>
    step.artifacts.filter((art) =>
      art.artifactId
        ? documents.get(art.artifactId) === art
        : art.url && (art.kind !== 'pull_request' || !pull),
    )

  return (
    <ol data-slot="worker-run-timeline" className="flex min-w-0 flex-col gap-1">
      {steps.map((step) => (
        <WorkerStepTimelineItem
          key={step.id}
          step={{
            ...step,
            title: step.title && replies.has(step.title) ? null : step.title,
            artifacts: chips(step),
          }}
          selected={selectedStepId === step.id}
          onSelectStep={onSelectStep}
          scope={scope}
        />
      ))}
      {completion && (
        <li data-slot="thread-delivery" className="flex min-w-0 flex-wrap items-center gap-2 px-2 py-1">
          <span
            role="status"
            className="inline-flex items-center gap-2 text-sm font-medium text-status-success"
          >
            <CircleCheck aria-hidden="true" />
            {factoryCompletionLabel(completion)}
          </span>
          {merged && (
            <WorkerArtifactChips
              scope={scope}
              slot="worker-timeline-artifacts"
              items={[
                { id: merged, kind: 'pull_request', title: 'PR #' + merged.split('/')[6], url: merged },
              ]}
            />
          )}
        </li>
      )}
    </ol>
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

export function useLiveDurationMs(
  active: boolean,
  startedAt: string | null | undefined,
  baseDurationMs: number | null,
  resetKey?: string,
): number | null {
  const startMs = toEpochMs(startedAt)
  const needsTick = Boolean(active && (baseDurationMs !== null || startMs !== undefined))
  const [tickOffsetMs, setTickOffsetMs] = useState(0)
  useEffect(() => {
    setTickOffsetMs(0)
    if (!needsTick) return
    const mountedAt = Date.now()
    const timer = setInterval(() => setTickOffsetMs(Date.now() - mountedAt), 1000)
    return () => clearInterval(timer)
  }, [needsTick, resetKey, baseDurationMs, startMs])
  if (baseDurationMs !== null) return baseDurationMs + (needsTick ? tickOffsetMs : 0)
  return needsTick && startMs !== undefined ? Math.max(0, Date.now() - startMs) : null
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
  const liveDurationMs = useLiveDurationMs(
    Boolean(!stopping && !queued && activeStep && !activeStep.endedAt),
    activeStep?.startedAt,
    activeStep?.durationMs ?? null,
    activeStep?.id,
  )
  const effectiveStage = stage ?? activeStep?.stage ?? null
  const stageLabel = effectiveStage ? factoryStageLabel(effectiveStage) : null
  const duration = activeStep ? formatWorkerDuration(liveDurationMs) : null
  const statusLabel = stopping
    ? t('Stopping…', { ns: 'threads' })
    : queued
      ? t('Queued')
      : stageLabel
        ? t('{{stage}} in progress', { stage: stageLabel })
        : t('Working…', { ns: 'threads' })
  const visibleLabel =
    !stopping && !queued && stageLabel && duration
      ? t('{{stage}} in progress · {{duration}} elapsed', { stage: stageLabel, duration })
      : statusLabel
  const workerName = activeStep ? workerDisplayName(activeStep) : null

  return (
    <div
      data-slot="thread-status-strip"
      className="mb-2 flex items-center justify-between gap-2 rounded-xl border bg-card px-3 py-1.5 text-xs shadow-sm"
    >
      <div className="flex min-w-0 items-center gap-2 font-medium text-foreground">
        {stopping || queued ? (
          <Clock aria-hidden="true" />
        ) : (
          <WorkerMark role={activeStep?.role ?? effectiveStage} working={!!activeStep} />
        )}
        {visibleLabel !== statusLabel ? (
          <>
            <span role="status" className="sr-only">
              {statusLabel}
            </span>
            <span aria-hidden="true" className="truncate tabular-nums">
              {visibleLabel}
            </span>
          </>
        ) : (
          <span role="status" className="truncate tabular-nums">
            {statusLabel}
          </span>
        )}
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
