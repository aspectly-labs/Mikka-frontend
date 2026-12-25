import type { Detail, Pull } from '@mikka/client'
import { ExternalLink, Check, CircleAlert, LoaderCircle } from 'lucide-react'

export type FactoryStage = 'triage' | 'spec' | 'implement' | 'review' | 'handoff' | 'completed' | 'cancelled'

export type FactoryOutcome = 'answer' | 'delivery' | 'pending' | 'unknown'
export type PullsReadState = 'loading' | 'unavailable' | 'ready'

export type FactoryProjection = {
  outcome: FactoryOutcome
  stage: FactoryStage
  stages: FactoryStage[]
  needsYou?: string
  pullUrl?: string
  toolCount: number
}

const labels: Record<FactoryStage, string> = {
  triage: '分诊',
  spec: '方案',
  implement: '实现',
  review: '审阅',
  handoff: '交给你',
  completed: '完成',
  cancelled: '已取消',
}

const activeStatuses = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])
const pullPattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

export function projectWarpFactory(
  view: Detail,
  pulls?: Pull[] | null,
  pullsState: PullsReadState = pulls === undefined ? 'loading' : pulls === null ? 'unavailable' : 'ready',
): FactoryProjection {
  const status = view.thread.status
  const working = activeStatuses.has(status)
  const toolCount = view.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const list = pulls ?? []
  const openPull = list.find((p) => p.state === 'open' || p.state === 'draft')
  const make = (
    outcome: FactoryOutcome,
    stage: FactoryStage,
    stages: FactoryStage[],
    extra?: Pick<FactoryProjection, 'needsYou' | 'pullUrl'>,
  ): FactoryProjection => ({ outcome, stage, stages, toolCount, ...extra })

  // Delivery with PR evidence: never fabricate 'review' without backend review verdict evidence.
  if (list.length > 0) {
    if (list.every((p) => p.state === 'merged')) {
      return make('delivery', 'completed', ['triage', 'implement', 'handoff', 'completed'])
    }
    if (openPull) {
      return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], {
        needsYou: 'PR 待审',
        pullUrl: pullPattern.test(openPull.url) ? openPull.url : undefined,
      })
    }
    // Closed without merging is not completed per Warp Factory rule 5.
    return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], { needsYou: 'PR 已关闭' })
  }

  if (toolCount > 0) {
    if (status === 'cancelled') return make('delivery', 'cancelled', ['triage', 'implement', 'cancelled'])
    if (status === 'failed')
      return make('delivery', 'implement', ['triage', 'implement'], { needsYou: '执行失败' })
    if (working) return make('delivery', 'implement', ['triage', 'implement'])
    return make('delivery', 'completed', ['triage', 'implement', 'completed'])
  }

  // Zero-tool failed run is a failure, not a completed Q&A answer.
  if (status === 'failed') return make('unknown', 'triage', ['triage'], { needsYou: '执行失败' })
  if (status === 'cancelled') return make('unknown', 'cancelled', ['triage', 'cancelled'])

  // Avoid flashing or falsely claiming 快速问答 while pulls are loading or inaccessible (non-owned thread).
  if (pullsState === 'loading') return make('pending', 'triage', ['triage'])
  if (pullsState === 'unavailable') {
    return working
      ? make('unknown', 'triage', ['triage'])
      : make('unknown', 'completed', ['triage', 'completed'])
  }

  if (working) return make('answer', 'triage', ['triage'])
  return make('answer', 'completed', ['triage', 'completed'])
}

export function FactoryFlowBar({
  view,
  pulls,
  pullsState,
}: {
  view: Detail
  pulls?: Pull[] | null
  pullsState: PullsReadState
}) {
  const flow = projectWarpFactory(view, pulls, pullsState)
  const working = activeStatuses.has(view.thread.status)
  return (
    <section
      aria-label="Warp Factory 流程"
      data-slot="factory-flow-bar"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      className="flex flex-wrap items-center justify-between gap-2 border-b bg-sidebar px-4 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        {flow.outcome === 'answer' && (
          <span className="rounded-md border bg-background px-2 py-1 font-medium text-foreground">
            快速问答
          </span>
        )}
        <ol className="flex flex-wrap items-center gap-1" aria-label="已执行阶段">
          {flow.stages.map((stage, index) => {
            const current = stage === flow.stage
            return (
              <li key={stage} className="inline-flex items-center gap-1">
                {index > 0 && (
                  <span aria-hidden="true" className="text-muted-foreground">
                    →
                  </span>
                )}
                {current ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 font-medium text-foreground">
                    {stage === 'completed' && <Check aria-hidden="true" />}
                    {working && <LoaderCircle aria-hidden="true" />}
                    {flow.needsYou && <CircleAlert aria-hidden="true" />}
                    {labels[stage]}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-1 text-muted-foreground">
                    {stage === 'completed' && <Check aria-hidden="true" />}
                    {labels[stage]}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      </div>
      {flow.pullUrl ? (
        <a
          href={flow.pullUrl}
          target="_blank"
          rel="noreferrer"
          data-variant="primary"
          className="btn text-xs"
        >
          查看 PR 并合并
          <ExternalLink aria-hidden="true" />
        </a>
      ) : (
        flow.needsYou && (
          <span role="status" className="rounded-md bg-muted px-2 py-1 font-medium text-foreground">
            需要你 · {flow.needsYou}
          </span>
        )
      )}
    </section>
  )
}
