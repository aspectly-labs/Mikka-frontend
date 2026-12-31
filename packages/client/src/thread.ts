import * as z from 'zod/mini'
import { revisions, workerSource as source, type Account, type ThreadStart } from './contracts'
import {
  attentionKind,
  factoryNeedsYouKind,
  factoryPublicStage,
  factoryTurn,
  userWorkStatus,
  type UserWorkStatus,
} from './factory-schemas'
import { ApiError } from './error'
import { nativeQuestion, type NativeAnswer } from './native-question'
import { foreman, type olderTurns } from './thread-foreman'

const LEGACY_WORK_STATUS: Record<'working' | 'waiting' | 'idle' | 'failed', UserWorkStatus> = {
  working: 'working',
  waiting: 'needs_you',
  failed: 'blocked',
  idle: 'done',
}

export type DirectoryFilters = {
  activity?: true
  search?: string
  state?: string
  workStatus?: UserWorkStatus | 'all'
  botId?: string
  pullState?: string
}

const directoryEntry = z.object({
  id: z.string(),
  title: z.string(),
  botId: z.nullish(z.string()),
  state: z.enum(['working', 'waiting', 'idle', 'failed']),
  workStatus: z.nullish(userWorkStatus),
  attentionKind: z.nullish(attentionKind),
  needsYouKind: z.nullish(factoryNeedsYouKind),
  factoryStage: z.nullish(factoryPublicStage),
  at: z.optional(z.iso.datetime()),
  taskTitle: z.nullish(z.string()),
  unread: z.boolean(),
  pinned: z.optional(z.boolean()),
  issueId: z.nullish(z.uuid()),
  identifier: z.nullish(z.string()),
  pulls: z.optional(
    z.array(
      z.object({
        url: z.string().check(z.regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/)),
        title: z.optional(z.string()),
        state: z.enum(['open', 'draft', 'merged', 'closed']),
      }),
    ),
  ),
})

// Keep the transport cursor intact even on pages containing only Bot chats.
export const directory = z.pipe(
  z.object({
    items: z.array(
      z.discriminatedUnion('kind', [
        z.extend(directoryEntry, { kind: z.literal('run'), threadId: z.uuid() }),
        z.extend(directoryEntry, { kind: z.literal('chat') }),
      ]),
    ),
    cursor: z.nullable(
      z.object({
        id: z.string(),
        kind: z.optional(z.enum(['chat', 'run'])),
        at: z.string(),
        pinned: z.boolean(),
      }),
    ),
  }),
  z.transform(({ items, cursor }) => ({
    cursor,
    items: items
      .filter((row) => row.kind === 'run')
      .map(({ kind: _kind, id, workStatus, ...item }) => ({
        ...item,
        directoryId: id,
        workStatus: workStatus ?? LEGACY_WORK_STATUS[item.state],
      })),
  })),
)
export type DirectoryPage = z.infer<typeof directory>
export type ThreadRow = DirectoryPage['items'][number]
export type Cursor = DirectoryPage['cursor']

// Backend directoryInput is z.strictObject and SQL state does not partition UserWorkStatus:
// map only workStatus === 'archived' to archived:true and leave non-archived workStatus filtering client-side.
export function directoryQuery(cursor: Cursor, filters?: DirectoryFilters) {
  const input: Record<string, unknown> = {}
  if (filters) {
    if (filters.activity) input.activity = true
    if (filters.search !== undefined) input.search = filters.search
    if (filters.pullState !== undefined) input.pullState = filters.pullState
    if (filters.botId) input.botId = filters.botId
    if (filters.state !== undefined) input.state = filters.state
    if (filters.workStatus === 'archived') input.archived = true
  }
  if (cursor) input.cursor = cursor
  return input
}

export function applyDirectoryScope(page: DirectoryPage, archivedOnly: boolean): DirectoryPage {
  if (!archivedOnly) return page
  return { ...page, items: page.items.map((item) => ({ ...item, workStatus: 'archived' })) }
}
export const zone = z.object({
  timeZone: z.nullable(z.string()),
  source: z.enum(['auto', 'manual']),
  detected: z.nullable(z.string()),
})
export const suggestions = z.object({
  groups: z.array(
    z.object({
      source: z.enum(['gmail', 'slack', 'notion', 'github', 'linear']),
      items: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          actionTitle: z.nullish(z.string()),
          url: z.nullish(z.string()),
        }),
      ),
    }),
  ),
})
const position = z.object({
  at: z.string(),
  lane: z.union([z.literal(0), z.literal(1)]),
  id: z.uuid(),
  runId: z.uuid(),
  seq: z.int(),
})
export type Position = z.infer<typeof position>
const date = z.pipe(
  z.object({ $mikka: z.literal('date'), value: z.string() }),
  z.transform((d) => d.value),
)
const entry = z.object({
  id: z.string(),
  at: date,
  mine: z.boolean(),
  text: z.string(),
  author: z.string(),
  systemEvent: z.optional(z.unknown()),
})
const deliveredFiles = {
  turnRunId: z.uuid(),
  fileCount: z.int().check(z.positive()),
  files: z.array(z.string().check(z.minLength(1))).check(z.minLength(1), z.maxLength(5)),
}
const reportedDelivery = z
  .discriminatedUnion('state', [
    z.object({
      ...deliveredFiles,
      state: z.literal('ready'),
      additions: z.int().check(z.nonnegative()),
      deletions: z.int().check(z.nonnegative()),
    }),
    z.object({ ...deliveredFiles, state: z.enum(['reported', 'tooLarge']) }),
  ])
  .check(
    z.refine(({ files, fileCount }) => files.length <= fileCount && files.length === new Set(files).size),
  )
export type ReportedDelivery = z.infer<typeof reportedDelivery>
const rows = {
  chunks: z.array(
    z.object({
      at: date,
      copied: z.optional(z.literal(true)),
      delivery: z.optional(reportedDelivery),
      documents: z.optional(
        z.array(z.object({ id: z.uuid(), title: z.string(), version: z.int().check(z.positive()) })),
      ),
      chunk: z.object({
        type: z.string(),
        delta: z.optional(z.string()),
        id: z.optional(z.string()),
        toolName: z.optional(z.string()),
        toolCallId: z.optional(z.string()),
        preliminary: z.optional(z.boolean()),
        text: z.optional(z.string()),
        input: z.optional(z.unknown()),
        output: z.optional(z.unknown()),
        errorText: z.optional(z.string()),
        toolDurationMs: z.optional(z.number()),
      }),
    }),
  ),
  messages: z.array(entry),
}
const cursor = { chain: z.string(), before: z.nullable(position) }
const withinPage = (page: { chunks: unknown[]; messages: unknown[] }) =>
  page.chunks.length + page.messages.length <= 500
export const threadModelMenu = z.nullable(
  z.object({
    current: z.object({ model: z.string(), source: z.nullable(source), effort: z.nullable(z.string()) }),
    options: z.array(
      z.object({
        model: z.string(),
        source,
        provider: z.string(),
        label: z.string(),
        efforts: z.array(z.string()),
        defaultEffort: z.nullable(z.string()),
      }),
    ),
  }),
)
export type ModelChoice = { model: string; source: z.infer<typeof source>; effort?: string }
export function replyScope(account: Account) {
  return { expectedOwnerId: account.currentAccountId, expectedWorkspaceId: account.workspace.id }
}

export type ReplyTarget =
  | {
      expectedTurnId: string | null
      foremanModel?: ThreadStart['foremanModel'] | null
      workerModel?: ModelChoice
    }
  | { modelChoice: ModelChoice }
  | { delivery: 'queue' }

export type ThreadReplyArgs =
  | [text: string, key: string, expectedLatestRunId?: string, target?: ReplyTarget]
  | [nativeAnswer: NativeAnswer, key: string, expectedLatestRunId: string]

export type QueueChange = {
  issueId: string | null
  runId: string
  messageId: string
  action: 'cancel' | 'sendNow'
}
export const queueChangeResult = z.object({ status: z.enum(['cancelled', 'sent', 'tooLate']) })
export const recoveryResult = z.object({ runId: z.uuid() })
const quotaPause = z.extend(recoveryResult, {
  subscription: z.enum(['claude', 'codex']),
  plan: z.nullable(z.string()),
  resetsAt: z.nullable(z.iso.datetime()),
  keys: z
    .array(
      z.object({
        keyId: z.uuid(),
        provider: z.string(),
        name: z.nullable(z.string()),
        last4: z.string().check(z.maxLength(4)),
        model: z.string(),
      }),
    )
    .check(z.refine((keys) => new Set(keys.map((key) => key.keyId)).size === keys.length)),
})
const delivery = z.object({
  modes: z.array(z.enum(['queue', 'steer'])),
  queued: z.array(
    z.object({
      id: z.uuid(),
      text: z.string(),
      status: z.enum(['queued', 'delivering', 'failed']),
      failureCode: z.nullable(z.string()),
      requestId: z.string(),
      canSendNow: z.optional(z.boolean()),
    }),
  ),
})
export const threadReplyResult = z.union([
  z.object({ sent: z.literal(true), threadId: z.uuid(), duplicate: z.boolean() }),
  z.object({
    sent: z.literal(true),
    runId: z.uuid(),
    continued: z.boolean(),
    blocked: z.optional(
      z.object({ reason: z.enum(['dangerous_passthrough', 'terminal_only', 'host_owned']) }),
    ),
  }),
])

export const older = z.object({ ...cursor, ...rows }).check(z.refine(withinPage))
const receipt = z.object({
  id: z.uuid(),
  through: z.nullable(z.iso.datetime()),
  revision: z.int().check(z.nonnegative()),
  unread: z.boolean(),
})
export type ReadReceipt = z.infer<typeof receipt>
export const detail = z
  .object({
    ...rows,
    foreman: z.optional(foreman),
    delivery: z.optional(delivery),
    readReceipts: z.optional(z.array(receipt)),
    chunksAppend: z.boolean(),
    chunkCursor: z.nullable(
      z.object({
        chain: z.string(),
        runId: z.nullable(z.string()),
        seq: z.int(),
        runs: z.int(),
        count: z.int(),
      }),
    ),
    messageUpdates: z.optional(z.array(entry)),
    thread: z.object({
      id: z.string(),
      threadId: z.uuid(),
      issueId: z.nullable(z.uuid()),
      factoryTaskId: z.nullable(z.uuid()),
      factoryFlow: z.optional(factoryTurn),
      latestRunId: z.nullable(z.uuid()),
      attempts: z.optional(z.array(z.object({ runId: z.string(), modelLabel: z.optional(z.string()) }))),
      quota: z.nullish(z.object({ paused: z.nullable(quotaPause) })),
      stopRequestedAt: z.nullish(date),
      question: z.nullish(z.enum(['waiting', 'resuming'])),
      inputRequests: z.optional(z.array(nativeQuestion)),
      prompt: z.string(),
      status: z.string(),
      stopping: z.boolean(),
      ownedByCurrentUser: z.boolean(),
      replyAvailable: z.boolean(),
      retryAvailable: z.optional(z.boolean()),
      error: z.nullish(z.string()),
      failureDetails: z.nullish(
        z.object({
          code: z.optional(z.string()),
          detail: z.optional(z.string()),
          providerMessage: z.optional(z.string()),
        }),
      ),
      detail: z.object({
        name: z.nullish(z.string()),
        agentName: z.nullish(z.string()),
        harness: z.nullish(z.string()),
        profile: z.nullish(z.object({ id: z.string(), name: z.string() })),
        botId: z.nullish(z.string()),
      }),
    }),
    promptOmitted: z.optional(z.boolean()),
    live: z.optional(
      z.object({
        viewerId: z.optional(z.string()),
        runs: z.array(z.object({ id: z.string(), workspaceId: z.nullable(z.string()) })),
        revisions,
      }),
    ),
    historyPage: z.object({
      ...cursor,
      count: z.int().check(z.nonnegative()),
      latest: z.nullable(position),
      append: z.boolean(),
    }),
  })
  .check(
    z.refine(withinPage),
    z.refine(({ foreman, thread }) => foreman?.turnId !== null || !!thread.latestRunId),
  )
export type Detail = z.infer<typeof detail>
export type DetailSource = Detail | (() => Detail | undefined)

function byId<T extends { id: string }>(earlier: T[], latest: T[]) {
  return new Map([...earlier, ...latest].map((row) => [row.id, row]))
}

export function mergeHistory(previous: Detail | undefined, next: Detail): Detail {
  if (previous?.thread.threadId !== next.thread.threadId) previous = undefined
  const held = previous?.foreman
  const fresh = next.foreman
  // The latest Eve window can slide even when worker history resets. Require a shared turn.
  if (held && fresh?.before) {
    const offset = held.turns.findIndex((turn) => turn.id === fresh.before)
    if (offset > 0)
      next = {
        ...next,
        foreman: { ...fresh, before: held.before, turns: [...held.turns.slice(0, offset), ...fresh.turns] },
      }
  }
  if (!next.historyPage.append) return next
  if (
    !previous?.historyPage.latest ||
    previous.historyPage.chain !== next.historyPage.chain ||
    previous.historyPage.count + next.chunks.length + next.messages.length !== next.historyPage.count
  )
    throw new ApiError(409)
  const messages = byId(previous.messages, next.messages)
  for (const row of next.messageUpdates ?? []) if (messages.has(row.id)) messages.set(row.id, row)
  return {
    ...next,
    thread: { ...next.thread, prompt: next.promptOmitted ? previous.thread.prompt : next.thread.prompt },
    historyPage: { ...next.historyPage, before: previous.historyPage.before },
    chunks: [...previous.chunks, ...next.chunks],
    messages: [...messages.values()],
  }
}
export function prepend(
  current: Detail,
  page: z.infer<typeof older | typeof olderTurns>,
  before: Position | string,
) {
  const { foreman } = current
  if ('turns' in page) {
    if (!foreman || page.threadId !== current.thread.threadId || foreman.before !== before) return current
    return {
      ...current,
      foreman: { ...foreman, before: page.before, turns: [...byId(page.turns, foreman.turns).values()] },
    }
  }
  const cursor = current.historyPage.before
  if (
    current.historyPage.chain !== page.chain ||
    !cursor ||
    typeof before === 'string' ||
    cursor.id !== before.id ||
    cursor.runId !== before.runId ||
    cursor.lane !== before.lane ||
    cursor.at !== before.at ||
    cursor.seq !== before.seq
  )
    return current
  return {
    ...current,
    historyPage: { ...current.historyPage, before: page.before },
    chunks: [...page.chunks, ...current.chunks],
    messages: [...page.messages, ...current.messages],
  }
}
const target = { repo: z.string(), number: z.int() }
export const pulls = z.nullable(
  z.array(
    z.object({
      ...target,
      runId: z.string(),
      url: z.string(),
      title: z.nullable(z.string()),
      state: z.enum(['open', 'draft', 'closed', 'merged']),
      headSha: z.nullable(z.string()),
      autoMerge: z.boolean(),
      mergeIntentState: z.nullable(z.enum(['armed', 'cancelled', 'failed', 'merged'])),
    }),
  ),
)
export type Pull = NonNullable<z.infer<typeof pulls>>[number]
export const outcome = z.object({
  ...target,
  outcome: z.enum(['failed', 'merged', 'armed', 'refused']),
  code: z.nullable(z.string()),
})
export const intent = z.nullable(
  z.object({ state: z.nullable(z.enum(['armed', 'cancelled'])), outcome: z.nullable(outcome) }),
)
