import * as z from 'zod/mini'
import type { DataUIPart, ReasoningUIPart, TextUIPart } from 'ai'
import type { ReferencedFile } from './composer-shared'
import type { CardEnvelope } from './thread-card-envelope'
import { factoryTurn } from './factory-schemas'

// Public projections at Mikka 3ba09f6. Strip unconsumed fields at the network boundary.
export const revisions = z.optional(z.record(z.string(), z.number()))
export const serverLabel = z.object({ url: z.string(), cloud: z.boolean(), name: z.nullable(z.string()) })
const workspace = z.object({ id: z.uuid(), name: z.string(), kind: z.enum(['personal', 'team']) })
export const switcher = z
  .object({
    currentAccountId: z.string().check(z.minLength(1)),
    workspace,
    accounts: z
      .array(
        z.object({
          id: z.string(),
          email: z.string(),
          choices: z.array(workspace),
          server: z.optional(serverLabel),
        }),
      )
      .check(z.minLength(1)),
  })
  .check(z.refine((value) => value.accounts[0]?.id === value.currentAccountId))
export const workspaceResult = z.object({ ok: z.literal(true), data: z.object({ workspaceId: z.uuid() }) })
export type Account = z.infer<typeof switcher>

export const bot = z.object({
  id: z.uuid(),
  name: z.string(),
  // Null inherits the workspace name. The agent keeps its own independent name.
  factoryName: z.nullish(z.string()),
  coordinator: z.optional(z.boolean()),
  environmentId: z.nullish(z.uuid()),
  visibility: z.optional(z.enum(['shared', 'private'])),
})
export type Bot = z.infer<typeof bot>
const repositoryKeys = z.array(z.string().check(z.trim(), z.minLength(1)))
export const environments = z.object({
  environments: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      repositoryKeys,
      configuredRepositoryKeys: z.optional(repositoryKeys),
    }),
  ),
})
export type Environment = z.infer<typeof environments>['environments'][number]

export type ThreadStart = {
  expectedQuestionId?: string | null
  delivery?: 'pull_request' | 'report'
  needsSpec?: boolean
  expectedOwnerId: string
  expectedWorkspaceId: string
  requestId: string
  message: string
  botId: string
  environmentId?: string | null
  foremanModel?: { id: string; effort?: string }
  repositoryKey?: string
} & (
  | {
      surface?: undefined
      expectedUnavailableDeviceId?: string
      attachmentDraftId?: string
      repositoryKeys?: string[]
      referencedFiles?: ReferencedFile[]
    }
  | {
      surface: 'bot'
      expectedUnavailableDeviceId?: never
      attachmentDraftId?: never
      repositoryKeys?: never
      referencedFiles?: never
    }
)

export type ToolCall = {
  id: string
  name: string
  summary?: string
  status: 'recorded' | 'running' | 'completed' | 'error'
  startedAt?: string
  completedAt?: string
  durationMs?: number
  args?: unknown
  output?: unknown
  error?: string
}
export type ReasoningPart = ReasoningUIPart & { id?: string }
export type MessagePart =
  | TextUIPart
  | ReasoningPart
  | DataUIPart<{ tools: ToolCall[] }>
  | DataUIPart<{ card: CardEnvelope }>

const chatTool = z.object({
  call: z.string(),
  name: z.string(),
  state: z.enum(['running', 'done', 'error']),
  at: z.optional(z.int().check(z.gte(0))),
})

// A missing tool result is marked running even in stopped history. Only the live stream proves liveness.
const savedStatus = { done: 'completed', running: 'recorded', error: 'error' } as const

function savedParts(text: string, tools: z.infer<typeof chatTool>[]): MessagePart[] {
  const parts: MessagePart[] = []
  let offset = 0
  for (const tool of tools) {
    // The server places each group after the preceding assistant text, in UTF-16 units.
    const end = Math.max(offset, tool.at ?? offset)
    if (end > offset) parts.push({ type: 'text', text: text.slice(offset, end).trim() })
    offset = end
    const call: ToolCall = {
      id: tool.call,
      name: tool.name,
      status: savedStatus[tool.state],
    }
    const last = parts.at(-1)
    if (last?.type === 'data-tools') last.data.push(call)
    else parts.push({ type: 'data-tools', data: [call] })
  }
  if (offset < text.length) parts.push({ type: 'text', text: text.slice(offset).trim() })
  return parts
}

const chatItem = z.object({
  streamId: z.optional(z.string()),
  activity: z.optional(z.object({ tools: z.array(chatTool) })),
  id: z.optional(z.string()),
  submissionId: z.optional(z.string()),
  position: z.number(),
  from: z.enum(['person', 'coordinator', 'event']),
  modelLabel: z.optional(z.string()),
  text: z.string(),
  line: z.optional(z.object({ kind: z.string(), issueId: z.nullable(z.string()) })),
  tools: z.array(z.string()),
  threads: z.optional(z.array(z.uuid())),
  artifacts: z.optional(z.array(z.uuid())),
  quote: z.optional(
    z.object({
      artifactId: z.uuid(),
      version: z.int().check(z.positive()),
      kind: z.enum(['text', 'element']),
      text: z.string().check(z.minLength(1), z.maxLength(2000)),
      label: z.optional(z.string().check(z.maxLength(200))),
    }),
  ),
  createdAt: z.string(),
  pending: z.optional(z.boolean()),
  stopped: z.optional(z.literal(true)),
  images: z.optional(z.int().check(z.gte(0), z.lte(2))),
})
export type Message = Omit<z.infer<typeof chatItem>, 'activity'> & { parts?: MessagePart[] }
export const message = z.pipe(
  chatItem,
  z.transform(
    ({ activity, ...item }: z.infer<typeof chatItem>): Message =>
      activity?.tools.length ? { ...item, parts: savedParts(item.text, activity.tools) } : item,
  ),
)
const artifact = z.object({ id: z.string(), title: z.string(), kind: z.string(), latestVersion: z.number() })
const chatState = {
  botId: z.uuid(),
  enabled: z.boolean(),
  working: z.boolean(),
  expectedQuestionId: z.nullable(z.uuid()),
  deviceTurn: z.optional(z.object({ threadId: z.uuid(), attemptId: z.uuid() })),
  error: z.nullable(z.string()),
}
const chatVersion = z.string().check(z.regex(/^[0-9a-f]{32}$/))
const artifacts = z.record(z.string(), artifact)
const sources = z.record(
  z.uuid(),
  z.union([
    z.object({ kind: z.literal('issue'), title: z.string() }),
    z.object({
      kind: z.literal('run'),
      name: z.string(),
      issue: z.nullish(z.object({ id: z.uuid() })),
      status: z.nullish(z.string()),
      outcome: z.nullish(z.string()),
      harness: z.nullish(z.string()),
    }),
  ]),
)
export const chatPage = z.object({
  items: z.array(message),
  sources,
  artifacts: z.optional(artifacts),
  historyBefore: z.nullish(z.number()),
})
const chat = z.object({
  ...chatPage.shape,
  factoryFlow: z.optional(factoryTurn),
  ...chatState,
  version: z.optional(chatVersion),
  metadataRefresh: z.optional(z.boolean()),
  after: z.optional(z.number()),
  baseCursor: z.optional(z.number()),
  continuation: z.optional(z.object({ after: z.number(), prefix: z.string(), cursor: z.number() })),
  artifacts,
})
export type Chat = Omit<z.infer<typeof chat>, 'sources'> & {
  sources: Record<string, z.infer<typeof sources>[string] | null>
}
export const chatPoll = z.union([
  chat,
  z.object({
    ...chatState,
    unchanged: z.literal(true),
    version: chatVersion,
    factoryFlow: z.optional(factoryTurn),
    metadata: z.object({ artifacts, sources }),
  }),
])
export const commandItem = z.object({
  name: z.string(),
  description: z.string(),
  input: z.optional(z.object({ hint: z.string() })),
  _meta: z.object({ source: z.string() }),
})
export const commands = z.object({ commands: z.array(commandItem) })
export type Command = z.infer<typeof commandItem>
const option = z.object({
  id: z.string().check(z.minLength(1)),
  name: z.string(),
  modelId: z.string(),
  provider: z.string(),
  entryId: z.optional(z.string()),
  capabilities: z.optional(z.object({ efforts: z.array(z.string()), defaultEffort: z.nullish(z.string()) })),
  available: z.optional(z.boolean()),
  availability: z.optional(z.enum(['available', 'checking', 'exhausted'])),
  unavailable: z.optional(z.object({ reason: z.string() })),
  route: z.optional(
    z.union([
      z.object({
        source: z.enum(['credits', 'subscription', 'byok']),
        label: z.optional(z.string()),
        service: z.optional(z.string()),
      }),
      z.object({
        source: z.literal('device'),
        connectionId: z.string().check(z.minLength(1)),
        label: z.optional(z.string()),
        service: z.optional(z.string()),
      }),
    ]),
  ),
})
export const modelMenu = z.object({
  unavailableSelection: z.optional(
    z.object({
      reason: z.enum(['not_connected', 'signed_out', 'key_rejected', 'turned_off', 'out_of_usage']),
    }),
  ),
  chat: z.optional(
    z.object({
      effort: z.nullish(z.string()),
      modes: z.optional(z.object({ pro: z.optional(z.boolean()) })),
    }),
  ),
  current: z.union([
    option,
    z.object({
      kind: z.literal('none'),
      chosen: z.boolean(),
      unavailableDeviceId: z.optional(z.uuid()),
      id: z.literal(''),
      modelId: z.literal(''),
      provider: z.literal(''),
      available: z.literal(false),
    }),
  ]),
  groups: z.array(z.object({ options: z.array(option) })),
})
export const managedSource = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('api_key'), keyId: z.uuid() }),
  z.object({ kind: z.literal('subscription'), connectionId: z.uuid() }),
])
export const workerSource = z.union([managedSource, z.object({ kind: z.literal('local_cli') })])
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
      provider: z.string(),
      // A stored routing row names a subscription or API key. Credits are menu-only.
      source: managedSource,
      block: z.nullable(z.object({ reason: z.string() })),
    }),
  ),
  candidates: z.array(
    z.object({
      model: z.string(),
      name: z.string(),
      harness: z.string(),
      provider: z.string(),
      source: managedSource,
      workerCloudAvailable: z.optional(z.boolean()),
      accountLabel: z.optional(z.string()),
      capabilities: z.optional(
        z.object({ efforts: z.array(z.string()), defaultEffort: z.optional(z.string()) }),
      ),
    }),
  ),
  cloudModels: z.record(z.string(), z.string()),
})
export type Models = z.infer<typeof modelMenu>
export const envelope = z.object({ version: z.literal(1), ok: z.literal(true), result: z.unknown() })
export const devicesList = z.array(
  z.object({
    id: z.uuid(),
    name: z.string(),
    enabled: z.boolean(),
    online: z.optional(z.boolean()),
    harnesses: z.array(
      z.object({
        harness: z.string(),
        installed: z.boolean(),
        localModels: z.optional(
          z.array(
            z.object({
              model: z.string(),
              efforts: z.array(z.string()),
              defaultEffort: z.nullable(z.string()),
            }),
          ),
        ),
        subscriptionBroker: z.optional(z.boolean()),
        subscriptionPreflight: z.optional(z.string()),
      }),
    ),
  }),
)
export const deviceAgentsList = z.array(
  z.object({ id: z.uuid(), name: z.string(), deviceId: z.nullable(z.uuid()), harness: z.string() }),
)
