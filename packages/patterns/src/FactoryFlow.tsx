import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type Detail,
  type FactoryBinding,
  type FactoryCompletion,
  type FactoryFlowData,
  type FactoryNeedsYouKind,
  type Pull,
  type ReviewVerdict,
  type TaskPresentationView,
  type UserWorkStatus,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Check, CircleAlert, ExternalLink, LoaderCircle, X } from 'lucide-react'
import { Notice, useIntentKey } from './controls'

export type FactoryStage = 'triage' | 'spec' | 'implement' | 'review' | 'handoff' | 'completed' | 'cancelled'
export type FactoryStageState = 'done' | 'active' | 'attention' | 'cancelled'

export const CANONICAL_FACTORY_STAGES = [
  'triage',
  'spec',
  'implement',
  'review',
  'handoff',
  'completed',
] as const

export type FactoryOutcome = 'answer' | 'delivery' | 'pending' | 'unknown'
export type PullsReadState = 'loading' | 'unavailable' | 'ready'

export type FactoryProjection = {
  outcome: FactoryOutcome
  stage: FactoryStage
  stages: FactoryStage[]
  skippedStages: FactoryStage[]
  needsYou?: string
  needsYouKind?: FactoryNeedsYouKind
  completion?: FactoryCompletion
  workStatus?: UserWorkStatus
  reviewVerdict?: ReviewVerdict | null
  pullUrl?: string
  toolCount: number
  working?: boolean
  source?: 'server' | 'fallback'
}

export type FactoryHandoffAction =
  | {
      kind: 'spec_review'
      taskId: string
      revision: number
      issueId: string
      title?: string
      summary?: string
      specUrl?: string
    }
  | {
      kind: 'question'
      taskId: string
      questionId?: string
      inlineQuestion?: string
      inlineOptions?: string[]
    }
  | {
      kind: 'pr_review'
      taskId: string
      revision: number
      pullUrl?: string
      approvalBinding?: FactoryBinding
      deliverable: boolean
      reviewVerdict?: ReviewVerdict | null
    }

export type BotFactoryInput = { working: boolean; failed?: boolean }

const labels: Record<FactoryStage, string> = {
  triage: '分诊',
  spec: '方案',
  implement: '实现',
  review: '审阅',
  handoff: '交给你',
  completed: '完成',
  cancelled: '已取消',
}
const completionLabels: Record<FactoryCompletion, string> = {
  answered: '快速问答',
  merged: '已合并',
  accepted: '已验收',
}
const reviewVerdictLabels: Record<ReviewVerdict, string> = {
  passed: '自动审阅已通过',
  changes_requested: '自动审阅建议修改',
  needs_judgment: '自动审阅需要你判断',
}

export const factoryStageLabel = (stage: FactoryStage): string => labels[stage]
export const factoryCompletionLabel = (completion: FactoryCompletion): string => completionLabels[completion]

const canonicalIndex = (stage: FactoryStage) =>
  CANONICAL_FACTORY_STAGES.indexOf(stage as (typeof CANONICAL_FACTORY_STAGES)[number])

export function computeSkippedStages(stages: FactoryStage[]): FactoryStage[] {
  const visited = new Set(stages)
  const indices = stages.map(canonicalIndex).filter((idx) => idx >= 0)
  if (indices.length < 2) return []
  const start = Math.min(...indices)
  const end = Math.max(...indices)
  const skipped: FactoryStage[] = []
  for (let idx = start + 1; idx < end; idx++) {
    const candidate = CANONICAL_FACTORY_STAGES[idx]
    if (!visited.has(candidate)) skipped.push(candidate)
  }
  return skipped
}

export function hasSkippedStagesBetween(from: FactoryStage, to: FactoryStage): boolean {
  const start = canonicalIndex(from)
  const end = canonicalIndex(to)
  return start >= 0 && end >= 0 && end - start > 1
}

export function resolveStageState(
  stage: FactoryStage,
  flow: Pick<FactoryProjection, 'stage' | 'needsYou'>,
  working: boolean,
): FactoryStageState {
  if (stage === 'cancelled') return 'cancelled'
  const current = stage === flow.stage
  if (current && flow.needsYou) return 'attention'
  if (current && working) return 'active'
  return 'done'
}

const activeStatuses = new Set(['running', 'queued', 'starting', 'preparing', 'finishing'])
const waitingStatuses = new Set(['waiting', 'waiting_input', 'paused'])
const pullPattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\/?$/

function isSafeLink(url: string | null | undefined): url is string {
  if (!url) return false
  return /^https:\/\//i.test(url) || (url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/\\'))
}

function isDeliverableFlow(serverFlow: FactoryFlowData): boolean {
  const candidateKind = serverFlow.approval?.candidateKind ?? serverFlow.candidate?.kind
  if (candidateKind === 'report' || candidateKind === 'deliverable') return true
  return Boolean(serverFlow.acceptance && !serverFlow.pullRequest)
}

function normalizeVisitedStages(serverFlow: FactoryFlowData): FactoryStage[] {
  const visited: FactoryStage[] = []
  for (const stage of serverFlow.stages) {
    if (!visited.includes(stage)) visited.push(stage)
  }
  if (!visited.includes(serverFlow.stage)) visited.push(serverFlow.stage)
  return visited
}

function needsYouLabel(
  kind: FactoryNeedsYouKind,
  pullUrl: string | undefined,
  serverFlow: FactoryFlowData,
): string {
  if (kind === 'spec_review') return '方案待审'
  if (kind === 'question') return '等待回应'
  if (kind === 'blocked') return '已阻塞'
  if (kind === 'failed') return '执行失败'
  if (pullUrl) return 'PR 待审'
  if (serverFlow.pullRequest?.state === 'closed') return 'PR 已关闭'
  return '等待验收'
}

export function projectWarpFactory(
  view: Detail,
  pulls?: Pull[] | null,
  pullsState: PullsReadState = pulls === undefined ? 'loading' : pulls === null ? 'unavailable' : 'ready',
  serverFlow?: FactoryFlowData | null,
  presentation?: TaskPresentationView | null,
): FactoryProjection {
  const toolCount = view.chunks.filter((c) => c.chunk.type === 'tool-input-start').length
  const list = pulls ?? []
  const openPull = list.find((p) => p.state === 'open' || p.state === 'draft')

  // Real backend Warp Factory authority when linked.
  if (serverFlow) {
    const stage: FactoryStage = serverFlow.stage
    const stages = normalizeVisitedStages(serverFlow)
    const terminal = stage === 'completed' || stage === 'cancelled'
    const completion: FactoryCompletion | undefined =
      stage === 'completed' ? (serverFlow.completion ?? presentation?.completion ?? undefined) : undefined
    const needsYouKind: FactoryNeedsYouKind | undefined = terminal
      ? undefined
      : (serverFlow.needsYou?.kind ?? undefined)
    const serverPullOpen =
      serverFlow.pullRequest &&
      serverFlow.pullRequest.state !== 'closed' &&
      serverFlow.pullRequest.state !== 'merged' &&
      pullPattern.test(serverFlow.pullRequest.url)
        ? serverFlow.pullRequest.url
        : undefined
    const fallbackOpenPull =
      !serverFlow.pullRequest && openPull && pullPattern.test(openPull.url) ? openPull.url : undefined
    const pullUrl = !terminal ? (serverPullOpen ?? fallbackOpenPull) : undefined
    const needsYou = needsYouKind ? needsYouLabel(needsYouKind, pullUrl, serverFlow) : undefined
    const hasDeliveryEvidence =
      Boolean(
        serverFlow.pullRequest ||
        serverFlow.candidate ||
        serverFlow.acceptance ||
        serverFlow.review ||
        serverFlow.spec,
      ) || stages.some((s) => s === 'spec' || s === 'implement' || s === 'review' || s === 'handoff')

    let outcome: FactoryOutcome = 'unknown'
    if (completion === 'answered') outcome = 'answer'
    else if (completion === 'merged' || completion === 'accepted' || hasDeliveryEvidence) outcome = 'delivery'
    else if (stage === 'cancelled') outcome = 'unknown'
    else if (serverFlow.workStatus === 'working' || serverFlow.workStatus === 'waiting') outcome = 'pending'

    return {
      outcome,
      stage,
      stages,
      skippedStages: computeSkippedStages(stages),
      ...(needsYou ? { needsYou } : {}),
      ...(needsYouKind ? { needsYouKind } : {}),
      ...(completion ? { completion } : {}),
      workStatus: serverFlow.workStatus,
      ...(serverFlow.review ? { reviewVerdict: serverFlow.review.verdict } : {}),
      ...(pullUrl ? { pullUrl } : {}),
      toolCount,
      working: !terminal && !needsYouKind && serverFlow.workStatus === 'working',
      source: 'server',
    }
  }

  // Deterministic fallback for legacy/unlinked threads — never fabricate unverified stages.
  const status = view.thread.status
  const working = activeStatuses.has(status)
  const waiting = waitingStatuses.has(status)
  const make = (
    outcome: FactoryOutcome,
    stage: FactoryStage,
    stages: FactoryStage[],
    extra?: Pick<FactoryProjection, 'needsYou' | 'pullUrl'>,
  ): FactoryProjection => ({
    outcome,
    stage,
    stages,
    skippedStages: computeSkippedStages(stages),
    toolCount,
    working,
    source: 'fallback',
    ...extra,
  })

  if (list.length > 0) {
    if (list.every((p) => p.state === 'merged')) {
      return make('delivery', 'completed', ['triage', 'implement', 'handoff', 'completed'])
    }
    if (openPull) {
      return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], {
        needsYou: 'PR 待审',
        pullUrl: pullPattern.test(openPull.url) ? openPull.url : undefined,
      })
    }
    // Closed without merging is not completed per Warp Factory rule 5.
    return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], { needsYou: 'PR 已关闭' })
  }

  if (toolCount > 0) {
    if (status === 'cancelled') return make('delivery', 'cancelled', ['triage', 'implement', 'cancelled'])
    if (status === 'failed')
      return make('delivery', 'implement', ['triage', 'implement'], { needsYou: '执行失败' })
    if (waiting)
      return make('delivery', 'handoff', ['triage', 'implement', 'handoff'], { needsYou: '等待回应' })
    if (working) return make('delivery', 'implement', ['triage', 'implement'])
    return make('delivery', 'completed', ['triage', 'implement', 'completed'])
  }

  // Zero-tool failed or waiting run is not a completed Q&A answer.
  if (status === 'failed') return make('unknown', 'triage', ['triage'], { needsYou: '执行失败' })
  if (status === 'cancelled') return make('unknown', 'cancelled', ['triage', 'cancelled'])
  if (waiting) return make('unknown', 'handoff', ['triage', 'handoff'], { needsYou: '等待回应' })

  // Avoid flashing or falsely claiming 快速问答 while pulls are loading or inaccessible (non-owned thread).
  if (pullsState === 'loading') return make('pending', 'triage', ['triage'])
  if (pullsState === 'unavailable') {
    return working
      ? make('unknown', 'triage', ['triage'])
      : make('unknown', 'completed', ['triage', 'completed'])
  }

  if (working) return make('answer', 'triage', ['triage'])
  return make('answer', 'completed', ['triage', 'completed'])
}

export function resolveFactoryHandoff(
  serverFlow: FactoryFlowData | null | undefined,
  flow: Pick<FactoryProjection, 'pullUrl'>,
): FactoryHandoffAction | null {
  if (!serverFlow || serverFlow.stage === 'completed' || serverFlow.stage === 'cancelled') return null
  const kind = serverFlow.needsYou?.kind
  if (!kind) return null
  if (kind === 'spec_review')
    return {
      kind: 'spec_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
      issueId: serverFlow.issueId,
      title: serverFlow.spec?.title?.trim() || undefined,
      summary: serverFlow.spec?.summary?.trim() || undefined,
      specUrl: isSafeLink(serverFlow.spec?.url) ? serverFlow.spec.url : undefined,
    }
  if (kind === 'question')
    return {
      kind: 'question',
      taskId: serverFlow.id,
      questionId: serverFlow.question?.questionId,
      inlineQuestion: serverFlow.question?.question,
      inlineOptions: serverFlow.question?.options,
    }
  if (kind === 'pr_review') {
    const approvalBinding = serverFlow.approval?.binding
    if (!flow.pullUrl && serverFlow.pullRequest?.state === 'closed' && !approvalBinding) return null
    return {
      kind: 'pr_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
      pullUrl: flow.pullUrl,
      approvalBinding,
      deliverable: isDeliverableFlow(serverFlow),
      reviewVerdict: serverFlow.review?.verdict ?? null,
    }
  }
  return null
}

export function projectBotFactory({ working, failed = false }: BotFactoryInput): FactoryProjection {
  const base = { toolCount: 0, source: 'fallback' as const }
  if (failed && !working)
    return {
      ...base,
      outcome: 'unknown',
      stage: 'triage',
      stages: ['triage'],
      skippedStages: [],
      needsYou: '执行失败',
      needsYouKind: 'failed',
      working: false,
    }
  if (working)
    return {
      ...base,
      outcome: 'answer',
      stage: 'triage',
      stages: ['triage'],
      skippedStages: [],
      working: true,
    }
  const stages: FactoryStage[] = ['triage', 'completed']
  return {
    ...base,
    outcome: 'answer',
    stage: 'completed',
    stages,
    skippedStages: computeSkippedStages(stages),
    completion: 'answered',
    working: false,
  }
}

function StageIcon({ state }: { state: FactoryStageState }) {
  if (state === 'active')
    return (
      <span className="inline-flex animate-spin">
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  if (state === 'attention') return <CircleAlert aria-hidden="true" />
  if (state === 'cancelled') return <X aria-hidden="true" />
  return <Check aria-hidden="true" />
}

function StagePill({
  stage,
  current,
  state,
  failed,
}: {
  stage: FactoryStage
  current: boolean
  state: FactoryStageState
  failed: boolean
}) {
  const body = (
    <>
      <StageIcon state={state} />
      {labels[stage]}
    </>
  )
  if (current && state === 'attention' && failed)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-1 font-medium text-destructive">
        {body}
      </span>
    )
  if (current && state === 'attention')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-1 font-medium text-status-attention">
        {body}
      </span>
    )
  if (current && state === 'active')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-1 font-medium text-status-working">
        {body}
      </span>
    )
  if (current && stage === 'completed')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-1 font-medium text-status-success">
        {body}
      </span>
    )
  if (current)
    return (
      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-muted px-2 py-1 font-medium text-foreground">
        {body}
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-2 py-1 text-muted-foreground">
      {body}
    </span>
  )
}

export function scrollActiveStageIntoView(
  element: { scrollIntoView?: (options?: ScrollIntoViewOptions) => void } | null,
) {
  if (typeof element?.scrollIntoView === 'function') {
    element.scrollIntoView({ inline: 'end', block: 'nearest' })
  }
}

function StageList({
  flow,
  working,
  failed,
}: {
  flow: FactoryProjection
  working: boolean
  failed: boolean
}) {
  const listRef = useRef<HTMLOListElement | null>(null)
  const activeStepRef = useRef<HTMLLIElement | null>(null)
  const [scrolledLeft, setScrolledLeft] = useState(false)
  const stageCount = flow.stages.length

  useEffect(() => {
    if (!flow.stage || stageCount === 0) return
    scrollActiveStageIntoView(activeStepRef.current)
    if (listRef.current) setScrolledLeft(listRef.current.scrollLeft > 2)
  }, [flow.stage, stageCount])

  return (
    <div className="relative min-w-0 max-w-full">
      <ol
        ref={listRef}
        tabIndex={0}
        aria-label="已执行阶段"
        onScroll={(event) => setScrolledLeft(event.currentTarget.scrollLeft > 2)}
        className="flex min-w-0 max-w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {flow.stages.map((stage, index) => {
          const current = stage === flow.stage
          const state = resolveStageState(stage, flow, working)
          const skippedBetween = index > 0 && hasSkippedStagesBetween(flow.stages[index - 1], stage)
          return (
            <li
              key={stage}
              ref={current ? activeStepRef : undefined}
              data-stage-id={stage}
              data-stage-state={state}
              aria-current={current ? 'step' : undefined}
              className="inline-flex shrink-0 items-center gap-1"
            >
              {index > 0 && (
                <span
                  aria-hidden="true"
                  data-stage-connector={skippedBetween ? 'skipped' : 'direct'}
                  className="shrink-0 text-muted-foreground"
                >
                  {skippedBetween ? '⋯→' : '→'}
                </span>
              )}
              <StagePill stage={stage} current={current} state={state} failed={failed} />
            </li>
          )
        })}
      </ol>
      {scrolledLeft && (
        <span
          aria-hidden="true"
          data-slot="stage-scroll-fade-left"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-linear-to-r from-sidebar to-transparent"
        />
      )}
    </div>
  )
}

function SpecReviewHandoff({
  handoff,
  onMutated,
}: {
  handoff: Extract<FactoryHandoffAction, { kind: 'spec_review' }>
  onMutated?: () => Promise<void> | void
}) {
  const intents = useIntentKey()
  const intent = 'approve_spec:' + handoff.taskId + ':' + handoff.revision
  const approve = useMutation({
    mutationFn: () => {
      const key = intents.keyFor(intent)
      return api.factoryApproveSpec(
        handoff.taskId,
        { binding: { taskId: handoff.taskId, revision: handoff.revision }, eventId: key },
        key,
      )
    },
    onSuccess: async () => {
      intents.clear(intent)
      await onMutated?.()
    },
  })
  const summaryText =
    [handoff.title, handoff.summary].filter(Boolean).join(' · ') || '实现方案已生成，批准后将开始执行'

  return (
    <div data-slot="factory-handoff" data-handoff-kind="spec_review" className="factory-handoff">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="truncate font-medium text-foreground">{summaryText}</span>
        {handoff.specUrl && (
          <a
            href={handoff.specUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 underline text-primary"
          >
            查看方案
          </a>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Button variant="primary" disabled={approve.isPending} onClick={() => approve.mutate()}>
          {approve.isPending ? '正在批准…' : '批准方案'}
        </Button>
      </div>
      {approve.error && (
        <div className="w-full text-xs">
          <Notice error={approve.error} retry={() => approve.mutate()} />
        </div>
      )}
    </div>
  )
}

function QuestionHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: Extract<FactoryHandoffAction, { kind: 'question' }>
  onMutated?: () => Promise<void> | void
}) {
  const intents = useIntentKey()
  const [draftAnswer, setDraftAnswer] = useState('')

  const direct = useQuery({
    queryKey: [scope, 'factoryQuestion', handoff.questionId],
    queryFn: ({ signal }) => api.factoryQuestion(handoff.questionId!, signal),
    enabled: Boolean(handoff.questionId),
    retry: false,
  })

  const pending = useQuery({
    queryKey: [scope, 'factoryQuestions', handoff.taskId],
    queryFn: ({ signal }) => api.factoryPendingQuestions(handoff.taskId, signal),
    enabled: !handoff.questionId,
    retry: false,
  })

  const activePending = pending.data?.questions.find(
    (q) => q.status === 'waiting_user' || q.status === 'open',
  )
  const detail = direct.data
  const reference = detail?.reference ?? activePending?.reference
  const questionId = detail?.id ?? activePending?.questionId ?? handoff.questionId
  const questionText = detail?.question ?? activePending?.question ?? handoff.inlineQuestion
  const contextText = detail?.context?.trim() || undefined
  const isOpen = detail
    ? detail.status === 'waiting_user' || detail.status === 'open'
    : Boolean(activePending)
  const options: { label: string; value?: string }[] = activePending?.options.length
    ? activePending.options.map((opt) => ({ label: opt.label, value: opt.value }))
    : detail?.options.length
      ? detail.options.map((label) => ({ label }))
      : []

  const answer = useMutation({
    mutationFn: ({ text, value }: { text: string; value?: string }) => {
      if (!questionId || !reference) throw new Error('Missing question reference')
      const intent = 'answer:' + questionId + ':' + reference.questionRevision + ':' + text
      const key = intents.keyFor(intent)
      return api.factoryAnswerQuestion(
        questionId,
        { reference, answerId: key, text, ...(value ? { value } : {}) },
        key,
      )
    },
    onSuccess: async (_, { text }) => {
      if (questionId && reference) {
        intents.clear('answer:' + questionId + ':' + reference.questionRevision + ':' + text)
      }
      setDraftAnswer('')
      await onMutated?.()
    },
  })

  const loading = handoff.questionId ? direct.isPending : pending.isPending
  const readError = handoff.questionId ? direct.error : pending.error

  if (loading) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <span role="status" className="text-xs text-muted-foreground">
          正在加载待回复问题…
        </span>
      </div>
    )
  }

  if (readError) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
        <div className="w-full text-xs">
          <Notice
            error={readError}
            retry={() => void (handoff.questionId ? direct.refetch() : pending.refetch())}
          />
        </div>
      </div>
    )
  }

  if (!reference || !questionId || !isOpen || !questionText) return null

  return (
    <div data-slot="factory-handoff" data-handoff-kind="question" className="factory-handoff">
      <div className="flex w-full flex-col gap-2 text-xs">
        <p className="font-medium text-foreground">{questionText}</p>
        {contextText && <p className="text-muted-foreground">{contextText}</p>}
        {options.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {options.map((opt) => (
              <Button
                key={opt.value ?? opt.label}
                variant="outline"
                disabled={answer.isPending}
                onClick={() => answer.mutate({ text: opt.label, value: opt.value })}
              >
                {opt.label}
              </Button>
            ))}
          </div>
        )}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            const trimmed = draftAnswer.trim()
            if (!trimmed || answer.isPending) return
            answer.mutate({ text: trimmed })
          }}
        >
          <div className="min-w-0 flex-1">
            <Input
              value={draftAnswer}
              onChange={(event) => {
                setDraftAnswer(event.currentTarget.value)
                if (answer.error) answer.reset()
              }}
              placeholder="输入回复内容…"
              aria-label="回复问题"
              maxLength={4000}
              disabled={answer.isPending}
            />
          </div>
          <Button type="submit" variant="primary" disabled={answer.isPending || !draftAnswer.trim()}>
            {answer.isPending ? '正在提交…' : '提交回复'}
          </Button>
        </form>
        {answer.error && (
          <Notice
            error={answer.error}
            retry={answer.variables ? () => answer.mutate(answer.variables) : undefined}
          />
        )}
      </div>
    </div>
  )
}

function ApprovalHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: Extract<FactoryHandoffAction, { kind: 'pr_review' }>
  onMutated?: () => Promise<void> | void
}) {
  const intents = useIntentKey()
  const shouldLoadEvidence = !handoff.approvalBinding && !handoff.pullUrl
  const evidence = useQuery({
    queryKey: [scope, 'factoryApproval', handoff.taskId],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(handoff.taskId, signal),
    enabled: shouldLoadEvidence,
    retry: false,
  })
  const binding = handoff.approvalBinding ?? evidence.data?.binding
  const accept = useMutation({
    mutationFn: (target: FactoryBinding) => {
      const intent = 'accept:' + handoff.taskId + ':' + target.revision
      const key = intents.keyFor(intent)
      return api.factorySubmitApproval(handoff.taskId, 'accept', { binding: target, eventId: key }, key)
    },
    onSuccess: async (_, target) => {
      intents.clear('accept:' + handoff.taskId + ':' + target.revision)
      await onMutated?.()
    },
  })

  if (shouldLoadEvidence && evidence.isPending) {
    return (
      <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
        <span role="status" className="text-xs text-muted-foreground">
          正在加载验收信息…
        </span>
      </div>
    )
  }

  if (shouldLoadEvidence && evidence.error) {
    if (
      evidence.error instanceof ApiError &&
      evidence.error.status === 409 &&
      evidence.error.code === 'factoryTransition'
    ) {
      return (
        <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
          <span role="status" className="text-xs text-muted-foreground">
            正在等待发布确认，稍后可刷新查看最新状态
          </span>
          <Button onClick={() => void evidence.refetch()}>刷新</Button>
        </div>
      )
    }
    return (
      <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
        <div className="w-full text-xs">
          <Notice error={evidence.error} retry={() => void evidence.refetch()} />
        </div>
      </div>
    )
  }

  if (!handoff.pullUrl && !binding) return null

  const candidateKind = evidence.data?.manifest.candidate.kind
  const isDeliverable = handoff.deliverable || candidateKind === 'report' || candidateKind === 'deliverable'
  const verdictText = handoff.reviewVerdict ? reviewVerdictLabels[handoff.reviewVerdict] : undefined
  const summaryText = handoff.pullUrl
    ? 'PR 已就绪，请审阅并合并'
    : isDeliverable
      ? '交付物已就绪，请确认验收'
      : '代码改动已就绪，请确认验收'

  return (
    <div data-slot="factory-handoff" data-handoff-kind="pr_review" className="factory-handoff">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-foreground">{summaryText}</span>
        {verdictText && <span className="text-muted-foreground">{verdictText}</span>}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {handoff.pullUrl && (
          <a
            href={handoff.pullUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-variant="primary"
            className="btn text-xs"
          >
            查看 PR 并合并
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        {binding && (
          <Button
            variant={handoff.pullUrl ? 'outline' : 'primary'}
            disabled={accept.isPending}
            onClick={() => accept.mutate(binding)}
          >
            {accept.isPending ? '正在确认…' : '确认验收'}
          </Button>
        )}
      </div>
      {accept.error && (
        <div className="w-full text-xs">
          <Notice
            error={accept.error}
            retry={accept.variables ? () => accept.mutate(accept.variables) : undefined}
          />
        </div>
      )}
    </div>
  )
}

function FactoryHandoff({
  scope,
  handoff,
  onMutated,
}: {
  scope: string
  handoff: FactoryHandoffAction
  onMutated?: () => Promise<void> | void
}) {
  if (handoff.kind === 'spec_review')
    return (
      <SpecReviewHandoff
        key={handoff.taskId + ':' + handoff.revision}
        handoff={handoff}
        onMutated={onMutated}
      />
    )
  if (handoff.kind === 'question')
    return (
      <QuestionHandoff
        key={handoff.taskId + ':' + (handoff.questionId ?? '')}
        scope={scope}
        handoff={handoff}
        onMutated={onMutated}
      />
    )
  return (
    <ApprovalHandoff
      key={handoff.taskId + ':' + handoff.revision}
      scope={scope}
      handoff={handoff}
      onMutated={onMutated}
    />
  )
}

export function FactoryFlowBar({
  view,
  pulls,
  pullsState,
  serverFlow,
  presentation,
  scope = 'factory',
  onMutated,
}: {
  view: Detail
  pulls?: Pull[] | null
  pullsState: PullsReadState
  serverFlow?: FactoryFlowData | null
  presentation?: TaskPresentationView | null
  scope?: string
  onMutated?: () => Promise<void> | void
}) {
  const flow = projectWarpFactory(view, pulls, pullsState, serverFlow, presentation)
  const working = flow.working ?? activeStatuses.has(view.thread.status)
  const failed = flow.needsYou === '执行失败'
  const handoff = resolveFactoryHandoff(serverFlow, flow)
  const showCompletionPill =
    flow.stage === 'completed' && (flow.completion === 'merged' || flow.completion === 'accepted')

  return (
    <section
      aria-label="Warp Factory 流程"
      data-slot="factory-flow-bar"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      data-source={flow.source}
      data-skipped-stages={flow.skippedStages.length ? flow.skippedStages.join(',') : undefined}
      data-skipped-count={flow.skippedStages.length}
      className="flex flex-col gap-2 border-b bg-sidebar px-4 py-2 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {flow.outcome === 'answer' && (
            <span className="shrink-0 whitespace-nowrap rounded-md border bg-background px-2 py-1 font-medium text-foreground">
              快速问答
            </span>
          )}
          <StageList flow={flow} working={working} failed={failed} />
        </div>
        {!handoff &&
          (flow.pullUrl ? (
            <a
              href={flow.pullUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-variant="primary"
              className="btn shrink-0 text-xs"
            >
              查看 PR 并合并
              <ExternalLink aria-hidden="true" />
            </a>
          ) : flow.needsYou ? (
            failed ? (
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-1 font-medium text-destructive"
              >
                需要你 · {flow.needsYou}
              </span>
            ) : (
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-1 font-medium text-status-attention"
              >
                需要你 · {flow.needsYou}
              </span>
            )
          ) : (
            showCompletionPill &&
            flow.completion && (
              <span
                role="status"
                className="shrink-0 whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-1 font-medium text-status-success"
              >
                {completionLabels[flow.completion]}
              </span>
            )
          ))}
      </div>
      {handoff && <FactoryHandoff scope={scope} handoff={handoff} onMutated={onMutated} />}
    </section>
  )
}

export function BotFactoryStrip({ working, failed = false }: BotFactoryInput) {
  const flow = projectBotFactory({ working, failed })
  const isFailed = flow.needsYou === '执行失败'

  return (
    <section
      aria-label="Warp Factory 流程"
      data-slot="bot-factory-strip"
      data-outcome={flow.outcome}
      data-stage={flow.stage}
      data-skipped-stages={flow.skippedStages.length ? flow.skippedStages.join(',') : undefined}
      data-skipped-count={flow.skippedStages.length}
      className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b bg-sidebar px-4 py-1.5 text-xs"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {flow.outcome === 'answer' && (
          <span className="shrink-0 whitespace-nowrap rounded-md border bg-background px-2 py-0.5 font-medium text-foreground">
            快速问答
          </span>
        )}
        <StageList flow={flow} working={Boolean(flow.working)} failed={isFailed} />
      </div>
      {flow.needsYou && (
        <span
          role="status"
          className="shrink-0 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 font-medium text-destructive"
        >
          需要你 · {flow.needsYou}
        </span>
      )}
    </section>
  )
}
