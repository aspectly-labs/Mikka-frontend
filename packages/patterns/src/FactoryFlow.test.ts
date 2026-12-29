import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactoryFlowData } from '@mikka/client'

const recordedEffects: { fn: () => void; deps: unknown[] | undefined }[] = []
const recordedSetters: ReturnType<typeof vi.fn>[] = []
let nextStateOverride: unknown
let hasStateOverride = false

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
    useState: <T>(initial: T) => {
      const value = hasStateOverride ? (nextStateOverride as T) : initial
      hasStateOverride = false
      const setter = vi.fn()
      recordedSetters.push(setter)
      return [value, setter] as const
    },
    useEffect: (fn: () => void, deps?: unknown[]) => {
      recordedEffects.push({ fn, deps })
    },
  }
})

const queryOverride: {
  current: { data?: unknown; error?: unknown; refetch: ReturnType<typeof vi.fn> } | null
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
    useQuery: (opts: { queryFn?: (ctx: { signal: AbortSignal }) => Promise<unknown>; enabled?: boolean }) => {
      lastQueryOptions.current = opts
      return queryOverride.current ?? { data: undefined, error: null, refetch: vi.fn() }
    },
  }
})

import { FactoryFlowBar, scrollActiveStageIntoView, useThreadFactory } from './FactoryFlow'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  formatInboxChangesFact,
  formatInboxChecksFact,
  formatLongRelativeInboxTime,
  formatQuestionAnswerSubmission,
  formatRelativeInboxTime,
  formatShortInboxDate,
  formatWorkerDuration,
  inboxItemKey,
  middleTruncate,
  parseCsvPreview,
  projectBotDispatchedWork,
  projectWarpFactory,
  projectWorkerRuns,
  projectWorkerStepDetail,
  resolveFactoryHandoff,
  resolveInboxAttentionKind,
  resolveInboxPrimaryAction,
  resolveStageState,
  workerDisplayName,
  workerSlug,
} from './FactoryProjection'
import { InboxKindGlyph } from './InboxDetailViews'
import { ProgressRing } from './InboxThreadPanel'

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
  recordedEffects.length = 0
  recordedSetters.length = 0
  hasStateOverride = false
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
    ).toMatchObject({ outcome: 'delivery', working: false })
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
    const serverFlow = makeServerFlow({
      stage: 'spec',
      stages: ['triage', 'spec'],
      workStatus: 'needs_you',
      needsYou: { kind: 'spec_review', since: '2026-12-25T07:00:00Z' },
    })
    const flow = projectWarpFactory(serverFlow)
    expect(flow.source).toBe('server')
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('spec')
    expect(flow.stages).toEqual(['triage', 'spec'])
    expect(flow.needsYou).toBe('方案待审')
    expect(flow.needsYouKind).toBe('spec_review')
    expect(flow.working).toBe(false)

    const handoff = resolveFactoryHandoff(serverFlow, flow)
    expect(handoff).toEqual({
      kind: 'spec_review',
      taskId: serverFlow.id,
      revision: serverFlow.revision,
    })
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
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('review')
    expect(flow.stages).toEqual(['triage', 'spec', 'implement', 'review'])
    expect(flow.working).toBe(true)
    expect(flow.reviewVerdict).toBe('passed')
    expect(resolveFactoryHandoff(serverFlow, flow)).toBeNull()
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
    expect(resolveFactoryHandoff(qFlow, qProj)).toEqual({
      kind: 'question',
      taskId: qFlow.id,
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
    expect(resolveFactoryHandoff(prFlow, prProj)).toMatchObject({
      kind: 'pr_review',
      revision: prFlow.revision,
      pullUrl: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42',
      deliverable: false,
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
    expect(delProj.needsYou).toBe('等待验收')
    expect(delProj.pullUrl).toBeUndefined()
    expect(resolveFactoryHandoff(deliverableFlow, delProj)).toEqual({
      kind: 'pr_review',
      taskId,
      revision: 4,
      pullUrl: undefined,
      deliverable: true,
      reviewVerdict: null,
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
    expect(minimalDelProj.needsYou).toBe('等待验收')
    expect(minimalDelProj.pullUrl).toBeUndefined()
    expect(resolveFactoryHandoff(realMinimalDeliverableFlow, minimalDelProj)).toEqual({
      kind: 'pr_review',
      taskId: realMinimalDeliverableFlow.id,
      revision: 6,
      pullUrl: undefined,
      deliverable: false,
      reviewVerdict: null,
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
    expect(resolveFactoryHandoff(closedPrFlow, closedPrProj)).toBeNull()

    const blockedFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'blocked',
      needsYou: { kind: 'blocked', since: '2026-12-25T07:15:00Z' },
    })
    const blockedProj = projectWarpFactory(blockedFlow)
    expect(blockedProj.needsYou).toBe('已阻塞')
    expect(resolveFactoryHandoff(blockedFlow, blockedProj)).toBeNull()

    const failedFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'needs_you',
      needsYou: { kind: 'failed', since: '2026-12-25T07:16:00Z' },
    })
    const failedProj = projectWarpFactory(failedFlow)
    expect(failedProj.needsYou).toBe('执行失败')
    expect(resolveFactoryHandoff(failedFlow, failedProj)).toBeNull()
  })
})

describe('FactoryFlowBar rendering', () => {
  it('renders visited-only Q&A progression with a direct connector, aria-current="step", and zero fabricated stage labels', () => {
    const tree = FactoryFlowBar({ flow: projectWarpFactory(answered) })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const root = elements.find((el) => el.props?.['data-slot'] === 'factory-flow-bar')
    expect(root?.props?.['data-outcome']).toBe('answer')
    expect(root?.props?.['data-stage']).toBe('completed')
    expect(String(root?.props?.className)).toContain('border-b')
    expect(String(root?.props?.className)).toContain('border-border')

    const list = elements.find((el) => el.type === 'ol')
    expect(list?.props?.tabIndex).toBe(0)
    expect(String(list?.props?.className)).toContain('flex-nowrap')
    expect(String(list?.props?.className)).toContain('overflow-x-auto')

    const items = elements.filter((el) => el.type === 'li')
    expect(items).toHaveLength(2)
    expect(items[0].props?.['data-stage-id']).toBe('triage')
    expect(items[0].props?.['data-stage-state']).toBe('done')
    expect(items[0].props?.['aria-current']).toBeUndefined()
    expect(items[1].props?.['data-stage-id']).toBe('completed')
    expect(items[1].props?.['data-stage-state']).toBe('done')
    expect(items[1].props?.['aria-current']).toBe('step')

    const connectors = elements.filter((el) => el.props?.['data-stage-connector'] !== undefined)
    expect(connectors.map((el) => el.props?.['data-stage-connector'])).toEqual(['direct'])

    const text = collectText(tree)
    expect(text).toContain('已回复')
    expect(text).toContain('分诊')
    expect(text).toContain('完成')
    expect(text).not.toContain('方案')
    expect(text).not.toContain('实现')
    expect(text).not.toContain('审阅')
  })

  it('marks active running stage as active and merged handoff->completed connector as direct', () => {
    const runningTree = FactoryFlowBar({
      flow: projectWarpFactory({
        stage: 'implement',
        stages: ['triage', 'implement'],
        workStatus: 'working',
      }),
    })
    const runningItems: ElementNode[] = []
    walkTree(runningTree, (el) => {
      if (el.type === 'li') runningItems.push(el)
    })
    expect(runningItems.map((el) => [el.props?.['data-stage-id'], el.props?.['data-stage-state']])).toEqual([
      ['triage', 'done'],
      ['implement', 'active'],
    ])

    const mergedTree = FactoryFlowBar({
      flow: projectWarpFactory({
        stage: 'completed',
        stages: ['triage', 'implement', 'handoff', 'completed'],
        workStatus: 'done',
        completion: 'merged',
      }),
    })
    const connectors: unknown[] = []
    walkTree(mergedTree, (el) => {
      if (el.props?.['data-stage-connector'] !== undefined) {
        connectors.push(el.props['data-stage-connector'])
      }
    })
    expect(connectors).toEqual(['direct', 'direct', 'direct'])
  })

  it('renders real backend serverFlow stages, suppresses redundant top-bar needsYou pill when FactoryHandoff is shown, and keeps needsYou pill for non-handoff states', () => {
    const specFlow = makeServerFlow({
      stage: 'spec',
      stages: ['triage', 'spec'],
      workStatus: 'needs_you',
      needsYou: { kind: 'spec_review', since: '2026-12-25T07:00:00Z' },
    })
    const specTree = FactoryFlowBar({
      flow: projectWarpFactory(specFlow),
      serverFlow: specFlow,
    })
    const specElements: ElementNode[] = []
    walkTree(specTree, (el) => specElements.push(el), true)

    const connectors = specElements
      .filter((el) => el.props?.['data-stage-connector'] !== undefined)
      .map((el) => el.props?.['data-stage-connector'])
    expect(connectors).toEqual(['direct'])

    const handoffNode = specElements.find((el) => typeof el.type === 'function')
    expect(handoffNode?.props?.handoff).toMatchObject({
      kind: 'spec_review',
      taskId: specFlow.id,
      revision: specFlow.revision,
    })
    expect(collectText(specTree)).toContain(factoryStageLabel('spec'))
    expect(collectText(specTree)).not.toContain('需要你 · 方案待审')

    const blockedFlow = makeServerFlow({
      stage: 'implement',
      stages: ['triage', 'implement'],
      workStatus: 'blocked',
      needsYou: { kind: 'blocked', since: '2026-12-25T07:02:00Z' },
    })
    const blockedTree = FactoryFlowBar({
      flow: projectWarpFactory(blockedFlow),
      serverFlow: blockedFlow,
    })
    expect(collectText(blockedTree)).toContain('需要你 · 已阻塞')

    const mergedFlow = makeServerFlow({
      stage: 'completed',
      stages: ['triage', 'implement', 'review', 'handoff', 'completed'],
      workStatus: 'done',
      completion: 'merged',
    })
    const mergedTree = FactoryFlowBar({
      flow: projectWarpFactory(mergedFlow),
      serverFlow: mergedFlow,
    })
    const mergedConnectors: unknown[] = []
    walkTree(mergedTree, (el) => {
      if (el.props?.['data-stage-connector'] !== undefined) {
        mergedConnectors.push(el.props['data-stage-connector'])
      }
    })
    expect(mergedConnectors).toEqual(['direct', 'direct', 'direct', 'direct'])
    expect(collectText(mergedTree)).toContain('审阅')
    expect(collectText(mergedTree)).toContain('已合并')
  })

  it('auto-scrolls the active stage into view via useEffect on [stage, stages.length] and guards undefined scrollIntoView', () => {
    const handoffFlow = makeServerFlow({
      stage: 'handoff',
      stages: ['triage', 'spec', 'implement', 'review', 'handoff'],
      workStatus: 'needs_you',
      needsYou: { kind: 'pr_review', since: '2026-12-25T07:10:00Z' },
      pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/42', state: 'open' },
    })
    const tree = FactoryFlowBar({
      flow: projectWarpFactory(handoffFlow),
      serverFlow: handoffFlow,
    })
    const items: ElementNode[] = []
    let listEl: ElementNode | undefined
    let fadeEl: ElementNode | undefined
    walkTree(
      tree,
      (el) => {
        if (el.type === 'ol') listEl = el
        if (el.type === 'li') items.push(el)
        if (el.props?.['data-slot'] === 'stage-scroll-fade-left') fadeEl = el
      },
      true,
    )

    expect(fadeEl).toBeUndefined()
    expect(items).toHaveLength(5)
    for (const item of items.slice(0, 4)) {
      expect(item.props?.ref).toBeUndefined()
    }
    const listRef = listEl?.props?.ref as { current: unknown } | undefined
    const activeRef = items[4].props?.ref as { current: unknown } | undefined
    expect(listRef).toBeDefined()
    expect(activeRef).toBeDefined()
    expect(recordedEffects).toHaveLength(1)
    expect(recordedEffects[0].deps).toEqual(['handoff', 5])

    const scrollIntoView = vi.fn()
    listRef!.current = { scrollLeft: 48 }
    activeRef!.current = { scrollIntoView }
    recordedEffects[0].fn()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'end', block: 'nearest' })
    expect(recordedSetters[0]).toHaveBeenCalledWith(true)

    const onScroll = listEl?.props?.onScroll as
      | ((e: { currentTarget: { scrollLeft: number } }) => void)
      | undefined
    onScroll?.({ currentTarget: { scrollLeft: 0 } })
    expect(recordedSetters[0]).toHaveBeenLastCalledWith(false)

    // When scrolled horizontally, renders left scroll-fade hint mask
    nextStateOverride = true
    hasStateOverride = true
    const scrolledTree = FactoryFlowBar({
      flow: projectWarpFactory(handoffFlow),
      serverFlow: handoffFlow,
    })
    let scrolledFade: ElementNode | undefined
    walkTree(
      scrolledTree,
      (el) => {
        if (el.props?.['data-slot'] === 'stage-scroll-fade-left') scrolledFade = el
      },
      true,
    )
    expect(scrolledFade).toBeDefined()
    expect(scrolledFade?.props?.['aria-hidden']).toBe('true')
    expect(String(scrolledFade?.props?.className)).toContain('from-sidebar')

    // Guard for jsdom/non-browser nodes where scrollIntoView may be undefined or ref is null
    activeRef!.current = {}
    expect(() => recordedEffects[0].fn()).not.toThrow()
    expect(() => scrollActiveStageIntoView(null)).not.toThrow()
    expect(() => scrollActiveStageIntoView({})).not.toThrow()
  })
})

it('labels only a confirmed reply, never a pending, failed, or cancelled turn', async () => {
  await i18n.changeLanguage('en')
  const running = makeServerFlow()
  const failed = makeServerFlow({
    workStatus: 'blocked',
    needsYou: { kind: 'failed', since: '2026-12-25T07:05:00Z' },
  })
  for (const [server, state] of [
    [running, 'active'],
    [failed, 'attention'],
  ] as const) {
    const tree = FactoryFlowBar({ flow: projectWarpFactory(server) })
    const steps: unknown[] = []
    walkTree(tree, (el) => {
      if (el.type === 'li') steps.push([el.props?.['data-stage-id'], el.props?.['data-stage-state']])
    })
    expect(steps).toEqual([['triage', state]])
    expect(collectText(tree)).not.toMatch(/Replied|Answered|Completed/)
  }
  const text = (server: typeof running) => collectText(FactoryFlowBar({ flow: projectWarpFactory(server) }))
  expect(text(failed)).toContain('Needs you · Execution failed')
  expect(
    text(makeServerFlow({ stage: 'cancelled', stages: ['triage', 'cancelled'], workStatus: 'done' })),
  ).not.toMatch(/Replied|Answered|Completed/)
  expect(text(makeServerFlow(answered))).toContain('Replied')
})

describe('FactoryFlowBar error recovery', () => {
  it('renders Notice with retry CTA and copyable request ID on factoryFlow errors', async () => {
    const { ApiError } = await import('@mikka/client')
    await i18n.changeLanguage('en')
    const refetchFlow = vi.fn()
    const error = new ApiError(500, '', 'req_flow_500')
    const tree = FactoryFlowBar({
      flow: projectWarpFactory(null),
      flowError: error,
      refetchFlow,
    })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const alert = elements.find((el) => el.props?.role === 'alert')
    expect(alert).toBeDefined()
    const text = collectText(tree)
    expect(text).toContain('Connection failed. Try again.')
    expect(text).toContain('Retry')
    expect(text).toContain('ID: req_flow_500')
    expect(text).not.toContain('Progress unavailable')

    const retryBtn = elements.find((el) => el.props?.onClick === refetchFlow)
    expect(retryBtn).toBeDefined()
    ;(retryBtn!.props!.onClick as () => void)()
    expect(refetchFlow).toHaveBeenCalledTimes(1)

    const deniedTree = FactoryFlowBar({
      flow: projectWarpFactory(null),
      flowError: new ApiError(403, '', 'req_flow_403'),
      refetchFlow,
    })
    expect(collectText(deniedTree)).toContain('You do not have access to this workspace.')
    expect(collectText(deniedTree)).toContain('ID: req_flow_403')

    const cleanTree = FactoryFlowBar({ flow: projectWarpFactory(null), flowError: null, refetchFlow })
    const cleanElements: ElementNode[] = []
    walkTree(cleanTree, (el) => cleanElements.push(el))
    expect(cleanElements.find((el) => el.props?.role === 'alert')).toBeUndefined()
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
            title: null,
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
          name: 'Architect',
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
          name: 'Coder',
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
      agentName: 'Architect',
      harness: 'Claude Code',
      model: 'claude-sonnet-4-6',
      status: 'passed',
      tone: 'success',
      durationMs: 45_000,
      artifacts: [{ id: 'doc-1', artifactId: 'art-plan', kind: 'plan', title: 'Architecture Plan' }],
    })
    expect(runs[1]).toMatchObject({
      id: 'att-2',
      position: 2,
      title: '实现',
      agentName: 'Coder',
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

    expect(WorkerRunTimeline({ scope: 'scope', runs: [] })).toBeNull()

    await i18n.changeLanguage('en')
    const enRuns = projectWorkerRuns(activity)
    expect(enRuns[1].title).toBe('Implement')
    const tree = WorkerRunTimeline({ scope: 'scope', runs: enRuns }) as ElementNode
    const textParts: string[] = []
    walkTree(tree, (el) => {
      if (el.props?.trigger) textParts.push(collectText(el.props.trigger))
    })
    const allText = textParts.join(' ') + ' ' + collectText(tree)
    expect(allText).toContain('Launched 1 worker')
    expect(allText).not.toContain('Worker runs')
    expect(allText).toContain('Worked for 45s')
    expect(allText).toContain('Worked for 1m 30s')
    expect(allText).toContain('Completed in 45s')
    expect(allText).toContain('Architect · Claude Code · claude-sonnet-4-6')
    expect(allText).toContain('Architecture Plan')
    expect(allText).toContain('PR #42')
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
      inboxItemKey({ id: 't1', type: 'task', completion: { id: 'r1', at: '2026-12-28T12:00:00Z' } }),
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
    ).toBe('approve_spec')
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
      agentName: null,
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
    expect(workerSlug(step)).toBe('implementer')
    const tree = ThreadStatusStrip({
      stage: 'implement',
      stopping: false,
      activeStep: step,
      onSelectStep,
    }) as ElementNode
    expect(collectText(tree)).toContain('Implement in progress · 2m 15s elapsed')
    expect(collectText(tree)).toContain('Implementer')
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

  it('projects real WorkerStepDetail fields scoped to attempt and matching latestRunId without cross-run leakage', async () => {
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
        { at: '2026-12-28T10:01:00Z', chunk: { type: 'tool-input-start', toolName: 'earlier_step_tool' } },
        { at: '2026-12-28T10:04:00Z', chunk: { type: 'tool-input-start', toolName: 'run_tests' } },
        { at: '2026-12-28T10:04:30Z', chunk: { type: 'tool-input-start', toolName: 'run_tests' } },
      ],
      chunksAppend: false,
      chunkCursor: null,
      messages: [],
      historyPage: { chain: threadId, before: null, count: 3, latest: null, append: false },
    }

    expect(projectWorkerStepDetail(null, 'att-2', detail)).toBeNull()
    expect(projectWorkerStepDetail(activity, 'missing', detail)).toBeNull()

    const step1 = projectWorkerStepDetail(activity, 'att-1', detail)!
    expect(step1.toolNames).toEqual([])
    expect(step1.failureReason).toBeNull()
    expect(step1.reviewVerdict).toBeNull()

    const step2 = projectWorkerStepDetail(activity, 'att-2', detail)!
    expect(step2).toMatchObject({
      id: 'att-2',
      title: 'Automated review',
      agentName: 'Reviewer',
      harness: 'Claude Code',
      model: 'claude-opus-4-5',
      machineName: 'Mikka Cloud · Node 24',
      stageLabel: 'Review',
      roleLabel: 'Review',
      durationMs: 135_000,
      reviewVerdict: 'changes_requested',
      failureReason: 'Typecheck exited with 1 error',
      toolNames: ['run_tests', 'run_tests'],
    })
    expect(step2.waits).toHaveLength(1)
    expect(step2.waits[0].label).toBe('Failed')
    expect(step2.events).toHaveLength(1)
    expect(step2.events[0].title).toBe('Review · Failed')
    expect(step2.documents).toEqual([
      { id: 'doc-rev', artifactId: 'art-rev-1', kind: 'acceptance', title: 'Review Report' },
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
})

describe('projectBotDispatchedWork', () => {
  const baseChat = (): import('@mikka/client').Chat => ({
    botId: crypto.randomUUID(),
    enabled: true,
    working: false,
    error: null,
    items: [],
    sources: {},
    artifacts: {},
  })

  it('suppresses card for pure Q&A answered turns without dispatched thread identity', async () => {
    await i18n.changeLanguage('en')
    const qa = { ...baseChat(), factoryFlow: answered }
    expect(projectBotDispatchedWork(qa)).toBeNull()
    expect(projectBotDispatchedWork(baseChat())).toBeNull()
  })

  it('projects thread jump card when factoryFlow carries threadId and issueTitle', async () => {
    await i18n.changeLanguage('en')
    const threadId = crypto.randomUUID()
    const taskId = crypto.randomUUID()
    const card = projectBotDispatchedWork({
      ...baseChat(),
      factoryFlow: {
        stage: 'implement',
        stages: ['triage', 'spec', 'implement'],
        workStatus: 'working',
        taskId,
        threadId,
        issueTitle: 'Add live steer composer',
      },
    })
    expect(card).toEqual({
      title: 'Add live steer composer',
      statusLabel: 'In progress',
      statusTone: 'working',
      target: { kind: 'thread', threadId },
    })
  })

  it('falls back to tasks jump when only taskId is present and resolves current-turn authorized run sources while ignoring revoked null entries', async () => {
    await i18n.changeLanguage('en')
    const taskId = crypto.randomUUID()
    const tasksOnly = projectBotDispatchedWork({
      ...baseChat(),
      factoryFlow: {
        stage: 'spec',
        stages: ['triage', 'spec'],
        workStatus: 'needs_you',
        needsYou: { kind: 'spec_review', since: '2026-12-28T10:00:00Z' },
        taskId,
      },
    })
    expect(tasksOnly).toMatchObject({
      title: 'Work thread',
      statusLabel: 'Review plan',
      statusTone: 'attention',
      target: { kind: 'tasks' },
    })
    expect(tasksOnly?.title).not.toMatch(/Work item|\bRuns?\b/i)

    await i18n.changeLanguage('zh-CN')
    const tasksOnlyZh = projectBotDispatchedWork({
      ...baseChat(),
      factoryFlow: {
        stage: 'spec',
        stages: ['triage', 'spec'],
        workStatus: 'needs_you',
        needsYou: { kind: 'spec_review', since: '2026-12-28T10:00:00Z' },
        taskId,
      },
    })
    expect(tasksOnlyZh?.title).toBe('工作线程')
    expect(tasksOnlyZh?.title).not.toContain('工作项')
    await i18n.changeLanguage('en')

    const runId = crypto.randomUUID()
    const revokedId = crypto.randomUUID()
    const fromRunSource = projectBotDispatchedWork({
      ...baseChat(),
      items: [
        {
          position: 1,
          from: 'coordinator',
          text: 'Dispatched thread',
          tools: ['dispatch_run'],
          threads: [revokedId, runId],
          createdAt: '2026-12-28T10:00:00Z',
        },
      ],
      sources: {
        [revokedId]: null,
        [runId]: { kind: 'run', name: 'Ship sub-worker pane' },
      },
      factoryFlow: {
        stage: 'implement',
        stages: ['triage', 'implement'],
        workStatus: 'working',
      },
    })
    expect(fromRunSource).toMatchObject({
      title: 'Ship sub-worker pane',
      target: { kind: 'run', runId },
    })

    const revokedOnly = projectBotDispatchedWork({
      ...baseChat(),
      items: [
        {
          position: 1,
          from: 'coordinator',
          text: `[[run:${revokedId}]]`,
          tools: [],
          threads: [revokedId],
          createdAt: '2026-12-28T10:00:00Z',
        },
      ],
      sources: { [revokedId]: null },
      factoryFlow: {
        stage: 'implement',
        stages: ['triage', 'implement'],
        workStatus: 'working',
      },
    })
    expect(revokedOnly).toBeNull()
  })

  it('never leaks an older turn dispatch or issue citation into a newer pure Q&A turn (working or cancelled)', async () => {
    await i18n.changeLanguage('en')
    const oldRunId = crypto.randomUUID()
    const oldIssueId = crypto.randomUUID()
    const priorHistoryChat = {
      ...baseChat(),
      items: [
        {
          position: 1,
          from: 'person' as const,
          text: 'Ship PR #42',
          tools: [],
          createdAt: '2026-12-28T09:00:00Z',
        },
        {
          position: 2,
          from: 'coordinator' as const,
          text: `Dispatched [[issue:${oldIssueId}]] and [[run:${oldRunId}]]`,
          tools: ['dispatch_run'],
          threads: [oldRunId],
          createdAt: '2026-12-28T09:01:00Z',
        },
        {
          position: 3,
          from: 'person' as const,
          text: 'What shortcut switches dark mode?',
          tools: [],
          createdAt: '2026-12-28T10:00:00Z',
        },
      ],
      sources: {
        [oldRunId]: { kind: 'run' as const, name: 'Old dispatched run' },
        [oldIssueId]: { kind: 'issue' as const, title: 'Old cited task' },
      },
    }

    expect(
      projectBotDispatchedWork({
        ...priorHistoryChat,
        factoryFlow: { stage: 'triage', stages: ['triage'], workStatus: 'working' },
      }),
    ).toBeNull()

    expect(
      projectBotDispatchedWork({
        ...priorHistoryChat,
        factoryFlow: { stage: 'cancelled', stages: ['triage', 'cancelled'], workStatus: 'done' },
      }),
    ).toBeNull()
  })
})

describe('3-pane Inbox helpers & ThreadStatusStrip role icon', () => {
  it('renders role-specific icon inside ThreadStatusStrip instead of hardcoded Code2', async () => {
    await i18n.changeLanguage('en')
    const { Search } = await import('lucide-react')
    const reviewStep = {
      id: 'att-rev-icon',
      position: 2,
      runId: 'run-2',
      stage: 'review' as const,
      role: 'review' as const,
      title: 'Review PR',
      agentName: null,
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
      if (el.type === Search) foundIcons.push(el.type)
      if (el.props?.children !== undefined) scan(el.props.children)
    }
    scan(tree)
    expect(foundIcons).toContain(Search)
  })

  it('formats long relative time, short dates, review changes/checks facts, answer submissions, middle truncation, CSV preview, ProgressRing, and InboxKindGlyph', async () => {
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
    expect(formatQuestionAnswerSubmission('Kafka', 'only for ingest')).toBe('Kafka – only for ingest')
    expect(formatQuestionAnswerSubmission(undefined, 'Use Redis')).toBe('Use Redis')
    expect(middleTruncate('short.md', 28)).toBe('short.md')
    expect(middleTruncate('very-long-architecture-load-test-results.csv', 24)).toContain('…')
    expect(parseCsvPreview('name,rps\n"Kafka, prod",20000\nSQS,5000\n')).toEqual([
      ['name', 'rps'],
      ['Kafka, prod', '20000'],
      ['SQS', '5000'],
    ])

    const ring = ProgressRing({ value: 0.5 }) as ElementNode
    expect(ring.type).toBe('svg')
    expect(ring.props?.viewBox).toBe('0 0 14 14')

    const { Check, Split } = await import('lucide-react')
    const qGlyph = InboxKindGlyph({ kind: 'question' }) as ElementNode
    expect((qGlyph.props?.children as ElementNode | undefined)?.type).toBe(Split)
    const doneGlyph = InboxKindGlyph({ kind: 'answered_question' }) as ElementNode
    expect((doneGlyph.props?.children as ElementNode | undefined)?.type).toBe(Check)
  })
})
