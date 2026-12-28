import { useTranslation } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import type { Detail, FactoryFlowData, FactoryPublicStage as FactoryStage } from '@mikka/client'
import { Check, CircleAlert, ExternalLink, LoaderCircle, X } from 'lucide-react'
import { FactoryHandoff } from './FactoryHandoffCards'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  projectBotFactory,
  projectWarpFactory,
  resolveFactoryHandoff,
  resolveStageState,
  type BotFactoryInput,
  type FactoryProjection,
  type FactoryStageState,
} from './FactoryProjection'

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
  return {
    issueId: thread?.issueId,
    factoryTaskId,
    serverFlow,
    flow: projectWarpFactory(factoryTaskId ? serverFlow : (thread?.factoryFlow ?? null)),
  }
}

export function FactoryFlowBar({
  flow,
  serverFlow,
  scope = 'factory',
  onMutated,
}: {
  flow: FactoryProjection
  serverFlow?: FactoryFlowData | null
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
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {flow.outcome === 'answer' && (
            <span className="shrink-0 text-muted-foreground">{t('Answered')}</span>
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
      {handoff && <FactoryHandoff scope={scope} handoff={handoff} onMutated={onMutated} />}
    </section>
  )
}

export function BotFactoryStrip({ working, failed = false }: BotFactoryInput) {
  const { t } = useTranslation('factory')
  const flow = projectBotFactory({ working, failed })

  return (
    <section
      aria-label={t('Factory progress')}
      data-slot="bot-factory-strip"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b bg-sidebar px-4 py-1.5 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {flow.outcome === 'answer' && (
          <span className="shrink-0 whitespace-nowrap rounded-md border bg-background px-2 py-0.5 font-medium text-foreground">
            {t('Answered')}
          </span>
        )}
        <StageList flow={flow} />
      </div>
      {flow.needsYou && (
        <span
          role="status"
          className="shrink-0 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 font-medium text-destructive"
        >
          {t('Needs you · {{reason}}', { reason: flow.needsYou })}
        </span>
      )}
    </section>
  )
}
