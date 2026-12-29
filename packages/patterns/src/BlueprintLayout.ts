import { MarkerType, type Edge, type Node, type SmoothStepPathOptions } from '@xyflow/react'
import type {
  BlueprintGate,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageCounts,
  BlueprintTransition,
  FactoryBlueprint,
  FactoryWorker,
} from '@mikka/client'

export type BlueprintTopNode =
  | { kind: 'stage'; stage: BlueprintStage }
  | { kind: 'scope'; scope: BlueprintScope; stages: BlueprintStage[] }

export type BlueprintLayout = {
  allStages: BlueprintStage[]
  stageById: Map<string, BlueprintStage>
  stageScopeName: Map<string, string>
  scopeEntries: Map<string, string>
  gateById: Map<string, BlueprintGate>
  topNodes: BlueprintTopNode[]
}

export type StageTileStatus = 'failed' | 'waiting' | 'active' | 'done'
export type BlueprintEdgeKind = 'spine' | 'branch' | 'bypass' | 'rework'
export type StageRunTiles = { tiles: StageTileStatus[]; overflow: number; total: number }

export type EntryNodeData = { label: string; usedHandles: string[] }
export type StageNodeData = {
  stage: BlueprintStage
  selected: boolean
  counts?: BlueprintStageCounts
  tiles: StageRunTiles
  gate?: BlueprintGate
  worker?: FactoryWorker
  usedHandles: string[]
  onSelect: (stageId: string) => void
}
export type ScopeGroupNodeData = { scope: BlueprintScope; stageCount: number }
export type TerminalNodeData = { label: string; usedHandles: string[] }

export type BlueprintNode =
  | Node<EntryNodeData, 'entry'>
  | Node<StageNodeData, 'stage'>
  | Node<ScopeGroupNodeData, 'scopeGroup'>
  | Node<TerminalNodeData, 'terminal'>

export type BlueprintEdge = Edge<
  { kind: BlueprintEdgeKind; connected: boolean; transitions: BlueprintTransition[] },
  'smoothstep'
> & { pathOptions?: SmoothStepPathOptions }

export type BlueprintTransitionSummary = {
  id: string
  sourceId: string
  targetId: string
  kind: BlueprintEdgeKind
  transitions: BlueprintTransition[]
}

export type BlueprintGraph = {
  nodes: BlueprintNode[]
  edges: BlueprintEdge[]
  transitions: BlueprintTransitionSummary[]
}

export const STAGE_NODE_W = 264
export const STAGE_NODE_H = 74
const SIDE_STAGE_W = 236
const LANE_GAP = 84
const STAGE_GAP_Y = 38
const SCOPE_PAD_X = 48
const SCOPE_W = STAGE_NODE_W + SCOPE_PAD_X * 2
const SCOPE_TOP = 50
const SCOPE_BOTTOM = 24
const GROUP_GAP_Y = 44
const ENTRY_W = 148
const ENTRY_H = 42
const TERM_W = 192
const TERM_H = 42

const resolveTarget = (to: string, scopeEntries: ReadonlyMap<string, string>) =>
  to === 'completed' ? 'completed' : (scopeEntries.get(to) ?? to)

const sized = (width: number, height: number, zIndex: number, interactive = false) => ({
  ariaRole: 'group' as const,
  focusable: false,
  draggable: false,
  selectable: false,
  width,
  ...(interactive ? {} : { height }),
  initialWidth: width,
  initialHeight: height,
  style: interactive ? { width, pointerEvents: 'all' as const } : { width, height },
  zIndex,
})

export function collectBlueprintLayout(blueprint: FactoryBlueprint): BlueprintLayout {
  const stageById = new Map(blueprint.stages.map((s) => [s.id, s]))
  const gateById = new Map(blueprint.gates.map((g) => [g.id, g]))
  const scopeById = new Map(blueprint.scopes.map((sc) => [sc.id, sc]))
  const scopeEntries = new Map(blueprint.scopes.map((sc) => [sc.id, sc.entry]))
  const stageScopeName = new Map<string, string>()
  const scopeStages = new Map<string, BlueprintStage[]>()
  for (const scope of blueprint.scopes) {
    const nested = scope.stageIds.map((id) => stageById.get(id)).filter((s): s is BlueprintStage => !!s)
    for (const s of nested) stageScopeName.set(s.id, scope.name)
    scopeStages.set(scope.id, nested)
  }

  const topNodes: BlueprintTopNode[] = []
  const visited = new Set<string>()
  const queue = [blueprint.entry]
  const pushTop = (id: string) => {
    if (!id || id === 'completed' || visited.has(id)) return
    const scope = scopeById.get(id)
    if (scope) {
      visited.add(id)
      const stages = scopeStages.get(id) ?? []
      topNodes.push({ kind: 'scope', scope, stages })
      for (const tr of scope.to) queue.push(tr.to)
      for (const s of stages) for (const tr of s.to) if (!stageScopeName.has(tr.to)) queue.push(tr.to)
      return
    }
    const stage = stageById.get(id)
    if (stage && !stageScopeName.has(stage.id)) {
      visited.add(id)
      topNodes.push({ kind: 'stage', stage })
      for (const tr of stage.to) queue.push(tr.to)
    }
  }
  while (queue.length) pushTop(queue.shift()!)
  for (const stage of blueprint.stages) if (!stageScopeName.has(stage.id)) pushTop(stage.id)
  for (const scope of blueprint.scopes) pushTop(scope.id)
  return { allStages: blueprint.stages, stageById, stageScopeName, scopeEntries, gateById, topNodes }
}

export function buildStageRunTiles(counts?: BlueprintStageCounts, maxTiles = 8): StageRunTiles {
  if (!counts || counts.total <= 0) return { tiles: [], overflow: 0, total: 0 }
  const done = Math.max(0, counts.total - counts.active - counts.waiting - counts.failed)
  const tiles: StageTileStatus[] = []
  for (const [status, n] of [
    ['failed', counts.failed],
    ['waiting', counts.waiting],
    ['active', counts.active],
    ['done', done],
  ] as const) {
    for (let i = 0; i < n && tiles.length < maxTiles; i++) tiles.push(status)
  }
  return { tiles, overflow: Math.max(0, counts.total - tiles.length), total: counts.total }
}

type RawEdge = BlueprintTransitionSummary & { span: number; lo: number; hi: number }

function detectSideBranch(layout: BlueprintLayout): {
  sideStage: BlueprintStage | null
  mainTopNodes: BlueprintTopNode[]
} {
  const [first, second] = layout.topNodes
  if (first?.kind === 'stage' && second?.kind === 'scope' && first.stage.skippable) {
    return { sideStage: first.stage, mainTopNodes: layout.topNodes.slice(1) }
  }
  return { sideStage: null, mainTopNodes: layout.topNodes }
}

function assignLanes(edges: RawEdge[]): Map<string, number> {
  const lanes: [number, number][][] = []
  const laneById = new Map<string, number>()
  for (const edge of [...edges].sort((a, b) => a.span - b.span || a.lo - b.lo)) {
    let lane = lanes.findIndex((slot) => slot.every(([a, b]) => edge.hi <= a || edge.lo >= b))
    if (lane === -1) lane = lanes.push([]) - 1
    lanes[lane].push([edge.lo, edge.hi])
    laneById.set(edge.id, lane)
  }
  return laneById
}

function appendScopeFallbacks(
  topNodes: readonly BlueprintTopNode[],
  scopeEntries: ReadonlyMap<string, string>,
  add: (sourceId: string, targetId: string, tr: BlueprintTransition) => void,
) {
  for (const top of topNodes) {
    if (top.kind !== 'scope' || !top.stages.length) continue
    const lastStage = top.stages[top.stages.length - 1]
    const innerTargets = new Set(
      top.stages.flatMap((s) => s.to.map((tr) => resolveTarget(tr.to, scopeEntries))),
    )
    for (const tr of top.scope.to) {
      const targetId = resolveTarget(tr.to, scopeEntries)
      if (!innerTargets.has(targetId)) add(lastStage.id, targetId, tr)
    }
  }
}

function collectRawGraphEdges(layout: BlueprintLayout): {
  sideStage: BlueprintStage | null
  mainTopNodes: BlueprintTopNode[]
  rawEdges: RawEdge[]
  hasTerminal: boolean
} {
  const { sideStage, mainTopNodes } = detectSideBranch(layout)
  const mainStages = mainTopNodes.flatMap((n) => (n.kind === 'stage' ? [n.stage] : n.stages))
  const hasTerminal =
    layout.allStages.some((s) => s.to.some((tr) => tr.to === 'completed')) ||
    layout.topNodes.some((n) => n.kind === 'scope' && n.scope.to.some((tr) => tr.to === 'completed'))
  const rankById = new Map<string, number>([['start', 0]])
  mainStages.forEach((stage, i) => rankById.set(stage.id, i + 1))
  if (hasTerminal) rankById.set('completed', mainStages.length + 1)
  const validIds = new Set<string>([...rankById.keys(), ...(sideStage ? [sideStage.id] : [])])

  const edgeMap = new Map<
    string,
    { sourceId: string; targetId: string; transitions: BlueprintTransition[] }
  >()
  const add = (sourceId: string, targetId: string, tr: BlueprintTransition) => {
    if (sourceId === targetId || !validIds.has(sourceId) || !validIds.has(targetId)) return
    const key = sourceId + '->' + targetId
    const existing = edgeMap.get(key)
    if (existing) existing.transitions.push(tr)
    else edgeMap.set(key, { sourceId, targetId, transitions: [tr] })
  }

  if (mainStages[0]) add('start', mainStages[0].id, { to: mainStages[0].id, when: '' })
  if (sideStage) {
    add('start', sideStage.id, { to: sideStage.id, when: '' })
    for (const tr of sideStage.to) add(sideStage.id, resolveTarget(tr.to, layout.scopeEntries), tr)
  }
  for (const stage of mainStages) {
    for (const tr of stage.to) add(stage.id, resolveTarget(tr.to, layout.scopeEntries), tr)
  }
  appendScopeFallbacks(mainTopNodes, layout.scopeEntries, add)

  const rawEdges = [...edgeMap.entries()].map(([id, item]) => {
    if (sideStage && (item.sourceId === sideStage.id || item.targetId === sideStage.id)) {
      return { ...item, id, kind: 'branch' as const, span: 1, lo: 0, hi: 1 }
    }
    const sRank = rankById.get(item.sourceId)!
    const tRank = rankById.get(item.targetId)!
    const kind: BlueprintEdgeKind = tRank === sRank + 1 ? 'spine' : tRank <= sRank ? 'rework' : 'bypass'
    return {
      ...item,
      id,
      kind,
      span: Math.abs(tRank - sRank),
      lo: Math.min(sRank, tRank),
      hi: Math.max(sRank, tRank),
    }
  })
  return { sideStage, mainTopNodes, rawEdges, hasTerminal }
}

export function collectBlueprintTransitions(layout: BlueprintLayout): BlueprintTransitionSummary[] {
  const map = new Map<string, { sourceId: string; targetId: string; transitions: BlueprintTransition[] }>()
  const add = (sourceId: string, targetId: string, tr: BlueprintTransition) => {
    if (sourceId === targetId) return
    const key = sourceId + '->' + targetId
    const existing = map.get(key)
    if (existing) existing.transitions.push(tr)
    else map.set(key, { sourceId, targetId, transitions: [tr] })
  }
  for (const stage of layout.allStages) {
    for (const tr of stage.to) add(stage.id, resolveTarget(tr.to, layout.scopeEntries), tr)
  }
  appendScopeFallbacks(layout.topNodes, layout.scopeEntries, add)
  return [...map.entries()].map(([id, item]) => ({ ...item, id, kind: 'spine' }))
}

export type BuildBlueprintGraphOptions = {
  layout: BlueprintLayout
  selectedStageId: string | null
  stageCounts: Record<string, BlueprintStageCounts>
  resolveWorker: (stage: BlueprintStage) => FactoryWorker | undefined
  startLabel: string
  completedLabel: string
  edgeLabel: (edge: BlueprintTransitionSummary) => string | undefined
  onSelectStage: (stageId: string) => void
}

function edgeRouting(
  raw: RawEdge,
  sideId: string | null,
  lane: number,
): [string, string, SmoothStepPathOptions] {
  if (raw.kind === 'spine') return ['bottom', 'top', { borderRadius: 8 }]
  if (raw.kind === 'branch') {
    if (raw.sourceId === 'start') return ['left-out', 'top', { offset: 28, borderRadius: 14 }]
    if (raw.targetId === 'completed') return ['bottom', 'left-in', { offset: 28, borderRadius: 14 }]
    if (raw.sourceId === sideId) return ['right-out', 'left-in', { offset: 24, borderRadius: 10 }]
    return ['left-out', 'bottom', { offset: 32, borderRadius: 14 }]
  }
  if (raw.kind === 'rework') return ['left-out', 'left-in', { offset: 32 + lane * 26, borderRadius: 14 }]
  return ['right-out', 'right-in', { offset: 64 + lane * 76, borderRadius: 14 }]
}

function buildEdges(
  rawEdges: RawEdge[],
  sideId: string | null,
  selectedStageId: string | null,
  edgeLabel: BuildBlueprintGraphOptions['edgeLabel'],
) {
  const bypassLanes = assignLanes(rawEdges.filter((e) => e.kind === 'bypass'))
  const reworkLanes = assignLanes(rawEdges.filter((e) => e.kind === 'rework'))
  const usedHandles = new Map<string, Set<string>>()
  const mark = (id: string, h: string) =>
    usedHandles.set(id, (usedHandles.get(id) ?? new Set<string>()).add(h))

  const edges: BlueprintEdge[] = rawEdges.map((raw) => {
    const lane = raw.kind === 'bypass' ? (bypassLanes.get(raw.id) ?? 0) : (reworkLanes.get(raw.id) ?? 0)
    const [sourceHandle, targetHandle, pathOptions] = edgeRouting(raw, sideId, lane)
    mark(raw.sourceId, sourceHandle)
    mark(raw.targetId, targetHandle)
    const connected =
      selectedStageId !== null && (raw.sourceId === selectedStageId || raw.targetId === selectedStageId)
    const primary = raw.kind === 'spine' || raw.kind === 'branch'
    const stroke =
      raw.kind === 'rework'
        ? 'var(--status-attention)'
        : connected
          ? 'var(--status-working)'
          : primary
            ? 'var(--muted-foreground)'
            : 'var(--ring)'
    return {
      id: raw.id,
      source: raw.sourceId,
      target: raw.targetId,
      sourceHandle,
      targetHandle,
      type: 'smoothstep',
      pathOptions,
      animated: connected,
      focusable: false,
      selectable: false,
      zIndex: connected ? 25 : primary ? 12 : 10,
      label: connected || raw.kind === 'rework' ? edgeLabel(raw) : undefined,
      labelBgPadding: [6, 3],
      labelBgBorderRadius: 6,
      labelBgStyle: { fill: 'var(--card)', stroke: 'var(--border)', strokeWidth: 1 },
      labelStyle: { fill: 'var(--foreground)', fontSize: 11, fontWeight: 500 },
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke },
      style: {
        stroke,
        strokeWidth: connected ? 2.2 : primary ? 1.65 : 1.35,
        strokeDasharray: raw.kind === 'rework' ? '6 4' : raw.kind === 'bypass' ? '4 4' : undefined,
        opacity: selectedStageId !== null && !connected ? 0.35 : 1,
      },
      domAttributes: { 'aria-hidden': 'true' },
      data: { kind: raw.kind, connected, transitions: raw.transitions },
    }
  })
  return { edges, usedHandles }
}

export function buildBlueprintGraph(opts: BuildBlueprintGraphOptions): BlueprintGraph {
  const { layout, selectedStageId, stageCounts, resolveWorker, startLabel, completedLabel } = opts
  const { sideStage, mainTopNodes, rawEdges, hasTerminal } = collectRawGraphEdges(layout)
  const { edges, usedHandles } = buildEdges(rawEdges, sideStage?.id ?? null, selectedStageId, opts.edgeLabel)
  const scopeX = sideStage ? SIDE_STAGE_W + LANE_GAP : 0
  const centerX = scopeX + SCOPE_W / 2
  const nodes: BlueprintNode[] = [
    {
      id: 'start',
      type: 'entry',
      position: { x: centerX - ENTRY_W / 2, y: 0 },
      ...sized(ENTRY_W, ENTRY_H, 20),
      data: { label: startLabel, usedHandles: [...(usedHandles.get('start') ?? [])] },
    },
  ]

  const stageNode = (
    stage: BlueprintStage,
    xPos: number,
    yPos: number,
    width: number,
    parentId?: string,
  ): BlueprintNode => ({
    id: stage.id,
    type: 'stage',
    parentId,
    extent: parentId ? 'parent' : undefined,
    position: { x: xPos, y: yPos },
    ...sized(width, STAGE_NODE_H, 20, true),
    data: {
      stage,
      selected: selectedStageId === stage.id,
      counts: stageCounts[stage.id],
      tiles: buildStageRunTiles(stageCounts[stage.id]),
      gate: stage.gate ? layout.gateById.get(stage.gate) : undefined,
      worker: resolveWorker(stage),
      usedHandles: [...(usedHandles.get(stage.id) ?? [])],
      onSelect: opts.onSelectStage,
    },
  })

  let y = ENTRY_H + GROUP_GAP_Y
  if (sideStage) nodes.push(stageNode(sideStage, 0, y + SCOPE_TOP, SIDE_STAGE_W))
  for (const top of mainTopNodes) {
    if (top.kind === 'stage') {
      nodes.push(stageNode(top.stage, scopeX + SCOPE_PAD_X, y, STAGE_NODE_W))
      y += STAGE_NODE_H + GROUP_GAP_Y
      continue
    }
    const scopeNodeId = 'scope:' + top.scope.id
    const innerH = top.stages.length * STAGE_NODE_H + Math.max(0, top.stages.length - 1) * STAGE_GAP_Y
    const scopeH = SCOPE_TOP + innerH + SCOPE_BOTTOM
    nodes.push({
      id: scopeNodeId,
      type: 'scopeGroup',
      position: { x: scopeX, y },
      ...sized(SCOPE_W, scopeH, 0),
      data: { scope: top.scope, stageCount: top.stages.length },
    })
    top.stages.forEach((stage, idx) =>
      nodes.push(
        stageNode(
          stage,
          SCOPE_PAD_X,
          SCOPE_TOP + idx * (STAGE_NODE_H + STAGE_GAP_Y),
          STAGE_NODE_W,
          scopeNodeId,
        ),
      ),
    )
    y += scopeH + GROUP_GAP_Y
  }

  if (hasTerminal) {
    nodes.push({
      id: 'completed',
      type: 'terminal',
      position: { x: centerX - TERM_W / 2, y },
      ...sized(TERM_W, TERM_H, 20),
      data: { label: completedLabel, usedHandles: [...(usedHandles.get('completed') ?? [])] },
    })
  }
  return { nodes, edges, transitions: collectBlueprintTransitions(layout) }
}
