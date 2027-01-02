import { useMutation, useMutationState, useQueryClient, type UseMutationOptions } from '@tanstack/react-query'
import { ApiError, isUpgradeRequired, type FactoryPendingQuestion } from '@mikka/client'
import type { useIntentKey } from './controls'
import type { FactoryHandoffAction } from './FactoryProjection'

export type FactoryDecisionScope = {
  scope: string
  intents: ReturnType<typeof useIntentKey>
}

export type ReviewHandoff = Exclude<FactoryHandoffAction, { kind: 'question' }>
export type DecisionScope = FactoryDecisionScope & { mutationKey: readonly string[] }
type DecisionTarget = ReviewHandoff | FactoryPendingQuestion

// A review consumes the task revision. Each question has its own versioned reference.
function decisionId(target: DecisionTarget) {
  return JSON.stringify('reference' in target ? target.reference : [target.taskId, target.revision])
}

export function useFactoryDecisionPending(scope: string, target: DecisionTarget | null) {
  const pending = useMutationState({
    filters: { mutationKey: [scope, 'factoryDecision'], status: 'pending' },
    select: (mutation) => mutation.options.mutationKey?.[2],
  })
  return !!target && pending.includes(decisionId(target))
}

export function useFactoryMutation<Input, Result>(
  scope: string,
  target: DecisionTarget,
  options: Pick<UseMutationOptions<Result, Error, Input>, 'mutationFn' | 'onSuccess'>,
) {
  const client = useQueryClient()
  const mutationKey = [scope, 'factoryDecision', decisionId(target)]
  const pending = useFactoryDecisionPending(scope, target)
  const write = useMutation({ ...options, mutationKey, networkMode: 'always' })
  return {
    ...write,
    pending: pending || write.isPending,
    mutate(input: Input) {
      if (!client.isMutating({ mutationKey })) write.mutate(input)
    },
  }
}

export const reviewResults = {
  approved: 'Approved',
  accepted: 'Accepted',
  merged: 'Merged',
  changes: 'Requested changes',
  exhausted: 'Changes requested, but no retries remain',
} as const
export type ReviewResult = keyof typeof reviewResults
export type OnReviewed = (taskId: string, receipt?: ReviewResult) => Promise<void> | void

export function decisionNeedsRefresh(error: unknown) {
  return (
    error instanceof ApiError &&
    ([401, 403, 404, 409, 422].includes(error.status) || isUpgradeRequired(error))
  )
}

// A stale decision can be retried only by reading it again. Use each mounted
// query's own reader, and never interpret an offline/paused refetch as a receipt.
export function useDecisionRefresh(scope: string) {
  const client = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({
      taskId,
      evidence,
    }: {
      taskId: string
      evidence?: readonly ['factoryApproval' | 'factoryQuestions', number]
    }) => {
      const keys: (string | number)[][] = [[scope, 'factoryFlow', taskId]]
      if (evidence) keys.push([scope, evidence[0], taskId, evidence[1]])
      const reads = keys.map((queryKey) => {
        const query = client.getQueryCache().find({ queryKey, exact: true, type: 'active' })
        return { query, queryKey, before: query?.state.dataUpdateCount ?? 0 }
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        ...reads.map(({ queryKey }) =>
          client.refetchQueries({ queryKey, exact: true, type: 'active' }, { throwOnError: true }),
        ),
      ])
      return reads.every(
        ({ query, before }) =>
          query?.isActive() &&
          query.state.status === 'success' &&
          query.state.dataUpdateCount > before &&
          query.state.fetchStatus === 'idle',
      )
    },
  })
}
