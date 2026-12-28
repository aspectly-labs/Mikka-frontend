import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  type FactoryBlueprintsData,
  type FactoryWorker,
  type FactoryWorkersData,
} from '@mikka/client'
import { Button, SectionTabs, SegmentedControl, SplitView } from '@mikka/ui'

type StateSlot = { value: unknown; setter: ReturnType<typeof vi.fn> }
const stateOverrides: unknown[] = []
const stateSlots: StateSlot[] = []
const queryResults = new Map<string, Record<string, unknown>>()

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
    useMemo: <T>(fn: () => T) => fn(),
    useRef: <T>(initial: T) => ({ current: initial }),
    useEffect: () => {},
    useState: <T>(initial: T | (() => T)) => {
      const value =
        stateOverrides.length > 0
          ? (stateOverrides.shift() as T)
          : typeof initial === 'function'
            ? (initial as () => T)()
            : initial
      const setter = vi.fn()
      stateSlots.push({ value, setter })
      return [value, setter] as const
    },
  }
})

vi.mock('@tanstack/react-query', () => ({
  useQuery: (opts: { queryKey: unknown[] }) => {
    const key = String(opts.queryKey[1] ?? '')
    return {
      data: undefined,
      error: null,
      isPending: false,
      isError: false,
      refetch: vi.fn(),
      ...queryResults.get(key),
    }
  },
}))

import FactoryBlueprintView, { collectBlueprintLayout } from './FactoryBlueprintView'
import {
  BlueprintInspector,
  filterStageRuns,
  formatTransitionRule,
  resolveStageWorker,
  resolveTransitionTargetStageId,
} from './BlueprintInspector'
import { Notice } from './controls'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const THREAD_ID = '55555555-5555-4555-8555-555555555555'
const TASK_ID = '33333333-3333-4333-8333-333333333333'
const ISSUE_ID = '44444444-4444-4444-8444-444444444444'
const ISO = '2026-12-28T22:30:00.000Z'

const SAMPLE_WORKERS: FactoryWorker[] = [
  {
    id: 'researcher',
    name: 'Researcher',
    kind: 'builtin',
    capabilityRole: 'analyst',
    stageIds: ['research'],
    conversationMode: 'isolated',
    routing: { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null },
    enabled: true,
    archivedAt: null,
  },
  {
    id: 'implementer',
    name: 'Implementer',
    kind: 'builtin',
    capabilityRole: 'implementer',
    stageIds: ['implement'],
    conversationMode: 'persistent',
    routing: { harness: 'codex', place: 'cloud', provider: null, model: null, effort: 'high' },
    enabled: true,
    archivedAt: null,
  },
]

const SAMPLE_BLUEPRINTS: FactoryBlueprintsData = {
  version: 1,
  specVersion: '0.2.0',
  activeBlueprintId: 'core',
  blueprints: [
    {
      specVersion: '0.2.0',
      id: 'core',
      name: 'Core Factory',
      description: 'Unified Warp Factory lifecycle with visited-only stage skipping and human gates.',
      entry: 'research',
      stages: [
        {
          id: 'research',
          name: 'Research',
          workerId: 'researcher',
          skippable: true,
          to: [{ to: 'work', when: 'Context gathered and task is ready to enter work scope' }],
        },
        {
          id: 'triage',
          name: 'Triage',
          internalStage: 'clarify',
          workerId: 'triager',
          scopeId: 'work',
          skippable: true,
          to: [
            { to: 'implement', when: 'Answer outcome skips specification', rule: { outcomeIn: ['answer'] } },
            { to: 'implement', when: 'Direct request needs no specification', rule: { needsSpec: false } },
            { to: 'spec', when: 'Engineering work requires a specification' },
          ],
        },
        {
          id: 'spec',
          name: 'Spec',
          internalStage: 'spec',
          workerId: 'planner',
          gate: 'spec_approval',
          scopeId: 'work',
          skippable: true,
          to: [
            { to: 'implement', when: 'Answer skips spec approval', rule: { outcomeIn: ['answer'] } },
            { to: 'implement', when: 'Specification approved and ready to implement' },
          ],
        },
        {
          id: 'implement',
          name: 'Implement',
          internalStage: 'execute',
          workerId: 'implementer',
          scopeId: 'work',
          to: [
            { to: 'completed', when: 'Answer outcome completes directly', rule: { outcomeIn: ['answer'] } },
            {
              to: 'handoff',
              when: 'Repair after review goes straight to handoff',
              rule: { outcomeNotIn: ['answer'], reviewed: true },
            },
            {
              to: 'review',
              when: 'Candidate ready for independent review',
              rule: { outcomeNotIn: ['answer'], reviewed: false },
            },
          ],
        },
        {
          id: 'review',
          name: 'Review',
          internalStage: 'review',
          workerId: 'reviewer',
          scopeId: 'work',
          skippable: true,
          to: [
            { to: 'completed', when: 'Answer outcome terminates', rule: { outcomeIn: ['answer'] } },
            { to: 'handoff', when: 'Independent review completed and ready for human handoff' },
          ],
        },
        {
          id: 'handoff',
          name: 'Handoff',
          internalStage: 'approval',
          internalStages: ['approval', 'publish', 'monitor'],
          gate: 'human_review',
          skippable: true,
          to: [
            { to: 'completed', when: 'Answer skips human handoff', rule: { outcomeIn: ['answer'] } },
            { to: 'completed', when: 'Human approved and changes published or accepted' },
          ],
        },
      ],
      scopes: [
        {
          id: 'work',
          name: 'Work',
          entry: 'triage',
          stageIds: ['triage', 'spec', 'implement', 'review'],
          to: [{ to: 'handoff', when: 'Work scope completed' }],
        },
      ],
      gates: [
        { id: 'spec_approval', kind: 'spec_approval', name: 'Spec approval', stageId: 'spec' },
        { id: 'human_review', kind: 'human_review', name: 'Human review', stageId: 'handoff' },
      ],
      digest: 'a'.repeat(64),
      yaml: 'specVersion: 0.2.0\nid: core\nentry: research\n',
    },
  ],
  stageCounts: {
    research: { active: 1, waiting: 0, failed: 0, total: 1 },
    implement: { active: 2, waiting: 1, failed: 1, total: 4 },
    handoff: { active: 0, waiting: 2, failed: 0, total: 2 },
  },
  recentRuns: [
    {
      id: TASK_ID,
      issueId: ISSUE_ID,
      threadId: THREAD_ID,
      title: 'Fix blueprint rendering',
      stage: 'implement',
      internalStage: 'execute',
      status: 'running',
      workStatus: 'working',
      workerId: 'implementer',
      updatedAt: ISO,
    },
    {
      id: '66666666-6666-4666-8666-666666666666',
      issueId: ISSUE_ID,
      threadId: null,
      title: 'Triage intake',
      stage: 'triage',
      internalStage: 'clarify',
      status: 'passed',
      workStatus: 'done',
      workerId: 'triager',
      updatedAt: ISO,
    },
  ],
  humanReviewCount: 2,
}

type El = { type: unknown; props?: Record<string, unknown> }

function walk(node: unknown, visit: (el: El) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  const el = node as El
  visit(el)
  if (typeof el.type === 'function') {
    if (el.type === SplitView) {
      walk(el.props?.children, visit)
      walk(el.props?.detail, visit)
      return
    }
    if (el.type === SectionTabs) {
      const items = (el.props?.items as { content: unknown }[]) ?? []
      for (const item of items) walk(item.content, visit)
      return
    }
    if (el.type === Button || el.type === SegmentedControl || el.type === Notice) {
      walk(el.props?.children, visit)
      return
    }
    walk((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (el.props?.children !== undefined) walk(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join(' ')
  const el = node as El
  if (typeof el.type === 'function') {
    if (el.type === SplitView) return collectText(el.props?.children) + ' ' + collectText(el.props?.detail)
    if (el.type === SectionTabs)
      return ((el.props?.items as { label: string; content: unknown }[]) ?? [])
        .map((i) => i.label + ' ' + collectText(i.content))
        .join(' ')
    if (el.type === SegmentedControl)
      return ((el.props?.options as { label: string }[]) ?? []).map((o) => o.label).join(' ')
    if (el.type === Button) return collectText(el.props?.children)
    if (el.type === Notice) return ''
    return collectText((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  stateOverrides.length = 0
  stateSlots.length = 0
  queryResults.clear()
  queryResults.set('factoryBlueprints', { data: SAMPLE_BLUEPRINTS })
  queryResults.set('factoryWorkers', { data: { workers: SAMPLE_WORKERS } satisfies FactoryWorkersData })
})

describe('FactoryBlueprintView & BlueprintInspector', () => {
  it('lays out research -> work scope [triage -> spec -> implement -> review] -> handoff and filters strictly by stage id', () => {
    const layout = collectBlueprintLayout(SAMPLE_BLUEPRINTS.blueprints[0])
    expect(layout.topNodes.map((n) => (n.kind === 'stage' ? n.stage.id : 'scope:' + n.scope.id))).toEqual([
      'research',
      'scope:work',
      'handoff',
    ])
    const workScope = layout.topNodes[1]
    expect(workScope.kind === 'scope' && workScope.stages.map((s) => s.id)).toEqual([
      'triage',
      'spec',
      'implement',
      'review',
    ])
    expect(
      resolveTransitionTargetStageId('work', new Set(layout.stageById.keys()), layout.scopeEntries),
    ).toBe('triage')
    expect(formatTransitionRule({ outcomeIn: ['answer'], needsSpec: true })).toBe(
      'outcome=answer · needsSpec=true',
    )
    expect(
      filterStageRuns(SAMPLE_BLUEPRINTS.recentRuns, layout.stageById.get('implement')!, false),
    ).toHaveLength(1)
    expect(
      filterStageRuns(SAMPLE_BLUEPRINTS.recentRuns, layout.stageById.get('research')!, false),
    ).toHaveLength(0)
    expect(
      filterStageRuns(SAMPLE_BLUEPRINTS.recentRuns, layout.stageById.get('implement')!, true),
    ).toHaveLength(2)
    const disabledWorker: FactoryWorker = {
      ...SAMPLE_WORKERS[0],
      id: 'disabled-custom',
      stageIds: ['handoff'],
      enabled: false,
    }
    expect(resolveStageWorker(layout.stageById.get('handoff')!, [disabledWorker])).toBeUndefined()
  })

  it('renders Diagram view with deduplicated targets, active highlight, transitions jump, worker link, and human review bar', () => {
    const open = vi.fn(async () => {})
    const openWorkers = vi.fn()
    const tree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open,
      openWorkers,
    })

    const text = collectText(tree)
    expect(text).toContain('Core Factory')
    expect(text).toContain('v0.2.0')
    expect(text).toContain('Diagram')
    expect(text).toContain('Definition')
    expect(text).toContain('2 require human review')
    expect(text).toContain('Researcher')
    expect(text).not.toMatch(/[\u4e00-\u9fff]/)

    const buttons: El[] = []
    let segControl: El | undefined
    let triageCardText = ''
    let selectedCardId = ''
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.type === SegmentedControl && el.props?.label === 'Diagram / Definition') segControl = el
      if (el.type === 'div' && el.props?.['data-stage-id'] === 'triage') triageCardText = collectText(el)
      if (el.type === 'div' && el.props?.['data-selected'] === 'true')
        selectedCardId = String(el.props?.['data-stage-id'])
    })
    expect(selectedCardId).toBe('research')
    // Triage has 2 rules targeting 'implement' — diagram card deduplicates outgoing target chips
    expect(triageCardText.match(/\bimplement\b/g)).toHaveLength(1)

    expect(segControl).toBeDefined()
    ;(segControl!.props!.onValueChange as (v: string) => void)('definition')
    expect(stateSlots[0].setter).toHaveBeenCalledWith('definition')

    // Outgoing edge to 'work' resolves to 'triage' entry stage and updates selection
    const triageJump = buttons.find(
      (b) => collectText(b).includes('Triage') && b.props?.['aria-pressed'] === undefined,
    )
    expect(triageJump).toBeDefined()
    ;(triageJump!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith('triage')

    // Configure workers jumps to Settings -> Workers
    const cfgWorkers = buttons.find((b) => collectText(b).includes('Configure workers'))
    expect(cfgWorkers).toBeDefined()
    ;(cfgWorkers!.props!.onClick as () => void)()
    expect(openWorkers).toHaveBeenCalledTimes(1)

    // Bottom human-review CTA jumps to Inbox
    const openInbox = buttons.find((b) => collectText(b).includes('Open Inbox'))
    expect(openInbox).toBeDefined()
    expect(openInbox!.props?.variant).toBe('primary')
    ;(openInbox!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('inbox')
  })

  it('switches to Definition YAML view with code-block and shows All clear when humanReviewCount is 0', () => {
    queryResults.set('factoryBlueprints', {
      data: { ...SAMPLE_BLUEPRINTS, humanReviewCount: 0 },
    })
    stateOverrides.push('definition')
    const tree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })

    const text = collectText(tree)
    expect(text).toContain('core.yaml')
    expect(text).toContain('specVersion: 0.2.0')
    expect(text).toContain('Copy YAML')
    expect(text).toContain('All clear')
  })

  it('renders real Notice error with retry instead of fake empty state when API fails', () => {
    const err = new ApiError(500, 'internal_error', 'req-err-1')
    const refetch = vi.fn()
    queryResults.set('factoryBlueprints', { isError: true, error: err, refetch })

    const tree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })

    let notice: El | undefined
    walk(tree, (el) => {
      if (el.type === Notice) notice = el
    })
    expect(notice?.props?.error).toBe(err)
    expect(notice?.props?.retry).toBe(refetch)
  })

  it('opens thread or tasks from BlueprintInspector Executions with text status label and translates cleanly in zh-CN', async () => {
    await i18n.changeLanguage('zh-CN')
    const layout = collectBlueprintLayout(SAMPLE_BLUEPRINTS.blueprints[0])
    const open = vi.fn(async () => {})
    stateOverrides.push('executions', true)
    const tree = BlueprintInspector({
      stage: layout.stageById.get('implement')!,
      scopeName: 'Work',
      stageIds: new Set(layout.stageById.keys()),
      stageNames: new Map(layout.allStages.map((s) => [s.id, s.name])),
      scopeEntries: layout.scopeEntries,
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      recentRuns: SAMPLE_BLUEPRINTS.recentRuns,
      workers: SAMPLE_WORKERS,
      onSelectStage: vi.fn(),
      onOpenThread: open,
      onOpenWorkers: vi.fn(),
    })

    const text = collectText(tree)
    expect(text).toContain('配置')
    expect(text).toContain('执行记录')
    expect(text).toContain('实现')
    expect(text).toContain('进行中')
    expect(text).toContain('已通过')
    expect(text).toContain('Fix blueprint rendering')

    const buttons: El[] = []
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
    })
    const threadRow = buttons.find((b) => collectText(b).includes('Fix blueprint rendering'))
    expect(threadRow).toBeDefined()
    ;(threadRow!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('thread:' + THREAD_ID)

    const tasksRow = buttons.find((b) => collectText(b).includes('Triage intake'))
    expect(tasksRow).toBeDefined()
    ;(tasksRow!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('tasks')
  })
})
