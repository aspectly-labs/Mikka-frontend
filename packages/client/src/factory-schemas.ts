import {
  array as a,
  boolean,
  enum as en,
  int,
  literal as lit,
  nullable as nul,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  positive,
  record,
  string,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()
const intPos = int().check(positive())

// Shared Warp Factory domain enums & value objects (aligned 1:1 with Mikka lib/factory/*)
export const factoryPublicStage = en([
  'triage',
  'spec',
  'implement',
  'review',
  'handoff',
  'completed',
  'cancelled',
])
export type FactoryPublicStage = Infer<typeof factoryPublicStage>

export const factoryTaskStatus = en([
  'pending',
  'running',
  'waiting',
  'passed',
  'failed',
  'blocked',
  'cancelled',
  'revoked',
])
export type FactoryTaskStatus = Infer<typeof factoryTaskStatus>

export const factoryNeedsYouKind = en(['spec_review', 'question', 'pr_review', 'blocked', 'failed'])
export type FactoryNeedsYouKind = Infer<typeof factoryNeedsYouKind>

export const factoryNeedsYou = o({
  kind: factoryNeedsYouKind,
  since: str,
})
export type FactoryNeedsYou = Infer<typeof factoryNeedsYou>

export const factoryCompletion = en(['merged', 'accepted', 'answered'])
export type FactoryCompletion = Infer<typeof factoryCompletion>

export const userWorkStatus = en(['working', 'waiting', 'needs_you', 'done', 'blocked', 'archived'])
export type UserWorkStatus = Infer<typeof userWorkStatus>

export const reviewVerdict = en(['passed', 'changes_requested', 'needs_judgment'])
export type ReviewVerdict = Infer<typeof reviewVerdict>

export const factoryCandidateKind = en(['repository', 'report', 'deliverable'])
export type FactoryCandidateKind = Infer<typeof factoryCandidateKind>

export const factoryBinding = o({
  taskId: uuid,
  issueId: uuid,
  attemptId: uuid,
  revision: intPos,
  candidateId: nul(uuid),
})
export type FactoryBinding = Infer<typeof factoryBinding>

export type FactoryRevisionBinding = {
  taskId: string
  revision: number
  issueId?: string
  attemptId?: string
  candidateId?: string | null
}

// 1. Task presentation projection (`task-domain.getTaskPresentations` with `includeFactoryIdentity: true`)
export const taskState = en([
  'waiting',
  'blocked',
  'failed',
  'running',
  'queued',
  'todo',
  'done',
  'canceled',
  'duplicate',
])
export type TaskState = Infer<typeof taskState>

export const taskReason = en([
  'needs_input',
  'approval',
  'pr_review',
  'blocked',
  'quota',
  'offline',
  'blocked_by',
  'flagged',
])
export type TaskReason = Infer<typeof taskReason>

export const taskGroup = en(['pending', 'running', 'todo', 'done'])
export type TaskGroup = Infer<typeof taskGroup>

export const issueStatus = en(['backlog', 'todo', 'doing', 'review', 'done', 'canceled', 'duplicate'])
export type IssueStatus = Infer<typeof issueStatus>

export const taskNeedsAction = en([
  'spec_review',
  'question',
  'pr_review',
  'blocked',
  'failed',
  'dependency',
  'flagged',
  'quota',
])
export type TaskNeedsAction = Infer<typeof taskNeedsAction>

export const taskBlockedReason = en([
  'question',
  'quota',
  'run',
  'failed',
  'dependency',
  'flagged',
  'factory',
])
export type TaskBlockedReason = Infer<typeof taskBlockedReason>

export const taskPresentationView = o({
  version: lit(1),
  state: taskState,
  reason: nsh(taskReason),
  blockedBy: nsh(str),
  group: taskGroup,
  primaryStatus: opt(issueStatus),
  factoryTaskId: nsh(uuid),
  factoryStage: nsh(factoryPublicStage),
  runStatus: nsh(str),
  workStatus: opt(userWorkStatus),
  needsAction: nsh(taskNeedsAction),
  blockedReason: nsh(taskBlockedReason),
  completion: nsh(factoryCompletion),
  factoryExtraCount: opt(num),
})
export type TaskPresentationView = Infer<typeof taskPresentationView>

export const taskPresentationsBatch = (workspaceId: string) =>
  o({
    version: lit(1),
    workspaceId: lit(workspaceId),
    items: record(str, taskPresentationView),
  })

export const threadIssueLookup = nul(o({ issueId: nul(uuid) }))
export type ThreadIssueLookup = Infer<typeof threadIssueLookup>

// 2. Public Factory Flow (`GET/POST /api/factory/tasks/:taskId/flow`)
export const reviewCheckCounts = o({
  passed: num,
  failed: num,
  pending: num,
  skipped: num,
})
export type ReviewCheckCounts = Infer<typeof reviewCheckCounts>

export const factoryReviewSummary = o({
  branch: nul(str),
  additions: nul(num),
  deletions: nul(num),
  changedFiles: nul(num),
  headSha: nul(str),
  checks: nul(reviewCheckCounts),
  checksUpdatedAt: nul(str),
})
export type FactoryReviewSummary = Infer<typeof factoryReviewSummary>

export const factoryAcceptanceMedia = o({
  captureId: str,
  kind: en(['image', 'video']),
  url: str,
  title: str,
  criterion: nul(str),
  runId: str,
  contentType: opt(str),
  size: opt(num),
  durationMs: nsh(num),
  candidateId: opt(str),
  appliesToCurrentCandidate: opt(bool),
})
export type FactoryAcceptanceMedia = Infer<typeof factoryAcceptanceMedia>

export const factoryFlowSpec = o({
  artifactId: opt(str),
  version: opt(num),
  title: nsh(str),
  summary: nsh(str),
  url: nsh(str),
})
export type FactoryFlowSpec = Infer<typeof factoryFlowSpec>

export const factoryFlowCandidate = o({
  id: opt(uuid),
  kind: opt(factoryCandidateKind),
  sha: nsh(str),
  repository: nsh(str),
  environment: nsh(str),
  scope: nsh(str),
})
export type FactoryFlowCandidate = Infer<typeof factoryFlowCandidate>

export const factoryFlowReview = o({
  verdict: nul(reviewVerdict),
  candidateId: nul(uuid),
  currentCandidateReviewed: bool,
  summary: nul(factoryReviewSummary),
})
export type FactoryFlowReview = Infer<typeof factoryFlowReview>

export const factoryFlowAcceptance = o({
  artifactId: str,
  version: num,
  runId: str,
  candidateId: str,
  counts: record(str, num),
  media: a(factoryAcceptanceMedia),
})
export type FactoryFlowAcceptance = Infer<typeof factoryFlowAcceptance>

export const factoryFlowPullRequest = o({
  url: str,
  state: str,
})
export type FactoryFlowPullRequest = Infer<typeof factoryFlowPullRequest>

export const factoryFlowQuestion = o({
  questionId: uuid,
  question: opt(str),
  status: opt(str),
  options: opt(a(str)),
})
export type FactoryFlowQuestion = Infer<typeof factoryFlowQuestion>

export const factoryFlowApproval = o({
  binding: opt(factoryBinding),
  candidateKind: opt(factoryCandidateKind),
  evidenceDigest: opt(str),
})
export type FactoryFlowApproval = Infer<typeof factoryFlowApproval>

export const factoryFlowData = o({
  version: lit(2),
  id: uuid,
  issueId: uuid,
  botId: nsh(uuid),
  revision: intPos,
  stage: factoryPublicStage,
  stages: a(factoryPublicStage),
  needsYou: nsh(factoryNeedsYou),
  completion: nsh(factoryCompletion),
  workStatus: userWorkStatus,
  spec: nsh(factoryFlowSpec),
  candidate: nsh(factoryFlowCandidate),
  review: nsh(factoryFlowReview),
  acceptance: nsh(factoryFlowAcceptance),
  pullRequest: nsh(factoryFlowPullRequest),
  question: nsh(factoryFlowQuestion),
  approval: nsh(factoryFlowApproval),
})
export type FactoryFlowData = Infer<typeof factoryFlowData>

export type FactorySpecApprovalInput = {
  binding: FactoryRevisionBinding
  eventId: string
}

export const factorySpecApprovalResult = o({
  binding: factoryBinding,
  stage: factoryPublicStage,
  replayed: opt(bool),
})
export type FactorySpecApprovalResult = Infer<typeof factorySpecApprovalResult>
