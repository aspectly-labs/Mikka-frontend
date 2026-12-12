import { z } from 'zod'

// Public projections at Mikka 3ba09f6. Strip unconsumed fields at the network boundary.
const workspace = z.object({ id: z.uuid(), name: z.string(), kind: z.enum(['personal', 'team']) })
export const switcher = z
  .object({
    currentAccountId: z.string().min(1),
    workspace,
    accounts: z.array(z.object({ id: z.string(), email: z.string(), choices: z.array(workspace) })).min(1),
  })
  .refine((value) => value.accounts[0]?.id === value.currentAccountId)
export type Account = z.infer<typeof switcher>

export const bot = z.object({
  id: z.uuid(),
  name: z.string(),
  coordinator: z.boolean().optional(),
  environmentId: z.uuid().nullish(),
  visibility: z.enum(['shared', 'private']).optional(),
})
export type Bot = z.infer<typeof bot>
export const environments = z.object({
  environments: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      repositoryKeys: z.array(z.string()),
    }),
  ),
})
export type Environment = z.infer<typeof environments>['environments'][number]

export type ThreadStart = {
  expectedOwnerId: string
  expectedWorkspaceId: string
  requestId: string
  message: string
  environmentId?: string | null
  machine?: { kind: 'cloud' } | { kind: 'device'; deviceId: string; agentId?: string }
  model?: { id: string; effort?: string }
  repositoryKey?: string
}

export const message = z.object({
  id: z.string().optional(),
  submissionId: z.string().optional(),
  position: z.number(),
  from: z.enum(['person', 'coordinator', 'event']),
  text: z.string(),
  tools: z.array(z.string()),
  createdAt: z.string(),
  pending: z.boolean().optional(),
  images: z.number().int().min(0).max(2).optional(),
})
export type Message = z.infer<typeof message>
const artifact = z.object({ id: z.string(), title: z.string(), kind: z.string(), latestVersion: z.number() })
export const chat = z.object({
  metadataRefresh: z.boolean().optional(),
  after: z.number().optional(),
  baseCursor: z.number().optional(),
  continuation: z.object({ after: z.number(), prefix: z.string(), cursor: z.number() }).optional(),
  botId: z.uuid(),
  enabled: z.boolean(),
  working: z.boolean(),
  error: z.string().nullable(),
  items: z.array(message),
  artifacts: z.record(z.string(), artifact),
  historyBefore: z.number().nullish(),
})
export type Chat = z.infer<typeof chat>
export const commands = z.object({
  commands: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      _meta: z.object({ source: z.string() }),
    }),
  ),
})
export type Command = z.infer<typeof commands>['commands'][number]
const option = z.object({
  id: z.string(),
  name: z.string(),
  entryId: z.string().optional(),
  available: z.boolean().optional(),
  unavailable: z.object({ reason: z.string() }).optional(),
  route: z.object({ label: z.string().optional() }).optional(),
})
export const modelMenu = z.object({
  current: option,
  groups: z.array(z.object({ options: z.array(option) })),
})
export const modelOrder = z.object({
  location: z.enum(['cloud', 'local']),
  preferredHarness: z.string(),
  defaultEffort: z.string(),
  cloudReady: z.boolean(),
  entries: z.array(
    z.object({
      id: z.string(),
      model: z.string(),
      harness: z.string(),
      block: z.object({ reason: z.string() }).nullable(),
    }),
  ),
  candidates: z.array(
    z.object({
      model: z.string(),
      name: z.string(),
      harness: z.string(),
      capabilities: z
        .object({ efforts: z.array(z.string()), defaultEffort: z.string().optional() })
        .optional(),
    }),
  ),
  cloudModels: z.record(z.string(), z.string()),
  readyDeviceIds: z.array(z.string()),
})
export type Models = z.infer<typeof modelMenu>
export const envelope = z.object({ version: z.literal(1), ok: z.literal(true), result: z.unknown() })
