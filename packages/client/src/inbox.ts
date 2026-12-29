import * as z from 'zod/mini'
import { factoryNeedsYouKind, factoryPublicStage, userWorkStatus } from './factory-schemas'
import { mutateRpc, rest } from './transport'

const attentionKind = z.enum([
  'spec_review',
  'question',
  'answered_question',
  'pr_review',
  'blocked',
  'failed',
])

const item = z.object({
  id: z.uuid(),
  type: z.enum(['task', 'conversation', 'suggestion']),
  title: z.string(),
  source: z.string(),
  runId: z.nullable(z.uuid()),
  threadId: z.nullish(z.uuid()),
  botId: z.nullish(z.uuid()),
  factoryTaskId: z.nullish(z.uuid()),
  factoryRevision: z.nullish(z.int().check(z.positive())),
  factoryStage: z.nullish(factoryPublicStage),
  workStatus: z.optional(userWorkStatus),
  attentionKind: z.nullish(attentionKind),
  needsYouKind: z.nullish(factoryNeedsYouKind),
  occurredAt: z.optional(z.string()),
  reason: z.nullable(
    z.enum([
      'needsReply',
      'confirm',
      'review',
      'offline',
      'quota',
      'subscription',
      'api_key',
      'access_denied',
      'blocked',
      'failed',
    ]),
  ),
  snoozedUntil: z.nullable(z.string()),
  actions: z.array(
    z.enum(['open', 'reply', 'accept', 'reject', 'undo_reject', 'snooze', 'reopen', 'dismiss']),
  ),
  completion: z.optional(
    z.object({
      id: z.uuid(),
      action: z.enum(['answered', 'approved', 'merged', 'accepted', 'rejected', 'dismissed']),
      at: z.string(),
      runId: z.nullable(z.uuid()),
    }),
  ),
})
const page = z.object({ items: z.array(item), nextCursor: z.nullable(z.string()) })
const counts = z.object({ count: z.number() })
const changed = z.object({ changed: z.boolean() })
const queued = z.object({ queued: z.literal(true) })

export type InboxItem = z.infer<typeof item>
export type InboxTab = 'pending' | 'snoozed' | 'done'
export type InboxCommand = Pick<InboxItem, 'type' | 'id'> &
  (
    | { action: 'reject' | 'undo_reject' | 'reopen' | 'dismiss' | 'accept' }
    | { action: 'snooze'; until: string }
  )

export const inboxApi = {
  inboxCount: (workspaceId: string, signal?: AbortSignal, botId?: string) =>
    rest(counts, 'inbox?' + new URLSearchParams({ workspaceId, count: '1', ...(botId ? { botId } : {}) }), {
      signal,
    }),
  inbox: (
    workspaceId: string,
    tab: InboxTab,
    cursor: string | null,
    signal?: AbortSignal,
    botId?: string,
  ) => {
    const query = new URLSearchParams({ workspaceId, tab })
    if (botId) query.set('botId', botId)
    if (cursor) query.set('cursor', cursor)
    return rest(page, 'inbox?' + query, { signal })
  },
  async actOnInbox(workspaceId: string, command: InboxCommand, idempotencyKey: string) {
    if (command.action === 'accept') {
      await mutateRpc(queued, 'coordinator.sendSuggestion', [command.id], idempotencyKey)
      return true
    }
    return (await rest(changed, 'inbox', { body: { workspaceId, ...command }, idempotencyKey })).changed
  },
}
