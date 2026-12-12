import { z } from 'zod'
import { ApiError } from './error'

// Browser projections from Mikka 102cfbd, unfrozen. Keep the directory cursor
// intact even when a filtered page contains no visible work threads.
export const directory = z.object({
  items: z.array(
    z.object({
      kind: z.enum(['run', 'chat']),
      id: z.string(),
      threadId: z.string().nullish(),
      title: z.string(),
      botId: z.string().nullish(),
      state: z.string(),
      unread: z.boolean(),
      issueId: z.uuid().nullish(),
      identifier: z.string().nullish(),
      pulls: z
        .array(
          z.object({
            url: z.string().regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/),
            title: z.string().optional(),
            state: z.enum(['open', 'draft', 'merged', 'closed']),
          }),
        )
        .optional(),
    }),
  ),
  cursor: z
    .object({ id: z.string(), kind: z.enum(['chat', 'run']).optional(), at: z.string(), pinned: z.boolean() })
    .nullable(),
})
export type Cursor = z.infer<typeof directory>['cursor']
export const references = z
  .array(
    z.object({
      kind: z.enum(['device', 'subagent', 'thread', 'task', 'bot', 'pr', 'plugin']),
      id: z.string(),
      title: z.string(),
      conversationKind: z.literal('chat').optional(),
    }),
  )
  .max(56)
export const zone = z.object({
  timeZone: z.string().nullable(),
  source: z.enum(['auto', 'manual']),
  detected: z.string().nullable(),
})
export const suggestions = z.object({
  groups: z.array(
    z.object({
      source: z.string(),
      items: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          actionTitle: z.string().nullish(),
          url: z.string().nullish(),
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
  seq: z.number().int(),
})
export type Position = z.infer<typeof position>
const date = z.object({ $mikka: z.literal('date'), value: z.string() }).transform((d) => d.value)
const entry = z.object({
  id: z.string(),
  at: date,
  mine: z.boolean(),
  text: z.string(),
  author: z.string(),
  systemEvent: z.unknown().optional(),
})
const rows = {
  chunks: z.array(
    z.object({
      at: date,
      chunk: z.object({
        type: z.string(),
        delta: z.string().optional(),
        toolName: z.string().optional(),
        text: z.string().optional(),
      }),
    }),
  ),
  messages: z.array(entry),
}
const cursor = { chain: z.string(), before: position.nullable() }
const withinPage = (page: { chunks: unknown[]; messages: unknown[] }) =>
  page.chunks.length + page.messages.length <= 500
export const older = z.object({ ...cursor, ...rows }).refine(withinPage)
export const detail = z
  .object({
    ...rows,
    chunksAppend: z.boolean(),
    chunkCursor: z
      .object({
        chain: z.string(),
        runId: z.string().nullable(),
        seq: z.number().int(),
        runs: z.number().int(),
        count: z.number().int(),
      })
      .nullable(),
    messageUpdates: z.array(entry).optional(),
    thread: z.object({
      id: z.string(),
      threadId: z.string().nullish(),
      latestRunId: z.string(),
      continuation: z.object({ id: z.string(), status: z.string(), stopping: z.boolean() }).nullish(),
      prompt: z.string(),
      status: z.string(),
      stopping: z.boolean(),
      ownedByCurrentUser: z.boolean(),
      replyAvailable: z.boolean(),
      detail: z.object({
        name: z.string().nullish(),
        agentName: z.string().nullish(),
        botId: z.string().nullish(),
      }),
    }),
    promptOmitted: z.boolean().optional(),
    live: z
      .object({
        runs: z.array(z.object({ id: z.string(), workspaceId: z.string().nullable() })),
        revisions: z.record(z.string(), z.number()).optional(),
      })
      .optional(),
    historyPage: z.object({
      ...cursor,
      count: z.number().int().nonnegative(),
      latest: position.nullable(),
      append: z.boolean(),
    }),
  })
  .refine(withinPage)
  .transform((page) => {
    const { continuation, ...thread } = page.thread
    if (continuation?.id === thread.latestRunId) {
      thread.status = continuation.status
      thread.stopping = continuation.stopping
    }
    return { ...page, thread }
  })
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
const target = { repo: z.string(), number: z.number().int() }
export const pulls = z
  .array(
    z.object({
      ...target,
      runId: z.string(),
      url: z.string(),
      title: z.string().nullable(),
      state: z.enum(['open', 'draft', 'closed', 'merged']),
      headSha: z.string().nullable(),
      autoMerge: z.boolean(),
      mergeIntentState: z.enum(['armed', 'cancelled', 'failed', 'merged']).nullable(),
    }),
  )
  .nullable()
export type Pull = NonNullable<z.infer<typeof pulls>>[number]
export const outcome = z.object({
  ...target,
  outcome: z.enum(['failed', 'merged', 'armed', 'refused']),
  code: z.string().nullable(),
})
export const intent = z
  .object({ state: z.enum(['armed', 'cancelled']).nullable(), outcome: outcome.nullable() })
  .nullable()
