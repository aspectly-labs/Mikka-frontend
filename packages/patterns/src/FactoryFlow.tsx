import { useTranslation } from 'react-i18next'
import { Suspense, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import type { Detail, FactoryFlowData, FactoryPublicStage as FactoryStage } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { Bot, Check, ChevronRight, CircleAlert, ExternalLink, FileText, LoaderCircle, X } from 'lucide-react'
import { Notice } from './controls'
import { FactoryHandoff } from './FactoryHandoffCards'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  formatWorkerDuration,
  projectWarpFactory,
  resolveFactoryHandoff,
  resolveStageState,
  workerStatusLabel,
  type FactoryProjection,
  type FactoryStageState,
  type WorkerRunStep,
} from './FactoryProjection'
import { SemanticPill } from './PlanningBadges'
import { ArtifactDetailDrawer } from './WorkspaceLink'

function StageIcon({ state }: { state: FactoryStageState }) {
  if (state === 'active')
    return (
      <span className="inline-flex animate-spin">
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  if (state === 'attention') return <CircleAlert aria-hidden="true" />
  if (state === 'cancelled') return <X aria-hidden="true" />
  return <Check aria-hidden="true" />
}

export function StagePill({
  stage,
  current,
  state,
  failed,
}: {
  stage: FactoryStage
  current: boolean
  state: FactoryStageState
  failed: boolean
}) {
  const body = (
    <>
      <StageIcon state={state} />
      {factoryStageLabel(stage)}
    </>
  )
  if (!current) return <span className="inline-flex items-center gap-1 text-muted-foreground">{body}</span>
  if (state === 'cancelled' || (state === 'attention' && failed))
    return <span className="inline-flex items-center gap-1 text-destructive">{body}</span>
  if (state === 'attention')
    return <span className="inline-flex items-center gap-1 text-status-attention">{body}</span>
  if (state === 'active')
    return <span className="inline-flex items-center gap-1 text-status-working">{body}</span>
  if (stage === 'completed')
    return <span className="inline-flex items-center gap-1 text-status-success">{body}</span>
  return <span className="inline-flex items-center gap-1 text-foreground">{body}</span>
}

export function scrollActiveStageIntoView(
  element: { scrollIntoView?: (options?: ScrollIntoViewOptions) => void } | null,
) {
  if (typeof element?.scrollIntoView === 'function') {
    element.scrollIntoView({ inline: 'end', block: 'nearest' })
  }
}

function StageList({ flow }: { flow: FactoryProjection }) {
  const { t } = useTranslation('factory')
  const failed = flow.needsYouKind === 'failed'
  const listRef = useRef<HTMLOListElement | null>(null)
  const activeStepRef = useRef<HTMLLIElement | null>(null)
  const [scrolledLeft, setScrolledLeft] = useState(false)
  const stageCount = flow.stages.length

  useEffect(() => {
    if (!flow.stage || stageCount === 0) return
    scrollActiveStageIntoView(activeStepRef.current)
    if (listRef.current) setScrolledLeft(listRef.current.scrollLeft > 2)
  }, [flow.stage, stageCount])

  return (
    <div className="relative min-w-0 max-w-full">
      <ol
        ref={listRef}
        tabIndex={0}
        aria-label={t('Visited stages')}
        onScroll={(event) => setScrolledLeft(event.currentTarget.scrollLeft > 2)}
        className="flex min-w-0 max-w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {flow.stages.map((stage, index) => {
          const current = stage === flow.stage
          const state = resolveStageState(stage, flow)
          return (
            <li
              key={stage}
              ref={current ? activeStepRef : undefined}
              data-stage-id={stage}
              data-stage-state={state}
              aria-current={current ? 'step' : undefined}
              className="inline-flex shrink-0 items-center gap-1"
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  data-stage-connector="direct"
                  className="shrink-0 text-muted-foreground"
                >
                  →
                </span>
              )}
              <StagePill stage={stage} current={current} state={state} failed={failed} />
            </li>
          )
        })}
      </ol>
      {scrolledLeft && (
        <span
          aria-hidden="true"
          data-slot="stage-scroll-fade-left"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-sidebar to-transparent"
        />
      )}
    </div>
  )
}

// ConversationPanes keeps the owner mounted. The inspector observes its queries
// without reloading them on every switch between search, tabs and overview.
export function useThreadFactory(
  scope: string,
  thread: Detail['thread'] | undefined,
  mode: 'screen' | 'inspector',
) {
  useTranslation('factory')
  const factoryTaskId = thread?.factoryTaskId
  const task = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: mode === 'screen' && !!thread?.ownedByCurrentUser && !!factoryTaskId,
    retry: false,
  })
  const serverFlow = factoryTaskId && thread.ownedByCurrentUser && !task.error ? task.data : null
  const flowError = factoryTaskId && thread.ownedByCurrentUser ? task.error : null
  return {
    issueId: thread?.issueId,
    factoryTaskId,
    serverFlow,
    flowError,
    refetchFlow: () => void task.refetch(),
    flow: projectWarpFactory(factoryTaskId ? serverFlow : (thread?.factoryFlow ?? null)),
  }
}

export function FactoryFlowBar({
  flow,
  serverFlow,
  flowError,
  refetchFlow,
  scope = 'factory',
  onMutated,
}: {
  flow: FactoryProjection
  serverFlow?: FactoryFlowData | null
  flowError?: unknown
  refetchFlow?: () => void
  scope?: string
  onMutated?: () => Promise<void> | void
}) {
  const { t } = useTranslation('factory')
  const handoff = resolveFactoryHandoff(serverFlow, flow)
  const showCompletionPill =
    flow.stage === 'completed' && (flow.completion === 'merged' || flow.completion === 'accepted')

  return (
    <section
      aria-label={t('Factory progress')}
      data-slot="factory-flow-bar"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      data-source={flow.source}
      className="flex flex-col gap-2 px-4 py-2 text-xs"
    >
      {flowError ? (
        <Notice error={flowError} retry={refetchFlow} />
      ) : (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {flow.outcome === 'answer' && (
              <span className="shrink-0 font-medium text-muted-foreground">
                {factoryCompletionLabel('answered')}
              </span>
            )}
            {flow.outcome === 'answer' && flow.stage && (
              <span aria-hidden="true" className="shrink-0 text-muted-foreground">
                ·
              </span>
            )}
            {flow.stage ? (
              <StageList flow={flow} />
            ) : (
              <span role="status">
                {flow.outcome === 'pending' ? t('Loading progress…') : t('Progress unavailable')}
              </span>
            )}
          </div>
          {!handoff &&
            (flow.pullUrl ? (
              <a
                href={flow.pullUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-variant="primary"
                className="btn shrink-0 text-xs"
              >
                {t('Review and merge PR')}
                <ExternalLink aria-hidden="true" />
              </a>
            ) : flow.needsYou ? (
              <span role="status" className="shrink-0 text-foreground">
                {t('Needs you · {{reason}}', { reason: flow.needsYou })}
              </span>
            ) : (
              showCompletionPill &&
              flow.completion && (
                <span
                  role="status"
                  className="shrink-0 whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-1 font-medium text-status-success"
                >
                  {factoryCompletionLabel(flow.completion)}
                </span>
              )
            ))}
        </div>
      )}
      {!flowError && handoff && <FactoryHandoff scope={scope} handoff={handoff} onMutated={onMutated} />}
    </section>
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
  const { t } = useTranslation('factory')
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null)
  if (runs.length === 0) return null
  const activeStep = runs.find((run) => run.tone === 'working') ?? runs.at(-1)!

  return (
    <div data-slot="worker-run-timeline" className="trace-panel">
      <Disclosure
        trigger={
          <span className="inline-flex min-w-0 items-center gap-2">
            <Bot aria-hidden="true" />
            <span className="truncate">{t('Work steps · {{count, number}}', { count: runs.length })}</span>
            <SemanticPill
              slot="worker-run-summary-status"
              label={workerStatusLabel(activeStep.status)}
              tone={activeStep.tone}
            />
          </span>
        }
      >
        <ol data-slot="worker-run-steps" className="mt-1.5 ml-2 flex flex-col gap-2 border-l pl-3 text-xs">
          {runs.map((step) => {
            const duration = formatWorkerDuration(step.durationMs)
            const runtime = [step.agentName, step.harness, step.model].filter(Boolean).join(' · ')
            const chips = step.artifacts.filter((art) => art.artifactId || art.url)
            const selected = selectedStepId === step.id
            return (
              <li
                key={step.id}
                data-slot="worker-run-step"
                data-stage-id={step.stage}
                className="flex flex-col gap-1 py-0.5"
              >
                {onSelectStep ? (
                  <Button variant="row" aria-pressed={selected} onClick={() => onSelectStep(step.id)}>
                    <span className="min-w-0 flex-1 truncate font-medium text-foreground">{step.title}</span>
                    <SemanticPill
                      slot="worker-run-status"
                      label={workerStatusLabel(step.status)}
                      tone={step.tone}
                    />
                    {duration && (
                      <span className="shrink-0 tabular-nums text-muted-foreground">{duration}</span>
                    )}
                    <ChevronRight aria-hidden="true" />
                  </Button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground wrap-anywhere">{step.title}</span>
                    <SemanticPill
                      slot="worker-run-status"
                      label={workerStatusLabel(step.status)}
                      tone={step.tone}
                    />
                    {duration && <span className="tabular-nums text-muted-foreground">{duration}</span>}
                  </div>
                )}
                {runtime && <p className="pl-3 text-muted-foreground">{runtime}</p>}
                {chips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-3">
                    {chips.map((art) =>
                      art.artifactId ? (
                        <Button
                          key={art.id}
                          variant="outline"
                          onClick={() => setSelectedArtifactId(art.artifactId!)}
                        >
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
              </li>
            )
          })}
        </ol>
      </Disclosure>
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
