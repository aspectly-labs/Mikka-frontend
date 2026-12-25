import {
  array as a,
  boolean,
  enum as en,
  extend,
  literal as lit,
  nullable as nul,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  string,
  union,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import {
  factoryFlowData,
  factoryNeedsYouKind,
  factoryPublicStage,
  factoryTaskStatus,
} from './factory-schemas'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()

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
