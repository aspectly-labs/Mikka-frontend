import { i18n } from '@mikka/i18n'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  type FactoryBlueprint,
  type FactoryBlueprintsData,
  type FactoryWorker,
  type FactoryWorkersData,
} from '@mikka/client'
import { Button, DropdownMenu, SectionTabs, SegmentedControl, SplitView } from '@mikka/ui'

type StateSlot = { value: unknown; setter: ReturnType<typeof vi.fn> }
const stateOverrides: unknown[] = []
const stateSlots: StateSlot[] = []
const queryResults = new Map<string, Record<string, unknown>>()
const rfZoomIn = vi.fn()
const rfZoomOut = vi.fn()
const rfFitView = vi.fn()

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

vi.mock('@xyflow/react/dist/style.css', () => ({}))
vi.mock('@xyflow/react', () => ({
  MarkerType: { ArrowClosed: 'arrowclosed' },
  Position: { Top: 'top', Bottom: 'bottom', Left: 'left', Right: 'right' },
  BackgroundVariant: { Dots: 'dots' },
  Handle: () => null,
  Background: () => null,
  Panel: ({ children }: { children?: unknown }) => children ?? null,
  ReactFlowProvider: ({ children }: { children?: unknown }) => children ?? null,
  useReactFlow: () => ({ fitView: rfFitView, zoomIn: rfZoomIn, zoomOut: rfZoomOut }),
  ReactFlow: ({
    nodes,
    nodeTypes,
    children,
  }: {
    nodes: { id: string; type?: string; data: unknown }[]
    nodeTypes: Record<string, (props: { id: string; data: unknown }) => unknown>
    children?: unknown
  }) => [
    ...nodes.map((n) => (n.type && nodeTypes[n.type] ? nodeTypes[n.type]({ id: n.id, data: n.data }) : null)),
    children,
  ],
}))

import FactoryBlueprintView, { collectBlueprintLayout } from './FactoryBlueprintView'
import { buildBlueprintGraph, buildStageRunTiles } from './BlueprintLayout'
import {
  collectScopeTransitions,
  filterStageRuns,
  resolveStageWorker,
  summarizeBlueprintEdgeLabel,
} from './blueprintMeta'
import { BlueprintInspector } from './BlueprintInspector'
import { Notice } from './controls'

import { workerRoutingMeta, workerSummaryMeta } from './workerMeta'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const THREAD_ID = '55555555-5555-4555-8555-555555555555'
const TASK_ID = '33333333-3333-4333-8333-333333333333'
const ISSUE_ID = '44444444-4444-4444-8444-444444444444'
const ISO = '2026-12-28T22:30:00.000Z'

const SAMPLE_WORKERS: FactoryWorker[] = [
  {
    id: 'triager',
    name: 'Triager',
    kind: 'builtin',
    capabilityRole: 'classifier',
    stageIds: ['triage'],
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
      entry: 'work',
      stages: [
        {
          id: 'triage',
          name: 'Triage',
          description:
            'Clarify missing information or permissions, or answer straightforward questions directly.',
          internalStage: 'clarify',
          workerId: 'triager',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'completed',
              when: 'Question answered directly without code changes',
              rule: { outcomeIn: ['answer'], directAnswer: true },
            },
            { to: 'implement', when: 'Answer outcome skips planning', rule: { outcomeIn: ['answer'] } },
            {
              to: 'implement',
              when: 'Direct request needs no plan',
              rule: { outcomeNotIn: ['answer'], needsSpec: false },
            },
            { to: 'spec', when: 'Engineering work requires a plan' },
          ],
        },
        {
          id: 'spec',
          name: 'Plan',
          description: 'Author a concrete plan and acceptance criteria.',
          internalStage: 'spec',
          workerId: 'planner',
          gate: 'spec_approval',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'implement',
              when: 'Answer outcome skips specification approval',
              rule: { outcomeIn: ['answer'] },
            },
            { to: 'implement', when: 'Specification approved and ready to implement' },
          ],
        },
        {
          id: 'implement',
          name: 'Implement',
          description: 'Execute the requested change or produce the answer.',
          internalStage: 'execute',
          workerId: 'implementer',
          scopeId: 'work',
          to: [
            {
              to: 'completed',
              when: 'Answer outcome completes directly without review or handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'completed',
              when: 'A direct thread delivered its result without an approval request',
              rule: { outcomeIn: ['deliverable'], directDelivery: true },
            },
            {
              to: 'handoff',
              when: 'Repair after an earlier independent review goes straight to handoff',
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
          description: 'Independently verify acceptance criteria on the immutable candidate.',
          internalStage: 'review',
          workerId: 'reviewer',
          scopeId: 'work',
          skippable: true,
          to: [
            {
              to: 'completed',
              when: 'Answer outcome terminates without handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'implement',
              when: 'Independent review requested changes',
              rule: { repair: true },
            },
            { to: 'handoff', when: 'Independent review completed and ready for human handoff' },
          ],
        },
        {
          id: 'handoff',
          name: 'Handoff',
          description: 'Human review, approval, and publication or acceptance of the candidate.',
          internalStage: 'approval',
          internalStages: ['approval', 'publish', 'monitor'],
          gate: 'human_review',
          skippable: true,
          to: [
            { to: 'completed', when: 'Answer outcome skips human handoff', rule: { outcomeIn: ['answer'] } },
            { to: 'completed', when: 'Human approved and changes published or accepted' },
          ],
        },
      ],
      scopes: [
        {
          id: 'work',
          name: 'Work',
          description: 'Iterative triage, planning, implementation, and independent review loop.',
          entry: 'triage',
          stageIds: ['triage', 'spec', 'implement', 'review'],
          to: [
            {
              to: 'completed',
              when: 'Question answered directly without human handoff',
              rule: { outcomeIn: ['answer'] },
            },
            {
              to: 'completed',
              when: 'A direct thread delivered its result without an approval request',
              rule: { outcomeIn: ['deliverable'], directDelivery: true },
            },
            { to: 'handoff', when: 'Work scope completed with a candidate for human review' },
          ],
        },
      ],
      gates: [
        { id: 'spec_approval', kind: 'spec_approval', name: 'Spec approval', stageId: 'spec' },
        { id: 'human_review', kind: 'human_review', name: 'Human review', stageId: 'handoff' },
      ],
      digest: 'a'.repeat(64),
      yaml: 'specVersion: 0.2.0\nid: core\nentry: work\n',
    },
  ],
  stageCounts: {
    triage: { active: 0, waiting: 0, failed: 0, total: 0 },
    spec: { active: 0, waiting: 1, failed: 0, total: 1 },
    implement: { active: 2, waiting: 1, failed: 1, total: 4 },
    review: { active: 1, waiting: 0, failed: 0, total: 2 },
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
    if (
      el.type === Button ||
      el.type === SegmentedControl ||
      el.type === DropdownMenu ||
      el.type === Notice
    ) {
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
    if (el.type === Button || el.type === DropdownMenu) return collectText(el.props?.children)
    if (el.type === Notice) return ''
    return collectText((el.type as (p: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  stateOverrides.length = 0
  stateSlots.length = 0
  rfZoomIn.mockClear()
  rfZoomOut.mockClear()
  rfFitView.mockClear()
  queryResults.clear()
  queryResults.set('factoryBlueprints', { data: SAMPLE_BLUEPRINTS })
  queryResults.set('factoryWorkers', { data: { workers: SAMPLE_WORKERS } satisfies FactoryWorkersData })
})

describe('stage worker bindings', () => {
  it('distinguishes native continuity from a fresh Eve context on both worker surfaces', () => {
    const worker = SAMPLE_WORKERS[1]!
    const translate = (key: string) => key
    const inherited = { ...worker, routing: { ...worker.routing, harness: 'inherit' as const } }
    expect(workerRoutingMeta(worker, translate)).toBe('Codex · Persistent')
    expect(workerSummaryMeta(inherited, translate)).toBe(
      'Implementer · Workspace default · CLI can resume, Eve starts fresh',
    )
    expect(
      workerRoutingMeta({ ...inherited, routing: { ...inherited.routing, provider: 'openai' } }, translate),
    ).toBe('Eve Factory · Isolated')
    expect(
      workerRoutingMeta(
        { ...inherited, routing: { ...inherited.routing, harness: 'eve_factory' } },
        translate,
      ),
    ).toBe('Eve Factory · Isolated')
    expect(workerRoutingMeta(SAMPLE_WORKERS[0]!, translate)).toBe('Workspace default · Isolated')
  })
  it('respects an explicit, active worker ID even when another worker advertises the stage', () => {
    const stage = SAMPLE_BLUEPRINTS.blueprints[0]!.stages[0]!
    const [worker] = SAMPLE_WORKERS
    expect(resolveStageWorker(stage, SAMPLE_WORKERS)).toBe(worker)
    expect(resolveStageWorker({ ...stage, workerId: 'missing' }, SAMPLE_WORKERS)).toBeUndefined()
    expect(resolveStageWorker({ ...stage, workerId: null }, SAMPLE_WORKERS)).toBeUndefined()
    expect(resolveStageWorker(stage, [{ ...worker!, enabled: false }])).toBeUndefined()
    expect(resolveStageWorker(stage, [{ ...worker!, archivedAt: '2026-12-25T00:00:00Z' }])).toBeUndefined()
  })
})

describe('BlueprintLayout 1-spine Warp topology, scope hierarchy, & arbitrary OFS v0.2.0 support', () => {
  it('lays out single-spine Start -> Work [Triage..Review] -> Handoff -> Completed with non-overlapping channels and 3-level edge collectors', () => {
    const bp = SAMPLE_BLUEPRINTS.blueprints[0]
    const layout = collectBlueprintLayout(bp)
    const graph = buildBlueprintGraph({
      layout,
      selection: { kind: 'stage', stageId: 'implement' },
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      resolveWorker: (stage) => resolveStageWorker(stage, SAMPLE_WORKERS),
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => summarizeBlueprintEdgeLabel(e, layout.stageById, i18n.getFixedT('en', 'factory')),
      onSelect: vi.fn(),
    })

    // Single vertical spine centered at x=0 for scope:work
    const scopeNode = graph.nodes.find((n) => n.id === 'scope:work')!
    expect(scopeNode.position.x).toBe(0)
    expect(scopeNode.type === 'scopeGroup' ? scopeNode.data.usedHandles : []).toEqual(['top', 'entry-out'])
    const nested = graph.nodes.filter((n) => n.parentId === 'scope:work')
    expect(nested.map((n) => n.id)).toEqual(['triage', 'spec', 'implement', 'review'])
    expect(nested[0].type === 'stage' ? nested[0].data.usedHandles : []).toContain('top')
    for (let i = 1; i < nested.length; i++) {
      expect(nested[i].position.y).toBeGreaterThan(nested[i - 1].position.y)
    }
    expect(graph.nodes[0].id).toBe('start')
    expect(graph.nodes.at(-1)?.id).toBe('completed')

    // Spine terminates cleanly on Work frame edge (start->scope:work), plus rework left rail & right bypass channels
    expect(graph.edges.filter((e) => e.data?.kind === 'spine').map((e) => e.id)).toEqual([
      'start->scope:work',
      'scope:work->triage',
      'triage->spec',
      'spec->implement',
      'implement->review',
      'review->handoff',
      'handoff->completed',
    ])
    const rework = graph.edges.find((e) => e.id === 'review->implement')!
    expect(rework.data?.kind).toBe('rework')
    expect(rework.sourceHandle).toBe('left-out')
    expect(rework.targetHandle).toBe('left-in')
    expect(rework.label).toBe('Rework')

    const triageToImp = graph.edges.find((e) => e.id === 'triage->implement')!
    const impToHandoff = graph.edges.find((e) => e.id === 'implement->handoff')!
    const revToDone = graph.edges.find((e) => e.id === 'review->completed')!
    const impToDone = graph.edges.find((e) => e.id === 'implement->completed')!
    const triageToDone = graph.edges.find((e) => e.id === 'triage->completed')!
    expect(triageToImp.label).toBe('Skip plan')
    expect(impToHandoff.label).toBeUndefined()
    expect(impToDone.label).toBeUndefined()
    expect(revToDone.label).toBeUndefined()
    expect(triageToDone.sourceHandle).toBe('right-out')
    // All 4 right bypass lanes clear Work container right border (48px) and stay >= 40px apart
    const offsets = [
      impToHandoff.pathOptions?.offset ?? 0,
      revToDone.pathOptions?.offset ?? 0,
      impToDone.pathOptions?.offset ?? 0,
      triageToDone.pathOptions?.offset ?? 0,
    ].sort((a, b) => a - b)
    expect(offsets[0]).toBeGreaterThanOrEqual(84)
    expect(new Set(offsets).size).toBe(4)
    for (let i = 1; i < offsets.length; i++) expect(offsets[i] - offsets[i - 1]).toBeGreaterThanOrEqual(40)

    // Direct answer label is scoped strictly to Triage -> Completed (or rule.directAnswer === true)
    const triageGraph = buildBlueprintGraph({
      layout,
      selection: { kind: 'stage', stageId: 'triage' },
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      resolveWorker: (stage) => resolveStageWorker(stage, SAMPLE_WORKERS),
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => summarizeBlueprintEdgeLabel(e, layout.stageById, i18n.getFixedT('en', 'factory')),
      onSelect: vi.fn(),
    })
    expect(triageGraph.edges.find((e) => e.id === 'triage->completed')?.label).toBe('Direct answer')
    expect(triageGraph.edges.find((e) => e.id === 'triage->implement')?.label).toBe('Skip plan')
    expect(
      summarizeBlueprintEdgeLabel(
        {
          kind: 'bypass',
          sourceId: 'intake',
          targetId: 'completed',
          transitions: [{ to: 'completed', when: 'Direct answer', rule: { directAnswer: true } }],
        },
        layout.stageById,
        i18n.getFixedT('en', 'factory'),
      ),
    ).toBe('Direct answer')

    // Preserve every ordered condition even when the path is physically shared.
    expect(layout.routes.map((route) => route.id)).toEqual([
      'start',
      'work:0',
      'work:1',
      'work:2',
      'start:work',
      'triage:0',
      'triage:1',
      'triage:2',
      'triage:3',
      'spec:0',
      'spec:1',
      'implement:0',
      'implement:1',
      'implement:2',
      'implement:3',
      'review:0',
      'review:1',
      'review:2',
      'handoff:0',
      'handoff:1',
    ])
    const work = collectScopeTransitions(layout, 'work')
    expect(work).toHaveLength(17)
    expect(work.find((route) => route.id === 'implement:1')?.condition?.rule?.directDelivery).toBe(true)
    expect(triageToImp.data?.routeIds).toEqual(['triage:1', 'triage:2'])
    const selected = buildBlueprintGraph({
      layout,
      selection: { kind: 'transition', routeId: 'triage:2' },
      stageCounts: {},
      resolveWorker: () => undefined,
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: () => undefined,
      onSelect: vi.fn(),
    })
    expect(selected.edges.filter((edge) => edge.data?.connected).map((edge) => edge.id)).toEqual([
      'triage->implement',
    ])
    expect(selected.edges.some((edge) => edge.animated)).toBe(false)
    expect(selected.edges.filter((edge) => edge.markerEnd).map((edge) => edge.id)).toEqual([
      'triage->implement',
    ])
    const scopeRoute = buildBlueprintGraph({
      layout,
      selection: { kind: 'transition', routeId: 'work:2' },
      stageCounts: {},
      resolveWorker: () => undefined,
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: () => undefined,
      onSelect: vi.fn(),
    })
    expect(scopeRoute.edges.filter((edge) => edge.data?.connected).map((edge) => edge.id)).toEqual([
      'scope:work->handoff',
    ])

    // Scope selection highlights Work edges cleanly WITHOUT noisy triple Direct answer pills
    const scopeGraph = buildBlueprintGraph({
      layout,
      selection: { kind: 'scope', scopeId: 'work' },
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      resolveWorker: (stage) => resolveStageWorker(stage, SAMPLE_WORKERS),
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => summarizeBlueprintEdgeLabel(e, layout.stageById, i18n.getFixedT('en', 'factory')),
      onSelect: vi.fn(),
    })
    expect(scopeGraph.edges.find((e) => e.id === 'start->scope:work')?.data?.connected).toBe(true)
    expect(scopeGraph.edges.find((e) => e.id === 'triage->spec')?.data?.connected).toBe(true)
    expect(scopeGraph.edges.find((e) => e.id === 'handoff->completed')?.style?.opacity).toBe(0.35)
    expect(scopeGraph.edges.find((e) => e.id === 'triage->completed')?.label).toBeUndefined()
    expect(scopeGraph.edges.find((e) => e.id === 'implement->completed')?.label).toBeUndefined()
    expect(scopeGraph.edges.find((e) => e.id === 'review->completed')?.label).toBeUndefined()
    expect(scopeGraph.edges.find((e) => e.id === 'review->implement')?.label).toBe('Rework')
  })

  it('supports arbitrary OFS v0.2.0 blueprints with skippable & non-skippable pre-scope stages with canvas/Overview parity', () => {
    const bp = SAMPLE_BLUEPRINTS.blueprints[0]
    const withPreStage: FactoryBlueprint = {
      ...bp,
      entry: 'research',
      stages: [
        {
          id: 'research',
          name: 'Research',
          skippable: true,
          to: [{ to: 'work', when: 'Context gathered' }],
        },
        ...bp.stages,
      ],
    }
    const layout = collectBlueprintLayout(withPreStage)
    const graph = buildBlueprintGraph({
      layout,
      selection: { kind: 'overview' },
      stageCounts: {},
      resolveWorker: () => undefined,
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => summarizeBlueprintEdgeLabel(e, layout.stageById, i18n.getFixedT('en', 'factory')),
      onSelect: vi.fn(),
    })
    expect(graph.edges.filter((e) => e.data?.kind === 'branch').map((e) => e.id)).toEqual([
      'start->research',
      'research->scope:work',
    ])
    expect(graph.edges.some((e) => e.id === 'start->scope:work')).toBe(false)
    expect(graph.edges.some((e) => e.id === 'start->triage')).toBe(false)
    expect(graph.edges.some((e) => e.id === 'research->completed')).toBe(false)
    expect(layout.routes.filter((r) => r.sourceId === 'start').map((r) => r.targetId)).toEqual(['research'])
    expect(layout.routes.find((r) => r.sourceId === 'research')?.targetId).toBe('work')

    const onSelect = vi.fn()
    const overviewTree = BlueprintInspector({
      layout,
      selection: { kind: 'overview' },
      stageNames: new Map(layout.allStages.map((s) => [s.id, s.name])),
      recentRuns: [],
      workers: [],
      onSelect,
      onOpenThread: vi.fn(async () => {}),
      onOpenWorkers: vi.fn(),
    })
    const transitionRows: { label: string; onClick?: () => void }[] = []
    let overviewTransEl: El | undefined
    walk(overviewTree, (el) => {
      if (el.props?.['data-slot'] === 'blueprint-overview-transitions') overviewTransEl = el
    })
    const norm = (node: unknown) => collectText(node).replace(/\s+/g, ' ').trim()
    walk(overviewTransEl, (el) => {
      if (el.type === Button && el.props?.variant === 'row')
        transitionRows.push({ label: norm(el), onClick: el.props.onClick as () => void })
    })
    expect(transitionRows).toHaveLength(layout.routes.length)
    expect(transitionRows[0].label).toContain('Start → Research')
    expect(transitionRows[1].label).toContain('Research → Work Context gathered')
    transitionRows[1].onClick!()
    expect(onSelect).toHaveBeenCalledWith({
      kind: 'transition',
      routeId: 'research:0',
      origin: { kind: 'overview' },
    })

    // Non-skippable pre-scope stage keeps Start -> Research only and terminates Research -> Work on scope frame edge
    const requiredPreStage: FactoryBlueprint = {
      ...withPreStage,
      stages: withPreStage.stages.map((s) => (s.id === 'research' ? { ...s, skippable: false } : s)),
    }
    const reqLayout = collectBlueprintLayout(requiredPreStage)
    const reqGraph = buildBlueprintGraph({
      layout: reqLayout,
      selection: { kind: 'overview' },
      stageCounts: {},
      resolveWorker: () => undefined,
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => summarizeBlueprintEdgeLabel(e, reqLayout.stageById, i18n.getFixedT('en', 'factory')),
      onSelect: vi.fn(),
    })
    expect(reqGraph.edges.some((e) => e.id === 'start->research')).toBe(true)
    expect(reqGraph.edges.some((e) => e.id === 'start->scope:work')).toBe(false)
    expect(reqGraph.edges.some((e) => e.id === 'research->scope:work')).toBe(true)
    expect(reqLayout.routes).toEqual(layout.routes)

    expect(
      summarizeBlueprintEdgeLabel(
        { kind: 'branch', sourceId: 'start', targetId: 'research', transitions: [] },
        layout.stageById,
        i18n.getFixedT('en', 'factory'),
      ),
    ).toBeUndefined()
  })

  it('orders live run tiles by urgency, resolves targets, and filters runs strictly', () => {
    expect(buildStageRunTiles({ active: 2, waiting: 1, failed: 1, total: 5 })).toEqual({
      tiles: ['failed', 'waiting', 'active', 'active', 'done'],
      overflow: 0,
      total: 5,
    })
    expect(buildStageRunTiles({ active: 5, waiting: 3, failed: 2, total: 12 }).overflow).toBe(4)
    const layout = collectBlueprintLayout(SAMPLE_BLUEPRINTS.blueprints[0])
    expect(layout.routes.find((r) => r.id === 'start:work')?.targetId).toBe('triage')
    expect(
      filterStageRuns(SAMPLE_BLUEPRINTS.recentRuns, layout.stageById.get('implement')!, false),
    ).toHaveLength(1)
    expect(
      filterStageRuns(SAMPLE_BLUEPRINTS.recentRuns, layout.stageById.get('implement')!, true),
    ).toHaveLength(2)
  })
})

describe('FactoryBlueprintView & 3-Level BlueprintInspector', () => {
  it('renders Level 1 Overview with lightweight indented tree, all transition rules in order, clean cards, zoom controls, and review bar', () => {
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
    expect(text).toContain('Start')
    expect(text).not.toContain('Foreman')
    expect(text).toContain('4 nested stages')
    expect(text).toContain('1 thread')
    expect(text).toContain('4 threads')
    expect(text).toContain('Threads')
    expect(text).toContain('Needs you · 2')
    expect(text).not.toMatch(/\bruns?\b/i)
    expect(text).not.toMatch(/[\u4e00-\u9fff]/)

    const buttons: El[] = []
    const tiles: string[] = []
    let overviewText = ''
    let overviewTransitionsText = ''
    let implementCardText = ''
    let specCardText = ''
    let navMapMenu: El | undefined
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.type === DropdownMenu && el.props?.label === 'Navigation map') navMapMenu = el
      if (el.props?.['data-slot'] === 'blueprint-overview') overviewText = collectText(el)
      if (el.props?.['data-slot'] === 'blueprint-overview-transitions')
        overviewTransitionsText = collectText(el)
      if (el.props?.['data-tile-status']) tiles.push(String(el.props['data-tile-status']))
      if (el.type === 'div' && el.props?.['data-stage-id'] === 'implement')
        implementCardText = collectText(el)
      if (el.type === 'div' && el.props?.['data-stage-id'] === 'spec') specCardText = collectText(el)
    })
    // Navigation map uses compact icon-only button matching Warp reference
    expect(navMapMenu?.props?.variant).toBe('icon')
    expect(navMapMenu?.props?.label).toBe('Navigation map')
    expect(navMapMenu?.props?.title).toBe('Navigation map')
    expect(collectText(navMapMenu).trim()).toBe('')

    // Keep the tree quiet and expose the conditions in the ordered transition list.
    expect(overviewText).not.toContain('4 threads')
    expect(overviewText).not.toMatch(/\bruns?\b/i)
    expect(overviewTransitionsText).toContain('Start')
    expect(overviewTransitionsText).toContain('Work')
    expect(overviewTransitionsText).toContain('Handoff')
    expect(overviewTransitionsText).toContain('Triage')
    expect(overviewTransitionsText).toContain('Implement')
    expect(overviewTransitionsText).toContain('Question answered directly without code changes')
    expect(implementCardText).toContain('4 threads')
    expect(implementCardText).not.toContain('Implementer')
    expect(specCardText).toContain('1 thread')
    expect(tiles).toEqual(expect.arrayContaining(['failed', 'waiting', 'active']))

    // Clicking Work in tree drills into Level 2 Scope details
    const workScopeBtn = buttons.find((b) => collectText(b).trim() === 'Work')
    ;(workScopeBtn!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({ kind: 'scope', scopeId: 'work' })

    // Clicking Implement card drills into Level 3 Stage details
    const implementBtn = buttons.find(
      (b) => collectText(b).includes('Implement') && b.props?.['aria-pressed'] === false,
    )
    ;(implementBtn!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({ kind: 'stage', stageId: 'implement' })
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Zoom in')!.props!.onClick as () => void)()
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Zoom out')!.props!.onClick as () => void)()
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Fit graph')!.props!.onClick as () => void)()
    expect(rfZoomIn).toHaveBeenCalledTimes(1)
    expect(rfZoomOut).toHaveBeenCalledTimes(1)
    expect(rfFitView).toHaveBeenCalledTimes(1)
    ;(buttons.find((b) => collectText(b).includes('Configure workers'))!.props!.onClick as () => void)()
    expect(openWorkers).toHaveBeenCalledTimes(1)
    ;(buttons.find((b) => collectText(b).includes('Open Inbox'))!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('inbox')
  })

  it('renders Level 2 Scope details with ← Overview, badge, Nested stages (4), and ordered Work conditions with separate controls', () => {
    stateOverrides.push('diagram', null, { kind: 'scope', scopeId: 'work' })
    const tree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })

    const buttons: El[] = []
    let scopeDetailsText = ''
    let scopeConfigText = ''
    let scopeTransitionsEl: El | undefined
    let hasBadge = false
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.props?.['data-slot'] === 'blueprint-stage-badge') hasBadge = true
      if (el.props?.['data-slot'] === 'blueprint-scope-details') scopeDetailsText = collectText(el)
      if (el.props?.['data-slot'] === 'blueprint-scope-config') scopeConfigText = collectText(el)
      if (el.props?.['data-slot'] === 'blueprint-scope-transitions') scopeTransitionsEl = el
    })
    expect(hasBadge).toBe(true)
    expect(scopeDetailsText).toContain('Threads')
    expect(scopeDetailsText).not.toMatch(/\bruns?\b/i)
    expect(scopeConfigText).toContain('Nested stages')
    expect(scopeConfigText).toContain('Triage')
    expect(scopeConfigText).toContain('Implement')

    const transitionTitles: string[] = []
    walk(scopeTransitionsEl, (el) => {
      if (typeof el.props?.title === 'string') transitionTitles.push(el.props.title)
    })
    expect(transitionTitles).toHaveLength(17)
    expect(transitionTitles.slice(8, 10)).toEqual([
      'Answer outcome skips specification approval',
      'Specification approved and ready to implement',
    ])
    expect(transitionTitles[0]).toBe('Question answered directly without human handoff')

    const backBtn = buttons.find((b) => collectText(b).trim() === 'Overview')
    ;(backBtn!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({ kind: 'overview' })

    // Collapse toggle collapses the floating right inspector card
    const hideBtn = buttons.find((b) => b.props?.['aria-label'] === 'Hide details')
    expect(hideBtn).toBeDefined()
    ;(hideBtn!.props!.onClick as () => void)()
    expect(stateSlots[4].setter).toHaveBeenCalledWith(false)
  })

  it('renders Level 3 Stage details with colored badge, separately navigable direct and fallback conditions, ← Work back nav, and ← Overview for top-level Handoff', () => {
    stateOverrides.push('diagram', null, { kind: 'stage', stageId: 'triage' })
    const triageTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    let triageTransitionsEl: El | undefined
    walk(triageTree, (el) => {
      if (el.props?.['data-slot'] === 'blueprint-stage-transitions') triageTransitionsEl = el
    })
    const rules: El[] = []
    walk(triageTransitionsEl, (el) => {
      if (el.type === Button && el.props?.variant === 'row') rules.push(el)
    })
    expect(rules.map((el) => el.props?.title)).toEqual(
      SAMPLE_BLUEPRINTS.blueprints[0].stages[0].to.map((edge) => edge.when),
    )
    expect(collectText(rules[0])).toContain('Completed')
    expect(collectText(rules[2])).toContain('Direct request needs no plan')
    ;(rules[2].props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({
      kind: 'transition',
      routeId: 'triage:2',
      origin: { kind: 'stage', stageId: 'triage' },
    })

    stateOverrides.length = 0
    stateSlots.length = 0
    stateOverrides.push('diagram', null, { kind: 'stage', stageId: 'implement' })
    const scopedTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    const scopedBtns: El[] = []
    let stageDetailsText = ''
    let stageConfigText = ''
    let stageTransitionsEl: El | undefined
    let hasStageBadge = false
    walk(scopedTree, (el) => {
      if (el.type === Button) scopedBtns.push(el)
      if (el.props?.['data-slot'] === 'blueprint-stage-badge') hasStageBadge = true
      if (el.props?.['data-slot'] === 'blueprint-stage-details') stageDetailsText = collectText(el)
      if (el.props?.['data-slot'] === 'blueprint-stage-config') stageConfigText = collectText(el)
      if (el.props?.['data-slot'] === 'blueprint-stage-transitions') stageTransitionsEl = el
    })
    expect(hasStageBadge).toBe(true)
    expect(stageDetailsText).toContain('Threads')
    expect(stageDetailsText).not.toMatch(/\bruns?\b/i)
    expect(stageConfigText).toContain('Worker')
    expect(stageConfigText).toContain('Implementer')
    expect(stageConfigText).toContain('Codex · Persistent')
    expect(stageConfigText).toContain('Description')
    expect(stageConfigText).not.toContain('Prompt')
    expect(stageConfigText).toContain('Completed')
    expect(stageConfigText).toContain('Human gates')
    expect(stageConfigText).not.toContain('Nested stages')
    expect(stageConfigText).not.toContain('outcome=')
    expect(stageConfigText).not.toContain('reviewed=')
    const stageTransText = collectText(stageTransitionsEl)
    expect(stageTransText.indexOf('Completed')).toBeLessThan(stageTransText.indexOf('Review'))
    expect(stageTransText).toContain('A direct thread delivered its result without an approval request')

    const workBack = scopedBtns.find((b) => collectText(b).trim() === 'Work')
    expect(workBack).toBeDefined()
    ;(workBack!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({ kind: 'scope', scopeId: 'work' })

    // Top-level Handoff returns directly to Overview
    stateOverrides.length = 0
    stateSlots.length = 0
    stateOverrides.push('diagram', null, { kind: 'stage', stageId: 'handoff' })
    const topTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    const topBtns: El[] = []
    walk(topTree, (el) => {
      if (el.type === Button) topBtns.push(el)
    })
    const overviewBack = topBtns.find((b) => collectText(b).trim() === 'Overview')
    expect(overviewBack).toBeDefined()
    ;(overviewBack!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith({ kind: 'overview' })
  })

  it('switches to Definition YAML view and renders real Notice error on API 500', () => {
    queryResults.set('factoryBlueprints', { data: { ...SAMPLE_BLUEPRINTS, humanReviewCount: 0 } })
    stateOverrides.push('definition')
    const defTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    expect(collectText(defTree)).toContain('core.yaml')
    expect(collectText(defTree)).toContain('No requests for your input')

    stateOverrides.length = 0
    const err = new ApiError(500, 'internal_error', 'req-err-1')
    const refetch = vi.fn()
    queryResults.set('factoryBlueprints', { isError: true, error: err, refetch })
    const errTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    let notice: El | undefined
    walk(errTree, (el) => {
      if (el.type === Notice) notice = el
    })
    expect(notice?.props?.error).toBe(err)
    expect(notice?.props?.retry).toBe(refetch)

    // Narrow viewport (<= 767px) renders open Inspector as full-width overlay instead of crushing canvas
    stateOverrides.length = 0
    stateSlots.length = 0
    queryResults.set('factoryBlueprints', { data: SAMPLE_BLUEPRINTS })
    stateOverrides.push('diagram', null, { kind: 'overview' }, 0, true, true)
    const narrowTree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })
    let overlayFound = false
    walk(narrowTree, (el) => {
      if (el.props?.['data-slot'] === 'blueprint-inspector-overlay') overlayFound = true
    })
    expect(overlayFound).toBe(true)
  })

  it('only opens a verified thread link from BlueprintInspector Threads tab, renders empty Threads copy, and translates cleanly in zh-CN', async () => {
    const bp = SAMPLE_BLUEPRINTS.blueprints[0]
    const layout = collectBlueprintLayout(bp)
    const open = vi.fn(async () => {})

    // Empty threads state in English
    stateOverrides.push('overview', 'runs', false)
    const emptyEnTree = BlueprintInspector({
      layout,
      selection: { kind: 'stage', stageId: 'spec' },
      stageNames: new Map(layout.allStages.map((s) => [s.id, s.name])),
      recentRuns: [],
      workers: SAMPLE_WORKERS,
      onSelect: vi.fn(),
      onOpenThread: open,
      onOpenWorkers: vi.fn(),
    })
    const emptyEnText = collectText(emptyEnTree)
    expect(emptyEnText).toContain('Threads')
    expect(emptyEnText).toContain('No recent threads in this stage')
    expect(emptyEnText).not.toMatch(/\bruns?\b/i)

    // Populated & empty states in zh-CN
    await i18n.changeLanguage('zh-CN')
    stateOverrides.length = 0
    stateSlots.length = 0
    stateOverrides.push('overview', 'runs', true)
    const tree = BlueprintInspector({
      layout,
      selection: { kind: 'stage', stageId: 'implement' },
      stageNames: new Map(layout.allStages.map((s) => [s.id, s.name])),
      recentRuns: SAMPLE_BLUEPRINTS.recentRuns,
      workers: SAMPLE_WORKERS,
      onSelect: vi.fn(),
      onOpenThread: open,
      onOpenWorkers: vi.fn(),
    })
    const text = collectText(tree)
    expect(text).toContain('配置')
    expect(text).toContain('线程')
    expect(text).not.toContain('运行')
    expect(text).toContain('实现')
    expect(text).toContain('执行中')
    expect(text).toContain('已完成')

    const buttons: El[] = []
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
    })
    ;(buttons.find((b) => collectText(b).includes('Fix blueprint rendering'))!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('thread:' + THREAD_ID)
    expect(buttons.find((b) => collectText(b).includes('Triage intake'))).toBeUndefined()
    expect(text).toContain('Triage intake')
    expect(open).toHaveBeenCalledTimes(1)

    // zh-CN stage card thread count & empty state
    stateOverrides.length = 0
    stateSlots.length = 0
    queryResults.set('factoryBlueprints', { data: { ...SAMPLE_BLUEPRINTS, recentRuns: [] } })
    const zhOverview = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open,
      openWorkers: vi.fn(),
    })
    const zhText = collectText(zhOverview)
    expect(zhText).toContain('4 条线程')
    expect(zhText).toContain('暂无线程')
    expect(zhText).not.toContain('次运行')
  })
})
