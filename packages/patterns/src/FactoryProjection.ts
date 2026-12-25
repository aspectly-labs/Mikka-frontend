import type {
  Detail,
  FactoryBinding,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  Pull,
  ReviewVerdict,
  TaskPresentationView,
  UserWorkStatus,
} from '@mikka/client'

export type FactoryStage = 'triage' | 'spec' | 'implement' | 'review' | 'handoff' | 'completed' | 'cancelled'
export type FactoryStageState = 'done' | 'active' | 'attention' | 'cancelled'

export const CANONICAL_FACTORY_STAGES = [
  'triage',
  'spec',
  'implement',
  'review',
  'handoff',
  'completed',
] as const

export type FactoryOutcome = 'answer' | 'delivery' | 'pending' | 'unknown'
export type PullsReadState = 'loading' | 'unavailable' | 'ready'

export type FactoryProjection = {
  outcome: FactoryOutcome
  stage: FactoryStage
  stages: FactoryStage[]
  skippedStages: FactoryStage[]
  needsYou?: string
  needsYouKind?: FactoryNeedsYouKind
  completion?: FactoryCompletion
  workStatus?: UserWorkStatus
  reviewVerdict?: ReviewVerdict | null
  pullUrl?: string
  toolCount: number
  working?: boolean
  source?: 'server' | 'fallback'
}

export type FactoryHandoffAction =
  | {
      kind: 'spec_review'
      taskId: string
      revision: number
      issueId: string
      title?: string
      summary?: string
      specUrl?: string
    }
  | {
      kind: 'question'
      taskId: string
      questionId?: string
      inlineQuestion?: string
      inlineOptions?: string[]
    }
  | {
      kind: 'pr_review'
      taskId: string
      revision: number
      pullUrl?: string
      approvalBinding?: FactoryBinding
      deliverable: boolean
      reviewVerdict?: ReviewVerdict | null
    }

export type BotFactoryInput = { working: boolean; failed?: boolean }

const stageLabels: Record<FactoryStage, string> = {
  triage: '分诊',
  spec: '方案',
  implement: '实现',
  review: '审阅',
  handoff: '交给你',
  completed: '完成',
  cancelled: '已取消',
}

const completionLabels: Record<FactoryCompletion, string> = {
  answered: '快速问答',
  merged: '已合并',
  accepted: '已验收',
}

export const reviewVerdictLabels: Record<ReviewVerdict, string> = {
  passed: '自动审阅已通过',
  changes_requested: '自动审阅建议修改',
  needs_judgment: '自动审阅需要你判断',
}

export const factoryStageLabel = (stage: FactoryStage): string => stageLabels[stage]
export const factoryCompletionLabel = (completion: FactoryCompletion): string => completionLabels[completion]

const canonicalIndex = (stage: FactoryStage) =>
  CANONICAL_FACTORY_STAGES.indexOf(stage as (typeof CANONICAL_FACTORY_STAGES)[number])

export function computeSkippedStages(stages: FactoryStage[]): FactoryStage[] {
  const visited = new Set(stages)
  const indices = stages.map(canonicalIndex).filter((idx) => idx >= 0)
  if (indices.length < 2) return []
  const start = Math.min(...indices)
  const end = Math.max(...indices)
  const skipped: FactoryStage[] = []
  for (let idx = start + 1; idx < end; idx++) {
    const candidate = CANONICAL_FACTORY_STAGES[idx]
    if (!visited.has(candidate)) skipped.push(candidate)
  }
  return skipped
}

export function hasSkippedStagesBetween(from: FactoryStage, to: FactoryStage): boolean {
  const start = canonicalIndex(from)
  const end = canonicalIndex(to)
  return start >= 0 && end >= 0 && end - start > 1
}

export function resolveStageState(
  stage: FactoryStage,
  flow: Pick<FactoryProjection, 'stage' | 'needsYou'>,
  working: boolean,
): FactoryStageState {
  if (stage === 'cancelled') return 'cancelled'
  const current = stage === flow.stage
  if (current && flow.needsYou) return 'attention'
  if (current && working) return 'active'
  return 'done'
}

export const ACTIVE_FACTORY_STATUSES = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])
const waitingStatuses = new Set(['waiting', 'waiting_input', 'paused'])
const pullPattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

function isSafeLink(url: string | null | undefined): url is string {
  if (!url) return false
  return /^https:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\'))
}

function isDeliverableFlow(serverFlow: FactoryFlowData): boolean {
  const candidateKind = serverFlow.approval?.candidateKind ?? serverFlow.candidate?.kind
  if (candidateKind === 'report' || candidateKind === 'deliverable') return true
  return Boolean(serverFlow.acceptance && !serverFlow.pullRequest)
}

function normalizeVisitedStages(serverFlow: FactoryFlowData): FactoryStage[] {
  const visited: FactoryStage[] = []
  for (const stage of serverFlow.stages) {
    if (!visited.includes(stage)) visited.push(stage)
  }
  if (!visited.includes(serverFlow.stage)) visited.push(serverFlow.stage)
  return visited
}

function needsYouLabel(
  kind: FactoryNeedsYouKind,
  pullUrl: string | undefined,
  serverFlow: FactoryFlowData,
): string {
  if (kind === 'spec_review') return '方案待审'
  if (kind === 'question') return '等待回应'
  if (kind === 'blocked') return '已阻塞'
  if (kind === 'failed') return '执行失败'
  if (pullUrl) return 'PR 待审'
  if (serverFlow.pullRequest?.state === 'closed') return 'PR 已关闭'
  return '等待验收'
}

function projectServerFactoryFlow(
  serverFlow: FactoryFlowData,
  toolCount: number,
  openPull: Pull | undefined,
  presentation?: TaskPresentationView | null,
): FactoryProjection {
  const stage: FactoryStage = serverFlow.stage
  const stages = normalizeVisitedStages(serverFlow)
  const terminal = stage === 'completed' || stage === 'cancelled'
  const completion: FactoryCompletion | undefined =
    stage === 'completed' ? (serverFlow.completion ?? presentation?.completion ?? undefined) : undefined
  const needsYouKind: FactoryNeedsYouKind | undefined = terminal
    ? undefined
    : (serverFlow.needsYou?.kind ?? undefined)
  const serverPullOpen =
    serverFlow.pullRequest &&
    serverFlow.pullRequest.state !== 'closed' &&
    serverFlow.pullRequest.state !== 'merged' &&
    pullPattern.test(serverFlow.pullRequest.url)
      ? serverFlow.pullRequest.url
      : undefined
  const fallbackOpenPull =
    !serverFlow.pullRequest && openPull && pullPattern.test(openPull.url) ? openPull.url : undefined
  const pullUrl = !terminal ? (serverPullOpen ?? fallbackOpenPull) : undefined
  const needsYou = needsYouKind ? needsYouLabel(needsYouKind, pullUrl, serverFlow) : undefined
  const hasDeliveryEvidence =
    Boolean(
      serverFlow.pullRequest ||
      serverFlow.candidate ||
      serverFlow.acceptance ||
      serverFlow.review ||
      serverFlow.spec,
    ) || stages.some((s) => s === 'spec' || s === 'implement' || s === 'review' || s === 'handoff')

  let outcome: FactoryOutcome = 'unknown'
  if (completion === 'answered') outcome = 'answer'
  else if (completion === 'merged' || completion === 'accepted' || hasDeliveryEvidence) outcome = 'delivery'
  else if (stage === 'cancelled') outcome = 'unknown'
  else if (serverFlow.workStatus === 'working' || serverFlow.workStatus === 'waiting') outcome = 'pending'

  return {
    outcome,
    stage,
    stages,
    skippedStages: computeSkippedStages(stages),
    ...(needsYou ? { needsYou } : {}),
    ...(needsYouKind ? { needsYouKind } : {}),
    ...(completion ? { completion } : {}),
    workStatus: serverFlow.workStatus,
    ...(serverFlow.review ? { reviewVerdict: serverFlow.review.verdict } : {}),
    ...(pullUrl ? { pullUrl } : {}),
    toolCount,
    working: !terminal && !needsYouKind && serverFlow.workStatus === 'working',
    source: 'server',
  }
}

function projectFallbackFactoryFlow(
  view: Detail,
  list: Pull[],
  openPull: Pull | undefined,
  toolCount: number,
  pullsState: PullsReadState,
): FactoryProjection {
  const status = view.thread.status
  const working = ACTIVE_FACTORY_STATUSES.has(status)
  const waiting = waitingStatuses.has(status)
  const make = (
    outcome: FactoryOutcome,
    stage: FactoryStage,
    stages: FactoryStage[],
    extra?: Pick<FactoryProjection, 'needsYou' | 'pullUrl'>,
  ): FactoryProjection => ({
    outcome,
    stage,
    stages,
    skippedStages: computeSkippedStages(stages),
    toolCount,
    working,
    source: 'fallback',
    ...extra,
  })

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
    if (waiting)
      return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], { needsYou: '等待回应' })
    if (working) return make('delivery', 'implement', ['triage', 'implement'])
    return make('delivery', 'completed', ['triage', 'implement', 'completed'])
  }

  // Zero-tool failed or waiting run is not a completed Q&A answer.
  if (status === 'failed') return make('unknown', 'triage', ['triage'], { needsYou: '执行失败' })
  if (status === 'cancelled') return make('unknown', 'cancelled', ['triage', 'cancelled'])
  if (waiting) return make('unknown', 'handoff', ['triage', 'handoff'], { needsYou: '等待回应' })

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

export function projectWarpFactory(
  view: Detail,
  pulls?: Pull[] | null,
  pullsState: PullsReadState = pulls === undefined ? 'loading' : pulls === null ? 'unavailable' : 'ready',
  serverFlow?: FactoryFlowData | null,
  presentation?: TaskPresentationView | null,
): FactoryProjection {
  const toolCount = view.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const list = pulls ?? []
  const openPull = list.find((p) => p.state === 'open' || p.state === 'draft')
  if (serverFlow) return projectServerFactoryFlow(serverFlow, toolCount, openPull, presentation)
  return projectFallbackFactoryFlow(view, list, openPull, toolCount, pullsState)
}

export function resolveFactoryHandoff(
  serverFlow: FactoryFlowData | null | undefined,
  flow: Pick<FactoryProjection, 'pullUrl'>,
): FactoryHandoffAction | null {
  if (!serverFlow || serverFlow.stage === 'completed' || serverFlow.stage === 'cancelled') return null
  const kind = serverFlow.needsYou?.kind
  if (!kind) return null
  if (kind === 'spec_review')
    return {
      kind: 'spec_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
      issueId: serverFlow.issueId,
      title: serverFlow.spec?.title?.trim() || undefined,
      summary: serverFlow.spec?.summary?.trim() || undefined,
      specUrl: isSafeLink(serverFlow.spec?.url) ? serverFlow.spec.url : undefined,
    }
  if (kind === 'question')
    return {
      kind: 'question',
      taskId: serverFlow.id,
      questionId: serverFlow.question?.questionId,
      inlineQuestion: serverFlow.question?.question,
      inlineOptions: serverFlow.question?.options,
    }
  if (kind === 'pr_review') {
    const approvalBinding = serverFlow.approval?.binding
    if (!flow.pullUrl && serverFlow.pullRequest?.state === 'closed' && !approvalBinding) return null
    return {
      kind: 'pr_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
      pullUrl: flow.pullUrl,
      approvalBinding,
      deliverable: isDeliverableFlow(serverFlow),
      reviewVerdict: serverFlow.review?.verdict ?? null,
    }
  }
  return null
}

export function projectBotFactory({ working, failed = false }: BotFactoryInput): FactoryProjection {
  const base = { toolCount: 0, source: 'fallback' as const }
  if (failed && !working)
    return {
      ...base,
      outcome: 'unknown',
      stage: 'triage',
      stages: ['triage'],
      skippedStages: [],
      needsYou: '执行失败',
      needsYouKind: 'failed',
      working: false,
    }
  if (working)
    return {
      ...base,
      outcome: 'answer',
      stage: 'triage',
      stages: ['triage'],
      skippedStages: [],
      working: true,
    }
  const stages: FactoryStage[] = ['triage', 'completed']
  return {
    ...base,
    outcome: 'answer',
    stage: 'completed',
    stages,
    skippedStages: computeSkippedStages(stages),
    completion: 'answered',
    working: false,
  }
}
