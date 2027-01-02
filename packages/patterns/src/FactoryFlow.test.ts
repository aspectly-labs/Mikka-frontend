import { Fragment } from 'react'
import { Button, Disclosure } from '@mikka/ui'
import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactoryFlowData, InboxItem } from '@mikka/client'

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
    i18n,
  }),
}))
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useRef: <T>(initial: T) => ({ current: initial }),
    useState: <T>(initial: T) => [initial, vi.fn()] as const,
    useEffect: () => {},
    useMemo: <T>(fn: () => T) => fn(),
  }
})

const queryOverride: {
  current:
    | { data?: unknown; error?: unknown; refetch: ReturnType<typeof vi.fn> }
    | ((queryKey: readonly unknown[]) => {
        data?: unknown
        error?: unknown
        refetch: ReturnType<typeof vi.fn>
      })
    | null
} = {
  current: null,
}
const lastQueryOptions: {
  current: { queryFn?: (ctx: { signal: AbortSignal }) => Promise<unknown>; enabled?: boolean } | null
} = {
  current: null,
}

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQueryClient: () => ({}),
    useMutation: () => ({ mutate: vi.fn(), isPending: false }),
    useMutationState: () => [],
    useQuery: (opts: {
      queryKey: readonly unknown[]
      queryFn?: (ctx: { signal: AbortSignal }) => Promise<unknown>
      enabled?: boolean
    }) => {
      lastQueryOptions.current = opts
      if (typeof queryOverride.current === 'function') return queryOverride.current(opts.queryKey)
      return queryOverride.current ?? { data: undefined, error: null, refetch: vi.fn() }
    },
  }
})

import { ThreadHeader, useFactoryActivity, useThreadFactory } from './FactoryFlow'
import FactoryHandoff, { SpecificationPreview } from './FactoryHandoffCards'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import {
  factoryCompletionLabel,
  formatInboxChangesFact,
  formatInboxChecksFact,
  formatLongRelativeInboxTime,
  formatQuestionAnswerSubmission,
  formatRelativeInboxTime,
  formatShortInboxDate,
  formatWorkerDuration,
  inboxItemKey,
  middleTruncate,
  projectBotDispatchedWork,
  currentWorkerPrompt,
  projectWarpFactory,
  projectWorkerRuns,
  projectWorkerStepDetail,
  resolveFactoryHandoff,
  resolveInboxAttentionKind,
  resolveInboxPrimaryAction,
  resolveStageState,
  workerDisplayName,
  workerStatusLabel,
} from './FactoryProjection'
import { parseCsvPreview } from './workAreaTabular'
import { InboxKindGlyph } from './InboxDetailViews'
import { buildThreadSteps } from './InboxThreadPanel'

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
})

function makeServerFlow(overrides: Partial<FactoryFlowData> = {}): FactoryFlowData {
  return {
    version: 2,
    id: crypto.randomUUID(),
    issueId: crypto.randomUUID(),
    botId: null,
    revision: 3,
    stage: 'triage',
    stages: ['triage'],
    workStatus: 'working',
    ...overrides,
  }
}

function owningThread(flow: FactoryFlowData) {
  return {
    factoryTaskId: flow.id,
    issueId: flow.issueId,
    ownedByCurrentUser: true,
    threadId: flow.threadId ?? 'thread',
  }
}

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkTree(node: unknown, visit: (el: ElementNode) => void, skipHookComponents = false) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit, skipHookComponents)
    return
  }
  const el = node as ElementNode
  if (typeof el.type === 'function') {
    const name = (el.type as { name?: string }).name
    if (name === 'Button' || name === 'Disclosure' || (skipHookComponents && name === 'FactoryHandoff')) {
      visit(el)
      if (name === 'Disclosure' && el.props?.trigger !== undefined)
        walkTree(el.props.trigger, visit, skipHookComponents)
      if ((name === 'Button' || name === 'Disclosure') && el.props?.children !== undefined)
        walkTree(el.props.children, visit, skipHookComponents)
      return
    }
    walkTree(
      (el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}),
      visit,
      skipHookComponents,
    )
    return
  }
  if (el.type === Fragment) walkTree(el.props?.children, visit, skipHookComponents)
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit, skipHookComponents)
  }
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (typeof el.type === 'function') {
    const name = (el.type as { name?: string }).name
    if (name === 'FactoryHandoff') return ''
    if (name === 'Button') return collectText(el.props?.children)
    if (name === 'Disclosure') return collectText(el.props?.trigger) + ' ' + collectText(el.props?.children)
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

const answered = {
  stage: 'completed',
  stages: ['triage', 'completed'],
  workStatus: 'done',
  completion: 'answered',
} satisfies NonNullable<import('@mikka/client').Detail['thread']['factoryFlow']>
describe('Factory conversation turns', () => {
  it('uses the reported stages without fabricating a task or a delivery', () => {
    expect(projectWarpFactory(answered)).toMatchObject({
      source: 'server',
      outcome: 'answer',
      stage: 'completed',
      stages: ['triage', 'completed'],
      working: false,
    })
    expect(projectWarpFactory({ stage: 'triage', stages: ['triage'], workStatus: 'working' })).toMatchObject({
      stage: 'triage',
      outcome: 'pending',
      working: true,
    })
    expect(
      projectWarpFactory({
        stage: 'completed',
        stages: ['triage', 'implement', 'completed'],
        workStatus: 'done',
      }),
    ).toMatchObject({ outcome: 'unknown', working: false })
    const researched = { ...answered, stages: ['triage', 'implement', 'completed'] } satisfies NonNullable<
      import('@mikka/client').Detail['thread']['factoryFlow']
    >
    expect(projectWarpFactory(researched).outcome).toBe('answer')
    expect(projectWarpFactory({ ...researched, completion: 'delivered' })).toMatchObject({
      outcome: 'delivery',
      completion: 'delivered',
      working: false,
    })
  })
  it('does not turn a missing status, cancelled turn or a failure into an answer', () => {
    expect(projectWarpFactory(null)).toMatchObject({ outcome: 'unknown', stage: null, stages: [] })
    expect(projectWarpFactory(undefined)).toMatchObject({ outcome: 'pending', stage: null, stages: [] })
    const stopped = projectWarpFactory({
      stage: 'cancelled',
      stages: ['triage', 'cancelled'],
      workStatus: 'done',
    })
    expect(stopped).toMatchObject({ stage: 'cancelled', outcome: 'unknown', working: false })
    expect(stopped.completion).toBeUndefined()
    const failed = projectWarpFactory({
      stage: 'triage',
      stages: ['triage'],
      workStatus: 'blocked',
      needsYou: { kind: 'failed', since: '2026-12-25T07:05:00Z' },
    })
    expect(failed).toMatchObject({ stage: 'triage', needsYouKind: 'failed', working: false })
    expect(failed.completion).toBeUndefined()
  })
  it('distinguishes active, completed, attention and cancelled stages', () => {
    expect(resolveStageState('triage', { stage: 'implement', working: true })).toBe('done')
    expect(resolveStageState('implement', { stage: 'implement', working: true })).toBe('active')
    expect(resolveStageState('handoff', { stage: 'handoff', needsYou: 'PR 待审', working: false })).toBe(
      'attention',
    )
    expect(resolveStageState('cancelled', { stage: 'cancelled', working: false })).toBe('cancelled')
  })
})

describe('projectWarpFactory (live backend serverFlow authority)', () => {
  it('projects real spec stage with spec_review handoff without fabricating later stages', () => {
    const specification = {
      runId: crypto.randomUUID(),
      digest: 'a'.repeat(64),
      title: '快速搜索',
      summary: '记录第一版范围。',
      sections: [{ heading: '文档', items: ['更新 NOTES.md。', '补充键盘操作。'] }],
      criteria: [{ heading: '检索', items: ['按回车打开首项。'] }],
    }
    const serverFlow = makeServerFlow({
      stage: 'spec',
      stages: ['triage', 'spec'],
      workStatus: 'needs_you',
      needsYou: { kind: 'spec_review', since: '2026-12-25T07:00:00Z' },
      specification,
    })
    const flow = projectWarpFactory(serverFlow)
    expect(flow.source).toBe('server')
    expect(flow.outcome).toBe('pending')
    expect(flow.stage).toBe('spec')
    expect(flow.stages).toEqual(['triage', 'spec'])
    expect(flow.needsYou).toBe('方案待审')
    expect(flow.needsYouKind).toBe('spec_review')
    expect(flow.working).toBe(false)

    const handoff = resolveFactoryHandoff(serverFlow, owningThread(serverFlow))
    expect(handoff).toEqual({
      kind: 'spec_review',
      taskId: serverFlow.id,
      issueId: serverFlow.issueId,
      revision: serverFlow.revision,
      specification,
    })
    expect(collectText(SpecificationPreview({ plan: specification }))).toBe(
      '快速搜索记录第一版范围。文档更新 NOTES.md。补充键盘操作。验收条件检索按回车打开首项。',
    )
  })

  it('keeps the prior plan and feedback read-only, with one decision for the revision', () => {
    const previousRevision = {
      feedback: '补充键盘操作。',
      plan: {
        title: null,
        summary: '仅支持鼠标。',
        sections: [],
        criteria: [{ heading: '选择', items: ['点击打开。'] }],
      },
    }
    const handoff = {
      taskId: crypto.randomUUID(),
      issueId: crypto.randomUUID(),
      revision: 4,
      kind: 'spec_review' as const,
      specification: {
        runId: crypto.randomUUID(),
        digest: 'a'.repeat(64),
        title: null,
        summary: '支持回车键。',
        sections: [],
        criteria: [],
        previousRevision,
      },
    }
    const review = FactoryHandoff({ scope: 'workspace', handoff, busy: false, onMutated: vi.fn() })
    const controls: ElementNode[] = []
    walkTree(review, (node) => {
      if (node.type === Button || node.type === Disclosure) controls.push(node)
    })
    expect(controls[0]?.props?.trigger).toBe('上一版方案和修改意见')
    expect(controls[0]?.props?.defaultOpen).not.toBe(true)
    expect(collectText(controls[0]?.props?.children)).toBe(
      '你的修改意见补充键盘操作。上一版方案仅支持鼠标。验收条件选择点击打开。',
    )
    expect(collectText(review)).toContain('上一版方案和修改意见')
    expect(collectText(review)).toContain('修订后的方案支持回车键。')
    expect(controls.slice(1).map(collectText)).toEqual(['要求修改', '批准修订后的方案'])
  })

  it('only offers revision for a complete but oversized plan', async () => {
    const handoff = {
      taskId: crypto.randomUUID(),
      issueId: crypto.randomUUID(),
      revision: 3,
      kind: 'spec_review' as const,
      specification: {
        runId: crypto.randomUUID(),
        digest: null,
        title: null,
        summary: 'Full details',
        sections: [],
        criteria: [{ heading: 'Checks', items: ['Last item'] }],
      },
    }
    const render = () =>
      collectText(FactoryHandoff({ scope: 'workspace', handoff, busy: false, onMutated: vi.fn() }))
    expect(render()).toBe('Full details验收条件ChecksLast item方案过大，无法批准。请缩小范围。要求修改')
    await i18n.changeLanguage('en')
    expect(render()).toBe(
      'Full detailsAcceptance criteriaChecksLast itemThis plan is too large to approve. Narrow its scope.Request changes',
    )
  })

  it('projects real review stage with working state and review verdict', () => {
    const serverFlow = makeServerFlow({
      stage: 'review',
      stages: ['triage', 'spec', 'implement', 'review'],
      workStatus: 'working',
      review: {
        verdict: 'passed',
        candidateId: crypto.randomUUID(),
        currentCandidateReviewed: true,
        summary: null,
      },
    })
    const flow = projectWarpFactory(serverFlow)
    expect(flow.outcome).toBe('pending')
    expect(flow.stage).toBe('review')
    expect(flow.stages).toEqual(['triage', 'spec', 'implement', 'review'])
    expect(flow.working).toBe(true)
    expect(flow.reviewVerdict).toBe('passed')
    expect(resolveFactoryHandoff(serverFlow, owningThread(serverFlow))).toBeNull()
  })

  it('projects answered, merged, and accepted completions accurately from actual stages', () => {
    const answeredFlow = makeServerFlow({
      stage: 'completed',
      stages: ['triage', 'completed'],
      workStatus: 'done',
      completion: 'answered',
    })
    const answered = projectWarpFactory(answeredFlow)
    expect(answered.outcome).toBe('answer')
    expect(answered.stage).toBe('completed')
    expect(answered.completion).toBe('answered')
    expect(factoryCompletionLabel('answered')).toBe('已回复')

    const mergedFlow = makeServerFlow({
      stage: 'completed',
      stages: ['triage', 'implement', 'review', 'handoff', 'completed'],
      workStatus: 'done',
      completion: 'merged',
      pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/99', state: 'merged' },
    })
    const merged = projectWarpFactory(mergedFlow)
    expect(merged.outcome).toBe('delivery')
    expect(merged.stage).toBe('completed')
    expect(merged.completion).toBe('merged')
    expect(merged.pullUrl).toBeUndefined()
    expect(merged.mergedUrl).toBe(mergedFlow.pullRequest?.url)
    expect(factoryCompletionLabel('merged')).toBe('已合并')

    const acceptedFlow = makeServerFlow({
      stage: 'completed',
      stages: ['triage', 'spec', 'implement', 'handoff', 'completed'],
      workStatus: 'done',
      completion: 'accepted',
    })
    const accepted = projectWarpFactory(acceptedFlow)
    expect(accepted.outcome).toBe('delivery')
    expect(accepted.completion).toBe('accepted')
    expect(factoryCompletionLabel('accepted')).toBe('已验收')
  })

  it('binds a live worker reply to the current issue, task revision and exact turn', () => {
    const runId = crypto.randomUUID()
    const prompt = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'needs_you',
      needsYou: { kind: 'question', since: '2026-12-25T07:05:00Z', runId },
    })
    const thread = { ...owningThread(prompt), latestRunId: runId }
    const row: InboxItem = {
      id: prompt.issueId!,
      type: 'task',
      title: 'Input',
      source: 'factory',
      runId,
      threadId: thread.threadId,
      factoryTaskId: prompt.id,
      factoryRevision: prompt.revision,
      factoryStage: prompt.stage,
      reason: 'needsReply',
      actions: ['open', 'reply'],
      snoozedUntil: null,
    }
    expect(resolveFactoryHandoff(prompt, thread)).toBeNull()
    expect(currentWorkerPrompt(row, prompt, thread)).toBe(runId)
    expect(currentWorkerPrompt(row, prompt, { ...thread, latestRunId: crypto.randomUUID() })).toBeUndefined()
    expect(currentWorkerPrompt(row, prompt, { ...thread, issueId: crypto.randomUUID() })).toBeUndefined()
    expect(
      currentWorkerPrompt({ ...row, factoryRevision: prompt.revision + 1 }, prompt, thread),
    ).toBeUndefined()
    expect(currentWorkerPrompt({ ...row, runId: crypto.randomUUID() }, prompt, thread)).toBeUndefined()
    expect(
      currentWorkerPrompt(
        row,
        { ...prompt, needsYou: { kind: 'question', since: '2026-12-25T07:05:00Z' } },
        thread,
      ),
    ).toBeUndefined()
  })

  it('resolves question, pr_review, and PR-less deliverable acceptance handoffs honestly while suppressing closed/blocked/failed CTAs', () => {
    const qFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'needs_you',
      needsYou: { kind: 'question', since: '2026-12-25T07:05:00Z' },
    })
    const qProj = projectWarpFactory(qFlow)
    expect(qProj.needsYou).toBe('等待回应')
    expect(qProj.needsYouKind).toBe('question')
    expect(resolveFactoryHandoff(qFlow, owningThread(qFlow))).toEqual({
      kind: 'question',
      taskId: qFlow.id,
      issueId: qFlow.issueId,
      revision: qFlow.revision,
    })

    const prFlow = makeServerFlow({
      stage: 'handoff',
      stages: ['triage', 'implement', 'review', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:10:00Z' },
      pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42', state: 'open' },
      review: {
        verdict: 'passed',
        candidateId: crypto.randomUUID(),
        currentCandidateReviewed: true,
        summary: null,
      },
    })
    const prProj = projectWarpFactory(prFlow)
    expect(prProj.needsYou).toBe('PR 待审')
    expect(prProj.pullUrl).toBe('https://github.com/aspectly-labs/Mikka-frontend/pull/42')
    expect(resolveFactoryHandoff(prFlow, owningThread(prFlow))).toMatchObject({
      kind: 'pr_review',
      revision: prFlow.revision,
      pullUrl: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42',
      candidateId: prFlow.review?.candidateId,
      draft: false,
      reviewVerdict: 'passed',
    })

    const taskId = crypto.randomUUID()
    const issueId = crypto.randomUUID()
    const deliverableFlow = makeServerFlow({
      id: taskId,
      issueId,
      revision: 4,
      stage: 'handoff',
      stages: ['triage', 'implement', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:12:00Z' },
      pullRequest: null,
      acceptance: {
        artifactId: crypto.randomUUID(),
        version: 1,
        runId: crypto.randomUUID(),
        candidateId: crypto.randomUUID(),
        counts: {},
        media: [],
      },
    })
    const delProj = projectWarpFactory(deliverableFlow)
    expect(delProj.needsYou).toBe('等待你处理')
    expect(delProj.pullUrl).toBeUndefined()
    expect(resolveFactoryHandoff(deliverableFlow, owningThread(deliverableFlow))).toEqual({
      kind: 'pr_review',
      taskId,
      issueId,
      revision: 4,
      pullUrl: null,
      candidateId: deliverableFlow.acceptance?.candidateId,
      draft: false,
      reviewVerdict: undefined,
    })

    // Real backend GET /api/factory/tasks/:taskId/flow omits candidate/approval and may have acceptance: null & pullRequest: null.
    const realMinimalDeliverableFlow = makeServerFlow({
      revision: 6,
      stage: 'handoff',
      stages: ['triage', 'implement', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:13:00Z' },
      pullRequest: null,
      acceptance: null,
    })
    const minimalDelProj = projectWarpFactory(realMinimalDeliverableFlow)
    expect(minimalDelProj.needsYou).toBe('等待你处理')
    expect(minimalDelProj.pullUrl).toBeUndefined()
    expect(
      resolveFactoryHandoff(realMinimalDeliverableFlow, owningThread(realMinimalDeliverableFlow)),
    ).toEqual({
      kind: 'pr_review',
      taskId: realMinimalDeliverableFlow.id,
      issueId: realMinimalDeliverableFlow.issueId,
      revision: 6,
      pullUrl: null,
      candidateId: null,
      draft: false,
      reviewVerdict: undefined,
    })

    const closedPrFlow = makeServerFlow({
      stage: 'handoff',
      stages: ['triage', 'implement', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:14:00Z' },
      pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/43', state: 'closed' },
    })
    const closedPrProj = projectWarpFactory(closedPrFlow)
    expect(closedPrProj.needsYou).toBe('PR 已关闭')
    expect(closedPrProj.pullUrl).toBeUndefined()
    expect(resolveFactoryHandoff(closedPrFlow, owningThread(closedPrFlow))).toBeNull()

    const blockedFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'blocked',
      needsYou: { kind: 'blocked', since: '2026-12-25T07:15:00Z' },
    })
    const blockedProj = projectWarpFactory(blockedFlow)
    expect(blockedProj.needsYou).toBe('已阻塞')
    expect(resolveFactoryHandoff(blockedFlow, owningThread(blockedFlow))).toBeNull()

    const failedFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'needs_you',
      needsYou: { kind: 'failed', since: '2026-12-25T07:16:00Z' },
    })
    const failedProj = projectWarpFactory(failedFlow)
    expect(failedProj.needsYou).toBe('执行失败')
    expect(resolveFactoryHandoff(failedFlow, owningThread(failedFlow))).toBeNull()
  })
})

describe('ThreadHeader rendering & useThreadFactory', () => {
  it('renders a single 44px breadcrumb header with subtle outline Review PR link only when pullUrl exists and inline trailing control', async () => {
    await i18n.changeLanguage('en')
    const marker = {
      $$typeof: Symbol.for('react.transitional.element'),
      type: 'span',
      props: { 'data-slot': 'inline-toggle', children: null },
    } as unknown as import('react').ReactNode
    const handoffFlow = makeServerFlow({
      stage: 'handoff',
      stages: ['triage', 'spec', 'implement', 'review', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:10:00Z' },
      pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42', state: 'open' },
    })
    const tree = ThreadHeader({
      contextName: 'Acme Engineering',
      threadName: 'Fix reconnect listener timing',
      flow: projectWarpFactory(handoffFlow),
      trailing: marker,
    })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const root = elements.find((el) => el.props?.['data-slot'] === 'thread-header')
    expect(root?.type).toBe('header')
    expect(root?.props?.['data-outcome']).toBe('pending')
    expect(root?.props?.['data-stage']).toBe('handoff')
    expect(root?.props?.['data-source']).toBe('server')
    expect(String(root?.props?.className)).toContain('h-11')
    expect(String(root?.props?.className)).toContain('border-b')

    const text = collectText(tree)
    expect(text).toContain('Acme Engineering')
    expect(text).toContain('Threads')
    expect(text).toContain('Fix reconnect listener timing')
    expect(text).not.toContain('Triage')
    expect(text).not.toContain('Plan')

    const prLink = elements.find((el) => el.type === 'a')
    expect(prLink?.props?.href).toBe('https://github.com/aspectly-labs/Mikka-frontend/pull/42')
    expect(prLink?.props?.['data-variant']).toBe('outline')
    expect(collectText(prLink)).toBe('Review PR')
    expect(elements.filter((el) => el.props?.['data-slot'] === 'inline-toggle')).toHaveLength(1)
    const inline = ThreadHeader({ flow: projectWarpFactory(handoffFlow), reviewing: true, trailing: marker })
    expect(collectText(inline)).not.toContain('Review PR')

    const noPrTree = ThreadHeader({
      contextName: 'Acme Engineering',
      threadName: 'Quick question',
      flow: projectWarpFactory(answered),
      trailing: marker,
    })
    const noPrElements: ElementNode[] = []
    walkTree(noPrTree, (el) => noPrElements.push(el))
    expect(noPrElements.filter((el) => el.type === 'a')).toHaveLength(0)
    expect(
      noPrElements.find((el) => el.props?.['data-slot'] === 'thread-header')?.props?.['data-outcome'],
    ).toBe('answer')
  })

  it('uses a native turn’s attached status without opening a Task question or approval endpoint', () => {
    const thread: import('@mikka/client').Detail['thread'] = {
      ...owningThread(makeServerFlow()),
      id: crypto.randomUUID(),
      latestRunId: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      issueId: null,
      factoryTaskId: crypto.randomUUID(),
      prompt: 'A question',
      status: 'succeeded',
      stopping: false,
      replyAvailable: true,
      detail: { name: 'Question' },
      factoryFlow: {
        stage: 'completed',
        stages: ['triage', 'completed'],
        workStatus: 'done',
        completion: 'answered',
      },
    }
    const native = useThreadFactory('scope', thread, 'screen')
    expect(lastQueryOptions.current?.enabled).toBe(false)
    expect(native.serverFlow).toBeNull()
    expect(native.flow.stage).toBe('completed')
  })

  it('does not show another thread, task, issue or revision while queries change', () => {
    const flow = makeServerFlow({ threadId: crypto.randomUUID(), botId: crypto.randomUUID() })
    const thread = {
      ...owningThread(flow),
      id: crypto.randomUUID(),
      latestRunId: crypto.randomUUID(),
      prompt: 'Question',
      status: 'running',
      stopping: false,
      replyAvailable: true,
      detail: { name: 'Thread' },
    }
    try {
      for (const key of ['threadId', 'id', 'issueId'] as const) {
        const stale = { ...flow, [key]: crypto.randomUUID() }
        queryOverride.current = { data: stale, error: null, refetch: vi.fn() }
        expect(useThreadFactory('scope', thread, 'screen').serverFlow).toBeNull()
      }
      for (const task of [
        { ...flow, id: crypto.randomUUID() },
        { ...flow, issueId: null },
        { ...flow, threadId: crypto.randomUUID() },
        { ...flow, botId: crypto.randomUUID() },
        { ...flow, revision: flow.revision - 1 },
      ]) {
        queryOverride.current = { data: { task }, error: null, refetch: vi.fn() }
        expect(useFactoryActivity('scope', flow).data).toBeNull()
      }
      queryOverride.current = { data: { task: flow }, error: null, refetch: vi.fn() }
      expect(useFactoryActivity('scope', null).data).toBeNull()
      expect(useFactoryActivity('scope', flow).data?.task).toBe(flow)
    } finally {
      queryOverride.current = null
    }
  })

  it('useThreadFactory keeps HTTP 404 clean (null, no error) and surfaces 500/401 via flowError with working refetchFlow', async () => {
    const { ApiError } = await import('@mikka/client')
    const taskId = crypto.randomUUID()
    const thread = {
      id: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      issueId: crypto.randomUUID(),
      factoryTaskId: taskId,
      latestRunId: crypto.randomUUID(),
      prompt: 'test',
      status: 'running',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: 'Work' },
    }

    // 1. Exercise real api.factoryFlow queryFn on HTTP 404 -> returns null (no thrown error).
    const refetch404 = vi.fn()
    queryOverride.current = { data: null, error: null, refetch: refetch404 }
    const res404 = useThreadFactory('scope', thread, 'screen')
    expect(lastQueryOptions.current?.enabled).toBe(true)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404 })),
    )
    await expect(
      lastQueryOptions.current!.queryFn!({ signal: new AbortController().signal }),
    ).resolves.toBeNull()
    expect(res404.flowError).toBeNull()
    expect(res404.serverFlow).toBeNull()
    expect(res404.flow.source).toBe('unavailable')

    // 2. Exercise real api.factoryFlow queryFn on HTTP 500 and 401 -> throws ApiError, hook exposes flowError and nulls serverFlow.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 500, headers: { 'x-request-id': 'req_500' } })),
    )
    const err500 = await lastQueryOptions.current!.queryFn!({ signal: new AbortController().signal }).catch(
      (e) => e,
    )
    expect(err500).toBeInstanceOf(ApiError)
    const refetch500 = vi.fn()
    queryOverride.current = { data: makeServerFlow(), error: err500, refetch: refetch500 }
    const res500 = useThreadFactory('scope', thread, 'screen')
    expect(res500.flowError).toBe(err500)
    expect(res500.serverFlow).toBeNull()
    res500.refetchFlow()
    expect(refetch500).toHaveBeenCalledTimes(1)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 401 })),
    )
    const err401 = await lastQueryOptions.current!.queryFn!({ signal: new AbortController().signal }).catch(
      (e) => e,
    )
    expect(err401).toBeInstanceOf(ApiError)
    queryOverride.current = { data: undefined, error: err401, refetch: vi.fn() }
    const res401 = useThreadFactory('scope', thread, 'screen')
    expect(res401.flowError).toBe(err401)
    expect(res401.serverFlow).toBeNull()

    queryOverride.current = null
    vi.unstubAllGlobals()
  })
})

describe('projectWorkerRuns & WorkerRunTimeline', () => {
  it('shows only confirmed delivery receipts, even when there is no worker activity', () => {
    const url = 'https://github.com/owner/repo/pull/42'
    const render = (input: Partial<FactoryFlowData>) => {
      const flow = projectWarpFactory(makeServerFlow({ stage: 'completed', workStatus: 'done', ...input }))
      return WorkerRunTimeline({ scope: 'scope', runs: [], onSelectStep: vi.fn(), flow })
    }
    const pullRequest = { url, state: 'merged' }
    expect(render({ completion: 'answered' })).toBeNull()
    expect(render({ pullRequest })).toBeNull()
    expect(render({ stage: 'handoff', pullRequest, completion: 'merged' })).toBeNull()
    expect(render({ stage: 'cancelled', completion: 'accepted' })).toBeNull()
    expect(collectText(render({ completion: 'accepted' }))).toBe('已验收')
    expect(collectText(render({ completion: 'delivered' }))).toBe('已交付')
    expect(collectText(render({ completion: 'merged', pullRequest }))).toBe('已合并PR #42')
    expect(
      collectText(
        render({ completion: 'merged', pullRequest: { ...pullRequest, url: 'https://example.com/pull/42' } }),
      ),
    ).toBe('已合并')
    for (const mergeIssue of ['different_head', 'unverified_head'] as const)
      expect(render({ completion: 'merged', pullRequest: { ...pullRequest, mergeIssue } })).toBeNull()
  })

  it('keeps failed handoffs and separate worker summaries while grouping approvals and report versions', () => {
    const url = 'https://github.com/owner/repo/pull/12'
    const report = {
      artifactId: 'report',
      version: 2,
      runId: 'run',
      candidateId: 'candidate',
      counts: {},
      media: [],
    }
    const base = {
      stage: 'handoff' as const,
      role: null,
      runId: null,
      title: null,
      agentName: null,
      harnessId: null,
      harness: null,
      model: null,
      startedAt: null,
      endedAt: null,
      durationMs: null,
      artifacts: [],
      status: 'passed',
      tone: 'success' as const,
    }
    const step = {
      ...base,
      id: 'worker',
      position: 1,
      stage: 'implement' as const,
      role: 'implement' as const,
      title: 'Updated notes',
      runId: report.runId,
      artifacts: [
        { id: 'v2', kind: 'acceptance' as const, artifactId: 'report', title: 'Test results', version: 2 },
        { id: 'v1', kind: 'document' as const, artifactId: 'report', title: 'Test results', version: 1 },
        { id: 'pr', kind: 'pull_request' as const, title: 'Updated notes', url },
      ],
    }
    const runs = [
      step,
      { ...base, id: 'rejected', position: 2, status: 'failed', tone: 'destructive' as const },
      {
        ...base,
        id: 'fix',
        position: 3,
        stage: 'implement' as const,
        role: 'fix' as const,
        runId: 'fix',
        title: 'Revised settings',
      },
      { ...base, id: 'approval', position: 4 },
      { ...base, id: 'publish', position: 5 },
    ]
    const render = (input: Partial<FactoryFlowData>) =>
      collectText(
        WorkerRunTimeline({
          scope: 'scope',
          runs,
          onSelectStep: vi.fn(),
          flow: projectWarpFactory(makeServerFlow(input)),
          messages: [
            { from: 'coordinator', text: 'Updated notes' },
            { from: 'person', text: 'Revised settings' },
          ],
        }),
      )
    const merged = render({
      stage: 'completed',
      workStatus: 'done',
      completion: 'merged',
      pullRequest: { url, state: 'merged' },
      acceptance: report,
    })
    expect(merged).toContain('修复员Revised settings')
    expect(merged).toContain('交给你失败')
    expect(merged).not.toMatch(/交给你已通过|Updated notes|v1/)
    expect(merged).toContain('Test resultsv2')
    expect(merged.match(/已合并/g)).toHaveLength(1)
    expect(step.artifacts).toHaveLength(3)
    const pending = render({ stage: 'handoff', pullRequest: { url, state: 'open' } })
    expect(pending).toContain('Test resultsv2')
    expect(pending).not.toMatch(/已合并|Updated notes|v1/)
    expect(render({ acceptance: { ...report, version: 3 } })).not.toContain('Test results')
  })

  it('uses the Blueprint role before the configured name, including repairs of an implementation', async () => {
    const names = () =>
      (['plan', 'implement', 'review', 'fix'] as const).map((role) =>
        workerDisplayName({
          role,
          stage: role === 'plan' ? 'spec' : role === 'review' ? 'review' : 'implement',
          agentName: 'Default Agent',
        }),
      )
    expect(names()).toEqual(['规划员', '实现员', '审阅员', '修复员'])
    await i18n.changeLanguage('en')
    expect(names()).toEqual(['Planner', 'Implementer', 'Reviewer', 'Fixer'])
    expect(workerDisplayName({ role: null, stage: 'triage', agentName: 'Coordinator' })).toBe('Coordinator')
    expect(workerDisplayName({ role: null, stage: 'handoff', agentName: null })).toBe('Handoff')
  })

  it('merges attempts, agents, and artifacts in position order with formatted harnesses, durations, and strict URL validation', async () => {
    const activity: import('@mikka/client').FactoryActivityData = {
      version: 1,
      observedAt: '2026-12-28T10:05:30Z',
      liveWorkspaceId: crypto.randomUUID(),
      task: {
        ...makeServerFlow({
          stage: 'implement',
          stages: ['triage', 'spec', 'implement'],
          workStatus: 'working',
        }),
        status: 'running',
        createdAt: '2026-12-28T10:00:00Z',
        startedAt: '2026-12-28T10:00:00Z',
        endedAt: null,
        endedAtSource: null,
      },
      timeline: {
        attempts: [
          {
            id: 'att-2',
            runId: 'run-2',
            candidateId: null,
            position: 2,
            stage: 'implement',
            role: 'implement',
            title: 'The person approved the completed specification',
            revisionOf: null,
            status: 'running',
            artifactIds: ['doc-1'],
            plan: null,
            createdAt: '2026-12-28T10:04:00Z',
            startedAt: '2026-12-28T10:04:00Z',
            endedAt: null,
          },
          {
            id: 'att-1',
            runId: 'run-1',
            candidateId: null,
            position: 1,
            stage: 'spec',
            role: 'plan',
            title: 'Draft implementation plan',
            revisionOf: null,
            status: 'passed',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-28T10:00:00Z',
            startedAt: '2026-12-28T10:00:00Z',
            endedAt: '2026-12-28T10:00:45Z',
          },
        ],
        computers: [],
        waits: [],
      },
      agents: [
        {
          attemptId: 'att-1',
          runId: 'run-1',
          candidateId: null,
          stage: 'spec',
          role: 'plan',
          title: null,
          revisionOf: null,
          artifactIds: [],
          plan: null,
          status: 'passed',
          createdAt: '2026-12-28T10:00:00Z',
          startedAt: '2026-12-28T10:00:00Z',
          endedAt: '2026-12-28T10:00:45Z',
          agentId: 'ag-1',
          name: 'Design team',
          harness: 'claude_code',
          model: 'claude-sonnet-4-6',
          machine: null,
        },
        {
          attemptId: 'att-2',
          runId: 'run-2',
          candidateId: null,
          stage: 'implement',
          role: 'implement',
          title: null,
          revisionOf: null,
          artifactIds: [],
          plan: null,
          status: 'running',
          createdAt: '2026-12-28T10:04:00Z',
          startedAt: '2026-12-28T10:04:00Z',
          endedAt: null,
          agentId: 'ag-2',
          name: 'Default Agent',
          harness: 'codex',
          model: 'gpt-5.3-codex',
          machine: null,
        },
      ],
      artifacts: [
        {
          id: 'doc-1',
          artifactId: 'art-plan',
          kind: 'plan',
          format: 'markdown',
          title: 'Architecture Plan',
          runId: 'run-1',
          attemptId: 'att-1',
          candidateId: null,
          version: 1,
          size: 512,
          createdAt: '2026-12-28T10:00:40Z',
          url: 'https://example.test/artifacts/art-plan',
          downloadUrl: 'https://example.test/artifacts/art-plan/download',
        },
        {
          id: 'pr-1',
          kind: 'pull_request',
          title: 'PR #42',
          url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42',
          state: 'open',
          runId: 'run-2',
          attemptId: 'att-2',
          candidateId: null,
          createdAt: '2026-12-28T10:05:00Z',
        },
        {
          id: 'pr-non-github',
          kind: 'pull_request',
          title: 'Spoofed PR link',
          url: 'https://evil.example/not-a-pr',
          state: 'open',
          runId: 'run-2',
          attemptId: 'att-2',
          candidateId: null,
          createdAt: '2026-12-28T10:05:10Z',
        },
        {
          id: 'img-cred',
          captureId: 'cap-1',
          kind: 'image',
          contentType: 'image/png',
          source: 'browser',
          title: 'Credentialed screenshot',
          size: 128,
          durationMs: null,
          createdAt: '2026-12-28T10:05:15Z',
          runId: 'run-2',
          attemptId: 'att-2',
          url: 'https://user:secret@example.test/shot.png',
          posterUrl: null,
        },
      ],
      events: [],
    }

    expect(projectWorkerRuns(null)).toEqual([])
    const runs = projectWorkerRuns(activity)
    expect(runs).toHaveLength(2)
    expect(runs[0]).toMatchObject({
      id: 'att-1',
      position: 1,
      title: 'Draft implementation plan',
      agentName: 'Design team',
      harnessId: 'claude_code',
      harness: 'Claude Code',
      model: 'claude-sonnet-4-6',
      status: 'passed',
      tone: 'success',
      durationMs: 45_000,
      artifacts: [
        { id: 'doc-1', artifactId: 'art-plan', kind: 'plan', title: 'Architecture Plan', version: 1 },
      ],
    })
    expect(runs[1]).toMatchObject({
      id: 'att-2',
      position: 2,
      title: null,
      agentName: 'Default Agent',
      harnessId: 'codex',
      harness: 'Codex',
      model: 'gpt-5.3-codex',
      status: 'running',
      tone: 'working',
      durationMs: 90_000,
    })
    expect(runs[1].artifacts.map((a) => [a.id, a.artifactId, a.url])).toEqual([
      ['doc-1', 'art-plan', undefined],
      ['pr-1', undefined, 'https://github.com/aspectly-labs/Mikka-frontend/pull/42'],
      ['pr-non-github', undefined, undefined],
      ['img-cred', undefined, undefined],
    ])

    expect(formatWorkerDuration(null)).toBeNull()
    expect(formatWorkerDuration(500)).toBe('<1s')
    expect(formatWorkerDuration(45_000)).toBe('45s')
    expect(formatWorkerDuration(90_000)).toBe('1m 30s')
    expect(formatWorkerDuration(3_720_000)).toBe('1h 2m')

    const onSelectStep = vi.fn()
    expect(WorkerRunTimeline({ scope: 'scope', runs: [], onSelectStep })).toBeNull()

    await i18n.changeLanguage('en')
    const enRuns = projectWorkerRuns(activity)
    const tree = WorkerRunTimeline({ scope: 'scope', runs: enRuns, onSelectStep })
    const allText = collectText(tree)
    expect(allText).not.toMatch(/Launched|Worker runs|Worked for|elapsed|1m 30s/)
    expect(allText).toContain('Completed in 45s')
    expect(allText.match(/45s/g)).toHaveLength(1)
    expect(allText).toContain('Planner')
    expect(allText).toContain('Implementer')
    expect(allText).toContain('In progress')
    expect(allText).not.toMatch(/Design team|Default Agent|approved the completed specification/)
    expect(allText).not.toContain('Draft implementation plan')
    expect(projectWorkerStepDetail(activity, 'att-1')).toMatchObject({
      workerTitle: 'Planner',
      agentName: 'Design team',
      title: 'Draft implementation plan',
    })
    expect(projectWorkerStepDetail(activity, 'att-2')?.title).toBeNull()
    const marks: ElementNode[] = []
    const triggers: ElementNode[] = []
    walkTree(tree, (el) => {
      if (el.props?.['data-slot'] === 'worker-mark') marks.push(el)
      if (el.props?.trigger) triggers.push(el)
    })
    expect(marks.map((el) => [el.props?.['data-icon'], el.props?.['data-motion']])).toEqual([
      ['lines', undefined],
      ['chevrons', 'working'],
    ])
    expect(triggers).toHaveLength(0)
    expect(allText).toContain('Claude Code · claude-sonnet-4-6')
    expect(allText).toContain('Codex · gpt-5.3-codex')
    expect(allText).toMatch(/Architecture Plan\s*v1/)
    expect(allText).not.toMatch(/Spoofed PR link|Credentialed screenshot/)
    expect(allText).toContain('PR #42')
    const unstarted = projectWorkerRuns({
      ...activity,
      agents: [],
      timeline: {
        ...activity.timeline,
        attempts: [
          {
            ...activity.timeline.attempts[0],
            role: null,
            stage: 'handoff',
            runId: null,
            startedAt: null,
            status: 'pending',
          },
        ],
      },
    })
    expect(unstarted[0].durationMs).toBeNull()
    const waitingText = collectText(WorkerRunTimeline({ scope: 'scope', runs: unstarted, onSelectStep }))
    expect(waitingText).toContain('Pending')
    expect(waitingText).not.toMatch(/Launched|Working…|elapsed/)
    const queued = projectWorkerRuns({
      ...activity,
      agents: activity.agents.map((agent) => ({ ...agent, status: 'queued', startedAt: null })),
      timeline: {
        ...activity.timeline,
        attempts: [{ ...activity.timeline.attempts[0], startedAt: null }],
      },
    })
    expect(queued[0]).toMatchObject({ status: 'queued', tone: 'neutral', durationMs: null })
    expect(allText).not.toMatch(/[\u4e00-\u9fff]/)
  })
})

describe('Inbox attention classification helpers', () => {
  it('classifies hydrated attentionKind/needsYouKind and legacy reasons matching Phase 1B contract', () => {
    expect(
      resolveInboxAttentionKind({ needsYouKind: 'spec_review', factoryStage: 'spec', reason: 'review' }),
    ).toBe('spec_review')
    expect(
      resolveInboxAttentionKind({
        attentionKind: 'answered_question',
        needsYouKind: null,
        factoryStage: null,
        reason: null,
      }),
    ).toBe('answered_question')
    expect(
      resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: null, reason: 'needsReply' }),
    ).toBe('question')
    expect(
      resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: null, reason: 'confirm' }),
    ).toBe('question')
    expect(
      resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: 'spec', reason: 'review' }),
    ).toBe('spec_review')
    expect(
      resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: 'handoff', reason: 'review' }),
    ).toBe('pr_review')
    expect(resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: null, reason: 'quota' })).toBe(
      'blocked',
    )
    expect(resolveInboxAttentionKind({ needsYouKind: undefined, factoryStage: null, reason: 'failed' })).toBe(
      'failed',
    )
    expect(resolveInboxAttentionKind({ needsYouKind: null, factoryStage: null, reason: null })).toBeNull()
  })

  it('formats concise relative timestamps, stable item keys, and primary decision actions for Master-Detail Inbox', async () => {
    const base = Date.parse('2026-12-28T12:00:00Z')
    await i18n.changeLanguage('en')
    expect(formatRelativeInboxTime('2026-12-28T11:59:40Z', 'en', base)).toBe('Now')
    expect(formatRelativeInboxTime('2026-12-28T11:59:40Z', 'zh-CN', base)).toBe('刚刚')
    expect(formatRelativeInboxTime('2026-12-28T11:56:00Z', 'en', base)).toBe('4m')
    expect(formatRelativeInboxTime('2026-12-28T09:00:00Z', 'en', base)).toBe('3h')
    expect(formatRelativeInboxTime('2026-12-26T12:00:00Z', 'en', base)).toBe('2d')
    expect(formatRelativeInboxTime('2026-12-28T11:56:00Z', 'zh-CN', base)).toBe('4分钟前')
    expect(inboxItemKey({ id: 't1', type: 'task' })).toBe('task:t1')
    expect(
      inboxItemKey({
        id: 't1',
        type: 'task',
        completion: { id: 'r1', at: '2026-12-28T12:00:00Z', action: 'dismissed', runId: null },
      }),
    ).toBe('r1')
    expect(
      resolveInboxPrimaryAction(
        {
          id: 't1',
          type: 'task',
          title: 'Plan',
          source: 'factory',
          runId: null,
          reason: 'review',
          snoozedUntil: null,
          factoryTaskId: 't1',
          factoryRevision: 2,
          needsYouKind: 'spec_review',
          actions: ['open', 'snooze'],
        },
        'open',
      ),
    ).toBe('open')
    expect(
      resolveInboxPrimaryAction(
        {
          id: 't2',
          type: 'task',
          title: 'Done item',
          source: 'factory',
          runId: null,
          reason: null,
          snoozedUntil: null,
          actions: ['open', 'reopen'],
        },
        'done',
      ),
    ).toBe('reopen')
    expect(
      resolveInboxPrimaryAction(
        {
          id: 't3',
          type: 'task',
          title: 'Done without open action',
          source: 'factory',
          runId: 'run-1',
          threadId: 'thread-1',
          reason: null,
          snoozedUntil: null,
          actions: [],
        },
        'done',
      ),
    ).toBeNull()
  })

  it('renders ThreadStatusStrip with elapsed stage progress and clickable worker chip', async () => {
    await i18n.changeLanguage('en')
    const onSelectStep = vi.fn()
    const step = {
      id: 'att-run',
      position: 1,
      runId: 'run-1',
      stage: 'implement' as const,
      role: 'implement' as const,
      title: 'Add saved carts',
      agentName: 'Default Agent',
      harnessId: 'claude_code',
      harness: 'Claude Code',
      model: 'claude-opus-4-5',
      status: 'running',
      tone: 'working' as const,
      startedAt: '2026-12-28T10:00:00Z',
      endedAt: null,
      durationMs: 135_000,
      artifacts: [],
    }
    expect(workerDisplayName(step)).toBe('Implementer')
    const tree = ThreadStatusStrip({
      stage: 'implement',
      stopping: false,
      activeStep: step,
      onSelectStep,
    }) as ElementNode
    expect(collectText(tree)).toContain('Implement in progress · 2m 15s elapsed')
    expect(collectText(tree)).toContain('Implementer')
    expect(collectText(tree)).not.toContain('Default Agent')
    const buttons: ElementNode[] = []
    walkTree(tree, (el) => {
      if (typeof el.type === 'function' && (el.type as { name?: string }).name === 'Button') buttons.push(el)
    })
    expect(buttons).toHaveLength(1)
    ;(buttons[0].props!.onClick as () => void)()
    expect(onSelectStep).toHaveBeenCalledWith('att-run')
  })

  it('never projects completed steps or completed stages as active in-progress status in ThreadStatusStrip', async () => {
    await i18n.changeLanguage('en')
    const passedImplement = {
      id: 'att-done',
      position: 1,
      runId: 'run-1',
      stage: 'implement' as const,
      role: 'implement' as const,
      title: 'Implement retry queue',
      agentName: null,
      harnessId: 'claude_code',
      harness: 'Claude Code',
      model: 'claude-opus-4-5',
      status: 'passed',
      tone: 'success' as const,
      startedAt: '2026-12-28T10:00:00Z',
      endedAt: '2026-12-28T10:02:14Z',
      durationMs: 134_000,
      artifacts: [],
    }
    const runningReview = {
      ...passedImplement,
      id: 'att-rev',
      position: 2,
      stage: 'review' as const,
      role: 'review' as const,
      status: 'running',
      tone: 'working' as const,
      endedAt: null,
      durationMs: 30_000,
    }

    expect(resolveActiveThreadStatus('completed', [runningReview])).toEqual({ stage: null, activeStep: null })
    expect(resolveActiveThreadStatus('implement', [runningReview]).activeStep).toBeNull()
    expect(
      resolveActiveThreadStatus('review', [runningReview, { ...runningReview, tone: 'success' }]).activeStep,
    ).toBeNull()
    // Same stage already completed: suppress contradictory "Implement in progress · 2m 14s elapsed"
    const sameStageDone = resolveActiveThreadStatus('implement', [passedImplement])
    expect(sameStageDone).toEqual({ stage: null, activeStep: null })
    const genericStrip = ThreadStatusStrip({
      stage: sameStageDone.stage,
      stopping: false,
      activeStep: sameStageDone.activeStep,
      onSelectStep: vi.fn(),
    }) as ElementNode
    expect(collectText(genericStrip)).toContain('Working…')
    expect(collectText(genericStrip)).not.toContain('Implement in progress')
    expect(collectText(genericStrip)).not.toContain('2m 14s')
    expect(collectText(genericStrip)).not.toContain('Implementer')

    // Next stage active without a started worker yet: show stage without stealing prior step duration/chip
    const nextStagePending = resolveActiveThreadStatus('review', [passedImplement])
    expect(nextStagePending).toEqual({ stage: 'review', activeStep: null })
    const reviewStrip = ThreadStatusStrip({
      stage: nextStagePending.stage,
      stopping: false,
      activeStep: nextStagePending.activeStep,
      onSelectStep: vi.fn(),
    }) as ElementNode
    expect(collectText(reviewStrip)).toContain('Review in progress')
    expect(collectText(reviewStrip)).not.toContain('2m 14s')
    expect(collectText(reviewStrip)).not.toContain('Implementer')

    // Terminal flow stage while thread is finishing never says "Completed in progress"
    expect(resolveActiveThreadStatus('completed', [passedImplement])).toEqual({
      stage: null,
      activeStep: null,
    })
    expect(resolveActiveThreadStatus('cancelled', [])).toEqual({ stage: null, activeStep: null })

    // Genuine running worker attaches its elapsed duration and clickable chip
    expect(resolveActiveThreadStatus('review', [passedImplement, runningReview])).toEqual({
      stage: 'review',
      activeStep: runningReview,
    })
    expect(resolveActiveThreadStatus(null, [passedImplement, runningReview])).toEqual({
      stage: 'review',
      activeStep: runningReview,
    })
  })
})

describe('projectWorkerStepDetail & clickable WorkerRunTimeline', () => {
  it('renders clickable row Buttons with aria-pressed and invokes onSelectStep when provided', async () => {
    await i18n.changeLanguage('en')
    const onSelectStep = vi.fn()
    const runs = [
      {
        id: 'att-1',
        position: 1,
        runId: 'run-1',
        stage: 'spec' as const,
        role: 'plan' as const,
        title: 'Draft architecture plan',
        agentName: 'Planner',
        harnessId: 'claude_code',
        harness: 'Claude Code',
        model: 'claude-sonnet-4-6',
        status: 'passed',
        tone: 'success' as const,
        startedAt: '2026-12-28T10:00:00Z',
        endedAt: '2026-12-28T10:00:45Z',
        durationMs: 45_000,
        artifacts: [],
      },
      {
        id: 'att-2',
        position: 2,
        runId: 'run-2',
        stage: 'implement' as const,
        role: 'implement' as const,
        title: 'Implement split pane',
        agentName: 'Coder',
        harnessId: 'codex',
        harness: 'Codex',
        model: 'gpt-5.3-codex',
        status: 'running',
        tone: 'working' as const,
        startedAt: '2026-12-28T10:04:00Z',
        endedAt: null,
        durationMs: 135_000,
        artifacts: [],
      },
    ]
    const tree = WorkerRunTimeline({
      scope: 'scope',
      runs,
      selectedStepId: 'att-2',
      onSelectStep,
    }) as ElementNode
    const buttons: ElementNode[] = []
    walkTree(tree, (el) => {
      if (typeof el.type === 'function' && (el.type as { name?: string }).name === 'Button') {
        buttons.push(el)
      }
    })
    expect(buttons).toHaveLength(2)
    expect(buttons[0].props?.variant).toBe('row')
    expect(buttons[0].props?.['aria-pressed']).toBe(false)
    expect(buttons[1].props?.variant).toBe('row')
    expect(buttons[1].props?.['aria-pressed']).toBe(true)
    ;(buttons[0].props!.onClick as () => void)()
    expect(onSelectStep).toHaveBeenCalledWith('att-1')
  })

  it('pairs WorkerStepDetail with its run even when two attempts overlap', async () => {
    await i18n.changeLanguage('en')
    const run1 = crypto.randomUUID()
    const run2 = crypto.randomUUID()
    const candId = crypto.randomUUID()
    const activity: import('@mikka/client').FactoryActivityData = {
      version: 1,
      observedAt: '2026-12-28T10:10:00Z',
      liveWorkspaceId: crypto.randomUUID(),
      task: {
        ...makeServerFlow({
          stage: 'review',
          stages: ['triage', 'implement', 'review'],
          workStatus: 'needs_you',
          review: {
            verdict: 'changes_requested',
            candidateId: candId,
            currentCandidateReviewed: true,
            summary: null,
          },
        }),
        status: 'failed',
        createdAt: '2026-12-28T10:00:00Z',
        startedAt: '2026-12-28T10:00:00Z',
        endedAt: null,
        endedAtSource: null,
      },
      timeline: {
        attempts: [
          {
            id: 'att-1',
            runId: run1,
            candidateId: candId,
            position: 1,
            stage: 'implement',
            role: 'implement',
            title: 'Implement step',
            revisionOf: null,
            status: 'passed',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-28T10:00:00Z',
            startedAt: '2026-12-28T10:00:00Z',
            endedAt: '2026-12-28T10:02:00Z',
          },
          {
            id: 'att-2',
            runId: run2,
            candidateId: candId,
            position: 2,
            stage: 'review',
            role: 'review',
            title: 'Automated review',
            revisionOf: null,
            status: 'failed',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-28T10:03:00Z',
            startedAt: '2026-12-28T10:03:00Z',
            endedAt: '2026-12-28T10:05:15Z',
          },
        ],
        computers: [],
        waits: [
          {
            id: 'wait-1',
            kind: 'failed',
            attemptId: 'att-2',
            runId: run2,
            startedAt: '2026-12-28T10:05:15Z',
            endedAt: null,
            durationMs: 120_000,
          },
        ],
      },
      agents: [
        {
          attemptId: 'att-2',
          runId: run2,
          candidateId: candId,
          stage: 'review',
          role: 'review',
          title: null,
          revisionOf: null,
          artifactIds: [],
          plan: null,
          status: 'failed',
          createdAt: '2026-12-28T10:03:00Z',
          startedAt: '2026-12-28T10:03:00Z',
          endedAt: '2026-12-28T10:05:15Z',
          agentId: 'ag-rev',
          name: 'Reviewer',
          harness: 'claude_code',
          model: 'claude-opus-4-5',
          machine: { id: 'machine-1', name: 'Mikka Cloud · Node 24', kind: 'cloud' },
        },
      ],
      artifacts: [
        {
          id: 'doc-rev',
          artifactId: 'art-rev-1',
          kind: 'acceptance',
          format: 'markdown',
          title: 'Review Report',
          runId: run2,
          attemptId: 'att-2',
          candidateId: candId,
          version: 1,
          size: 256,
          createdAt: '2026-12-28T10:05:00Z',
          url: 'https://example.test/art-rev-1',
          downloadUrl: 'https://example.test/art-rev-1/dl',
        },
        {
          id: 'pr-valid',
          kind: 'pull_request',
          title: 'PR #64',
          url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/64',
          state: 'open',
          runId: run2,
          attemptId: 'att-2',
          candidateId: candId,
          createdAt: '2026-12-28T10:05:10Z',
        },
        {
          id: 'pr-spoof',
          kind: 'pull_request',
          title: 'Spoofed PR',
          url: 'https://evil.example/pull/64',
          state: 'open',
          runId: run2,
          attemptId: 'att-2',
          candidateId: candId,
          createdAt: '2026-12-28T10:05:11Z',
        },
      ],
      events: [
        {
          kind: 'factory_gate',
          id: 'ev-1',
          at: '2026-12-28T10:03:05Z',
          factoryTaskId: crypto.randomUUID(),
          sourceId: crypto.randomUUID(),
          revision: 2,
          stage: 'review',
          status: 'failed',
          attemptId: 'att-2',
          runId: run2,
          candidateId: candId,
        },
      ],
    }

    const threadId = crypto.randomUUID()
    const detail: import('@mikka/client').Detail = {
      thread: {
        id: run2,
        threadId,
        issueId: null,
        factoryTaskId: null,
        latestRunId: run2,
        prompt: 'Review PR',
        status: 'failed',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        error: 'lint_failed',
        failureDetails: { providerMessage: 'Typecheck exited with 1 error' },
        detail: { name: 'Review PR' },
      },
      chunks: [
        {
          at: '2026-12-28T10:04:00Z',
          chunk: { type: 'tool-input-start', toolCallId: run1 + ':a', toolName: 'earlier_step_tool' },
        },
        {
          at: '2026-12-28T10:04:00Z',
          copied: true,
          chunk: { type: 'tool-input-start', toolCallId: run2 + ':copied', toolName: 'previous_worker' },
        },
        {
          at: '2026-12-28T10:04:00Z',
          copied: true,
          chunk: { type: 'text-delta', id: run2 + ':old', delta: 'Previous reply'.repeat(60) },
        },
        {
          at: '2026-12-28T10:04:00Z',
          chunk: { type: 'tool-input-start', toolCallId: run2 + ':a', toolName: 'run_tests' },
        },
        {
          at: '2026-12-28T10:04:00Z',
          chunk: { type: 'tool-input-available', toolCallId: run2 + ':a', toolName: 'run_tests' },
        },
        {
          at: '2026-12-28T10:04:30Z',
          chunk: { type: 'tool-input-available', toolCallId: run2 + ':b', toolName: 'run_tests' },
        },
        { at: '2026-12-28T10:04:30Z', chunk: { type: 'tool-input-start', toolName: 'unknown_origin' } },
        {
          at: '2026-12-28T10:04:30Z',
          chunk: { type: 'text-delta', id: run1 + ':text', delta: 'Earlier attempt' },
        },
        { at: '2026-12-28T10:04:30Z', chunk: { type: 'text', id: run2 + ':text', text: 'Review summary' } },
        { at: '2026-12-28T10:04:30Z', chunk: { type: 'text', text: 'Do not attribute' } },
      ],
      chunksAppend: false,
      chunkCursor: null,
      messages: [],
      historyPage: { chain: threadId, before: null, count: 8, latest: null, append: false },
    }

    expect(projectWorkerStepDetail(null, 'att-2', detail)).toBeNull()
    expect(projectWorkerStepDetail(activity, 'missing', detail)).toBeNull()

    const step1 = projectWorkerStepDetail(activity, 'att-1', detail)!
    expect(step1.toolNames).toEqual(['earlier_step_tool'])
    expect(step1.summaryText).toBe('Earlier attempt')
    expect(step1.failureReason).toBeNull()
    expect(step1.reviewVerdict).toBeNull()

    const step2 = projectWorkerStepDetail(activity, 'att-2', detail)!
    expect(step2).toMatchObject({
      id: 'att-2',
      title: 'Automated review',
      agentName: 'Reviewer',
      harnessId: 'claude_code',
      harness: 'Claude Code',
      model: 'claude-opus-4-5',
      machineName: 'Mikka Cloud · Node 24',
      stageLabel: 'Review',
      workerTitle: 'Reviewer',
      durationMs: 135_000,
      reviewVerdict: 'changes_requested',
      failureReason: 'Typecheck exited with 1 error',
      toolNames: ['run_tests', 'run_tests'],
    })
    const denied = { ...detail, thread: { ...detail.thread, error: 'usage_budget_exhausted · ref req_id' } }
    expect(projectWorkerStepDetail(activity, 'att-2', denied)?.failureReason).toContain('budget')
    expect(step2.summaryText).toBe('Review summary')
    const unbound = structuredClone(activity)
    unbound.timeline.attempts[1].candidateId = null
    expect(projectWorkerStepDetail(unbound, 'att-2', detail)?.reviewVerdict).toBeNull()
    expect(step2.waits).toHaveLength(1)
    expect(step2.waits[0].label).toBe('Failed')
    expect(step2.events).toHaveLength(1)
    expect(step2.events[0].title).toBe('Review · Failed')
    expect(step2.documents).toEqual([
      { id: 'doc-rev', artifactId: 'art-rev-1', kind: 'acceptance', title: 'Review Report', version: 1 },
    ])
    expect(step2.pullRequests).toEqual([
      {
        id: 'pr-valid',
        kind: 'pull_request',
        title: 'PR #64',
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/64',
      },
    ])
  })

  it('preserves interleaved text->tool->text parts, deduplicates finalized text, keeps >600 char diffs intact, and formats cursor harness', async () => {
    await i18n.changeLanguage('en')
    const runId = crypto.randomUUID()
    const threadId = crypto.randomUUID()
    const longPrefix = 'A'.repeat(650)
    const diffBlock = '```diff\n-oldLine()\n+newLine()\n```'
    const finalAfterTool = `${longPrefix}\n\n${diffBlock}`

    const activity: import('@mikka/client').FactoryActivityData = {
      version: 1,
      observedAt: '2026-12-28T10:10:00Z',
      liveWorkspaceId: crypto.randomUUID(),
      task: {
        ...makeServerFlow({
          stage: 'implement',
          stages: ['triage', 'implement'],
          workStatus: 'done',
        }),
        status: 'passed',
        createdAt: '2026-12-28T10:00:00Z',
        startedAt: '2026-12-28T10:00:00Z',
        endedAt: '2026-12-28T10:02:00Z',
        endedAtSource: 'delivered',
      },
      timeline: {
        attempts: [
          {
            id: 'att-cursor',
            runId,
            candidateId: null,
            position: 1,
            stage: 'implement',
            role: 'implement',
            title: 'Patch handler',
            revisionOf: null,
            status: 'succeeded',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-28T10:00:00Z',
            startedAt: '2026-12-28T10:00:00Z',
            endedAt: '2026-12-28T10:02:00Z',
          },
        ],
        computers: [],
        waits: [],
      },
      agents: [
        {
          attemptId: 'att-cursor',
          runId,
          candidateId: null,
          stage: 'implement',
          role: 'implement',
          title: null,
          revisionOf: null,
          artifactIds: [],
          plan: null,
          status: 'succeeded',
          createdAt: '2026-12-28T10:00:00Z',
          startedAt: '2026-12-28T10:00:00Z',
          endedAt: '2026-12-28T10:02:00Z',
          agentId: 'ag-cursor',
          name: 'Cursor Agent',
          harness: 'cursor',
          model: 'claude-sonnet-4-6',
          machine: null,
        },
      ],
      artifacts: [],
      events: [],
    }

    const detail: import('@mikka/client').Detail = {
      thread: {
        id: runId,
        threadId,
        issueId: null,
        factoryTaskId: null,
        latestRunId: runId,
        prompt: 'Patch handler',
        status: 'succeeded',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        detail: { name: 'Patch handler' },
      },
      chunks: [
        {
          at: '2026-12-28T10:00:10Z',
          chunk: { type: 'text-delta', id: runId + ':p1', delta: 'Inspecting ' },
        },
        {
          at: '2026-12-28T10:00:11Z',
          chunk: { type: 'text-delta', id: runId + ':p1', delta: 'files.' },
        },
        {
          at: '2026-12-28T10:00:12Z',
          chunk: { type: 'text', id: runId + ':p1', text: 'Inspecting files.' },
        },
        {
          at: '2026-12-28T10:00:20Z',
          chunk: { type: 'tool-input-start', toolCallId: runId + ':tc1', toolName: 'read_file' },
        },
        {
          at: '2026-12-28T10:00:25Z',
          chunk: { type: 'tool-output-available', toolCallId: runId + ':tc1' },
        },
        {
          at: '2026-12-28T10:00:30Z',
          chunk: { type: 'text', id: runId + ':p2', text: finalAfterTool },
        },
      ],
      chunksAppend: false,
      chunkCursor: null,
      messages: [],
      historyPage: { chain: threadId, before: null, count: 6, latest: null, append: false },
    }

    const step = projectWorkerStepDetail(activity, 'att-cursor', detail)!
    expect(step.harnessId).toBe('cursor')
    expect(step.harness).toBe('Cursor')
    expect(step.toolNames).toEqual(['read_file'])
    expect(step.parts).toEqual([
      { type: 'text', text: 'Inspecting files.', state: 'done' },
      {
        type: 'data-tools',
        data: [
          {
            id: runId + ':tc1',
            name: 'read_file',
            status: 'completed',
            startedAt: '2026-12-28T10:00:20Z',
            completedAt: '2026-12-28T10:00:25Z',
          },
        ],
      },
      { type: 'text', text: finalAfterTool, state: 'done' },
    ])
    expect(step.summaryText).toBe(`Inspecting files.\n\n${finalAfterTool}`)
    expect(step.summaryText!.length).toBeGreaterThan(600)
    expect(step.summaryText).toContain(diffBlock)
  })
})

describe('projectBotDispatchedWork', () => {
  const runId = crypto.randomUUID()
  const otherId = crypto.randomUUID()
  const reply = {
    position: 12,
    from: 'coordinator' as const,
    createdAt: '2026-12-25T00:00:00Z',
    text: 'Working',
    tools: ['dispatch_run'],
    threads: [runId, otherId, runId],
  }
  const sources = {
    [runId]: { kind: 'run' as const, name: 'Check code', status: 'running', harness: 'codex' },
    [otherId]: { kind: 'run' as const, name: 'Review', status: 'waiting_input', harness: 'claude_code' },
  }
  it('keeps concurrent work under its reply and never transfers it to later answers', async () => {
    await i18n.changeLanguage('en')
    expect(projectBotDispatchedWork(reply, sources)).toMatchObject([
      { runId, title: 'Check code', harness: 'codex', statusTone: 'working' },
      { runId: otherId, title: 'Review', harness: 'claude_code', statusTone: 'attention' },
    ])
    expect(
      projectBotDispatchedWork({ ...reply, threads: [], text: 'See [[run:' + runId + ']]' }, sources),
    ).toEqual([])
    expect(projectBotDispatchedWork({ ...reply, from: 'person' }, sources)).toEqual([])
  })
  it('only offers work that can still be opened', () => {
    expect(projectBotDispatchedWork(reply, {})).toEqual([])
    expect(
      projectBotDispatchedWork(reply, { [runId]: null, [otherId]: { kind: 'issue', title: 'unrelated' } }),
    ).toEqual([])
    expect(projectBotDispatchedWork(reply, { ...sources, [runId]: null })).toMatchObject([{ runId: otherId }])
    expect(
      projectBotDispatchedWork(
        { ...reply, threads: [runId] },
        { ...sources, [runId]: { ...sources[runId], status: 'failed' } },
      ),
    ).toMatchObject([{ runId, statusTone: 'destructive' }])
  })
})

describe('3-pane Inbox helpers & ThreadStatusStrip role icon', () => {
  it('animates the active role only while it is working', async () => {
    await i18n.changeLanguage('en')
    const { WorkerMark } = await import('./WorkerMark')
    const reviewStep = {
      id: 'att-rev-icon',
      position: 2,
      runId: 'run-2',
      stage: 'review' as const,
      role: 'review' as const,
      title: 'Review PR',
      agentName: null,
      harnessId: 'claude_code',
      harness: 'Claude Code',
      model: 'claude-sonnet-4-6',
      status: 'running',
      tone: 'working' as const,
      startedAt: '2026-12-28T10:00:00Z',
      endedAt: null,
      durationMs: 20_000,
      artifacts: [],
    }
    const tree = ThreadStatusStrip({
      stage: 'review',
      stopping: false,
      activeStep: reviewStep,
      onSelectStep: vi.fn(),
    }) as ElementNode
    const foundIcons: unknown[] = []
    const scan = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const child of node) scan(child)
        return
      }
      const el = node as ElementNode
      if (el.type === WorkerMark) foundIcons.push(WorkerMark(el.props ?? {}).props)
      if (el.props?.children !== undefined) scan(el.props.children)
    }
    scan(tree)
    expect(foundIcons).toMatchObject([{ 'data-icon': 'check', 'data-motion': 'working' }])
    foundIcons.length = 0
    scan(ThreadStatusStrip({ stage: 'review', stopping: false, activeStep: null, onSelectStep: vi.fn() }))
    expect(foundIcons).toMatchObject([{ 'data-icon': 'check', 'data-motion': undefined }])
    for (const mode of ['stopping', 'queued'] as const) {
      const paused = ThreadStatusStrip({
        stage: 'review',
        stopping: mode === 'stopping',
        queued: mode === 'queued',
        activeStep: reviewStep,
        onSelectStep: vi.fn(),
      })
      foundIcons.length = 0
      scan(paused)
      expect(foundIcons).toHaveLength(0)
      expect(collectText(paused)).toContain(mode === 'queued' ? 'Queued' : 'Stopping…')
    }
  })

  it('formats long relative time, short dates, review changes/checks facts, answer submissions, middle truncation, CSV preview and InboxKindGlyph', async () => {
    const base = Date.parse('2026-12-28T12:00:00Z')
    await i18n.changeLanguage('en')
    expect(formatLongRelativeInboxTime('2026-12-28T11:59:50Z', 'en', base)).toBe('Just now')
    expect(formatLongRelativeInboxTime('2026-12-28T11:56:00Z', 'en', base)).toBe('4 minutes ago')
    expect(formatShortInboxDate('2026-12-28T09:00:00Z', 'en', base)).toBe('Today')
    expect(formatShortInboxDate('2026-12-27T09:00:00Z', 'en', base)).toBe('Yesterday')
    expect(formatInboxChangesFact({ changedFiles: 1, additions: 12, deletions: 4 }, 'en')).toBe(
      '1 file · +12 / -4',
    )
    expect(formatInboxChangesFact({ changedFiles: 5, additions: 120, deletions: 18 }, 'en')).toBe(
      '5 files · +120 / -18',
    )
    expect(formatInboxChecksFact({ passed: 4, failed: 1, pending: 0, skipped: 0 }, 'en')).toBe(
      '1 failed · 4 passed',
    )
    expect(formatQuestionAnswerSubmission('Kafka', '')).toBe('Kafka')
    expect(formatQuestionAnswerSubmission('Deploy', '  Do not deploy  ')).toBe('Do not deploy')
    expect(formatQuestionAnswerSubmission('Deploy', ' ')).toBe('')
    expect(formatQuestionAnswerSubmission(undefined, 'Use Redis')).toBe('Use Redis')
    expect(middleTruncate('short.md', 28)).toBe('short.md')
    expect(middleTruncate('very-long-architecture-load-test-results.csv', 24)).toContain('…')
    expect(parseCsvPreview('name,rps\n"Kafka, prod",20000\nSQS,5000\n')).toEqual([
      ['name', 'rps'],
      ['Kafka, prod', '20000'],
      ['SQS', '5000'],
    ])

    const { Check, Split } = await import('lucide-react')
    const qGlyph = InboxKindGlyph({ kind: 'question' }) as ElementNode
    expect((qGlyph.props?.children as ElementNode | undefined)?.type).toBe(Split)
    const doneGlyph = InboxKindGlyph({ kind: 'answered_question' }) as ElementNode
    expect((doneGlyph.props?.children as ElementNode | undefined)?.type).toBe(Check)
  })

  it('handles status === "succeeded" identically to "passed" across projection, WorkerRunTimeline, WorkerStepPane footer, and resolveActiveThreadStatus', async () => {
    await i18n.changeLanguage('en')
    const { CircleAlert, CircleCheck } = await import('lucide-react')
    const { WorkerStepPane } = await import('./WorkerStepPane')
    const flowTaskId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    const threadId = crypto.randomUUID()
    const activity: import('@mikka/client').FactoryActivityData = {
      version: 1,
      observedAt: '2026-12-28T10:15:00Z',
      liveWorkspaceId: crypto.randomUUID(),
      task: {
        ...makeServerFlow({
          id: flowTaskId,
          stage: 'implement',
          stages: ['triage', 'spec', 'implement'],
          workStatus: 'working',
        }),
        status: 'running',
        createdAt: '2026-12-28T10:00:00Z',
        startedAt: '2026-12-28T10:00:00Z',
        endedAt: null,
        endedAtSource: null,
      },
      timeline: {
        attempts: [
          {
            id: 'att-succ',
            runId,
            candidateId: null,
            position: 1,
            stage: 'implement',
            role: 'implement',
            title: 'Attach listener before connect()',
            revisionOf: null,
            status: 'succeeded',
            artifactIds: [],
            plan: null,
            createdAt: '2026-12-28T10:00:00Z',
            startedAt: '2026-12-28T10:00:00Z',
            endedAt: '2026-12-28T10:01:30Z',
          },
        ],
        computers: [],
        waits: [],
      },
      agents: [],
      artifacts: [],
      events: [
        {
          kind: 'factory_gate',
          id: 'ev-succ',
          at: '2026-12-28T10:01:30Z',
          factoryTaskId: flowTaskId,
          sourceId: crypto.randomUUID(),
          revision: 1,
          stage: 'implement',
          status: 'succeeded',
          attemptId: 'att-succ',
          runId,
          candidateId: null,
        },
      ],
    }

    expect(workerStatusLabel('succeeded')).toBe('Completed')
    const runs = projectWorkerRuns(activity)
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({
      id: 'att-succ',
      status: 'succeeded',
      tone: 'success',
      durationMs: 90_000,
    })
    expect(resolveActiveThreadStatus('implement', runs)).toEqual({ stage: null, activeStep: null })

    const detailStep = projectWorkerStepDetail(activity, 'att-succ')!
    expect(detailStep.tone).toBe('success')
    expect(detailStep.events[0]).toMatchObject({ title: 'Implement · Completed', tone: 'success' })

    const timelineTree = WorkerRunTimeline({ scope: 'scope', runs, onSelectStep: vi.fn() }) as ElementNode
    const timelineIcons: unknown[] = []
    const collectIcons = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const child of node) collectIcons(child)
        return
      }
      const el = node as ElementNode
      if (el.type === CircleCheck || el.type === CircleAlert) timelineIcons.push(el.type)
      if (typeof el.type === 'function') {
        const name = (el.type as { name?: string }).name
        if (name === 'WorkerStepTimelineItem' || name === 'WorkerStepFooter') {
          collectIcons((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
          return
        }
      }
      if (el.props?.children !== undefined) collectIcons(el.props.children)
    }
    collectIcons(timelineTree)
    expect(timelineIcons).toContain(CircleCheck)
    expect(timelineIcons).not.toContain(CircleAlert)
    const timelineText = collectText(timelineTree)
    expect(timelineText).toContain('Completed in 1m 30s')
    expect(timelineText).toContain('Attach listener before connect()')
    expect(timelineText).not.toContain('succeeded')

    queryOverride.current = (queryKey) => ({
      data: queryKey[1] === 'factoryFlow' ? activity.task : activity,
      error: null,
      refetch: vi.fn(),
    })
    const paneTree = WorkerStepPane({
      scope: 'scope',
      stepId: 'att-succ',
      onBack: vi.fn(),
      history: {
        thread: {
          id: runId,
          threadId,
          issueId: activity.task.issueId,
          factoryTaskId: flowTaskId,
          latestRunId: runId,
          prompt: 'Fix reconnect listener',
          status: 'succeeded',
          stopping: false,
          ownedByCurrentUser: true,
          replyAvailable: true,
          detail: { name: 'Fix reconnect listener' },
        },
        chunks: [],
        chunksAppend: false,
        chunkCursor: null,
        messages: [],
        historyPage: { chain: threadId, before: null, count: 0, latest: null, append: false },
      },
    }) as ElementNode
    queryOverride.current = null
    expect(collectText(paneTree)).toContain('Started ')
    expect(collectText(paneTree)).toContain('Stage events')
    expect(collectText(paneTree)).not.toContain('1m 30s')
    const paneIcons: unknown[] = []
    let footerText = ''
    const walkPane = (node: unknown) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) {
        for (const child of node) walkPane(child)
        return
      }
      const el = node as ElementNode
      if (el.type === CircleCheck || el.type === CircleAlert) paneIcons.push(el.type)
      if (typeof el.type === 'function' && (el.type as { name?: string }).name === 'WorkerStepFooter') {
        const rendered = (el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {})
        footerText = collectText(rendered)
        walkPane(rendered)
        return
      }
      if (el.props?.children !== undefined) walkPane(el.props.children)
    }
    walkPane(paneTree)
    expect(footerText).toContain('Worker task completed')
    expect(footerText).not.toContain('succeeded')
    expect(paneIcons).toContain(CircleCheck)
    expect(paneIcons).not.toContain(CircleAlert)
  })

  it('shows only visited stages and distinguishes waiting from a finished step or a repair', async () => {
    await i18n.changeLanguage('en')
    const baseItem: import('@mikka/client').InboxItem = {
      id: crypto.randomUUID(),
      type: 'task',
      title: 'Event ingestion spill-to-R2 buffering strategy',
      source: 'Acme Engineering',
      runId: null,
      factoryStage: 'implement',
      reason: 'needsReply',
      snoozedUntil: null,
      actions: ['open', 'reply'],
    }
    const visitedOnlyFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'spec', 'implement'],
      workStatus: 'needs_you',
      needsYou: { kind: 'question', since: '2026-12-28T10:00:00Z' },
    })
    const stepsFromVisited = buildThreadSteps(baseItem, 'open', visitedOnlyFlow)
    expect(stepsFromVisited).toEqual([
      { stage: 'triage', label: 'Triage', state: 'done' },
      { stage: 'spec', label: 'Plan', state: 'done' },
      { stage: 'implement', label: 'Implement', state: 'attention' },
    ])

    const withTrailingFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'spec', 'implement', 'review'],
      workStatus: 'needs_you',
      needsYou: { kind: 'question', since: '2026-12-28T10:00:00Z' },
    })
    expect(buildThreadSteps(baseItem, 'open', withTrailingFlow)).toEqual([
      ...stepsFromVisited.slice(0, 2),
      { stage: 'review', label: 'Review', state: 'done' },
      stepsFromVisited[2],
    ])
    expect(resolveStageState('implement', { stage: 'implement', working: false })).toBe('waiting')
    expect(
      buildThreadSteps(
        {
          ...baseItem,
          completion: {
            id: crypto.randomUUID(),
            action: 'approved',
            runId: null,
            at: '2026-12-28T10:00:00Z',
          },
        },
        'done',
        visitedOnlyFlow,
      ),
    ).toEqual([])

    const qaAnswered = makeServerFlow(answered)
    expect(buildThreadSteps(baseItem, 'done', qaAnswered)).toEqual([
      { stage: 'triage', label: 'Triage', state: 'done' },
      { stage: 'completed', label: 'Completed', state: 'done' },
    ])
  })
})

it('opens the failed step and its recorded file after a retry without linking unbound events', async () => {
  const { FactoryActivityTimeline } = await import('./InspectorOverviewTab')
  const flow = makeServerFlow()
  const at = '2026-12-28T10:00:00Z'
  const attempt = {
    id: 'failed',
    runId: 'first',
    position: 1,
    stage: 'implement' as const,
    role: null,
    status: 'failed',
    title: 'Write report',
    createdAt: at,
    startedAt: at,
    endedAt: at,
    candidateId: null,
    revisionOf: null,
    artifactIds: ['receipt'],
    plan: null,
  }
  const gate = {
    kind: 'factory_gate' as const,
    id: 'gate',
    factoryTaskId: flow.id,
    revision: 1,
    sourceId: 'transition',
    stage: attempt.stage,
    status: attempt.status,
    attemptId: attempt.id,
    runId: attempt.runId,
    candidateId: null,
    at,
  }
  const file = {
    id: 'receipt',
    kind: 'document' as const,
    artifactId: 'report',
    title: 'Report',
    format: 'markdown',
    version: 1,
    size: 42,
    runId: attempt.runId,
    attemptId: attempt.id,
    candidateId: null,
    createdAt: at,
    url: '/unused',
    downloadUrl: '/unused',
  }
  const evidence = {
    kind: 'evidence' as const,
    id: 'evidence',
    factoryTaskId: flow.id,
    sourceId: file.id,
    evidenceKind: file.kind,
    artifactId: file.artifactId,
    version: file.version,
    title: file.title,
    attemptId: attempt.id,
    runId: attempt.runId,
    candidateId: null,
    at,
  }
  const activity: import('@mikka/client').FactoryActivityData = {
    version: 1,
    observedAt: at,
    task: { ...flow, status: 'running', createdAt: at, startedAt: at, endedAt: null, endedAtSource: null },
    timeline: {
      attempts: [
        attempt,
        { ...attempt, id: 'retry', runId: 'second', status: 'running', position: 2, artifactIds: ['new'] },
      ],
      computers: [],
      waits: [],
    },
    agents: [],
    artifacts: [{ ...file, id: 'new', version: 2, attemptId: 'retry', runId: 'second' }, file],
    events: [
      gate,
      evidence,
      { ...gate, id: 'hidden', attemptId: 'missing' },
      { ...gate, id: 'other', factoryTaskId: 'elsewhere' },
      { ...evidence, id: 'removed', sourceId: 'missing' },
      { ...evidence, id: 'mismatch', version: 2 },
    ],
  }
  const onSelectWorker = vi.fn()
  const onOpenWorkAreaTab = vi.fn()
  const tree = FactoryActivityTimeline({ activity, onSelectWorker, onOpenWorkAreaTab })
  walkTree(tree, (el) => {
    if (typeof el.props?.onClick === 'function') el.props.onClick()
  })
  expect(onSelectWorker.mock.calls).toEqual([['failed']])
  expect(onOpenWorkAreaTab.mock.calls).toEqual([
    [
      expect.objectContaining({
        artifactId: 'report',
        recorded: { title: 'Report', version: 1 },
      }),
    ],
  ])
  expect(collectText(tree)).toContain('Report · v1')
  walkTree(FactoryActivityTimeline({ activity }), (el) => expect(el.props?.onClick).toBeUndefined())
})
