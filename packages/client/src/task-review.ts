import * as z from 'zod/mini'
import { rest } from './transport'

const reference = z.object({ snapshotId: z.uuid(), sourceVersion: z.string() })
const file = z.object({
  path: z.string(),
  previousPath: z.nullish(z.string()),
  status: z.enum(['added', 'deleted', 'modified', 'renamed', 'unavailable']),
  additions: z.nullable(z.int()),
  deletions: z.nullable(z.int()),
})
const page = z.object({
  summary: z.object({ taskId: z.uuid(), activeRunId: z.optional(z.uuid()) }),
  diff: z.object({
    reviewRef: z.nullable(reference),
    files: z.array(file),
    nextCursor: z.optional(z.string()),
  }),
})
const patch = z.object({
  reviewRef: reference,
  file: z.object({ path: z.string(), patch: z.nullable(z.string()), format: z.string() }),
})
const receipt = z.object({ state: z.string(), github: z.null(), agent: z.object({ state: z.string() }) })
export type ReviewReference = z.infer<typeof reference>
export type ReviewFile = z.infer<typeof file>
export type ReviewLine = { path: string; line: number; side: 'old' | 'new'; body: string }
export type ReviewTarget = { workspaceId: string; issueId: string; runId: string }

const endpoint = ({ issueId }: ReviewTarget) => 'tasks/' + encodeURIComponent(issueId) + '/review'
export function readReview(target: ReviewTarget, signal: AbortSignal, cursor?: string) {
  const query = new URLSearchParams({ workspaceId: target.workspaceId })
  if (cursor) query.set('cursor', cursor)
  return rest(page, endpoint(target) + '?' + query, { signal })
}

export function readReviewFile(
  target: ReviewTarget,
  ref: ReviewReference,
  path: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ workspaceId: target.workspaceId, ...ref, path })
  return rest(patch, endpoint(target) + '/file?' + query, { signal })
}

export function sendReview(
  target: ReviewTarget,
  reviewRef: ReviewReference,
  comments: ReviewLine[],
  note: string,
  idempotencyKey: string,
) {
  return rest(receipt, endpoint(target) + '/send', {
    idempotencyKey,
    body: {
      workspaceId: target.workspaceId,
      targetRunId: target.runId,
      reviewRef,
      comments,
      note,
      attachedChecks: [],
      idempotencyKey,
    },
  })
}
