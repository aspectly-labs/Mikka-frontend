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
import { buildBlueprintGraph, buildStageRunTiles, collectBlueprintTransitions } from './BlueprintLayout'
import {
  filterStageRuns,
  resolveStageWorker,
  resolveTransitionTargetStageId,
  summarizeBlueprintEdgeLabel,
} from './blueprintMeta'
import { BlueprintInspector } from './BlueprintInspector'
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
          description: 'Gather repository and workspace context for fast Q&A.',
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
          description: 'Execute the requested change or produce the answer.',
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

describe('BlueprintLayout two-lane Open Factory DAG & side-channel routing', () => {
  it('honors real sideStage.to without fabricating Research -> Completed, supports back-edges & answer-branching blueprints, and separates bypass/rework channels', () => {
    const bp = SAMPLE_BLUEPRINTS.blueprints[0]
    const layout = collectBlueprintLayout(bp)
    const graph = buildBlueprintGraph({
      layout,
      selectedStageId: 'implement',
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      resolveWorker: (stage) => resolveStageWorker(stage, SAMPLE_WORKERS),
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => (e.kind === 'bypass' ? e.targetId : undefined),
      onSelectStage: vi.fn(),
    })

    // Start entry node sits at top; Research sits in left parallel lane beside Work scope
    const startNode = graph.nodes.find((n) => n.id === 'start')!
    const researchNode = graph.nodes.find((n) => n.id === 'research')!
    const scopeNode = graph.nodes.find((n) => n.id === 'scope:work')!
    expect(startNode.position.y).toBe(0)
    expect(researchNode.position.x).toBeLessThan(scopeNode.position.x)
    expect(researchNode.parentId).toBeUndefined()

    // Parent scope appears before nested stage children descending vertically
    const scopeIdx = graph.nodes.findIndex((n) => n.id === 'scope:work')
    const triageIdx = graph.nodes.findIndex((n) => n.id === 'triage')
    expect(triageIdx).toBeGreaterThan(scopeIdx)
    const nested = graph.nodes.filter((n) => n.parentId === 'scope:work')
    expect(nested.map((n) => n.id)).toEqual(['triage', 'spec', 'implement', 'review'])
    for (let i = 1; i < nested.length; i++) {
      expect(nested[i].position.y).toBeGreaterThan(nested[i - 1].position.y)
    }
    expect(graph.nodes.at(-1)?.id).toBe('completed')

    // Core Factory research.to = [{ to: 'work' }] emits start->research & real research->triage (NO fabricated research->completed!)
    const branches = graph.edges.filter((e) => e.data?.kind === 'branch')
    expect(branches.map((e) => e.id)).toEqual(['start->research', 'research->triage'])
    expect(branches[0].sourceHandle).toBe('left-out')
    expect(branches[0].targetHandle).toBe('top')
    expect(branches[1].sourceHandle).toBe('right-out')
    expect(branches[1].targetHandle).toBe('left-in')
    expect(graph.edges.some((e) => e.id === 'research->completed')).toBe(false)

    // Main spine connects Start -> Triage -> Plan -> Implement -> Review -> Handoff -> Completed
    const spine = graph.edges.filter((e) => e.data?.kind === 'spine')
    expect(spine.map((e) => e.id)).toEqual([
      'start->triage',
      'triage->spec',
      'spec->implement',
      'implement->review',
      'review->handoff',
      'handoff->completed',
    ])

    // Overlapping right-channel bypass edges get wide non-colliding horizontal offsets (>= 70px apart)
    const impToDone = graph.edges.find((e) => e.id === 'implement->completed')!
    const impToHandoff = graph.edges.find((e) => e.id === 'implement->handoff')!
    expect(impToDone.sourceHandle).toBe('right-out')
    expect(impToDone.targetHandle).toBe('right-in')
    expect(
      Math.abs((impToDone.pathOptions?.offset ?? 0) - (impToHandoff.pathOptions?.offset ?? 0)),
    ).toBeGreaterThanOrEqual(70)
    expect(impToDone.animated).toBe(true)
    expect(graph.edges.find((e) => e.id === 'start->triage')?.style?.opacity).toBe(0.35)

    // Arbitrary OFS v0.2.0 blueprint with explicit research -> completed, back-edge triage -> research, and rework loop
    const customBp: FactoryBlueprint = {
      ...bp,
      stages: bp.stages.map((s) =>
        s.id === 'research'
          ? {
              ...s,
              to: [
                {
                  to: 'completed',
                  when: 'Direct answer finishes immediately',
                  rule: { outcomeIn: ['answer'] },
                },
                ...s.to,
              ],
            }
          : s.id === 'triage'
            ? { ...s, to: [...s.to, { to: 'research', when: 'Needs deeper context' }] }
            : s.id === 'review'
              ? { ...s, to: [{ to: 'implement', when: 'Changes requested' }, ...s.to] }
              : s,
      ),
    }
    const customGraph = buildBlueprintGraph({
      layout: collectBlueprintLayout(customBp),
      selectedStageId: null,
      stageCounts: {},
      resolveWorker: () => undefined,
      startLabel: 'Start',
      completedLabel: 'Completed',
      edgeLabel: (e) => (e.kind === 'rework' ? 'Rework' : undefined),
      onSelectStage: vi.fn(),
    })
    expect(customGraph.edges.find((e) => e.id === 'research->completed')?.sourceHandle).toBe('bottom')
    expect(customGraph.edges.find((e) => e.id === 'research->completed')?.targetHandle).toBe('left-in')
    expect(customGraph.edges.find((e) => e.id === 'triage->research')?.data?.kind).toBe('branch')
    const loop = customGraph.edges.find((e) => e.id === 'review->implement')
    expect(loop?.data?.kind).toBe('rework')
    expect(loop?.sourceHandle).toBe('left-out')
    expect(loop?.targetHandle).toBe('left-in')
    expect(loop?.label).toBe('Rework')
    expect(loop?.style?.strokeDasharray).toBe('6 4')

    // Non-redundant scope.to fallback appears in collectBlueprintTransitions when inner stages don't target it
    const fallbackScopeBp: FactoryBlueprint = {
      ...bp,
      stages: bp.stages.map((s) =>
        s.scopeId === 'work' ? { ...s, to: s.to.filter((tr) => tr.to !== 'handoff') } : s,
      ),
    }
    const fallbackTransitions = collectBlueprintTransitions(collectBlueprintLayout(fallbackScopeBp))
    expect(fallbackTransitions.some((e) => e.id === 'review->handoff')).toBe(true)

    // Live run tiles order by urgency (failed -> waiting -> active -> done) and cap with overflow
    expect(buildStageRunTiles({ active: 2, waiting: 1, failed: 1, total: 5 })).toEqual({
      tiles: ['failed', 'waiting', 'active', 'active', 'done'],
      overflow: 0,
      total: 5,
    })
    expect(buildStageRunTiles({ active: 5, waiting: 3, failed: 2, total: 12 })).toEqual({
      tiles: ['failed', 'failed', 'waiting', 'waiting', 'waiting', 'active', 'active', 'active'],
      overflow: 4,
      total: 12,
    })
    expect(buildStageRunTiles({ active: 0, waiting: 0, failed: 0, total: 0 }).tiles).toEqual([])
  })

  it('resolves scope entry targets, filters stage runs strictly, and skips disabled workers', () => {
    const layout = collectBlueprintLayout(SAMPLE_BLUEPRINTS.blueprints[0])
    expect(
      resolveTransitionTargetStageId('work', new Set(layout.stageById.keys()), layout.scopeEntries),
    ).toBe('triage')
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
    const t = i18n.getFixedT('en', 'factory')
    // Core Factory research has no answer/completed target -> start->research omits 'Q&A'
    expect(
      summarizeBlueprintEdgeLabel(
        { kind: 'branch', sourceId: 'start', targetId: 'research', transitions: [] },
        layout.stageById,
        t,
      ),
    ).toBeUndefined()
    // Answer-branching research -> start->research emits 'Q&A'
    const qaStages = new Map(layout.stageById)
    qaStages.set('research', {
      ...layout.stageById.get('research')!,
      to: [{ to: 'completed', when: 'Answer directly', rule: { outcomeIn: ['answer'] } }],
    })
    expect(
      summarizeBlueprintEdgeLabel(
        { kind: 'branch', sourceId: 'start', targetId: 'research', transitions: [] },
        qaStages,
        t,
      ),
    ).toBe('Q&A')
  })
})

describe('FactoryBlueprintView & BlueprintInspector', () => {
  it('renders Start entry, clean stage cards without builtin worker duplication, Overview inspector, nav map, zoom controls, and review bar', () => {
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
    expect(text).toContain('Navigation map')
    expect(text).toContain('4 nested stages')
    expect(text).toContain('Overview')
    expect(text).toContain('Stages')
    expect(text).toContain('Transitions')
    expect(text).toContain('4 runs')
    expect(text).toContain('0 runs')
    expect(text).toContain('2 require human review')
    // Overview orders default non-answer reasons before answer-skip reasons
    const approvedIdx = text.indexOf('Specification approved and ready to implement')
    const skipIdx = text.indexOf('Answer skips spec approval')
    expect(approvedIdx).toBeGreaterThan(-1)
    expect(skipIdx).toBeGreaterThan(approvedIdx)
    expect(text).not.toMatch(/[\u4e00-\u9fff]/)

    const buttons: El[] = []
    const tiles: string[] = []
    let segControl: El | undefined
    let hasOverviewSlot = false
    let implementCardText = ''
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.type === SegmentedControl && el.props?.label === 'Diagram / Definition') segControl = el
      if (el.props?.['data-slot'] === 'blueprint-overview') hasOverviewSlot = true
      if (el.props?.['data-tile-status']) tiles.push(String(el.props['data-tile-status']))
      if (el.type === 'div' && el.props?.['data-stage-id'] === 'implement')
        implementCardText = collectText(el)
    })
    expect(hasOverviewSlot).toBe(true)
    expect(implementCardText).not.toContain('Implementer')
    expect(tiles).toContain('failed')
    expect(tiles).toContain('waiting')
    expect(tiles).toContain('active')
    ;(segControl!.props!.onValueChange as (v: string) => void)('definition')
    expect(stateSlots[0].setter).toHaveBeenCalledWith('definition')

    const implementBtn = buttons.find(
      (b) => collectText(b).includes('Implement') && b.props?.['aria-pressed'] === false,
    )
    ;(implementBtn!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith('implement')
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Zoom in')!.props!.onClick as () => void)()
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Zoom out')!.props!.onClick as () => void)()
    ;(buttons.find((b) => b.props?.['aria-label'] === 'Fit graph')!.props!.onClick as () => void)()
    expect(rfZoomIn).toHaveBeenCalledTimes(1)
    expect(rfZoomOut).toHaveBeenCalledTimes(1)
    expect(rfFitView).toHaveBeenCalledTimes(1)
    ;(buttons.find((b) => collectText(b).includes('Configure workers'))!.props!.onClick as () => void)()
    expect(openWorkers).toHaveBeenCalledTimes(1)
    const openInbox = buttons.find((b) => collectText(b).includes('Open Inbox'))
    expect(openInbox!.props?.variant).toBe('primary')
    ;(openInbox!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('inbox')
  })

  it('renders clean Open Factory Stage details with ← Work back button, inline Worker row, Prompt, natural-language Transitions without raw predicates, and Human gates / Nested stages', () => {
    stateOverrides.push('diagram', null, 'implement')
    const tree = FactoryBlueprintView({
      scope: 's1',
      workspaceId: WORKSPACE_ID,
      open: vi.fn(async () => {}),
      openWorkers: vi.fn(),
    })

    const buttons: El[] = []
    let stageConfigText = ''
    let selectedCardId = ''
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
      if (el.props?.['data-slot'] === 'blueprint-stage-config') stageConfigText = collectText(el)
      if (el.type === 'div' && el.props?.['data-selected'] === 'true')
        selectedCardId = String(el.props?.['data-stage-id'])
    })
    expect(selectedCardId).toBe('implement')
    expect(stageConfigText).toContain('Worker')
    expect(stageConfigText).toContain('implementer')
    expect(stageConfigText).toContain('Codex · Persistent')
    expect(stageConfigText).toContain('Prompt')
    expect(stageConfigText).toContain('Execute the requested change or produce the answer.')
    expect(stageConfigText).toContain('Completed')
    expect(stageConfigText).toContain('Human gates')
    expect(stageConfigText).not.toContain('Nested stages')
    expect(stageConfigText).not.toContain('outcome=')
    expect(stageConfigText).not.toContain('reviewed=')

    const backBtn = buttons.find((b) => collectText(b).trim() === 'Overview')
    expect(backBtn).toBeDefined()
    ;(backBtn!.props!.onClick as () => void)()
    expect(stateSlots[2].setter).toHaveBeenCalledWith(null)
  })

  it('switches to Definition YAML view with code-block and shows All clear when humanReviewCount is 0', () => {
    queryResults.set('factoryBlueprints', { data: { ...SAMPLE_BLUEPRINTS, humanReviewCount: 0 } })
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

  it('opens thread or tasks from BlueprintInspector Runs tab and translates cleanly in zh-CN', async () => {
    await i18n.changeLanguage('zh-CN')
    const bp = SAMPLE_BLUEPRINTS.blueprints[0]
    const layout = collectBlueprintLayout(bp)
    const open = vi.fn(async () => {})
    stateOverrides.push('overview', 'runs', true)
    const tree = BlueprintInspector({
      blueprint: bp,
      layout,
      transitions: collectBlueprintTransitions(layout),
      stage: layout.stageById.get('implement')!,
      stageNames: new Map(layout.allStages.map((s) => [s.id, s.name])),
      stageCounts: SAMPLE_BLUEPRINTS.stageCounts,
      recentRuns: SAMPLE_BLUEPRINTS.recentRuns,
      workers: SAMPLE_WORKERS,
      onSelectStage: vi.fn(),
      onOpenThread: open,
      onOpenWorkers: vi.fn(),
    })

    const text = collectText(tree)
    expect(text).toContain('配置')
    expect(text).toContain('运行')
    expect(text).toContain('实现')
    expect(text).toContain('进行中')
    expect(text).toContain('已通过')
    expect(text).toContain('Fix blueprint rendering')

    const buttons: El[] = []
    walk(tree, (el) => {
      if (el.type === Button) buttons.push(el)
    })
    ;(buttons.find((b) => collectText(b).includes('Fix blueprint rendering'))!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('thread:' + THREAD_ID)
    ;(buttons.find((b) => collectText(b).includes('Triage intake'))!.props!.onClick as () => void)()
    expect(open).toHaveBeenCalledWith('tasks')
  })
})
