import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { api, isValidHeadSha, type PullDetail, type PullReviewEvent } from '@mikka/client'
import { Button, SegmentedControl, Textarea } from '@mikka/ui'
import { useIntentKey } from './controls'
import * as pull from './PullDiffSections'

export function useRefusableMutation<TArg, TRes extends { kind: string; code?: string }>(opts: {
  intentFor: (arg: TArg) => string
  run: (arg: TArg, idempotencyKey: string) => Promise<TRes>
  onAccepted?: (res: TRes, arg: TArg) => void
  onRefused?: () => void
  onMutated: () => void
}) {
  const intents = useIntentKey()
  const [refusal, setRefusal] = useState<string | null>(null)
  const [status, setStatus] = useState('')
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
    setStatus('')
  }
  const submit = (arg: TArg) => {
    setRefusal(null)
    setStatus('')
    mutation.mutate(arg)
  }
  return { mutation, refusal, setRefusal, status, setStatus, clear, submit }
}

const REVIEW_EVENT_OPTIONS: { value: PullReviewEvent; label: string }[] = [
  { value: 'APPROVE', label: '批准' },
  { value: 'REQUEST_CHANGES', label: '请求修改' },
  { value: 'COMMENT', label: '仅评论' },
]

export function canSubmitPullReview(input: {
  event: PullReviewEvent
  body: string
  headSha: string | null | undefined
  state: PullDetail['state']
  isPending: boolean
}): { allowed: boolean; reason?: string } {
  if (input.state === 'merged' || input.state === 'closed')
    return { allowed: false, reason: '已关闭或已合并的 PR 无法提交审查' }
  if (input.isPending) return { allowed: false }
  if (input.event === 'APPROVE' && !isValidHeadSha(input.headSha))
    return { allowed: false, reason: '缺少有效的提交 SHA，无法批准' }
  if (input.event !== 'APPROVE' && input.body.trim().length === 0)
    return { allowed: false, reason: '请求修改或仅评论时需填写审查意见' }
  return { allowed: true }
}

type ReviewSubmitArgs = { event: PullReviewEvent; expectedHeadSha?: string }

export function PullReviewForm({ detail, onMutated }: { detail: PullDetail; onMutated: () => void }) {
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
      review.setStatus('已提交审查')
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
      <span className="text-xs font-medium text-muted-foreground">提交审查</span>
      <SegmentedControl
        label="审查结论"
        value={event}
        onValueChange={(next) => {
          if (next === 'APPROVE' || next === 'REQUEST_CHANGES' || next === 'COMMENT') {
            review.clear(submitArg())
            setEvent(next)
            setPinnedHeadSha(next === 'APPROVE' ? (detail.headSha ?? null) : null)
          }
        }}
        options={REVIEW_EVENT_OPTIONS}
      />
      <Textarea
        aria-label="审查意见"
        rows={2}
        maxLength={65536}
        disabled={review.mutation.isPending}
        placeholder={event === 'APPROVE' ? '补充批准说明（可选）…' : '填写审查意见…'}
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
          <span>PR 已有新提交，当前仍锁定审查时的提交 SHA</span>
          <Button variant="outline" onClick={() => setPinnedHeadSha(detail.headSha ?? null)}>
            同步最新提交
          </Button>
        </div>
      )}
      {!check.allowed && check.reason && <p className="text-xs text-muted-foreground">{check.reason}</p>}
      <div className="flex items-center justify-between gap-2">
        <pull.PullStatusBadge status={review.status} />
        <Button variant="primary" type="submit" disabled={!check.allowed}>
          {review.mutation.isPending ? '提交中…' : '提交审查'}
        </Button>
      </div>
      <pull.PullRefusalBanner error={review.mutation.error} refusedCode={review.refusal} />
    </form>
  )
}
