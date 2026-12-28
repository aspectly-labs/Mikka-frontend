import { i18n } from '@mikka/i18n'
import type {
  Detail,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  FactoryPublicStage as FactoryStage,
  ReviewVerdict,
} from '@mikka/client'

export type FactoryStageState = 'done' | 'active' | 'attention' | 'cancelled'

type FactoryOutcome = 'answer' | 'delivery' | 'pending' | 'unknown'
export type FactoryProgress = NonNullable<Detail['thread']['factoryFlow']> &
  Partial<Pick<FactoryFlowData, 'review' | 'acceptance' | 'pullRequest'>>

export type FactoryProjection = {
  outcome: FactoryOutcome
  stage: FactoryStage | null
  stages: FactoryStage[]
  needsYou?: string
  needsYouKind?: FactoryNeedsYouKind
  completion?: FactoryCompletion
  reviewVerdict?: ReviewVerdict | null
  pullUrl?: string
  working: boolean
  source: 'server' | 'fallback'
}

export type FactoryHandoffAction =
  | {
      kind: 'spec_review'
      taskId: string
      revision: number
    }
  | {
      kind: 'question'
      taskId: string
    }
  | {
      kind: 'pr_review'
      taskId: string
      revision: number
      pullUrl?: string
      deliverable: boolean
      reviewVerdict?: ReviewVerdict | null
    }

export type BotFactoryInput = { working: boolean; failed?: boolean }

export const stageLabels = {
  triage: 'Triage',
  spec: 'Plan',
  implement: 'Implement',
  review: 'Review',
  handoff: 'Handoff',
  completed: 'Completed',
  cancelled: 'Cancelled',
} as const satisfies Record<FactoryStage, string>

const completionLabels = {
  answered: 'Answered',
  merged: 'Merged',
  accepted: 'Accepted',
} as const satisfies Record<FactoryCompletion, string>

export const reviewVerdictLabels = {
  passed: 'Automated review passed',
  changes_requested: 'Automated review requested changes',
  needs_judgment: 'Automated review needs your input',
} as const satisfies Record<ReviewVerdict, string>

export const factoryStageLabel = (stage: FactoryStage): string =>
  i18n.t(stageLabels[stage], { ns: 'factory' })
export const factoryCompletionLabel = (completion: FactoryCompletion): string =>
  i18n.t(completionLabels[completion], { ns: 'factory' })

export function resolveStageState(
  stage: FactoryStage,
  flow: Pick<FactoryProjection, 'stage' | 'needsYou' | 'working'>,
): FactoryStageState {
  if (stage === 'cancelled') return 'cancelled'
  const current = stage === flow.stage
  if (current && flow.needsYou) return 'attention'
  if (current && flow.working) return 'active'
  return 'done'
}

export const ACTIVE_THREAD_STATUSES = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])
export const WAITING_THREAD_STATUSES = new Set(['waiting', 'waiting_input', 'paused'])
const pullPattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

function needsYouLabel(
  kind: FactoryNeedsYouKind,
  pullUrl: string | undefined,
  serverFlow: FactoryProgress,
): string {
  if (kind === 'spec_review') return i18n.t('Review plan', { ns: 'factory' })
  if (kind === 'question') return i18n.t('Awaiting reply', { ns: 'factory' })
  if (kind === 'blocked') return i18n.t('Blocked', { ns: 'factory' })
  if (kind === 'failed') return i18n.t('Execution failed', { ns: 'factory' })
  if (pullUrl) return i18n.t('Review PR', { ns: 'factory' })
  if (serverFlow.pullRequest?.state === 'closed') return i18n.t('PR closed', { ns: 'factory' })
  return i18n.t('Awaiting acceptance', { ns: 'factory' })
}

export function projectWarpFactory(serverFlow: FactoryProgress | null | undefined): FactoryProjection {
  if (!serverFlow)
    return {
      outcome: serverFlow === undefined ? 'pending' : 'unknown',
      stage: null,
      stages: [],
      working: false,
      source: 'fallback',
    }
  const { stage, stages } = serverFlow
  const terminal = stage === 'completed' || stage === 'cancelled'
  const completion: FactoryCompletion | undefined =
    stage === 'completed' ? (serverFlow.completion ?? undefined) : undefined
  const needsYouKind: FactoryNeedsYouKind | undefined = terminal
    ? undefined
    : (serverFlow.needsYou?.kind ?? undefined)
  const pr = serverFlow.pullRequest
  const pullUrl =
    !terminal && pr && (pr.state === 'open' || pr.state === 'draft') && pullPattern.test(pr.url)
      ? pr.url
      : undefined
  const needsYou = needsYouKind ? needsYouLabel(needsYouKind, pullUrl, serverFlow) : undefined
  const hasDeliveryEvidence =
    Boolean(serverFlow.pullRequest || serverFlow.acceptance || serverFlow.review) ||
    stages.some((s) => s === 'spec' || s === 'implement' || s === 'review' || s === 'handoff')

  let outcome: FactoryOutcome = 'unknown'
  if (completion === 'answered') outcome = 'answer'
  else if (completion === 'merged' || completion === 'accepted' || hasDeliveryEvidence) outcome = 'delivery'
  else if (stage === 'cancelled') outcome = 'unknown'
  else if (serverFlow.workStatus === 'working' || serverFlow.workStatus === 'waiting') outcome = 'pending'

  return {
    outcome,
    stage,
    stages,
    ...(needsYou ? { needsYou } : {}),
    ...(needsYouKind ? { needsYouKind } : {}),
    ...(completion ? { completion } : {}),
    ...(serverFlow.review ? { reviewVerdict: serverFlow.review.verdict } : {}),
    ...(pullUrl ? { pullUrl } : {}),
    working: !terminal && !needsYouKind && serverFlow.workStatus === 'working',
    source: 'server',
  }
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
    }
  if (kind === 'question') return { kind, taskId: serverFlow.id }
  if (kind === 'pr_review') {
    if (!flow.pullUrl && serverFlow.pullRequest?.state === 'closed') return null
    return {
      kind: 'pr_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
      pullUrl: flow.pullUrl,
      deliverable: Boolean(serverFlow.acceptance && !serverFlow.pullRequest),
      reviewVerdict: serverFlow.review?.verdict ?? null,
    }
  }
  return null
}

export function projectBotFactory({ working, failed = false }: BotFactoryInput): FactoryProjection {
  const base = { source: 'fallback' as const }
  if (failed && !working)
    return {
      ...base,
      outcome: 'unknown',
      stage: 'triage',
      stages: ['triage'],
      needsYou: i18n.t('Execution failed', { ns: 'factory' }),
      needsYouKind: 'failed',
      working: false,
    }
  if (working)
    return {
      ...base,
      outcome: 'answer',
      stage: 'triage',
      stages: ['triage'],
      working: true,
    }
  const stages: FactoryStage[] = ['triage', 'completed']
  return {
    ...base,
    outcome: 'answer',
    stage: 'completed',
    stages,
    completion: 'answered',
    working: false,
  }
}
