import type { Detail, Pull } from '@mikka/client'
import { ExternalLink, Check, CircleAlert, LoaderCircle } from 'lucide-react'

export type FactoryStage = 'triage' | 'spec' | 'implement' | 'review' | 'handoff' | 'completed' | 'cancelled'

export type FactoryOutcome = 'answer' | 'delivery'

export type FactoryProjection = {
  outcome: FactoryOutcome
  stage: FactoryStage
  stages: FactoryStage[]
  needsYou?: string
  pullUrl?: string
  toolCount: number
  summary: string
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

export function projectWarpFactory(view: Detail, pulls?: Pull[] | null): FactoryProjection {
  const status = view.thread.status
  const working = activeStatuses.has(status)
  const toolCount = view.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const list = pulls ?? []
  const openPull = list.find((p) => p.state === 'open' || p.state === 'draft')
  const make = (
    outcome: FactoryOutcome,
    stage: FactoryStage,
    stages: FactoryStage[],
    summary: string,
    extra?: Pick<FactoryProjection, 'needsYou' | 'pullUrl'>,
  ): FactoryProjection => ({ outcome, stage, stages, toolCount, summary, ...extra })

  if (toolCount === 0 && list.length === 0) {
    if (status === 'cancelled')
      return make('answer', 'cancelled', ['triage', 'cancelled'], '快速问答 · 已取消')
    if (status === 'failed')
      return make('answer', 'triage', ['triage'], '快速问答 · 需要处理', { needsYou: '执行失败' })
    if (working) return make('answer', 'triage', ['triage'], '快速问答 · 直接回复')
    return make('answer', 'completed', ['triage', 'completed'], '直接答复完成')
  }

  if (list.length > 0 && list.every((p) => p.state === 'merged')) {
    return make(
      'delivery',
      'completed',
      ['triage', 'implement', 'review', 'handoff', 'completed'],
      'PR 已合并',
    )
  }
  if (openPull) {
    return make('delivery', 'handoff', ['triage', 'implement', 'review', 'handoff'], '等待审阅 PR 并合并', {
      needsYou: 'PR 待审',
      pullUrl: pullPattern.test(openPull.url) ? openPull.url : undefined,
    })
  }
  if (status === 'cancelled')
    return make('delivery', 'cancelled', ['triage', 'implement', 'cancelled'], '已取消')
  if (status === 'failed')
    return make('delivery', 'implement', ['triage', 'implement'], '实现失败', { needsYou: '执行失败' })
  if (working) return make('delivery', 'implement', ['triage', 'implement'], '正在实现与验证')
  return make('delivery', 'completed', ['triage', 'implement', 'completed'], '已完成实现与检查')
}

export function FactoryFlowBar({ view, pulls }: { view: Detail; pulls?: Pull[] | null }) {
  const flow = projectWarpFactory(view, pulls)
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
        <span className="rounded-md border bg-background px-2 py-1 font-medium text-foreground">
          {flow.outcome === 'answer' ? '快速问答' : '代码与交付'}
        </span>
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
        {flow.needsYou && (
          <span role="status" className="rounded-md bg-muted px-2 py-1 font-medium text-foreground">
            需要你 · {flow.needsYou}
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground">{flow.summary}</span>
        {flow.pullUrl && (
          <a
            href={flow.pullUrl}
            target="_blank"
            rel="noreferrer"
            className="btn bg-primary text-primary-foreground text-xs"
          >
            查看 PR 并合并
            <ExternalLink aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  )
}
