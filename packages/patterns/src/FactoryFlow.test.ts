import { describe, expect, it } from 'vitest'
import type { Detail, Pull } from '@mikka/client'
import {
  computeSkippedStages,
  FactoryFlowBar,
  hasSkippedStagesBetween,
  projectWarpFactory,
  resolveStageState,
} from './FactoryFlow'

function makeDetail(status: string, tools: string[] = []): Detail {
  const id = crypto.randomUUID()
  return {
    thread: {
      id,
      threadId: id,
      latestRunId: id,
      prompt: '帮我确认一下实现方案',
      status,
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: true,
      detail: { name: '测试线程' },
    },
    chunks: tools.map((toolName, i) => ({
      at: `2026-12-25T00:00:0${i}Z`,
      chunk: { type: 'tool-input-start', toolName },
    })),
    chunksAppend: false,
    chunkCursor: null,
    messages: [],
    historyPage: { chain: id, before: null, count: tools.length, latest: null, append: false },
  }
}

function makePull(state: Pull['state']): Pull {
  return {
    repo: 'aspectly-labs/Mikka-frontend',
    number: 15,
    runId: crypto.randomUUID(),
    url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/15',
    title: 'Capy L2/L3 menus',
    state,
    headSha: 'a'.repeat(40),
    autoMerge: false,
    mergeIntentState: null,
  }
}

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  if (typeof el.type === 'function') {
    walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
  }
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (typeof el.type === 'function') {
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

describe('projectWarpFactory', () => {
  it('converges simple Q&A directly from triage to completed, skipping spec/implement/review/handoff', () => {
    const flow = projectWarpFactory(makeDetail('succeeded'), [], 'ready')
    expect(flow.outcome).toBe('answer')
    expect(flow.stage).toBe('completed')
    expect(flow.stages).toEqual(['triage', 'completed'])
    expect(flow.skippedStages).toEqual(['spec', 'implement', 'review', 'handoff'])
    expect(flow.stages).not.toContain('spec')
    expect(flow.stages).not.toContain('implement')
    expect(flow.stages).not.toContain('review')
  })

  it('never flashes answer while pulls are loading or unavailable on non-owned threads', () => {
    expect(projectWarpFactory(makeDetail('succeeded'), undefined, 'loading').outcome).toBe('pending')
    expect(projectWarpFactory(makeDetail('succeeded'), null, 'unavailable').outcome).toBe('unknown')
    expect(projectWarpFactory(makeDetail('failed'), [], 'ready')).toMatchObject({
      outcome: 'unknown',
      needsYou: '执行失败',
      skippedStages: [],
    })
  })

  it('surfaces handoff and PR CTA without fabricating an unverified review stage', () => {
    const flow = projectWarpFactory(makeDetail('succeeded', ['edit_file']), [makePull('open')], 'ready')
    expect(flow.outcome).toBe('delivery')
    expect(flow.stage).toBe('handoff')
    expect(flow.stages).toEqual(['triage', 'implement', 'handoff'])
    expect(flow.skippedStages).toEqual(['spec', 'review'])
    expect(flow.stages).not.toContain('review')
    expect(flow.needsYou).toBe('PR 待审')
    expect(flow.pullUrl).toBe('https://github.com/aspectly-labs/Mikka-frontend/pull/15')
  })

  it('distinguishes closed-unmerged PRs from merged completion', () => {
    const closed = projectWarpFactory(makeDetail('succeeded', ['edit_file']), [makePull('closed')], 'ready')
    expect(closed.stage).toBe('handoff')
    expect(closed.needsYou).toBe('PR 已关闭')
    expect(closed.stages).not.toContain('completed')

    const merged = projectWarpFactory(makeDetail('succeeded', ['run_tests']), [makePull('merged')], 'ready')
    expect(merged.stage).toBe('completed')
    expect(merged.stages).toEqual(['triage', 'implement', 'handoff', 'completed'])
    expect(merged.skippedStages).toEqual(['spec', 'review'])
    expect(merged.needsYou).toBeUndefined()
  })

  it('treats waiting threads honestly as handoff requiring user response rather than completed Q&A', () => {
    const waitingQa = projectWarpFactory(makeDetail('waiting'), [], 'ready')
    expect(waitingQa.stage).toBe('handoff')
    expect(waitingQa.needsYou).toBe('等待回应')
    expect(waitingQa.stages).toEqual(['triage', 'handoff'])
    expect(waitingQa.skippedStages).toEqual(['spec', 'implement', 'review'])

    const waitingDelivery = projectWarpFactory(makeDetail('waiting_input', ['edit_file']), [], 'ready')
    expect(waitingDelivery.outcome).toBe('delivery')
    expect(waitingDelivery.stage).toBe('handoff')
    expect(waitingDelivery.needsYou).toBe('等待回应')
    expect(waitingDelivery.stages).toEqual(['triage', 'implement', 'handoff'])
    expect(waitingDelivery.skippedStages).toEqual(['spec', 'review'])
  })

  it('computes skipped stage connectors and deterministic stage states cleanly', () => {
    expect(computeSkippedStages(['triage', 'implement', 'completed'])).toEqual(['spec', 'review', 'handoff'])
    expect(hasSkippedStagesBetween('triage', 'completed')).toBe(true)
    expect(hasSkippedStagesBetween('handoff', 'completed')).toBe(false)
    expect(resolveStageState('triage', { stage: 'implement' }, true)).toBe('done')
    expect(resolveStageState('implement', { stage: 'implement' }, true)).toBe('active')
    expect(resolveStageState('handoff', { stage: 'handoff', needsYou: 'PR 待审' }, false)).toBe('attention')
    expect(resolveStageState('cancelled', { stage: 'cancelled' }, false)).toBe('cancelled')
  })
})

describe('FactoryFlowBar rendering', () => {
  it('renders visited-only Q&A progression with skipped connector, aria-current="step", and zero fabricated stage labels', () => {
    const tree = FactoryFlowBar({ view: makeDetail('succeeded'), pulls: [], pullsState: 'ready' })
    const elements: ElementNode[] = []
    walkTree(tree, (el) => elements.push(el))

    const root = elements.find((el) => el.props?.['data-slot'] === 'factory-flow-bar')
    expect(root?.props?.['data-outcome']).toBe('answer')
    expect(root?.props?.['data-stage']).toBe('completed')
    expect(root?.props?.['data-skipped-stages']).toBe('spec,implement,review,handoff')
    expect(root?.props?.['data-skipped-count']).toBe(4)

    const items = elements.filter((el) => el.type === 'li')
    expect(items).toHaveLength(2)
    expect(items[0].props?.['data-stage-id']).toBe('triage')
    expect(items[0].props?.['data-stage-state']).toBe('done')
    expect(items[0].props?.['aria-current']).toBeUndefined()
    expect(items[1].props?.['data-stage-id']).toBe('completed')
    expect(items[1].props?.['data-stage-state']).toBe('done')
    expect(items[1].props?.['aria-current']).toBe('step')

    const connectors = elements.filter((el) => el.props?.['data-stage-connector'] !== undefined)
    expect(connectors.map((el) => el.props?.['data-stage-connector'])).toEqual(['skipped'])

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
      view: makeDetail('running', ['edit_file']),
      pulls: [],
      pullsState: 'ready',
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
      view: makeDetail('succeeded', ['edit_file']),
      pulls: [makePull('merged')],
      pullsState: 'ready',
    })
    const connectors: unknown[] = []
    walkTree(mergedTree, (el) => {
      if (el.props?.['data-stage-connector'] !== undefined) {
        connectors.push(el.props['data-stage-connector'])
      }
    })
    expect(connectors).toEqual(['skipped', 'skipped', 'direct'])
  })
})
