import {
  array as a,
  boolean,
  enum as en,
  extend,
  int,
  literal as lit,
  nullable as nul,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  pipe,
  positive,
  record,
  string,
  transform,
  union,
  unknown,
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

// 3. Factory Activity Timeline (`GET /api/factory/tasks/:taskId/activity`)
const planReference = o({
  artifactId: str,
  version: num,
  url: str,
})

export const factoryAttemptRole = en(['plan', 'implement', 'review', 'fix'])
export type FactoryAttemptRole = Infer<typeof factoryAttemptRole>

export const factoryActivityAttempt = o({
  id: str,
  runId: nul(str),
  candidateId: nul(str),
  position: num,
  stage: factoryPublicStage,
  role: nul(factoryAttemptRole),
  title: nul(str),
  revisionOf: nul(str),
  status: str,
  artifactIds: a(str),
  plan: nul(planReference),
  createdAt: nul(str),
  startedAt: nul(str),
  endedAt: nul(str),
})
export type FactoryActivityAttempt = Infer<typeof factoryActivityAttempt>

export const factoryComputerSession = o({
  id: str,
  runId: str,
  startedAt: str,
  endedAt: nul(str),
  reason: nul(en(['paused', 'retired', 'provider_missing', 'transferred', 'replaced', 'scope_changed'])),
  source: en(['running_since', 'observed', 'running_since_backfill']),
})
export type FactoryComputerSession = Infer<typeof factoryComputerSession>

export const factoryActivityWait = o({
  id: str,
  kind: factoryNeedsYouKind,
  attemptId: nul(str),
  runId: nul(str),
  startedAt: str,
  endedAt: nul(str),
  durationMs: num,
})
export type FactoryActivityWait = Infer<typeof factoryActivityWait>

export const factoryActivityAgent = o({
  attemptId: str,
  runId: str,
  candidateId: nul(str),
  stage: factoryPublicStage,
  role: nul(factoryAttemptRole),
  title: nul(str),
  revisionOf: nul(str),
  status: nul(str),
  createdAt: nul(str),
  startedAt: nul(str),
  endedAt: nul(str),
  agentId: nul(str),
  name: nul(str),
  harness: nul(str),
  model: nul(str),
  machine: nul(o({ id: str, name: nul(str), kind: nul(str) })),
  artifactIds: a(str),
  plan: nul(planReference),
})
export type FactoryActivityAgent = Infer<typeof factoryActivityAgent>

export const factoryActivityArtifact = union([
  o({
    id: str,
    artifactId: str,
    kind: en(['plan', 'acceptance', 'document']),
    format: str,
    title: str,
    runId: str,
    attemptId: str,
    candidateId: nul(str),
    version: num,
    size: num,
    createdAt: str,
    url: str,
    downloadUrl: str,
  }),
  o({
    id: str,
    captureId: str,
    runId: str,
    attemptId: nul(str),
    kind: en(['image', 'video']),
    contentType: str,
    source: str,
    title: str,
    size: num,
    durationMs: nul(num),
    createdAt: str,
    url: str,
    posterUrl: nul(str),
  }),
  o({
    id: str,
    kind: lit('pull_request'),
    title: nul(str),
    url: str,
    state: nul(str),
    runId: str,
    attemptId: str,
    candidateId: nul(str),
    createdAt: nul(str),
  }),
])
export type FactoryActivityArtifact = Infer<typeof factoryActivityArtifact>

export const factoryTaskEvent = union([
  o({
    kind: lit('factory_gate'),
    id: str,
    at: str,
    factoryTaskId: str,
    sourceId: str,
    revision: num,
    stage: str,
    status: str,
    attemptId: nul(str),
    runId: nul(str),
    candidateId: nul(str),
  }),
  o({
    kind: lit('evidence'),
    id: str,
    at: str,
    factoryTaskId: str,
    sourceId: str,
    evidenceKind: en(['plan', 'acceptance', 'document', 'image', 'video', 'pull_request']),
    title: nul(str),
    attemptId: nul(str),
    runId: str,
    candidateId: nul(str),
    artifactId: nul(str),
    version: nul(num),
  }),
])
export type FactoryTaskEvent = Infer<typeof factoryTaskEvent>

export const factoryActivityData = o({
  version: lit(1),
  observedAt: str,
  liveWorkspaceId: nsh(str),
  task: extend(factoryFlowData, {
    status: factoryTaskStatus,
    createdAt: nul(str),
    startedAt: nul(str),
    endedAt: nul(str),
    endedAtSource: nul(en(['cancelled', 'accepted', 'answered', 'merged'])),
  }),
  timeline: o({
    attempts: a(factoryActivityAttempt),
    computers: a(factoryComputerSession),
    waits: a(factoryActivityWait),
  }),
  agents: a(factoryActivityAgent),
  artifacts: a(factoryActivityArtifact),
  events: a(factoryTaskEvent),
})
export type FactoryActivityData = Infer<typeof factoryActivityData>

// 4. Approval Evidence & Mutations (`GET/POST /api/factory/tasks/:taskId/approval`)
export const factoryEvidenceKind = en(['log', 'report', 'screenshot', 'video', 'request'])
export type FactoryEvidenceKind = Infer<typeof factoryEvidenceKind>

export const factoryEvidenceRef = o({
  artifact: str,
  kind: factoryEvidenceKind,
  runId: uuid,
  sessionId: str,
  candidateId: nul(uuid),
  sha: nul(str),
  environment: str,
  recordedAt: str,
})
export type FactoryEvidenceRef = Infer<typeof factoryEvidenceRef>

export const factoryEvidenceArtifact = extend(factoryEvidenceRef, {
  stage: str,
  attemptId: uuid,
  sourceTime: str,
  startedAt: str,
  finishedAt: str,
  sha256: str,
  captureId: opt(str),
  contentType: opt(str),
  title: opt(str),
  size: opt(num),
  durationMs: nsh(num),
  steps: opt(a(o({ atMs: num, label: str }))),
})
export type FactoryEvidenceArtifact = Infer<typeof factoryEvidenceArtifact>

export const factoryApprovalEvidence = o({
  binding: factoryBinding,
  evidenceDigest: str,
  manifest: o({
    candidateId: uuid,
    candidate: o({
      sha: nul(str),
      repository: str,
      environment: str,
      scope: str,
      kind: opt(factoryCandidateKind),
    }),
    artifacts: a(factoryEvidenceArtifact),
    reviewHistory: opt(
      a(
        o({
          attemptId: uuid,
          candidateId: uuid,
          sha: nul(str),
          status: str,
          runId: uuid,
          sessionId: str,
          appliesToCurrentCandidate: lit(false),
          reason: unknown(),
          findings: unknown(),
          evidence: a(factoryEvidenceRef),
        }),
      ),
    ),
  }),
  evidence: a(factoryEvidenceRef),
})
export type FactoryApprovalEvidence = Infer<typeof factoryApprovalEvidence>

export const factoryPublicationAction = en(['deploy_preview', 'deploy_production', 'merge', 'activate_skill'])
export type FactoryPublicationAction = Infer<typeof factoryPublicationAction>

export type FactoryApprovalOperation = 'accept' | 'approve' | 'reject' | 'revoke' | 'publish' | 'reconcile'

export type FactoryApprovalInputMap = {
  accept: {
    binding: FactoryBinding
    eventId: string
  }
  approve: {
    binding: FactoryRevisionBinding
    eventId: string
    candidate: { sha: string; repository: string; environment: string; scope: string }
    action: FactoryPublicationAction
    target: string
    targetEnvironment: string
    expiresAt?: string
    evidenceDigest?: string
    evidenceReadId?: string
  }
  reject: {
    binding: FactoryRevisionBinding
    eventId: string
    candidateId: string
    note?: string
    failedEvidence?: string[]
  }
  revoke: {
    binding: FactoryRevisionBinding
    eventId: string
    approvalId: string
  }
  publish: {
    binding: FactoryRevisionBinding
    eventId: string
    approvalId: string
    action: FactoryPublicationAction
    target: string
    targetEnvironment: string
  }
  reconcile: {
    binding: FactoryRevisionBinding
    eventId: string
    approvalId: string
    publicationId: string
    action: FactoryPublicationAction
    target: string
    targetEnvironment: string
  }
}

export type FactoryApprovalInput<Op extends FactoryApprovalOperation = FactoryApprovalOperation> =
  FactoryApprovalInputMap[Op]

const publicationAdapterReceipt = o({
  reference: str,
  verifiedTarget: o({
    kind: en(['local-artifact', 'preview-deployment', 'production-deployment', 'merge', 'skill-activation']),
    operationId: str,
    target: str,
    environment: str,
    repository: str,
    sha: str,
    reference: str,
    observedAt: str,
  }),
})

export const factoryApprovalResult = union([
  o({ status: lit('accepted'), acceptanceId: uuid, binding: factoryBinding }),
  o({ status: lit('merged'), mergeId: uuid, pullRequestUrl: str, binding: factoryBinding }),
  o({ status: lit('merging'), mergeId: uuid, pullRequestUrl: str }),
  o({ rejectionId: uuid, binding: factoryBinding, repairBudgetExhausted: opt(bool) }),
  o({ approvalId: uuid, revoked: bool }),
  o({
    publicationId: uuid,
    binding: factoryBinding,
    receipt: publicationAdapterReceipt,
    approvalId: opt(uuid),
  }),
  o({
    publicationId: uuid,
    status: en(['pending', 'uncertain', 'failed']),
    nextOperation: nul(lit('reconcile')),
    error: opt(str),
  }),
])
export type FactoryApprovalResult = Infer<typeof factoryApprovalResult>

// 5. Execution Questions (`GET/POST /api/factory/questions/:questionId` & `GET /api/factory/questions`)
export const factoryQuestionKind = pipe(
  en(['context', 'decision', 'external', 'permission']),
  transform((kind): 'context' | 'decision' | 'external' => (kind === 'permission' ? 'decision' : kind)),
)
export type FactoryQuestionKind = Infer<typeof factoryQuestionKind>

export const factoryQuestionStatus = en([
  'open',
  'waiting_user',
  'answered',
  'resuming',
  'resolved',
  'blocked',
  'cancelled',
  'expired',
  'superseded',
])
export type FactoryQuestionStatus = Infer<typeof factoryQuestionStatus>

export const factoryQuestionReference = o({
  questionId: uuid,
  questionRevision: intPos,
  binding: factoryBinding,
  originRunId: uuid,
  originSessionId: str,
})
export type FactoryQuestionReference = Infer<typeof factoryQuestionReference>

export const factoryQuestionDetail = o({
  id: uuid,
  issueId: uuid,
  taskId: uuid,
  attemptId: opt(uuid),
  candidateId: nsh(uuid),
  stage: opt(str),
  originRunId: opt(uuid),
  originSessionId: opt(str),
  originRevision: opt(num),
  waitingBinding: opt(factoryBinding),
  kind: factoryQuestionKind,
  question: str,
  context: opt(str),
  options: a(str),
  status: factoryQuestionStatus,
  revision: num,
  reason: nsh(str),
  expiresAt: nsh(str),
  answerId: nsh(uuid),
  answerSource: nsh(str),
  continuationRunId: nsh(uuid),
  createdAt: opt(str),
  reference: factoryQuestionReference,
  thread: opt(o({ taskId: uuid, originRunId: uuid })),
  recoverReference: nsh(o({ expectedFailedRunId: uuid, reference: factoryQuestionReference })),
})
export type FactoryQuestionDetail = Infer<typeof factoryQuestionDetail>

export const factoryPendingQuestion = o({
  questionId: uuid,
  taskId: uuid,
  runId: uuid,
  status: factoryQuestionStatus,
  type: factoryQuestionKind,
  originalText: str,
  question: str,
  header: str,
  options: a(o({ label: str, description: str, value: str })),
  multiSelect: bool,
  reference: factoryQuestionReference,
  createdAt: opt(str),
  recordedAnswer: opt(str),
})
export type FactoryPendingQuestion = Infer<typeof factoryPendingQuestion>

export const factoryPendingQuestions = o({
  questions: a(factoryPendingQuestion),
  botId: opt(uuid),
})
export type FactoryPendingQuestions = Infer<typeof factoryPendingQuestions>

export type FactoryQuestionAnswerBody = {
  reference: FactoryQuestionReference
  answerId: string
  text: string
  value?: string
  sourceEventId?: string
}

export const factoryQuestionAnswerResult = o({
  questionId: uuid,
  continuationRunId: uuid,
  replayed: bool,
  task: opt(
    o({
      id: uuid,
      issueId: uuid,
      stage: str,
      status: str,
      revision: num,
      attemptId: opt(uuid),
      candidateId: nsh(uuid),
    }),
  ),
})
export type FactoryQuestionAnswerResult = Infer<typeof factoryQuestionAnswerResult>

// 6. Thread Files (`GET /api/threads/:runId/files`)
export const threadFileStatus = en(['modified', 'added', 'deleted', 'untracked', 'renamed'])
export type ThreadFileStatus = Infer<typeof threadFileStatus>

export const threadTouchedFile = o({
  path: str,
  status: threadFileStatus,
  committed: opt(bool),
})
export type ThreadTouchedFile = Infer<typeof threadTouchedFile>

export const threadFilesData = o({
  files: a(threadTouchedFile),
  source: en(['live', 'report']),
})
export type ThreadFilesData = Infer<typeof threadFilesData>

// 7. Thread Machine Detail & Actions (`GET/POST /api/threads/:runId/machine`)
export const threadMachineKind = en(['cloud', 'laptop', 'server'])
export type ThreadMachineKind = Infer<typeof threadMachineKind>

export const threadMachineState = en([
  'online',
  'offline',
  'starting',
  'running',
  'paused',
  'restore',
  'ended',
  'error',
])
export type ThreadMachineState = Infer<typeof threadMachineState>

export const threadMachineSnapshot = o({
  filesystemSnapshotId: nsh(str),
  snapshotTakenAt: nsh(str),
  state: str,
})
export type ThreadMachineSnapshot = Infer<typeof threadMachineSnapshot>

export const threadMachineMetrics = o({
  timestamp: str,
  cpuUsedPct: num,
  cpuCount: num,
  memUsed: num,
  memTotal: num,
  diskUsed: num,
  diskTotal: num,
})
export type ThreadMachineMetrics = Infer<typeof threadMachineMetrics>

export const threadMachineSandbox = o({
  state: str,
  startedAt: nsh(str),
  endAt: nsh(str),
  cpuCount: nsh(num),
  memoryMB: nsh(num),
  templateId: nsh(str),
})
export type ThreadMachineSandbox = Infer<typeof threadMachineSandbox>

export const threadMachineSetup = o({
  command: nsh(str),
  copyFiles: a(str),
  approved: bool,
})
export type ThreadMachineSetup = Infer<typeof threadMachineSetup>

export const threadMachineData = o({
  runId: uuid,
  kind: threadMachineKind,
  state: threadMachineState,
  sandboxId: nul(str),
  templateKind: nul(str),
  createdAt: nsh(str),
  lastActiveAt: nsh(str),
  sandbox: nsh(threadMachineSandbox),
  metrics: nul(threadMachineMetrics),
  uptimeSeconds: num,
  runningSince: nul(str),
  snapshot: nul(threadMachineSnapshot),
  setup: nsh(threadMachineSetup),
  environment: nsh(o({ id: str, name: nsh(str) })),
})
export type ThreadMachineData = Infer<typeof threadMachineData>

export const threadMachineActionKind = en(['pause', 'resume', 'end', 'refresh_runtime', 'setup_rerun'])
export type ThreadMachineActionKind = Infer<typeof threadMachineActionKind>

export type ThreadMachineActionBody = {
  action: ThreadMachineActionKind
}

export const threadMachineActionResult = union([
  o({ exitCode: num, stdout: str, stderr: str }),
  o({ runId: uuid, state: str }),
])
export type ThreadMachineActionResult = Infer<typeof threadMachineActionResult>
