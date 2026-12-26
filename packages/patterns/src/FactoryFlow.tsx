import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import type {
  Detail,
  FactoryFlowData,
  FactoryPublicStage as FactoryStage,
  Pull,
  TaskPresentationView,
} from '@mikka/client'
import { Check, CircleAlert, ExternalLink, LoaderCircle, X } from 'lucide-react'
import { FactoryHandoff } from './FactoryHandoffCards'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  hasSkippedStagesBetween,
  projectBotFactory,
  projectWarpFactory,
  resolveFactoryHandoff,
  resolveStageState,
  type BotFactoryInput,
  type FactoryProjection,
  type FactoryStageState,
  type PullsReadState,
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

function StagePill({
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
  if (current && state === 'attention' && failed)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-1 font-medium text-destructive">
        {body}
      </span>
    )
  if (current && state === 'attention')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-1 font-medium text-status-attention">
        {body}
      </span>
    )
  if (current && state === 'active')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-1 font-medium text-status-working">
        {body}
      </span>
    )
  if (current && stage === 'completed')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-1 font-medium text-status-success">
        {body}
      </span>
    )
  if (current)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-muted px-2 py-1 font-medium text-foreground">
        {body}
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-muted-foreground">
      {body}
    </span>
  )
}

export function scrollActiveStageIntoView(
  element: { scrollIntoView?: (options?: ScrollIntoViewOptions) => void } | null,
) {
  if (typeof element?.scrollIntoView === 'function') {
    element.scrollIntoView({ inline: 'end', block: 'nearest' })
  }
}

function StageList({ flow, failed }: { flow: FactoryProjection; failed: boolean }) {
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
        aria-label="已执行阶段"
        onScroll={(event) => setScrolledLeft(event.currentTarget.scrollLeft > 2)}
        className="flex min-w-0 max-w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {flow.stages.map((stage, index) => {
          const current = stage === flow.stage
          const state = resolveStageState(stage, flow)
          const skippedBetween = index > 0 && hasSkippedStagesBetween(flow.stages[index - 1], stage)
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
                  data-stage-connector={skippedBetween ? 'skipped' : 'direct'}
                  className="shrink-0 text-muted-foreground"
                >
                  {skippedBetween ? '⋯→' : '→'}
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
  workspaceId: string,
  threadId: string,
  thread: Detail['thread'] | undefined,
  mode: 'screen' | 'inspector',
) {
  const owned = thread?.ownedByCurrentUser
  const enabled = mode === 'screen' && !!owned
  const pulls = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled,
  })
  const needsLookup = !thread?.factoryTaskId && thread?.issueId === undefined
  const lookup = useQuery({
    queryKey: [scope, 'threadIssue', threadId],
    queryFn: ({ signal }) => api.threadIssue(threadId, signal),
    enabled: enabled && needsLookup,
    retry: false,
  })
  const issueId = needsLookup && !lookup.error ? lookup.data : thread?.issueId
  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', issueId],
    queryFn: ({ signal }) => api.taskPresentationForIssue(workspaceId, issueId!, signal),
    enabled: enabled && !thread?.factoryTaskId && !!issueId,
    retry: false,
  })
  const task = owned && !presentation.error ? presentation.data : null
  const factoryTaskId = thread?.factoryTaskId ?? task?.factoryTaskId
  const flow = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: enabled && !!factoryTaskId,
    retry: false,
  })
  const pullsState: PullsReadState =
    !owned || pulls.error || pulls.data === null ? 'unavailable' : pulls.isPending ? 'loading' : 'ready'
  return {
    issueId,
    factoryTaskId,
    pulls,
    projection: {
      pulls: owned && !pulls.error ? pulls.data : null,
      pullsState,
      serverFlow: owned && !flow.error ? flow.data : null,
      presentation: task,
    },
  }
}

export function FactoryFlowBar({
  view,
  pulls,
  pullsState,
  serverFlow,
  presentation,
  scope = 'factory',
  onMutated,
}: {
  view: Detail
  pulls?: Pull[] | null
  pullsState: PullsReadState
  serverFlow?: FactoryFlowData | null
  presentation?: TaskPresentationView | null
  scope?: string
  onMutated?: () => Promise<void> | void
}) {
  const flow = projectWarpFactory(view, pulls, pullsState, serverFlow, presentation)
  const failed = flow.needsYou === '执行失败'
  const handoff = resolveFactoryHandoff(serverFlow, flow)
  const showCompletionPill =
    flow.stage === 'completed' && (flow.completion === 'merged' || flow.completion === 'accepted')

  return (
    <section
      aria-label="Warp Factory 流程"
      data-slot="factory-flow-bar"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      data-source={flow.source}
      data-skipped-stages={flow.skippedStages.length ? flow.skippedStages.join(',') : undefined}
      data-skipped-count={flow.skippedStages.length}
      className="flex flex-col gap-2 border-b bg-sidebar px-4 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {flow.outcome === 'answer' && (
            <span className="shrink-0 whitespace-nowrap rounded-md border bg-background px-2 py-1 font-medium text-foreground">
              快速问答
            </span>
          )}
          <StageList flow={flow} failed={failed} />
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
              查看 PR 并合并
              <ExternalLink aria-hidden="true" />
            </a>
          ) : flow.needsYou ? (
            failed ? (
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-1 font-medium text-destructive"
              >
                需要你 · {flow.needsYou}
              </span>
            ) : (
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-1 font-medium text-status-attention"
              >
                需要你 · {flow.needsYou}
              </span>
            )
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
  const flow = projectBotFactory({ working, failed })
  const isFailed = flow.needsYou === '执行失败'

  return (
    <section
      aria-label="Warp Factory 流程"
      data-slot="bot-factory-strip"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      data-skipped-stages={flow.skippedStages.length ? flow.skippedStages.join(',') : undefined}
      data-skipped-count={flow.skippedStages.length}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b bg-sidebar px-4 py-1.5 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {flow.outcome === 'answer' && (
          <span className="shrink-0 whitespace-nowrap rounded-md border bg-background px-2 py-0.5 font-medium text-foreground">
            快速问答
          </span>
        )}
        <StageList flow={flow} failed={isFailed} />
      </div>
      {flow.needsYou && (
        <span
          role="status"
          className="shrink-0 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 font-medium text-destructive"
        >
          需要你 · {flow.needsYou}
        </span>
      )}
    </section>
  )
}
