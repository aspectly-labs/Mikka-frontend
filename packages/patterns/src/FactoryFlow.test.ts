import { i18n } from '@mikka/i18n'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FactoryFlowData } from '@mikka/client'

const recordedEffects: { fn: () => void; deps: unknown[] | undefined }[] = []
const recordedSetters: ReturnType<typeof vi.fn>[] = []
let nextStateOverride: unknown
let hasStateOverride = false

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({ t: i18n.getFixedT('zh-CN', ns), i18n }),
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

import { BotFactoryStrip, FactoryFlowBar, scrollActiveStageIntoView } from './FactoryFlow'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  projectBotFactory,
  projectWarpFactory,
  resolveFactoryHandoff,
  resolveStageState,
} from './FactoryProjection'

beforeEach(() => {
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
    if (skipHookComponents && (el.type as { name?: string }).name === 'FactoryHandoff') {
      visit(el)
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
    if ((el.type as { name?: string }).name === 'FactoryHandoff') return ''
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
beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})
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
    expect(factoryCompletionLabel('answered')).toBe('快速问答')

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
    expect(text).toContain('快速问答')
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

describe('BotFactoryStrip convergence', () => {
  it('maps working, failed, and completed Bot chats onto Warp Factory stages honestly', () => {
    expect(projectBotFactory({ working: true })).toMatchObject({
      outcome: 'answer',
      stage: 'triage',
      stages: ['triage'],
      working: true,
    })
    expect(projectBotFactory({ working: false, failed: true })).toMatchObject({
      outcome: 'unknown',
      stage: 'triage',
      stages: ['triage'],
      needsYou: '执行失败',
      needsYouKind: 'failed',
      working: false,
    })
    expect(projectBotFactory({ working: false, failed: false })).toMatchObject({
      outcome: 'answer',
      stage: 'completed',
      stages: ['triage', 'completed'],
      completion: 'answered',
      working: false,
    })
  })

  it('renders compact 快速问答 · 分诊 → 完成 convergence strip and active/failed variants', () => {
    const completedTree = BotFactoryStrip({ working: false, failed: false })
    const completedElements: ElementNode[] = []
    walkTree(completedTree, (el) => completedElements.push(el))
    const root = completedElements.find((el) => el.props?.['data-slot'] === 'bot-factory-strip')
    expect(root?.props?.['data-outcome']).toBe('answer')
    expect(root?.props?.['data-stage']).toBe('completed')
    const connectors = completedElements
      .filter((el) => el.props?.['data-stage-connector'] !== undefined)
      .map((el) => el.props?.['data-stage-connector'])
    expect(connectors).toEqual(['direct'])
    const completedText = collectText(completedTree)
    expect(completedText).toContain('快速问答')
    expect(completedText).toContain('分诊')
    expect(completedText).toContain('→')
    expect(completedText).toContain('完成')
    expect(completedText).not.toContain('实现')

    const activeTree = BotFactoryStrip({ working: true, failed: false })
    const activeItems: ElementNode[] = []
    walkTree(activeTree, (el) => {
      if (el.type === 'li') activeItems.push(el)
    })
    expect(activeItems.map((el) => [el.props?.['data-stage-id'], el.props?.['data-stage-state']])).toEqual([
      ['triage', 'active'],
    ])

    const failedTree = BotFactoryStrip({ working: false, failed: true })
    const failedItems: ElementNode[] = []
    walkTree(failedTree, (el) => {
      if (el.type === 'li') failedItems.push(el)
    })
    expect(failedItems.map((el) => [el.props?.['data-stage-id'], el.props?.['data-stage-state']])).toEqual([
      ['triage', 'attention'],
    ])
    expect(collectText(failedTree)).toContain('需要你 · 执行失败')
  })
})
