import * as z from 'zod/mini'
import type { ThreadStart } from './contracts'
import type { ThreadBranchAnchor } from './thread-messages'
import { rest } from './transport'

const uuid = z.uuid()

export const branchAnchorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('foreman_turn'), attemptId: uuid }),
  z.object({ kind: z.literal('worker_message'), messageId: uuid }),
  z.object({ kind: z.literal('worker_run'), runId: uuid }),
])

export const branchThreadResult = z.object({
  threadId: uuid,
  duplicate: z.boolean(),
  sourceThreadId: uuid,
  inheritedEntries: z.int().check(z.nonnegative()),
  truncated: z.boolean(),
})

export type BranchThreadResult = z.infer<typeof branchThreadResult>
export type BranchThreadInput = {
  anchor: ThreadBranchAnchor
  message: string
  foremanModel?: ThreadStart['foremanModel']
}

export async function branchThread(
  threadId: string,
  input: BranchThreadInput,
  idempotencyKey: string,
): Promise<BranchThreadResult> {
  const body = {
    anchor: branchAnchorSchema.parse(input.anchor),
    message: input.message,
    ...(input.foremanModel ? { foremanModel: input.foremanModel } : {}),
  }
  return rest(branchThreadResult, 'threads/' + encodeURIComponent(uuid.parse(threadId)) + '/branch', {
    body,
    idempotencyKey,
  })
}
