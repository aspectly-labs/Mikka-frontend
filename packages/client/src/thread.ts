import * as z from 'zod/mini'
import { revisions, type Message } from './contracts'
import {
  factoryNeedsYouKind,
  factoryPublicStage,
  factoryTurn,
  userWorkStatus,
  type UserWorkStatus,
} from './factory-schemas'
import { ApiError } from './error'

const LEGACY_WORK_STATUS: Record<'working' | 'waiting' | 'idle' | 'failed', UserWorkStatus> = {
  working: 'working',
  waiting: 'needs_you',
  failed: 'blocked',
  idle: 'done',
}

const WORK_STATUS_TO_STATE: Record<
  Exclude<UserWorkStatus, 'archived'>,
  'working' | 'waiting' | 'idle' | 'failed'
> = {
  working: 'working',
  waiting: 'waiting',
  needs_you: 'waiting',
  done: 'idle',
  blocked: 'failed',
}

export type DirectoryFilters = {
  search?: string
  state?: string
  workStatus?: UserWorkStatus | 'all'
  archived?: boolean
  botId?: string
  pullState?: string
}

const directoryEntry = z.object({
  id: z.string(),
  title: z.string(),
  botId: z.nullish(z.string()),
  state: z.enum(['working', 'waiting', 'idle', 'failed']),
  workStatus: z.nullish(userWorkStatus),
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

// Backend directoryInput is z.strictObject: map workStatus to supported fields without sending unknown keys.
export function directoryQuery(cursor: Cursor, filters?: DirectoryFilters) {
  const input: Record<string, unknown> = {}
  if (filters) {
    if (filters.search !== undefined) input.search = filters.search
    if (filters.pullState !== undefined) input.pullState = filters.pullState
    if (filters.botId) input.botId = filters.botId
    if (filters.state !== undefined) input.state = filters.state
    if (filters.archived !== undefined) input.archived = filters.archived
    if (filters.workStatus === 'archived') input.archived = true
    else if (filters.workStatus && filters.workStatus !== 'all')
      input.state = WORK_STATUS_TO_STATE[filters.workStatus]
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
      source: z.string(),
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
const rows = {
  chunks: z.array(
    z.object({
      at: date,
      chunk: z.object({
        type: z.string(),
        delta: z.optional(z.string()),
        toolName: z.optional(z.string()),
        text: z.optional(z.string()),
      }),
    }),
  ),
  messages: z.array(entry),
}
const cursor = { chain: z.string(), before: z.nullable(position) }
const withinPage = (page: { chunks: unknown[]; messages: unknown[] }) =>
  page.chunks.length + page.messages.length <= 500
export const older = z.object({ ...cursor, ...rows }).check(z.refine(withinPage))
const receipt = z.object({
  id: z.uuid(),
  through: z.nullable(z.iso.datetime()),
  revision: z.int().check(z.nonnegative()),
  unread: z.boolean(),
})
export type ReadReceipt = z.infer<typeof receipt>
export const detail = z.pipe(
  z
    .object({
      ...rows,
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
        latestRunId: z.string(),
        continuation: z.nullish(z.object({ id: z.string(), status: z.string(), stopping: z.boolean() })),
        question: z.nullish(z.enum(['waiting', 'resuming'])),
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
          botId: z.nullish(z.string()),
        }),
      }),
      promptOmitted: z.optional(z.boolean()),
      live: z.optional(
        z.object({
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
    .check(z.refine(withinPage)),
  z.transform((page) => {
    const { continuation, ...thread } = page.thread
    if (continuation?.id === thread.latestRunId) {
      thread.status = continuation.status
      thread.stopping = continuation.stopping
    }
    return { ...page, thread }
  }),
)
export type Detail = z.infer<typeof detail>
export function mergeHistory(previous: Detail | undefined, next: Detail): Detail {
  if (!next.historyPage.append) return next
  if (
    !previous?.historyPage.latest ||
    previous.historyPage.chain !== next.historyPage.chain ||
    previous.historyPage.count + next.chunks.length + next.messages.length !== next.historyPage.count
  )
    throw new ApiError(409)
  const messages = new Map([...previous.messages, ...next.messages].map((row) => [row.id, row]))
  for (const row of next.messageUpdates ?? []) if (messages.has(row.id)) messages.set(row.id, row)
  return {
    ...next,
    thread: { ...next.thread, prompt: next.promptOmitted ? previous.thread.prompt : next.thread.prompt },
    historyPage: { ...next.historyPage, before: previous.historyPage.before },
    chunks: [...previous.chunks, ...next.chunks],
    messages: [...messages.values()],
  }
}
export function prepend(current: Detail, page: z.infer<typeof older>, before: Position) {
  const cursor = current.historyPage.before
  if (
    current.historyPage.chain !== page.chain ||
    !cursor ||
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

export function threadMessages(view: Detail) {
  type Item = Pick<Message, 'from' | 'text' | 'tools'>
  const rows: Item[] = []
  if (view.thread.prompt) rows.push({ from: 'person', text: view.thread.prompt, tools: [] })
  const events = [...view.messages, ...view.chunks].sort((a, b) => a.at.localeCompare(b.at))
  for (const event of events) {
    if ('mine' in event) {
      rows.push({
        from: event.mine ? 'person' : 'event',
        text: event.mine ? event.text : event.author + ' · ' + event.text,
        tools: [],
      })
      continue
    }
    const { type, delta, toolName, text } = event.chunk
    if (type === 'tool-input-start' && toolName) {
      const last = rows.at(-1)
      if (last?.from === 'coordinator' && !last.text) last.tools.push(toolName)
      else rows.push({ from: 'coordinator', text: '', tools: [toolName] })
    }
    const content = type === 'text-delta' ? delta : type === 'text' ? text : undefined
    if (content) {
      const last = rows.at(-1)
      if (last?.from === 'coordinator') last.text += content
      else rows.push({ from: 'coordinator', text: content, tools: [] })
    }
  }
  return rows
}
