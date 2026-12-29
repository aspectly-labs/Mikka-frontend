import { i18n } from '@mikka/i18n'
import type {
  Chat,
  Detail,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  FactoryPublicStage as FactoryStage,
  ReviewVerdict,
} from '@mikka/client'
import { factoryStageLabel, PULL_URL_PATTERN, type WorkerRunTone } from './workerStepProjection'

export * from './inboxProjection'
export * from './workerStepProjection'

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
  source: 'server' | 'unavailable'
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

const completionLabels = {
  answered: 'Replied',
  merged: 'Merged',
  accepted: 'Accepted',
} as const satisfies Record<FactoryCompletion, string>

export const reviewVerdictLabels = {
  passed: 'Automated review passed',
  changes_requested: 'Automated review requested changes',
  needs_judgment: 'Automated review needs your input',
} as const satisfies Record<ReviewVerdict, string>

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
      source: 'unavailable',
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
    !terminal && pr && (pr.state === 'open' || pr.state === 'draft') && PULL_URL_PATTERN.test(pr.url)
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

export type BotDispatchedWork = {
  title: string
  stage: FactoryStage
  stageState: FactoryStageState
  failed: boolean
  statusLabel: string
  statusTone: WorkerRunTone
  target: { kind: 'thread'; threadId: string } | { kind: 'run'; runId: string } | { kind: 'tasks' }
}

const CITATION_REF_PATTERN = /\[\[(run|issue):([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})\]\]/gi

function findDispatchedChatSources(chat: Chat) {
  let matchedRun: { runId: string; title: string } | null = null
  let matchedIssue: { issueId: string; title: string } | null = null
  const inspectRun = (id: string | null | undefined) => {
    if (matchedRun || !id) return
    const src = chat.sources[id] ?? chat.sources[id.toLowerCase()]
    if (src?.kind === 'run') matchedRun = { runId: id, title: src.name }
  }
  const inspectIssue = (id: string | null | undefined) => {
    if (matchedIssue || !id) return
    const src = chat.sources[id] ?? chat.sources[id.toLowerCase()]
    if (src?.kind === 'issue') matchedIssue = { issueId: id, title: src.title }
  }
  for (let i = chat.items.length - 1; i >= 0 && (!matchedRun || !matchedIssue); i--) {
    const item = chat.items[i]
    for (let j = (item.threads?.length ?? 0) - 1; j >= 0; j--) inspectRun(item.threads![j])
    inspectRun(item.line?.runId)
    inspectIssue(item.line?.issueId)
    for (const match of item.text.matchAll(CITATION_REF_PATTERN)) {
      if (match[1].toLowerCase() === 'run') inspectRun(match[2].toLowerCase())
      else inspectIssue(match[2].toLowerCase())
    }
  }
  if (!matchedRun || !matchedIssue) {
    for (const [id, src] of Object.entries(chat.sources)) {
      if (!src) continue
      if (!matchedRun && src.kind === 'run') matchedRun = { runId: id, title: src.name }
      if (!matchedIssue && src.kind === 'issue') matchedIssue = { issueId: id, title: src.title }
    }
  }
  return { matchedRun, matchedIssue } as {
    matchedRun: { runId: string; title: string } | null
    matchedIssue: { issueId: string; title: string } | null
  }
}

export function projectBotDispatchedWork(chat: Chat): BotDispatchedWork | null {
  const turn = chat.factoryFlow
  if (!turn) return null
  const flow = projectWarpFactory(turn)
  if (!flow.stage) return null
  const flowThreadId = turn.threadId?.trim() || null
  const flowTaskId = turn.taskId?.trim() || turn.issueId?.trim() || null
  const flowTitle = turn.issueTitle?.trim() || null
  const { matchedRun, matchedIssue } = findDispatchedChatSources(chat)
  if (flow.outcome === 'answer' && !flowThreadId && !flowTaskId && !flowTitle) return null
  if (!flowThreadId && !flowTaskId && !flowTitle && !matchedRun && !matchedIssue) return null
  const target: BotDispatchedWork['target'] = flowThreadId
    ? { kind: 'thread', threadId: flowThreadId }
    : matchedRun
      ? { kind: 'run', runId: matchedRun.runId }
      : { kind: 'tasks' }
  const title =
    flowTitle || matchedRun?.title || matchedIssue?.title || i18n.t('Work item', { ns: 'factory' })
  let statusLabel: string
  let statusTone: WorkerRunTone
  if (flow.needsYou) {
    statusLabel = flow.needsYou
    statusTone = flow.needsYouKind === 'failed' ? 'destructive' : 'attention'
  } else if (flow.completion) {
    statusLabel = factoryCompletionLabel(flow.completion)
    statusTone = 'success'
  } else if (flow.stage === 'cancelled') {
    statusLabel = factoryStageLabel('cancelled')
    statusTone = 'muted'
  } else if (flow.working) {
    statusLabel = i18n.t('In progress', { ns: 'factory' })
    statusTone = 'working'
  } else {
    statusLabel = factoryStageLabel(flow.stage)
    statusTone = 'neutral'
  }
  return {
    title,
    stage: flow.stage,
    stageState: resolveStageState(flow.stage, flow),
    failed: flow.needsYouKind === 'failed',
    statusLabel,
    statusTone,
    target,
  }
}
