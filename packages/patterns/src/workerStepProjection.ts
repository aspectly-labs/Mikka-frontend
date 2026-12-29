import { i18n } from '@mikka/i18n'
import type {
  Detail,
  FactoryActivityData,
  FactoryNeedsYouKind,
  FactoryPublicStage as FactoryStage,
  ReviewVerdict,
} from '@mikka/client'
import { INBOX_ATTENTION_BADGE } from './inboxProjection'

export type WorkerRunTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'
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
  harnessId: string | null
  harness: string | null
  model: string | null
  status: string
  tone: WorkerRunTone
  startedAt: string | null
  endedAt: string | null
  durationMs: number | null
  artifacts: WorkerRunArtifact[]
}

export type WorkerStepEvent = {
  id: string
  kind: 'gate' | 'evidence'
  at: string
  title: string
  tone: WorkerRunTone
}

export type WorkerStepWait = {
  id: string
  kind: FactoryNeedsYouKind
  label: string
  startedAt: string
  endedAt: string | null
  durationMs: number
}

export type WorkerStepDetail = WorkerRunStep & {
  roleLabel: string | null
  stageLabel: string
  workerTitle: string
  machineName: string | null
  reviewVerdict: ReviewVerdict | null
  failureReason: string | null
  summaryText: string | null
  waits: WorkerStepWait[]
  events: WorkerStepEvent[]
  toolNames: string[]
  pullRequests: WorkerRunArtifact[]
  documents: WorkerRunArtifact[]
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

const activityStageLabels = {
  ...stageLabels,
  clarify: 'Clarify',
  execute: 'Implement',
  approval: 'Approval',
  publish: 'Publish',
  monitor: 'Monitor',
} as const

const workerRoleLabels = {
  plan: 'Plan',
  implement: 'Implement',
  review: 'Review',
  fix: 'Fix',
} as const satisfies Record<WorkerRunRole, string>

const workerRoleTitles = {
  plan: 'Planner',
  implement: 'Implementer',
  review: 'Reviewer',
  fix: 'Fixer',
} as const satisfies Record<WorkerRunRole, string>

const workerStatusLabels = {
  pending: 'Pending',
  running: 'In progress',
  waiting: 'Awaiting reply',
  passed: 'Passed',
  succeeded: 'Completed',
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

export const PULL_URL_PATTERN = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

export const factoryStageLabel = (stage: FactoryStage): string =>
  i18n.t(stageLabels[stage], { ns: 'factory' })

const workerRoleLabel = (role: WorkerRunRole): string => i18n.t(workerRoleLabels[role], { ns: 'factory' })

export function workerDisplayName(step: Pick<WorkerRunStep, 'agentName' | 'role' | 'stage'>): string {
  if (step.agentName?.trim()) return step.agentName.trim()
  if (step.role) return i18n.t(workerRoleTitles[step.role], { ns: 'factory' })
  if (step.stage === 'triage') return i18n.t('Triager', { ns: 'factory' })
  if (step.stage === 'spec') return i18n.t('Planner', { ns: 'factory' })
  if (step.stage === 'implement') return i18n.t('Implementer', { ns: 'factory' })
  if (step.stage === 'review') return i18n.t('Reviewer', { ns: 'factory' })
  return factoryStageLabel(step.stage)
}

export function workerSlug(step: Pick<WorkerRunStep, 'agentName' | 'role' | 'stage'>): string {
  if (step.agentName?.trim()) return step.agentName.trim().toLowerCase()
  if (step.role === 'plan') return 'planner'
  if (step.role === 'implement') return 'implementer'
  if (step.role === 'review') return 'reviewer'
  if (step.role === 'fix') return 'fixer'
  if (step.stage === 'triage') return 'triage'
  if (step.stage === 'spec') return 'planner'
  if (step.stage === 'implement') return 'implementer'
  if (step.stage === 'review') return 'reviewer'
  return step.stage
}

export function workerStatusLabel(status: string): string {
  const key = workerStatusLabels[status as keyof typeof workerStatusLabels]
  return key ? i18n.t(key, { ns: 'factory' }) : status
}

function safeExternalUrl(url: string, kind: WorkerRunArtifact['kind']): string | undefined {
  if (kind === 'pull_request') return PULL_URL_PATTERN.test(url) ? url : undefined
  const parsed = URL.parse(url)
  return parsed && parsed.protocol === 'https:' && !parsed.username && !parsed.password
    ? parsed.href
    : undefined
}

function workerRunTone(status: string): WorkerRunTone {
  if (status === 'passed' || status === 'succeeded') return 'success'
  if (status === 'failed') return 'destructive'
  if (status === 'waiting' || status === 'blocked') return 'attention'
  if (status === 'running') return 'working'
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
  const url = safeExternalUrl(artifact.url, artifact.kind)
  return { id: artifact.id, kind: artifact.kind, title, ...(url ? { url } : {}) }
}

function formatHarness(harness: string | null | undefined): string | null {
  const trimmed = harness?.trim()
  if (!trimmed) return null
  return Object.hasOwn(HARNESS_NAMES, trimmed) ? HARNESS_NAMES[trimmed] : trimmed
}

function matchesAttempt(
  entry: { attemptId: string | null; runId: string | null },
  attemptId: string,
  runId: string | null,
): boolean {
  return (
    entry.attemptId === attemptId || (entry.attemptId === null && runId !== null && entry.runId === runId)
  )
}

export function projectWorkerRuns(activity: FactoryActivityData | null | undefined): WorkerRunStep[] {
  if (!activity) return []
  const agentsByAttempt = new Map<string, FactoryActivityData['agents'][number]>()
  for (const agent of activity.agents) agentsByAttempt.set(agent.attemptId, agent)

  const collectArtifacts = (attemptId: string, runId: string | null, artifactIds: readonly string[]) => {
    const idSet = new Set(artifactIds)
    const seen = new Set<string>()
    const matched: WorkerRunArtifact[] = []
    for (const art of activity.artifacts) {
      if ((matchesAttempt(art, attemptId, runId) || idSet.has(art.id)) && !seen.has(art.id)) {
        seen.add(art.id)
        matched.push(toWorkerArtifact(art))
      }
    }
    return matched
  }

  return [...activity.timeline.attempts]
    .sort((a, b) => a.position - b.position)
    .map((attempt) => {
      const agent = agentsByAttempt.get(attempt.id)
      const role = attempt.role ?? agent?.role ?? null
      const status = attempt.status || agent?.status || 'pending'
      const runId = attempt.runId ?? agent?.runId ?? null
      const startedAt = attempt.startedAt ?? agent?.startedAt ?? attempt.createdAt ?? agent?.createdAt ?? null
      const endedAt = attempt.endedAt ?? agent?.endedAt ?? null
      return {
        id: attempt.id,
        position: attempt.position,
        runId,
        stage: attempt.stage,
        role,
        title:
          attempt.title?.trim() ||
          agent?.title?.trim() ||
          (role ? workerRoleLabel(role) : factoryStageLabel(attempt.stage)),
        agentName: agent?.name?.trim() || null,
        harnessId: agent?.harness ?? null,
        harness: formatHarness(agent?.harness),
        model: agent?.model?.trim() || null,
        status,
        tone: workerRunTone(status),
        startedAt,
        endedAt,
        durationMs: computeDurationMs(startedAt, endedAt, activity.observedAt, status),
        artifacts: collectArtifacts(attempt.id, runId, attempt.artifactIds),
      }
    })
}

function collectStepEvents(
  activity: FactoryActivityData,
  attemptId: string,
  runId: string | null,
): WorkerStepEvent[] {
  return activity.events
    .filter((entry) => matchesAttempt(entry, attemptId, runId))
    .map((entry) => {
      if (entry.kind === 'evidence') {
        const kindLabel = i18n.t(artifactKindLabels[entry.evidenceKind], { ns: 'factory' })
        return {
          id: entry.id,
          kind: 'evidence' as const,
          at: entry.at,
          title: entry.title ? kindLabel + ' · ' + entry.title : kindLabel,
          tone: 'success' as const,
        }
      }
      const stageKey = activityStageLabels[entry.stage as keyof typeof activityStageLabels]
      const stage = stageKey ? i18n.t(stageKey, { ns: 'factory' }) : entry.stage
      return {
        id: entry.id,
        kind: 'gate' as const,
        at: entry.at,
        title: stage + ' · ' + workerStatusLabel(entry.status),
        tone: workerRunTone(entry.status),
      }
    })
}

function chunkWithinAttempt(at: string, multiAttempt: boolean, startMs: number, endMs: number): boolean {
  if (!multiAttempt || !Number.isFinite(startMs)) return true
  const atMs = Date.parse(at)
  return !Number.isFinite(atMs) || (atMs >= startMs && (!Number.isFinite(endMs) || atMs <= endMs))
}

function collectStepToolNames(
  activity: FactoryActivityData,
  runId: string | null,
  startedAt: string | null,
  endedAt: string | null,
  threadDetail: Detail | null | undefined,
): string[] {
  if (!runId || threadDetail?.thread.latestRunId !== runId) return []
  const multiAttempt = activity.timeline.attempts.length > 1
  const startMs = startedAt ? Date.parse(startedAt) : NaN
  const endMs = endedAt ? Date.parse(endedAt) : NaN
  const names: string[] = []
  for (const row of threadDetail.chunks) {
    if (row.chunk.type !== 'tool-input-start' || !row.chunk.toolName?.trim()) continue
    if (!chunkWithinAttempt(row.at, multiAttempt, startMs, endMs)) continue
    names.push(row.chunk.toolName.trim())
  }
  return names
}

function collectStepSummaryText(
  activity: FactoryActivityData,
  runId: string | null,
  startedAt: string | null,
  endedAt: string | null,
  threadDetail: Detail | null | undefined,
): string | null {
  if (!runId || threadDetail?.thread.latestRunId !== runId) return null
  const multiAttempt = activity.timeline.attempts.length > 1
  const startMs = startedAt ? Date.parse(startedAt) : NaN
  const endMs = endedAt ? Date.parse(endedAt) : NaN
  const parts: string[] = []
  for (const row of threadDetail.chunks) {
    if (!chunkWithinAttempt(row.at, multiAttempt, startMs, endMs)) continue
    if (row.chunk.type === 'text' && row.chunk.text) parts.push(row.chunk.text)
    else if (row.chunk.type === 'text-delta' && row.chunk.delta) parts.push(row.chunk.delta)
  }
  const combined = parts
    .join('')
    .replace(/```diff[\s\S]*?```/g, '')
    .trim()
  return combined ? combined.slice(0, 600) : null
}

function resolveStepFailureReason(
  step: WorkerRunStep,
  threadDetail: Detail | null | undefined,
): string | null {
  if (step.status !== 'failed' && step.status !== 'blocked') return null
  if (!step.runId || threadDetail?.thread.latestRunId !== step.runId) return null
  const thread = threadDetail.thread
  return (
    thread.failureDetails?.providerMessage?.trim() ||
    thread.failureDetails?.detail?.trim() ||
    thread.error?.trim() ||
    null
  )
}

export function projectWorkerStepDetail(
  activity: FactoryActivityData | null | undefined,
  stepId: string | null | undefined,
  threadDetail?: Detail | null,
): WorkerStepDetail | null {
  if (!activity || !stepId) return null
  const step = projectWorkerRuns(activity).find((item) => item.id === stepId)
  const attempt = activity.timeline.attempts.find((item) => item.id === stepId)
  if (!step || !attempt) return null
  const agent = activity.agents.find((item) => item.attemptId === attempt.id)
  const review = activity.task.review
  const reviewVerdict =
    attempt.stage === 'review' &&
    review?.verdict &&
    (!review.candidateId || !attempt.candidateId || review.candidateId === attempt.candidateId)
      ? review.verdict
      : null
  const waits: WorkerStepWait[] = activity.timeline.waits
    .filter((wait) => matchesAttempt(wait, attempt.id, step.runId))
    .map((wait) => ({
      id: wait.id,
      kind: wait.kind,
      label: i18n.t(INBOX_ATTENTION_BADGE[wait.kind].label, { ns: 'factory' }),
      startedAt: wait.startedAt,
      endedAt: wait.endedAt,
      durationMs: wait.durationMs,
    }))
  return {
    ...step,
    roleLabel: step.role ? workerRoleLabel(step.role) : null,
    stageLabel: factoryStageLabel(step.stage),
    workerTitle: workerDisplayName(step),
    machineName: agent?.machine?.name?.trim() || agent?.machine?.kind?.trim() || null,
    reviewVerdict,
    failureReason: resolveStepFailureReason(step, threadDetail),
    summaryText: collectStepSummaryText(activity, step.runId, step.startedAt, step.endedAt, threadDetail),
    waits,
    events: collectStepEvents(activity, attempt.id, step.runId),
    toolNames: collectStepToolNames(activity, step.runId, step.startedAt, step.endedAt, threadDetail),
    pullRequests: step.artifacts.filter((art) => art.kind === 'pull_request' && Boolean(art.url)),
    documents: step.artifacts.filter(
      (art) => art.kind !== 'pull_request' && Boolean(art.artifactId || art.url),
    ),
  }
}
