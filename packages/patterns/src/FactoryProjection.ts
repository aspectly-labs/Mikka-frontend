import { i18n } from '@mikka/i18n'
import type {
  Detail,
  FactoryActivityData,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  FactoryPublicStage as FactoryStage,
  InboxItem,
  ReviewVerdict,
} from '@mikka/client'

export type FactoryStageState = 'done' | 'active' | 'attention' | 'cancelled'
type WorkerRunTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'
type WorkerRunRole = 'plan' | 'implement' | 'review' | 'fix'

export type WorkerRunArtifact = {
  id: string
  artifactId?: string
  kind: 'plan' | 'acceptance' | 'document' | 'image' | 'video' | 'pull_request'
  title: string
  url?: string
}

export type WorkerRunStep = {
  id: string
  position: number
  runId: string | null
  stage: FactoryStage
  role: WorkerRunRole | null
  title: string
  agentName: string | null
  harness: string | null
  model: string | null
  status: string
  tone: WorkerRunTone
  durationMs: number | null
  artifacts: WorkerRunArtifact[]
}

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
  answered: 'Replied',
  merged: 'Merged',
  accepted: 'Accepted',
} as const satisfies Record<FactoryCompletion, string>

export const reviewVerdictLabels = {
  passed: 'Automated review passed',
  changes_requested: 'Automated review requested changes',
  needs_judgment: 'Automated review needs your input',
} as const satisfies Record<ReviewVerdict, string>

const workerRoleLabels = {
  plan: 'Plan',
  implement: 'Implement',
  review: 'Review',
  fix: 'Fix',
} as const satisfies Record<WorkerRunRole, string>

const workerStatusLabels = {
  pending: 'Pending',
  running: 'In progress',
  working: 'In progress',
  waiting: 'Awaiting reply',
  passed: 'Passed',
  succeeded: 'Passed',
  completed: 'Completed',
  failed: 'Failed',
  blocked: 'Blocked',
  cancelled: 'Cancelled',
  revoked: 'Revoked',
} as const

const artifactKindLabels = {
  plan: 'Plan document',
  acceptance: 'Acceptance report',
  document: 'Document',
  image: 'Screenshot',
  video: 'Recording',
  pull_request: 'Pull request',
} as const satisfies Record<WorkerRunArtifact['kind'], string>

const HARNESS_NAMES: Record<string, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex',
}

export const factoryStageLabel = (stage: FactoryStage): string =>
  i18n.t(stageLabels[stage], { ns: 'factory' })
export const factoryCompletionLabel = (completion: FactoryCompletion): string =>
  i18n.t(completionLabels[completion], { ns: 'factory' })
const workerRoleLabel = (role: WorkerRunRole): string => i18n.t(workerRoleLabels[role], { ns: 'factory' })
export function workerStatusLabel(status: string): string {
  const key = workerStatusLabels[status as keyof typeof workerStatusLabels]
  return key ? i18n.t(key, { ns: 'factory' }) : status
}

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
const safeHttpPattern = /^https:\/\//i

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

function workerRunTone(status: string): WorkerRunTone {
  if (status === 'passed' || status === 'succeeded' || status === 'completed') return 'success'
  if (status === 'failed' || status === 'error') return 'destructive'
  if (status === 'waiting' || status === 'blocked' || status === 'waiting_input') return 'attention'
  if (status === 'running' || status === 'working' || ACTIVE_THREAD_STATUSES.has(status)) return 'working'
  if (status === 'cancelled' || status === 'revoked') return 'muted'
  return 'neutral'
}

function computeDurationMs(
  startedAt: string | null | undefined,
  endedAt: string | null | undefined,
  observedAt: string,
  status: string,
): number | null {
  if (!startedAt) return null
  const start = Date.parse(startedAt)
  if (!Number.isFinite(start)) return null
  const endRaw = endedAt ?? (workerRunTone(status) === 'working' ? observedAt : null)
  if (!endRaw) return null
  const end = Date.parse(endRaw)
  return Number.isFinite(end) && end >= start ? end - start : null
}

export function formatWorkerDuration(durationMs: number | null): string | null {
  if (durationMs === null || !Number.isFinite(durationMs) || durationMs < 0) return null
  if (durationMs < 1000) return '<1s'
  const totalSeconds = Math.round(durationMs / 1000)
  if (totalSeconds < 60) return totalSeconds + 's'
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) return seconds > 0 ? minutes + 'm ' + seconds + 's' : minutes + 'm'
  const hours = Math.floor(minutes / 60)
  const remMinutes = minutes % 60
  return remMinutes > 0 ? hours + 'h ' + remMinutes + 'm' : hours + 'h'
}

function toWorkerArtifact(artifact: FactoryActivityData['artifacts'][number]): WorkerRunArtifact {
  const fallback = i18n.t(artifactKindLabels[artifact.kind], { ns: 'factory' })
  const title = artifact.title?.trim() || fallback
  if ('artifactId' in artifact) {
    return { id: artifact.id, artifactId: artifact.artifactId, kind: artifact.kind, title }
  }
  const url = safeHttpPattern.test(artifact.url) ? artifact.url : undefined
  return { id: artifact.id, kind: artifact.kind, title, ...(url ? { url } : {}) }
}

function formatHarness(harness: string | null | undefined): string | null {
  const trimmed = harness?.trim()
  if (!trimmed) return null
  return Object.hasOwn(HARNESS_NAMES, trimmed) ? HARNESS_NAMES[trimmed] : trimmed
}

export function projectWorkerRuns(activity: FactoryActivityData | null | undefined): WorkerRunStep[] {
  if (!activity) return []
  const agentsByAttempt = new Map<string, FactoryActivityData['agents'][number]>()
  const agentsByRun = new Map<string, FactoryActivityData['agents'][number]>()
  for (const agent of activity.agents) {
    agentsByAttempt.set(agent.attemptId, agent)
    agentsByRun.set(agent.runId, agent)
  }

  const collectArtifacts = (attemptId: string, runId: string | null, artifactIds: readonly string[]) => {
    const idSet = new Set(artifactIds)
    const seen = new Set<string>()
    const matched: WorkerRunArtifact[] = []
    for (const art of activity.artifacts) {
      const byAttempt = art.attemptId === attemptId
      const byRun = art.attemptId === null && runId !== null && art.runId === runId
      const byArtifactId = 'artifactId' in art && idSet.has(art.artifactId)
      if ((byAttempt || byRun || byArtifactId) && !seen.has(art.id)) {
        seen.add(art.id)
        matched.push(toWorkerArtifact(art))
      }
    }
    return matched
  }

  const sortedAttempts = [...activity.timeline.attempts].sort((a, b) => a.position - b.position)
  const seenAttempts = new Set<string>()
  const steps: WorkerRunStep[] = []

  for (const attempt of sortedAttempts) {
    seenAttempts.add(attempt.id)
    const agent =
      agentsByAttempt.get(attempt.id) ?? (attempt.runId ? agentsByRun.get(attempt.runId) : undefined)
    const role = attempt.role ?? agent?.role ?? null
    const status = attempt.status || agent?.status || 'pending'
    steps.push({
      id: attempt.id,
      position: attempt.position,
      runId: attempt.runId ?? agent?.runId ?? null,
      stage: attempt.stage,
      role,
      title:
        attempt.title?.trim() ||
        agent?.title?.trim() ||
        (role ? workerRoleLabel(role) : factoryStageLabel(attempt.stage)),
      agentName: agent?.name?.trim() || null,
      harness: formatHarness(agent?.harness),
      model: agent?.model?.trim() || null,
      status,
      tone: workerRunTone(status),
      durationMs: computeDurationMs(
        attempt.startedAt ?? agent?.startedAt ?? attempt.createdAt ?? agent?.createdAt,
        attempt.endedAt ?? agent?.endedAt,
        activity.observedAt,
        status,
      ),
      artifacts: collectArtifacts(attempt.id, attempt.runId ?? agent?.runId ?? null, attempt.artifactIds),
    })
  }

  for (const agent of activity.agents) {
    if (seenAttempts.has(agent.attemptId)) continue
    const status = agent.status || 'pending'
    steps.push({
      id: agent.attemptId,
      position: steps.length + 1,
      runId: agent.runId,
      stage: agent.stage,
      role: agent.role,
      title:
        agent.title?.trim() || (agent.role ? workerRoleLabel(agent.role) : factoryStageLabel(agent.stage)),
      agentName: agent.name?.trim() || null,
      harness: formatHarness(agent.harness),
      model: agent.model?.trim() || null,
      status,
      tone: workerRunTone(status),
      durationMs: computeDurationMs(
        agent.startedAt ?? agent.createdAt,
        agent.endedAt,
        activity.observedAt,
        status,
      ),
      artifacts: collectArtifacts(agent.attemptId, agent.runId, agent.artifactIds),
    })
  }

  return steps
}

export type InboxAttentionKind = NonNullable<InboxItem['needsYouKind']>
export type InboxAttentionFilter = 'all' | InboxAttentionKind

export const INBOX_ATTENTION_BADGE = {
  question: { label: 'Asked question', tone: 'attention' },
  answered_question: { label: 'Answered question', tone: 'neutral' },
  spec_review: { label: 'Spec review', tone: 'attention' },
  pr_review: { label: 'PR review', tone: 'attention' },
  blocked: { label: 'Blocked', tone: 'attention' },
  failed: { label: 'Failed', tone: 'destructive' },
} as const satisfies Record<InboxAttentionKind, { label: string; tone: WorkerRunTone }>

export const INBOX_ATTENTION_KINDS = Object.keys(INBOX_ATTENTION_BADGE) as InboxAttentionKind[]

export const INBOX_SPECIFIC_BLOCK_REASONS = {
  offline: 'Device offline',
  quota: 'Out of quota',
  subscription: 'Subscription issue',
  api_key: 'API key required',
  access_denied: 'Access denied',
} as const

export function resolveInboxAttentionKind(
  item: Pick<InboxItem, 'attentionKind' | 'needsYouKind' | 'factoryStage' | 'reason'>,
): InboxAttentionKind | null {
  if (item.attentionKind) return item.attentionKind
  if (item.needsYouKind) return item.needsYouKind
  if (item.reason === 'needsReply') return 'question'
  if (item.reason === 'review') return item.factoryStage === 'spec' ? 'spec_review' : 'pr_review'
  if (item.reason === 'confirm') return 'spec_review'
  if (item.reason === 'failed') return 'failed'
  if (item.reason === 'blocked' || (item.reason && Object.hasOwn(INBOX_SPECIFIC_BLOCK_REASONS, item.reason)))
    return 'blocked'
  return null
}

export function isBlockedInboxItem(
  item: Pick<InboxItem, 'attentionKind' | 'needsYouKind' | 'factoryStage' | 'reason'>,
): boolean {
  const kind = resolveInboxAttentionKind(item)
  return kind === 'blocked' || kind === 'failed'
}
