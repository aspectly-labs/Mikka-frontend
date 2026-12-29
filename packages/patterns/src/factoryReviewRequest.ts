import { api, type FactoryBinding } from '@mikka/client'
import type { ReviewResult, ReviewHandoff } from './factoryDecision'
import type { resolveMergeTarget } from './FactoryProjection'

type Bound = FactoryBinding & { candidateId: string }
type Pull = NonNullable<ReturnType<typeof resolveMergeTarget>>['target']

export type ReviewRequest =
  | { operation: 'approve_spec' }
  | { operation: 'accept'; binding: Bound }
  | { operation: 'merge' | 'check_merge'; binding: Bound; target: Pull }
  | { operation: 'reject'; binding: Bound; note: string }

export type ReviewReceipt = ReviewResult | 'merging' | undefined

// A successful HTTP request is not itself a decision. Its receipt must refer
// to this exact task and advance the revision we showed to the person.
export async function submitReview(
  { taskId, issueId, revision }: ReviewHandoff,
  request: ReviewRequest,
  eventId: string,
): Promise<ReviewReceipt> {
  const advanced = (binding: FactoryBinding) =>
    binding.taskId === taskId && binding.issueId === issueId && binding.revision > revision
  if (request.operation === 'approve_spec') {
    const result = await api.factoryApproveSpec(taskId, { binding: { taskId, revision }, eventId })
    return result.stage === 'implement' && advanced(result.binding) ? 'approved' : undefined
  }
  const { binding } = request
  const candidate = (next: FactoryBinding) => advanced(next) && next.candidateId === binding.candidateId
  if (request.operation === 'accept') {
    const result = await api.factorySubmitApproval(taskId, 'accept', { binding, eventId })
    return candidate(result.binding) ? 'accepted' : undefined
  }
  if (request.operation === 'reject') {
    const result = await api.factorySubmitApproval(taskId, 'reject', {
      binding: { taskId, revision },
      candidateId: binding.candidateId,
      note: request.note,
      eventId,
    })
    if (!advanced(result.binding) || result.rejectionId !== eventId) return
    if (result.repairBudgetExhausted) return 'exhausted'
    return result.binding.candidateId === null ? 'changes' : undefined
  }
  const result = await api.factorySubmitApproval(taskId, request.operation, { binding, eventId })
  if (result.pullRequestUrl !== request.target.url) return
  if (result.status === 'merging') return 'merging'
  return candidate(result.binding) ? 'merged' : undefined
}
