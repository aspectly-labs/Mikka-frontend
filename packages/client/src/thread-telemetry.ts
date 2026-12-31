import * as z from 'zod/mini'
import { ApiError } from './error'
import { threadMachineState } from './factory-machine'
import { restOrNull, rpc } from './transport'

const nonNegInt = z.int().check(z.nonnegative())
const intPos = z.int().check(z.positive())

const CONTEXT_SEGMENT_KEYS = [
  'system',
  'tools',
  'rules',
  'skills',
  'mcp',
  'environment',
  'conversation',
] as const
export type ContextSegmentKey = (typeof CONTEXT_SEGMENT_KEYS)[number]

const contextSegmentKey = z.enum(CONTEXT_SEGMENT_KEYS)
const threadCostAmount = z.object({
  microUsd: nonNegInt,
  unpricedReceipts: nonNegInt,
})
const threadFundingAmount = z.object({
  microUsd: nonNegInt,
  receipts: nonNegInt,
})
const threadCostTotals = z.object({
  credits: threadCostAmount,
  included: z.extend(threadCostAmount, {
    bySource: z.object({
      subscription: threadCostAmount,
      api_key: threadCostAmount,
    }),
  }),
  covered: threadFundingAmount,
  fundingUnknown: threadFundingAmount,
})
export type ThreadCostTotals = z.infer<typeof threadCostTotals>

const threadContextUsage = z.object({
  estimated: z.literal(true),
  used: nonNegInt,
  segments: z.array(z.object({ key: contextSegmentKey, tokens: intPos })),
  unmeasured: z.array(contextSegmentKey),
  promptUsed: nonNegInt,
  promptBudget: intPos,
  model: z.nullable(z.string()),
  composerModel: z.optional(
    z.object({
      selected: z.nullable(z.string()),
      served: z.nullable(z.string()),
    }),
  ),
  compactAtTokens: z.null(),
  windowTokens: z.nullable(intPos),
})
export type ThreadContextUsage = z.infer<typeof threadContextUsage>

const threadSummary = z.nullable(
  z.object({
    cost: z.nullable(threadCostTotals),
    machine: z.nullable(
      z.object({
        kind: z.enum(['cloud', 'laptop', 'server']),
        size: z.nullable(z.string()),
        state: threadMachineState,
      }),
    ),
    repository: z.nullable(z.string()),
    branch: z.nullable(z.string()),
    context: threadContextUsage,
  }),
)
export type ThreadSummary = NonNullable<z.infer<typeof threadSummary>>

const threadModelCost = z.object({
  model: z.string().check(z.minLength(1)),
  calls: nonNegInt,
  inputTokens: nonNegInt,
  outputTokens: nonNegInt,
  bySource: z.object({
    credits: threadCostAmount,
    subscription: threadCostAmount,
    api_key: threadCostAmount,
  }),
  covered: threadFundingAmount,
  fundingUnknown: threadFundingAmount,
})
export type ThreadModelCost = z.infer<typeof threadModelCost>

const threadCostByModel = z.object({
  threadId: z.uuid(),
  groupBy: z.literal('model'),
  totals: threadCostTotals,
  models: z.array(threadModelCost),
})
export type ThreadCostByModel = z.infer<typeof threadCostByModel>

const deviceRepositories = z.object({
  deviceId: z.uuid(),
  source: z.literal('device'),
  repositories: z.array(
    z.object({
      id: z.uuid(),
      deviceId: z.uuid(),
      repoKey: z.string().check(z.minLength(1)),
      repoPath: z.string().check(z.minLength(1)),
      remoteUrl: z.nullable(z.string()),
      localPath: z.nullable(z.string()),
      baseBranch: z.nullable(z.string()),
    }),
  ),
})
export type DeviceRepositories = z.infer<typeof deviceRepositories>
export type DeviceRepository = DeviceRepositories['repositories'][number]

export type ThreadStreamUsage = {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number | null
  model: string | null
  turns: number
}

export const threadTelemetryApi = {
  threadSummary: (threadId: string, signal?: AbortSignal) =>
    rpc(threadSummary, 'agents.getThreadSummary', [null, threadId], signal),
  async threadCostByModel(runId: string, signal?: AbortSignal) {
    try {
      return await rpc(threadCostByModel, 'task-runs.readThreadCost', [runId, 'model'], signal)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'runNotFound') return null
      throw error
    }
  },
  deviceRepositories: (deviceId: string, signal?: AbortSignal) =>
    restOrNull(deviceRepositories, 'devices/' + encodeURIComponent(deviceId) + '/repositories', {
      signal,
    }),
}
