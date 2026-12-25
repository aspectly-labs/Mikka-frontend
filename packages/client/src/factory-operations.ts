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
  string,
  transform,
  union,
  unknown,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import {
  factoryBinding,
  factoryCandidateKind,
  type FactoryBinding,
  type FactoryRevisionBinding,
} from './factory-schemas'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()
const intPos = int().check(positive())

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
