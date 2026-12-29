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
  positive,
  string,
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
  mergeTarget: opt(o({ url: str, sha: str, status: en(['ready', 'merging']) })),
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

type CandidateDecision = { binding: FactoryBinding; eventId: string }
type SkillDecision = {
  binding: FactoryRevisionBinding
  eventId: string
  action: 'activate_skill'
  target: 'mikka-builtin:run-report'
  targetEnvironment: 'preview' | 'production'
}

export type FactoryApprovalInputMap = {
  accept: CandidateDecision
  merge: CandidateDecision
  check_merge: CandidateDecision
  approve: SkillDecision & {
    candidate: { sha: string; repository: string; environment: string; scope: string }
  }
  reject: {
    binding: FactoryRevisionBinding
    eventId: string
    candidateId: string
    note?: string
    failedEvidence?: string[]
  }
  reconcile: SkillDecision & { approvalId: string; publicationId: string }
}

export type FactoryApprovalOperation = keyof FactoryApprovalInputMap
export type FactoryApprovalInput<Op extends FactoryApprovalOperation = FactoryApprovalOperation> =
  FactoryApprovalInputMap[Op]

const publicationAdapterReceipt = o({
  reference: str,
  verifiedTarget: o({
    kind: lit('skill-activation'),
    operationId: str,
    target: str,
    environment: str,
    repository: str,
    sha: str,
    reference: str,
    observedAt: str,
  }),
})

const activationResult = o({
  publicationId: uuid,
  binding: factoryBinding,
  receipt: publicationAdapterReceipt,
})

const mergeReceipt = union([
  o({ status: lit('merged'), mergeId: uuid, pullRequestUrl: str, binding: factoryBinding }),
  o({ status: lit('merging'), mergeId: uuid, pullRequestUrl: str }),
])

const approvalSchemas = {
  accept: o({ status: lit('accepted'), acceptanceId: uuid, binding: factoryBinding }),
  merge: mergeReceipt,
  check_merge: mergeReceipt,
  reject: o({ rejectionId: uuid, binding: factoryBinding, repairBudgetExhausted: opt(bool) }),
  approve: extend(activationResult, { approvalId: uuid }),
  reconcile: activationResult,
} satisfies Record<FactoryApprovalOperation, unknown>

export type FactoryApprovalResult<Op extends FactoryApprovalOperation = FactoryApprovalOperation> = Infer<
  (typeof approvalSchemas)[Op]
>

export const factoryApprovalResults: {
  [Op in FactoryApprovalOperation]: { parse(input: unknown): FactoryApprovalResult<Op> }
} = approvalSchemas

// 5. Execution Questions (`POST /api/factory/questions/:questionId` & `GET /api/factory/questions`)
export const factoryQuestionKind = en(['context', 'decision', 'external'])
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

export const factoryPendingQuestion = o({
  questionId: uuid,
  taskId: uuid,
  runId: uuid,
  status: factoryQuestionStatus,
  type: factoryQuestionKind,
  originalText: str,
  question: str,
  header: str,
  options: a(
    o({
      label: str,
      description: str,
      value: str,
      recommended: opt(bool),
      pros: opt(a(str)),
      cons: opt(a(str)),
    }),
  ),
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
