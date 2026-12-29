import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useMutation } from '@tanstack/react-query'
import {
  api,
  ApiError,
  describeError,
  isValidHeadSha,
  type PullDetail,
  type PullReviewEvent,
} from '@mikka/client'
import { Button, SegmentedControl, Textarea } from '@mikka/ui'
import { Check } from 'lucide-react'
import { Notice, useIntentKey } from './controls'

const ti = i18n.getFixedT(null, 'inspector')

const KNOWN_MERGE_NOTICE_CODES = new Set(
  'githubMergeAuthorizationRequired githubMergeForbidden githubMergeConflict githubMergeBlocked githubMergeHeadMoved githubMergeClosed githubUnavailable'.split(
    ' ',
  ),
)
const PULL_REFUSAL_KEYS = {
  githubReviewAuthorizationRequired: 'Connect GitHub before reviewing',
  githubReviewForbidden: 'No GitHub review permission',
  githubReviewSelf: 'Cannot approve own PR',
  githubReviewClosed: 'PR is closed and cannot be reviewed',
  githubReviewHeadMoved: 'PR updated. Refresh to approve.',
  githubReviewLineInvalid: 'Comment line outdated. Refresh to retry.',
  githubReviewRefused: 'GitHub declined review',
  githubThreadNotFound: 'Discussion not found. Refresh to retry.',
  githubPullAuthorizationRequired: 'Connect GitHub to update PR status',
  githubPullForbidden: 'No permission to update PR status',
  githubPullClosed: 'PR is closed. Action unavailable.',
  githubPullAlreadyMerged: 'PR already merged',
  githubPullHeadMoved: 'PR updated. Refresh before updating branch.',
  githubPullUpdateConflict: 'Branch update has conflicts. Resolve manually.',
  githubPullLifecycleRefused: 'GitHub declined status update',
} as const

export const isKnownMergeNoticeCode = (code: string) => KNOWN_MERGE_NOTICE_CODES.has(code)

export function describePullRefusal(code: string) {
  if (isKnownMergeNoticeCode(code)) return describeError(new ApiError(409, code))
  return Object.hasOwn(PULL_REFUSAL_KEYS, code)
    ? ti(PULL_REFUSAL_KEYS[code as keyof typeof PULL_REFUSAL_KEYS])
    : ti('Declined by GitHub. Refresh to retry.')
}

export function PullStatusBadge({ status }: { status: string }) {
  if (!status) return null
  return (
    <span role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
      <Check aria-hidden="true" />
      {status}
    </span>
  )
}

export function PullRefusalBanner({ error, refusedCode }: { error: unknown; refusedCode: string | null }) {
  useTranslation('inspector')
  const known = Boolean(refusedCode && isKnownMergeNoticeCode(refusedCode))
  return (
    <>
      <Notice error={error ?? (known && refusedCode ? new ApiError(409, refusedCode) : null)} />
      {!error && refusedCode && !known && (
        <div role="alert" data-slot="pull-refusal-notice" className="text-xs text-destructive">
          {describePullRefusal(refusedCode)}
        </div>
      )}
    </>
  )
}

export type PullStatusValue =
  | null
  | { key: 'Review submitted' | 'Comment posted' | 'PR status updated' }
  | { raw: string }

export function useRefusableMutation<TArg, TRes extends { kind: string; code?: string }>(opts: {
  intentFor: (arg: TArg) => string
  run: (arg: TArg, idempotencyKey: string) => Promise<TRes>
  onAccepted?: (res: TRes, arg: TArg) => void
  onRefused?: () => void
  onMutated: () => void
}) {
  const intents = useIntentKey()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [statusValue, setStatus] = useState<PullStatusValue>(null)
  const mutation = useMutation({
    mutationFn: (arg: TArg) => opts.run(arg, intents.keyFor(opts.intentFor(arg))),
    onSuccess: (res, arg) => {
      intents.clear(opts.intentFor(arg))
      if (res.kind === 'refused') {
        setRefusal(res.code ?? 'githubReviewRefused')
        opts.onRefused?.()
        return
      }
      setRefusal(null)
      opts.onAccepted?.(res, arg)
      opts.onMutated()
    },
  })
  const clear = (arg?: TArg) => {
    if (arg !== undefined) intents.clear(opts.intentFor(arg))
    if (mutation.isError) mutation.reset()
    setRefusal(null)
    setStatus(null)
  }
  const submit = (arg: TArg) => {
    setRefusal(null)
    setStatus(null)
    mutation.mutate(arg)
  }
  const status = !statusValue ? '' : 'raw' in statusValue ? statusValue.raw : ti(statusValue.key)
  return { mutation, refusal, setRefusal, status, setStatus, clear, submit }
}

export function canSubmitPullReview(input: {
  event: PullReviewEvent
  body: string
  headSha: string | null | undefined
  state: PullDetail['state']
  isPending: boolean
}): { allowed: boolean; reason?: string } {
  if (input.state === 'merged' || input.state === 'closed')
    return { allowed: false, reason: ti('Cannot review closed or merged PR') }
  if (input.isPending) return { allowed: false }
  if (input.event === 'APPROVE' && !isValidHeadSha(input.headSha))
    return { allowed: false, reason: ti('Missing valid commit SHA to approve') }
  if (input.event !== 'APPROVE' && input.body.trim().length === 0)
    return {
      allowed: false,
      reason: ti('Add a review comment first'),
    }
  return { allowed: true }
}

type ReviewSubmitArgs = { event: PullReviewEvent; expectedHeadSha?: string }

export function PullReviewForm({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
  const { t } = useTranslation('inspector')
  const [event, setEvent] = useState<PullReviewEvent>('COMMENT')
  const [body, setBody] = useState('')
  const [pinnedHeadSha, setPinnedHeadSha] = useState<string | null | undefined>(null)
  const effectiveHeadSha = pinnedHeadSha ?? detail.headSha
  const headDrifted = Boolean(pinnedHeadSha && detail.headSha && pinnedHeadSha !== detail.headSha)
  const submitArg = (): ReviewSubmitArgs => ({
    event,
    expectedHeadSha: isValidHeadSha(effectiveHeadSha) ? effectiveHeadSha : undefined,
  })
  const review = useRefusableMutation({
    intentFor: (arg: ReviewSubmitArgs) =>
      `review:${detail.repo}:${detail.number}:${arg.event}:${arg.expectedHeadSha ?? ''}`,
    run: (arg, key) =>
      api.reviewPull(
        {
          repo: detail.repo,
          number: detail.number,
          event: arg.event,
          body: body.trim(),
          expectedHeadSha: arg.expectedHeadSha,
        },
        key,
      ),
    onAccepted: () => {
      setBody('')
      setPinnedHeadSha(null)
      review.setStatus({ key: 'Review submitted' })
    },
    onMutated,
  })
  const check = canSubmitPullReview({
    event,
    body,
    headSha: effectiveHeadSha,
    state: detail.state,
    isPending: review.mutation.isPending,
  })

  return (
    <form
      data-slot="pull-review-form"
      className="flex flex-col gap-2 border-t pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (check.allowed) review.submit(submitArg())
      }}
    >
      <span className="text-xs font-medium text-muted-foreground">{t('Submit review')}</span>
      <SegmentedControl
        label={t('Review decision')}
        value={event}
        onValueChange={(next) => {
          if (next === 'APPROVE' || next === 'REQUEST_CHANGES' || next === 'COMMENT') {
            review.clear(submitArg())
            setEvent(next)
            setPinnedHeadSha(next === 'APPROVE' ? (detail.headSha ?? null) : null)
          }
        }}
        options={[
          { value: 'APPROVE', label: t('Approve') },
          { value: 'REQUEST_CHANGES', label: t('Request changes') },
          { value: 'COMMENT', label: t('Comment only') },
        ]}
      />
      <Textarea
        aria-label={t('Review comment')}
        rows={2}
        maxLength={65536}
        disabled={review.mutation.isPending}
        placeholder={event === 'APPROVE' ? t('Optional approval note…') : t('Write a review comment…')}
        value={body}
        onChange={(e) => {
          review.clear(submitArg())
          if (pinnedHeadSha === null && event === 'APPROVE') setPinnedHeadSha(detail.headSha ?? null)
          setBody(e.currentTarget.value)
        }}
      />
      {headDrifted && event === 'APPROVE' && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 text-xs text-status-attention"
        >
          <span>{t('PR updated. Approval stays pinned to reviewed SHA.')}</span>
          <Button variant="outline" onClick={() => setPinnedHeadSha(detail.headSha ?? null)}>
            {t('Use latest commit')}
          </Button>
        </div>
      )}
      {!check.allowed && check.reason && <p className="text-xs text-muted-foreground">{check.reason}</p>}
      <div className="flex items-center justify-between gap-2">
        <PullStatusBadge status={review.status} />
        <Button variant="primary" type="submit" disabled={!check.allowed}>
          {review.mutation.isPending ? t('Submitting…') : t('Submit review')}
        </Button>
      </div>
      <PullRefusalBanner error={review.mutation.error} refusedCode={review.refusal} />
    </form>
  )
}
