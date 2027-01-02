import {
  array as a,
  boolean,
  enum as en,
  literal as lit,
  minLength,
  nullable,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  record,
  strictObject,
  string,
  union,
  uuid,
  type infer as Infer,
} from 'zod/mini'
import { factoryTaskStatus, userWorkStatus } from './factory-schemas'
import { managedSource, workerSource } from './contracts'

const s = string()
const b = boolean()
const n = number()
const os = opt(s)
const ns = nsh(s)
const sa = a(s)

const transitionRule = o({
  outcomeIn: opt(sa),
  outcomeNotIn: opt(sa),
  reviewed: opt(b),
  needsSpec: opt(b),
  repair: opt(b),
  directAnswer: opt(b),
  directDelivery: opt(b),
})
const transition = o({ to: s, when: s, rule: opt(transitionRule) })
const stage = o({
  id: s,
  name: s,
  description: os,
  internalStage: os,
  internalStages: opt(sa),
  workerId: ns,
  gate: ns,
  scopeId: ns,
  intake: opt(
    o({
      harness: lit('eve'),
      onMissingInput: lit('wait'),
      answer: s,
      question: s,
      research: s,
      execution: s,
    }),
  ),
  skippable: opt(b),
  to: a(transition),
})
const scope = o({ id: s, name: s, description: os, entry: s, stageIds: sa, to: a(transition) })
const gate = o({ id: s, kind: en(['spec_approval', 'human_review']), name: s, description: os, stageId: s })
const blueprint = o({
  specVersion: lit('0.2.0'),
  id: s,
  name: s,
  description: os,
  entry: s,
  stages: a(stage),
  scopes: a(scope),
  gates: a(gate),
  digest: s,
  yaml: s,
})
const counts = o({ active: n, waiting: n, failed: n, total: n })
const stageRun = o({
  id: s,
  issueId: nullable(s),
  threadId: ns,
  homeBotId: nsh(uuid()),
  title: s,
  stage: s,
  internalStage: s,
  transitionIds: sa,
  status: factoryTaskStatus,
  workStatus: userWorkStatus,
  workerId: ns,
  updatedAt: s,
})

export const factoryBlueprintsData = o({
  blueprint,
  workerAssignments: opt(o({ spec: s, implement: s })),
  stageCounts: record(s, counts),
  recentRuns: a(stageRun),
  needsYouCount: n,
})

const effort = en(['low', 'medium', 'high', 'xhigh', 'max'])
const role = en(['classifier', 'analyst', 'implementer', 'reviewer'])
const mode = en(['isolated', 'persistent'])
// The server projects untouched roles as 'inherit'. Only explicit routes are writable.
const assignment = {
  harness: en(['claude_code', 'codex']),
  provider: lit(null),
  model: string().check(minLength(1)),
  source: workerSource,
  effort: nullable(effort),
}
const cursorAssignment = {
  harness: lit('cursor'),
  provider: lit(null),
  model: string().check(minLength(1)),
  source: strictObject({ kind: lit('local_cli') }),
  effort: nullable(effort),
}
const routing = union([
  strictObject({
    place: lit('inherit'),
    harness: lit('inherit'),
    provider: lit(null),
    model: lit(null),
    effort: lit(null),
  }),
  strictObject({ place: lit('device'), deviceId: uuid(), agentId: uuid(), ...assignment }),
  strictObject({ place: lit('device'), deviceId: uuid(), agentId: uuid(), ...cursorAssignment }),
  strictObject({ place: lit('cloud'), ...assignment, source: managedSource }),
])

export const agentProfiles = o({
  catalog: opt(
    o({
      skills: a(
        o({
          id: s,
          name: s,
          description: s,
          source: en(['official', 'personal', 'workspace', 'repository']),
          available: b,
        }),
      ),
    }),
  ),
  profiles: a(o({ id: uuid(), name: s, description: opt(s), enabled: opt(b) })),
})
export type AgentProfile = Infer<typeof agentProfiles>['profiles'][number]

const workerIcon = en(['square', 'chevrons', 'lens', 'lines', 'check', 'stairs', 'diamond', 'arrow'])
const workerColor = en(['blue', 'teal', 'emerald', 'violet', 'pink'])
export type WorkerIcon = Infer<typeof workerIcon>
export type WorkerColor = Infer<typeof workerColor>
export type WorkerMarkInput = { icon?: WorkerIcon | null; color?: WorkerColor | null }

const worker = o({
  id: s,
  name: s,
  description: os,
  kind: en(['builtin', 'custom']),
  capabilityRole: role,
  stageIds: sa,
  conversationMode: mode,
  routing,
  instructions: os,
  skills: opt(sa),
  enabled: b,
  version: opt(n),
  digest: os,
  icon: nsh(workerIcon),
  color: nsh(workerColor),
  createdAt: os,
  updatedAt: os,
  archivedAt: ns,
})

export const factoryWorkersData = o({ workers: a(worker) })
export const factoryWorkerResponse = o({ worker })
export const factoryWorkerArchiveResponse = o({ archived: lit(true), workerId: s, worker: opt(worker) })

export type BlueprintGateKind = Infer<typeof gate>['kind']
export type BlueprintTransitionRule = Infer<typeof transitionRule>
export type BlueprintTransition = Infer<typeof transition>
export type BlueprintStage = Infer<typeof stage>
export type BlueprintScope = Infer<typeof scope>
export type BlueprintGate = Infer<typeof gate>
export type FactoryBlueprint = Infer<typeof blueprint>
export type BlueprintStageCounts = Infer<typeof counts>
export type BlueprintStageRun = Infer<typeof stageRun>
export type FactoryBlueprintsData = Infer<typeof factoryBlueprintsData>

export type WorkerKind = Infer<typeof worker>['kind']
export type WorkerCapabilityRole = Infer<typeof role>
export type WorkerHarness = WorkerRouting['harness']
export type WorkerPlace = WorkerRouting['place']
export type WorkerConversationMode = Infer<typeof mode>
export type WorkerEffort = Infer<typeof effort>
export type WorkerRouting = Infer<typeof routing>
export type FactoryWorker = Infer<typeof worker>
export type FactoryWorkersData = Infer<typeof factoryWorkersData>
export type FactoryWorkerResponse = Infer<typeof factoryWorkerResponse>
export type FactoryWorkerArchiveResponse = Infer<typeof factoryWorkerArchiveResponse>

type WorkerContent = {
  name: string
  description?: string
  instructions?: string
  skills?: string[]
  enabled?: boolean
  conversationMode?: WorkerConversationMode
  mark?: WorkerMarkInput
}

export type FactoryWorkerCreateInput = WorkerContent & {
  capabilityRole: 'analyst' | 'implementer'
  routing: Exclude<WorkerRouting, { place: 'inherit' }>
}

export type FactoryWorkerUpdateInput =
  | (WorkerContent & {
      version?: number
      routing?: FactoryWorkerCreateInput['routing']
    })
  | { version: number; routing: FactoryWorkerCreateInput['routing'] }
