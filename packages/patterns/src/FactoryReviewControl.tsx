import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, isContractMismatch } from '@mikka/client'
import { Button, Modal, Textarea } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { ConfirmActionModal, Notice } from './controls'
import { AgentBrandMark } from './ProviderMark'
import { preventRepeatedEnter } from './decisionHelpers'
import {
  decisionNeedsRefresh,
  reviewResults,
  useDecisionRefresh,
  type DecisionScope,
  type OnReviewed,
  type ReviewHandoff,
} from './factoryDecision'
import { resolveDeliverableBinding, resolveMergeTarget } from './FactoryProjection'
import { submitReview, type ReviewRequest } from './factoryReviewRequest'

type ReviewProps = {
  decision: DecisionScope
  handoff: ReviewHandoff
  busy?: boolean
  compact?: boolean
  onReviewed: OnReviewed
}
type Candidate = NonNullable<ReturnType<typeof resolveDeliverableBinding>>
type Pull = NonNullable<ReturnType<typeof resolveMergeTarget>>['target']
type Choice = { binding: Candidate; target?: Pull }

function useReview({ decision, handoff, busy, onReviewed }: ReviewProps) {
  const { scope, intents, mutationKey } = decision
  const { taskId, revision } = handoff
  const intent = (input: ReviewRequest) => JSON.stringify([taskId, revision, input])
  const reload = useDecisionRefresh(scope)
  const write = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: (input: ReviewRequest) => submitReview(handoff, input, intents.keyFor(intent(input))),
    onSuccess: async (result, input) => {
      if (result) intents.clear(intent(input))
      await onReviewed(taskId, result === 'merging' ? undefined : result)
    },
  })
  const refresh = decisionNeedsRefresh(write.error)
  const uncertain = isContractMismatch(write.error) || (write.isSuccess && !write.data)
  const submitting = !!busy || write.isPending || reload.isPending
  const retry = () => {
    if (submitting) return
    if (!refresh && !uncertain && write.variables) return write.mutate(write.variables)
    reload.mutate(
      { taskId, evidence: handoff.kind === 'pr_review' ? ['factoryApproval', revision] : undefined },
      {
        onSuccess: (valid) => {
          if (!valid || uncertain) return
          if (write.variables) intents.clear(intent(write.variables))
          write.reset()
        },
      },
    )
  }
  return {
    blocked: submitting || refresh,
    submitting,
    pending: write.isPending,
    result: write.data,
    uncertain,
    error: reload.error ?? write.error,
    request: write.mutate,
    retry,
  }
}

function ChangeRequest({
  busy,
  close,
  confirm,
}: {
  busy: boolean
  close: () => void
  confirm: (note: string) => void
}) {
  const { t } = useTranslation('factory')
  const [note, setNote] = useState('')
  return (
    <Modal title={t('Request changes')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <div className="grid gap-4" data-slot="factory-change-request">
        <label className="grid gap-2">
          {t('What needs to change?')}
          <Textarea rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.currentTarget.value)} />
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            {t('Cancel', { ns: 'common' })}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy || !note.trim()}
            onKeyDown={preventRepeatedEnter}
            onClick={() => confirm(note.trim())}
          >
            {t('Send feedback')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function ReviewActions(p: ReviewProps & { choice?: Choice }) {
  const { t } = useTranslation('factory')
  const [dialog, setDialog] = useState<'merge' | 'reject'>()
  const review = useReview(p)
  const { choice, compact } = p
  const pull = choice?.target
  const close = () => setDialog(undefined)
  const submit = (input: ReviewRequest) => {
    if (review.blocked) return
    close()
    review.request(input)
  }

  if (review.uncertain || (review.result && review.result !== 'merging'))
    return (
      <>
        <span role="status" className="text-xs text-muted-foreground">
          {review.result && review.result !== 'merging'
            ? t(reviewResults[review.result])
            : t('Awaiting confirmation')}
        </span>
        {review.uncertain && (
          <Button type="button" disabled={review.submitting} onClick={review.retry}>
            {t('Refresh')}
          </Button>
        )}
      </>
    )
  const error = <Notice error={review.error} retry={review.submitting ? undefined : review.retry} />
  if (choice && pull && (pull.status === 'merging' || review.result === 'merging'))
    return (
      <>
        <span role="status" className="text-xs text-muted-foreground">
          {t('Awaiting merge confirmation')}
        </span>
        <Button
          type="button"
          disabled={review.blocked}
          onClick={() => submit({ operation: 'check_merge', binding: choice.binding, target: pull })}
        >
          {t('Check merge status')}
        </Button>
        {error}
      </>
    )
  if (!choice)
    return (
      <>
        {!compact && <span className="text-xs font-medium">{t('Approve the plan to start work')}</span>}
        <Button
          type="button"
          variant="primary"
          disabled={review.blocked}
          onKeyDown={preventRepeatedEnter}
          onClick={() => submit({ operation: 'approve_spec' })}
        >
          {review.pending ? t('Approving…') : t('Approve plan')}
        </Button>
        {error}
      </>
    )
  const { binding } = choice
  return (
    <>
      {!pull && !compact && (
        <span className="text-xs font-medium">{t('The deliverable is ready for acceptance')}</span>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" disabled={review.blocked} onClick={() => setDialog('reject')}>
          {t('Request changes')}
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={review.blocked}
          onKeyDown={preventRepeatedEnter}
          onClick={() => (pull ? setDialog('merge') : submit({ operation: 'accept', binding }))}
        >
          {review.pending ? t('Submitting…') : pull ? t('Merge PR') : t('Accept')}
        </Button>
      </div>
      {dialog === 'merge' && pull && (
        <ConfirmActionModal
          slot="factory-confirm-merge"
          title={t('Merge {{pull}}?', { pull: pull.label })}
          description={t('Merge commit {{sha}} into the target branch on GitHub.', { sha: pull.sha })}
          confirmLabel={t('Confirm merge')}
          pendingLabel={t('Submitting…')}
          isPending={review.submitting}
          onCancel={close}
          onConfirm={() => submit({ operation: 'merge', binding, target: pull })}
        />
      )}
      {dialog === 'reject' && (
        <ChangeRequest
          busy={review.blocked}
          close={close}
          confirm={(note) => submit({ operation: 'reject', binding, note })}
        />
      )}
      {error}
    </>
  )
}

function CandidateReview(p: ReviewProps & { handoff: Extract<ReviewHandoff, { kind: 'pr_review' }> }) {
  const { t } = useTranslation('factory')
  const { taskId, revision, pullUrl, draft, candidateId } = p.handoff
  const eligible = !pullUrl || (!draft && !!candidateId)
  const evidence = useQuery({
    queryKey: [p.decision.scope, 'factoryApproval', taskId, revision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(taskId, signal),
    retry: false,
    enabled: eligible,
  })
  if (!eligible) return null
  if (evidence.isPending)
    return (
      <span role="status" className="text-xs text-muted-foreground">
        {t('Loading details…')}
      </span>
    )
  if (evidence.error) return <Notice error={evidence.error} retry={evidence.refetch} />
  const delivery = resolveDeliverableBinding(p.handoff, evidence.data)
  const choice: Choice | null = delivery
    ? { binding: delivery }
    : resolveMergeTarget(p.handoff, evidence.data)
  if (!choice) {
    if (pullUrl) return null
    return (
      <>
        <span role="status" className="text-xs text-muted-foreground">
          {t('Review unavailable')}
        </span>
        <Button type="button" disabled={evidence.isFetching} onClick={() => void p.onReviewed(taskId)}>
          {t('Refresh')}
        </Button>
      </>
    )
  }
  return (
    <ReviewActions
      decision={p.decision}
      handoff={p.handoff}
      compact={p.compact}
      onReviewed={p.onReviewed}
      key={JSON.stringify(choice)}
      choice={choice}
      busy={p.busy || evidence.isFetching}
    />
  )
}

export function FactoryReviewControl(p: ReviewProps) {
  const { t } = useTranslation('factory')
  const { handoff } = p
  if (handoff.kind === 'spec_review')
    return (
      <ReviewActions
        key={JSON.stringify(handoff)}
        handoff={handoff}
        decision={p.decision}
        compact={p.compact}
        onReviewed={p.onReviewed}
        busy={p.busy}
      />
    )
  return (
    <>
      {handoff.pullUrl && (
        <a
          href={handoff.pullUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-variant="outline"
          className="btn text-xs"
        >
          <AgentBrandMark brand="github" />
          {handoff.draft ? t('Review draft on GitHub') : t('Review on GitHub')}
          <ExternalLink aria-hidden="true" />
        </a>
      )}
      <CandidateReview
        handoff={handoff}
        decision={p.decision}
        compact={p.compact}
        onReviewed={p.onReviewed}
        busy={p.busy}
      />
    </>
  )
}
