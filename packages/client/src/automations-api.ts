import * as z from 'zod/mini'
import { serverLink } from './desktop'
import { schedule, wireTimestamp, type AutomationDefinitionInput } from './plan'
import { mutateRpc, rest, rpc } from './transport'

const runStatus = z.enum(['pending', 'running', 'succeeded', 'failed', 'skipped', 'cancelled'])

export const createdSchedule = z.object({ schedule, replayed: z.boolean() })
export const automationWebhookKeyResult = z.object({ schedule, key: z.string().check(z.minLength(1)) })

export const webhookBatchStatus = z.enum(['collecting', 'queued', 'cancelled'])
export type WebhookBatchStatus = z.infer<typeof webhookBatchStatus>

export const webhookBatch = z.object({
  id: z.uuid(),
  automationId: z.uuid(),
  status: webhookBatchStatus,
  runStatus,
  runId: z.nullable(z.uuid()),
  failure: z.nullable(z.string()),
  created_at: wireTimestamp,
  due_at: wireTimestamp,
  requestCount: z.int().check(z.nonnegative()),
  eventCount: z.int().check(z.nonnegative()),
  firstEventAt: z.nullable(z.string()),
  lastEventAt: z.nullable(z.string()),
  byteCount: z.nullable(z.int().check(z.nonnegative())),
  group: z.array(z.unknown()),
  quietPeriodSeconds: z.nullable(z.number()),
  maxEvents: z.int().check(z.nonnegative()),
  maxWaitSeconds: z.int().check(z.nonnegative()),
  dispatchAfter: z.nullable(wireTimestamp),
  closedAt: z.nullable(wireTimestamp),
  reason: z.nullable(z.enum(['manual', 'cancelled'])),
})
export type WebhookBatch = z.infer<typeof webhookBatch>

export const webhookBatchPage = z.object({
  batches: z.array(webhookBatch),
  nextCursor: z.nullable(z.string()),
})
export type WebhookBatchPage = z.infer<typeof webhookBatchPage>

export const webhookBatchClosure = z.extend(webhookBatch, {
  batchId: z.uuid(),
  status: z.enum(['queued', 'cancelled']),
  replayed: z.boolean(),
})
export type WebhookBatchClosure = z.infer<typeof webhookBatchClosure>

export const composioTriggerCatalog = z.object({
  configured: z.boolean(),
  webhookConfigured: z.boolean(),
  triggers: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      description: z.string(),
      toolkit: z.object({ slug: z.string(), name: z.string(), logo: z.string() }),
      config: z.record(z.string(), z.unknown()),
      requiresConfig: z.boolean(),
    }),
  ),
})
export type ComposioTriggerCatalog = z.infer<typeof composioTriggerCatalog>
export type ComposioTriggerItem = ComposioTriggerCatalog['triggers'][number]

export const linearTeamsResult = z.object({
  connected: z.boolean(),
  teams: z.array(z.object({ id: z.string(), key: z.string(), name: z.string() })),
})
export type LinearTeamsResult = z.infer<typeof linearTeamsResult>
export type LinearTeam = LinearTeamsResult['teams'][number]

export type WebhookBatchListInput = {
  scheduleId: string
  status?: WebhookBatchStatus
  limit?: number
  cursor?: string
}

export type WebhookBatchActionInput = {
  scheduleId: string
  batchId: string
  version: number
}

export const automationsApi = {
  createAutomation: (workspaceId: string, requestId: string, definition: AutomationDefinitionInput) =>
    mutateRpc(
      createdSchedule,
      'automations.createAutomation',
      [{ requestId, definition }, workspaceId],
      requestId,
    ),
  generateWebhookKey: (workspaceId: string, scheduleId: string, version: number, idempotencyKey: string) =>
    mutateRpc(
      automationWebhookKeyResult,
      'automations.automationWebhookKey',
      [{ scheduleId, version }, workspaceId],
      idempotencyKey,
    ),
  webhookUrl: (key: string) => serverLink('/mikka/api/webhooks/automations/' + encodeURIComponent(key)),
  listBatches: (workspaceId: string, input: WebhookBatchListInput, signal?: AbortSignal) =>
    rpc(webhookBatchPage, 'automations.automationBatches', [input, workspaceId], signal),
  flushBatch: (workspaceId: string, input: WebhookBatchActionInput, idempotencyKey: string) =>
    mutateRpc(webhookBatchClosure, 'automations.flushAutomationBatch', [input, workspaceId], idempotencyKey),
  cancelBatch: (workspaceId: string, input: WebhookBatchActionInput, idempotencyKey: string) =>
    mutateRpc(webhookBatchClosure, 'automations.cancelAutomationBatch', [input, workspaceId], idempotencyKey),
  composioTriggers: (toolkits?: string[], signal?: AbortSignal) =>
    rest(
      composioTriggerCatalog,
      'integrations/composio/triggers' +
        (toolkits?.length ? '?toolkits=' + encodeURIComponent(toolkits.join(',')) : ''),
      { signal },
    ),
  linearTeams: (signal?: AbortSignal) => rest(linearTeamsResult, 'integrations/linear/teams', { signal }),
}
