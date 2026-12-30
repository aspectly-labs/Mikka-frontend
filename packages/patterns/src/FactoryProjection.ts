import { i18n } from '@mikka/i18n'
import type {
  Chat,
  Detail,
  FactoryApprovalEvidence,
  FactoryBinding,
  FactoryCompletion,
  FactoryFlowData,
  FactoryNeedsYouKind,
  FactoryPendingQuestion,
  FactoryPublicStage as FactoryStage,
  InboxItem,
  ReviewVerdict,
} from '@mikka/client'
import { PULL_URL_PATTERN, type WorkerRunTone } from './workerStepProjection'

export * from './inboxProjection'
export * from './workerStepProjection'

export type FactoryStageState = 'done' | 'active' | 'waiting' | 'attention' | 'cancelled'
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
  mergedUrl?: string
  acceptance?: FactoryProgress['acceptance']
  mergeIssue?: { kind: 'different_head' | 'unverified_head'; url?: string }
  working: boolean
  source: 'server' | 'unavailable'
}

type ReviewTarget = Pick<FactoryBinding, 'taskId' | 'issueId' | 'revision'>

type HandoffSource =
  | Pick<Detail['thread'], 'threadId' | 'factoryTaskId' | 'issueId' | 'ownedByCurrentUser'>
  | InboxItem

export type FactoryHandoffAction = ReviewTarget &
  (
    | { kind: 'spec_review'; specification: FactoryFlowData['specification'] }
    | { kind: 'question' }
    | {
        kind: 'pr_review'
        reviewVerdict?: ReviewVerdict | null
        candidateId: string | null
        attemptId?: string
        headSha?: string | null
        pullUrl: string | null
        draft: boolean
      }
  )

const completionLabels = {
  answered: 'Replied',
  delivered: 'Delivered',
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
  return current && stage !== 'completed' ? 'waiting' : 'done'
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
  return i18n.t('Waiting on you', { ns: 'factory' })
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
  const needsYouKind: FactoryNeedsYouKind | undefined = terminal
    ? undefined
    : (serverFlow.needsYou?.kind ?? undefined)
  const pr = serverFlow.pullRequest
  const validUrl = pr && PULL_URL_PATTERN.test(pr.url) ? pr.url : undefined
  const mergeIssue =
    stage !== 'cancelled' && pr?.state === 'merged' && pr.mergeIssue
      ? { kind: pr.mergeIssue, url: validUrl }
      : undefined
  const completion = stage === 'completed' && !mergeIssue ? serverFlow.completion : null
  const pullUrl =
    !terminal && !pr?.mergeIssue && (pr?.state === 'open' || pr?.state === 'draft') ? validUrl : undefined
  const needsYou = needsYouKind ? needsYouLabel(needsYouKind, pullUrl, serverFlow) : undefined
  let outcome: FactoryOutcome = 'unknown'
  if (completion === 'answered') outcome = 'answer'
  else if (completion === 'merged' || completion === 'accepted' || completion === 'delivered')
    outcome = 'delivery'
  else if (
    !terminal &&
    (serverFlow.workStatus === 'working' ||
      serverFlow.workStatus === 'waiting' ||
      serverFlow.workStatus === 'needs_you')
  )
    outcome = 'pending'

  return {
    outcome,
    stage,
    stages,
    ...(needsYou ? { needsYou } : {}),
    ...(needsYouKind ? { needsYouKind } : {}),
    ...(completion ? { completion } : {}),
    ...(serverFlow.review?.currentCandidateReviewed &&
    serverFlow.review.candidateId &&
    (!serverFlow.acceptance || serverFlow.review.candidateId === serverFlow.acceptance.candidateId)
      ? { reviewVerdict: serverFlow.review.verdict }
      : {}),
    ...(pullUrl ? { pullUrl } : {}),
    ...(completion === 'merged' && pr?.state === 'merged' ? { mergedUrl: validUrl } : {}),
    ...(serverFlow.acceptance ? { acceptance: serverFlow.acceptance } : {}),
    ...(mergeIssue ? { mergeIssue } : {}),
    working: !terminal && !needsYouKind && serverFlow.workStatus === 'working',
    source: 'server',
  }
}

export function currentInboxFlow(item: InboxItem, flow: FactoryFlowData | null | undefined) {
  if (
    !flow ||
    item.type !== 'task' ||
    item.completion ||
    item.id !== flow.issueId ||
    item.factoryTaskId !== flow.id ||
    item.factoryRevision !== flow.revision ||
    item.factoryStage !== flow.stage ||
    (item.botId && flow.botId && item.botId !== flow.botId) ||
    (flow.threadId && flow.threadId !== item.threadId)
  )
    return null
  return flow
}

// A worker can ask for input while its parent task remains in progress.
// This is a message to that exact turn, with no Factory question reference.
export function currentWorkerPrompt(
  item: InboxItem,
  flow: FactoryFlowData | null | undefined,
  thread: Pick<Detail['thread'], 'threadId' | 'latestRunId' | 'factoryTaskId' | 'issueId'> | undefined,
) {
  const current = currentInboxFlow(item, flow)
  if (current?.needsYou?.kind !== 'question' || !current.needsYou.runId || current.workStatus !== 'needs_you')
    return
  const runId = current.needsYou.runId
  if (
    item.reason === 'needsReply' &&
    item.runId === runId &&
    thread?.latestRunId === runId &&
    thread.threadId === item.threadId &&
    thread.issueId === item.id &&
    thread.factoryTaskId === current.id
  )
    return runId
}

export function resolveFactoryHandoff(
  flow: FactoryFlowData | null | undefined,
  source: HandoffSource | null | undefined,
): FactoryHandoffAction | null {
  if (
    !source ||
    !flow?.issueId ||
    !flow.needsYou ||
    flow.completion ||
    flow.workStatus !== 'needs_you' ||
    flow.stage === 'completed' ||
    flow.stage === 'cancelled'
  )
    return null
  const { kind } = flow.needsYou
  if ('actions' in source) {
    // The Inbox grants "accept" to suggestions only. Factory decisions also require
    // a live, owner-authorized flow and a matching version of this issue.
    if (
      !currentInboxFlow(source, flow) ||
      !source.actions.includes(kind === 'question' ? 'reply' : 'open') ||
      (source.attentionKind === undefined ? source.needsYouKind : source.attentionKind) !== kind ||
      (source.needsYouKind !== undefined && source.needsYouKind !== kind) ||
      (source.workStatus !== undefined &&
        source.workStatus !== (source.snoozedUntil ? 'waiting' : 'needs_you'))
    )
      return null
  } else if (
    !source.ownedByCurrentUser ||
    source.factoryTaskId !== flow.id ||
    source.issueId !== flow.issueId ||
    (flow.threadId && flow.threadId !== source.threadId)
  )
    return null

  const target = { taskId: flow.id, issueId: flow.issueId, revision: flow.revision }
  if (kind === 'spec_review' && flow.stage === 'spec') {
    // Keep an oversized plan readable. Only approval requires a non-null digest.
    const plan = flow.specification
    const current =
      plan &&
      (!flow.needsYou.runId || flow.needsYou.runId === plan.runId) &&
      (plan.summary?.trim() || plan.sections.some(({ items }) => items.some((item) => item.trim())))
    return { ...target, kind, specification: current ? plan : undefined }
  }
  if (kind === 'question') return flow.needsYou.runId ? null : { ...target, kind }
  if (kind !== 'pr_review' || flow.stage !== 'handoff') return null

  const { pullUrl, reviewVerdict } = projectWarpFactory(flow)
  // An absent field, unknown state, unsafe URL or publication summary is not
  // affirmative evidence of a PR-less handoff.
  if (!pullUrl && (flow.pullRequest !== null || flow.review?.summary)) return null
  const reviewedId = flow.review?.currentCandidateReviewed ? flow.review.candidateId : null
  if (flow.review?.currentCandidateReviewed && !reviewedId) return null
  const candidates = [reviewedId, flow.acceptance?.candidateId, flow.approvalTarget?.candidateId].filter(
    Boolean,
  )
  if (new Set(candidates).size > 1) return null
  return {
    ...target,
    kind,
    reviewVerdict,
    candidateId: flow.approvalTarget?.candidateId ?? reviewedId ?? flow.acceptance?.candidateId ?? null,
    ...(flow.approvalTarget ? { attemptId: flow.approvalTarget.attemptId } : {}),
    ...(pullUrl ? { headSha: flow.review?.summary?.headSha ?? null } : {}),
    pullUrl: pullUrl ?? null,
    draft: flow.pullRequest?.state === 'draft',
  }
}

function matchesReviewTarget(binding: FactoryBinding, target: ReviewTarget) {
  return (
    binding.taskId === target.taskId &&
    binding.issueId === target.issueId &&
    binding.revision === target.revision
  )
}

function currentEvidenceBinding(
  handoff: Extract<FactoryHandoffAction, { kind: 'pr_review' }>,
  evidence: FactoryApprovalEvidence | null | undefined,
) {
  if (!evidence) return null
  const { binding, manifest } = evidence
  if (
    !matchesReviewTarget(binding, handoff) ||
    (handoff.attemptId !== undefined && binding.attemptId !== handoff.attemptId) ||
    !binding.candidateId ||
    binding.candidateId !== manifest.candidateId ||
    manifest.artifacts.some((entry) => entry.candidateId !== binding.candidateId) ||
    evidence.evidence.some((entry) => entry.candidateId !== binding.candidateId) ||
    (handoff.candidateId !== null && binding.candidateId !== handoff.candidateId)
  )
    return null
  return { ...binding, candidateId: binding.candidateId }
}

// An acceptance applies only to an explicitly reviewable report or file.
export function resolveDeliverableBinding(
  handoff: Extract<FactoryHandoffAction, { kind: 'pr_review' }>,
  evidence: FactoryApprovalEvidence | null | undefined,
) {
  if (handoff.pullUrl || !evidence || evidence.mergeTarget) return null
  const { kind } = evidence.manifest.candidate
  return kind === 'report' || kind === 'deliverable' ? currentEvidenceBinding(handoff, evidence) : null
}

export function resolveMergeTarget(
  handoff: Extract<FactoryHandoffAction, { kind: 'pr_review' }>,
  evidence: FactoryApprovalEvidence | null,
) {
  if (!evidence) return null
  const { mergeTarget: target, manifest } = evidence
  if (!target || !handoff.pullUrl || handoff.draft || !handoff.candidateId) return null
  const binding = currentEvidenceBinding(handoff, evidence)
  const repository = manifest.candidate.repository
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '')
  const path = target.url.split('/')
  const repo = path.slice(3, 5).join('/')
  if (
    !binding ||
    (manifest.candidate.kind !== undefined && manifest.candidate.kind !== 'repository') ||
    target.url !== handoff.pullUrl ||
    !PULL_URL_PATTERN.test(target.url) ||
    repo.toLowerCase() !== repository.toLowerCase() ||
    !/^[0-9a-f]{40}$/.test(target.sha) ||
    target.sha !== manifest.candidate.sha ||
    (handoff.headSha && handoff.headSha !== target.sha) ||
    [...manifest.artifacts, ...evidence.evidence].some(
      (entry) => entry.sha !== null && entry.sha !== target.sha,
    )
  )
    return null
  return { binding, target: { ...target, label: repo + '#' + path[6] } }
}

export function currentFactoryQuestions(questions: FactoryPendingQuestion[], target: ReviewTarget) {
  return questions.filter(
    ({ status, taskId, reference, questionId, runId }) =>
      (status === 'open' || status === 'waiting_user') &&
      taskId === target.taskId &&
      matchesReviewTarget(reference.binding, target) &&
      questionId === reference.questionId &&
      runId === reference.originRunId,
  )
}

export type BotDispatchedWork = {
  title: string
  statusLabel: string
  statusTone: WorkerRunTone
  runId: string
  harness?: string | null
}

function dispatchedStatus(
  status?: string | null,
  outcome?: string | null,
): Pick<BotDispatchedWork, 'statusLabel' | 'statusTone'> {
  const t = i18n.getFixedT(null, 'factory')
  if (status === 'cancelled' || status === 'stopped')
    return { statusLabel: t('Cancelled'), statusTone: 'muted' }
  if (status === 'failed' || outcome === 'failed')
    return { statusLabel: t('Failed'), statusTone: 'destructive' }
  if (outcome === 'blocked') return { statusLabel: t('Blocked'), statusTone: 'attention' }
  if (status === 'waiting_input' || outcome === 'needs_input')
    return { statusLabel: t('Awaiting reply'), statusTone: 'attention' }
  if (status === 'queued') return { statusLabel: t('Queued'), statusTone: 'neutral' }
  if (status && ACTIVE_THREAD_STATUSES.has(status))
    return { statusLabel: t('In progress'), statusTone: 'working' }
  if (status === 'succeeded' && outcome !== 'idle')
    return { statusLabel: t('Completed'), statusTone: 'success' }
  if (status && WAITING_THREAD_STATUSES.has(status))
    return { statusLabel: t('Waiting'), statusTone: 'neutral' }
  return { statusLabel: t('Dispatched thread'), statusTone: 'neutral' }
}

// A dispatch belongs to the reply that initiated it. A citation alone is not a dispatch.
export function projectBotDispatchedWork(
  item: Chat['items'][number],
  sources: Chat['sources'],
): BotDispatchedWork[] {
  if (item.from !== 'coordinator') return []
  const works: BotDispatchedWork[] = []
  const ids = new Set<string>()
  for (const id of item.threads ?? []) {
    const runId = id.toLowerCase()
    const src = sources[runId] ?? sources[id]
    if (src?.kind !== 'run' || ids.has(runId)) continue
    ids.add(runId)
    works.push({
      title: src.name.trim() || i18n.t('Work thread', { ns: 'shell' }),
      harness: src.harness,
      runId,
      ...dispatchedStatus(src.status, src.outcome),
    })
  }
  return works
}
