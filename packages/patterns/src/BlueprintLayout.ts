import { MarkerType, type Edge, type Node, type SmoothStepPathOptions } from '@xyflow/react'
import type {
  BlueprintGate,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageCounts,
  FactoryBlueprint,
  FactoryWorker,
} from '@mikka/client'
import {
  collectRoutes,
  detectSideBranch,
  type BlueprintRoute,
  type BlueprintEdgeKind,
  type BlueprintLayout,
  type BlueprintTopNode,
  type BlueprintTransitionSummary,
} from './blueprintMeta'

export type { BlueprintLayout, BlueprintTopNode }

export type BlueprintPosition =
  | { kind: 'overview' }
  | { kind: 'scope'; scopeId: string }
  | { kind: 'stage'; stageId: string }

export type BlueprintSelection =
  | BlueprintPosition
  | { kind: 'transition'; routeId: string; origin?: BlueprintPosition }

export type BlueprintThreadReturn = { selection: BlueprintSelection; showAll: boolean; thread: string }
export type BlueprintThreadHistory = {
  previous?: BlueprintThreadReturn
  remember: (snapshot: BlueprintThreadReturn) => void
}

export type StageTileStatus = 'failed' | 'waiting' | 'active' | 'done'
export type StageRunTiles = { tiles: StageTileStatus[]; overflow: number; total: number }

export type EntryNodeData = { label: string; usedHandles: string[] }
export type StageNodeData = {
  stage: BlueprintStage
  selected: boolean
  inScope: boolean
  counts?: BlueprintStageCounts
  tiles: StageRunTiles
  gate?: BlueprintGate
  worker?: FactoryWorker
  usedHandles: string[]
  onSelect: (stageId: string) => void
}
export type ScopeGroupNodeData = {
  scope: BlueprintScope
  stageCount: number
  selected: boolean
  usedHandles: string[]
  onSelect: (scopeId: string) => void
}
export type TerminalNodeData = { label: string; usedHandles: string[] }

export type BlueprintNode =
  | Node<EntryNodeData, 'entry'>
  | Node<StageNodeData, 'stage'>
  | Node<ScopeGroupNodeData, 'scopeGroup'>
  | Node<TerminalNodeData, 'terminal'>

export type BlueprintEdge = Edge<
  { kind: BlueprintEdgeKind; connected: boolean; routeIds: string[] },
  'smoothstep'
> & { pathOptions?: SmoothStepPathOptions }

export type BlueprintGraph = { nodes: BlueprintNode[]; edges: BlueprintEdge[] }

export const STAGE_NODE_W = 264
export const STAGE_NODE_H = 88
const SIDE_STAGE_W = 236
const LANE_GAP = 84
const STAGE_GAP_Y = 38
const SCOPE_PAD_X = 48
const SCOPE_W = STAGE_NODE_W + SCOPE_PAD_X * 2
const SCOPE_TOP = 66
const SCOPE_BOTTOM = 24
const GROUP_GAP_Y = 44
const ENTRY_W = 148
const ENTRY_H = 42
const TERM_W = 192
const TERM_H = 42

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
  const stageScopeId = new Map<string, string>()
  const scopeStages = new Map<string, BlueprintStage[]>()
  for (const scope of blueprint.scopes) {
    const nested = scope.stageIds.map((id) => stageById.get(id)).filter((s): s is BlueprintStage => !!s)
    for (const s of nested) stageScopeId.set(s.id, scope.id)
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
      for (const s of stages) for (const tr of s.to) if (!stageScopeId.has(tr.to)) queue.push(tr.to)
      return
    }
    const stage = stageById.get(id)
    if (stage && !stageScopeId.has(stage.id)) {
      visited.add(id)
      topNodes.push({ kind: 'stage', stage })
      for (const tr of stage.to) queue.push(tr.to)
    }
  }
  while (queue.length) pushTop(queue.shift()!)
  for (const stage of blueprint.stages) if (!stageScopeId.has(stage.id)) pushTop(stage.id)
  for (const scope of blueprint.scopes) pushTop(scope.id)
  const hasTerminal =
    blueprint.stages.some((s) => s.to.some((tr) => tr.to === 'completed')) ||
    blueprint.scopes.some((sc) => sc.to.some((tr) => tr.to === 'completed'))
  return {
    allStages: blueprint.stages,
    stageById,
    scopeById,
    stageScopeId,
    routes: collectRoutes(blueprint.entry, topNodes),
    gateById,
    topNodes,
    hasTerminal,
  }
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

function assignLanes(edges: RawEdge[]): Map<string, number> {
  const lanes: [number, number][][] = []
  const laneById = new Map<string, number>()
  for (const edge of [...edges].sort((a, b) => a.span - b.span || a.lo - b.lo)) {
    let lane = lanes.findIndex((slot) => slot.every(([a, b]) => edge.hi < a || edge.lo > b))
    if (lane === -1) lane = lanes.push([]) - 1
    lanes[lane].push([edge.lo, edge.hi])
    laneById.set(edge.id, lane)
  }
  return laneById
}

export const nodeId = (id: string, layout: BlueprintLayout) =>
  layout.scopeById.has(id) ? 'scope:' + id : id.startsWith('start:') ? 'scope:' + id.slice(6) : id

function collectRawGraphEdges(layout: BlueprintLayout, selection: BlueprintSelection) {
  const { sideStage, mainTopNodes } = detectSideBranch(layout)
  const mainStages = mainTopNodes.flatMap((n) => (n.kind === 'stage' ? [n.stage] : n.stages))
  const rankById = new Map<string, number>([['start', 0]])
  mainStages.forEach((stage, i) => rankById.set(stage.id, i + 1))
  if (layout.hasTerminal) rankById.set('completed', mainStages.length + 1)
  for (const scope of layout.scopeById.values()) {
    rankById.set('scope:' + scope.id, rankById.get(scope.entry)!)
  }
  const edgeMap = new Map<string, Omit<BlueprintTransitionSummary, 'id' | 'kind'>>()
  function add(route: BlueprintRoute) {
    const sourceId = nodeId(route.sourceId, layout)
    const targetId = nodeId(route.targetId, layout)
    const key = sourceId + '->' + targetId
    const edge = edgeMap.get(key) ?? { sourceId, targetId, transitions: [], routeIds: [] }
    edge.routeIds.push(route.id)
    if (route.condition) edge.transitions.push(route.condition)
    edgeMap.set(key, edge)
  }
  for (const route of layout.routes) {
    // A scope exit summarizes its child paths. Draw it at the frame only when
    // inspecting that rule, or if no child connector covers the destination.
    if (
      layout.scopeById.has(route.sourceId) &&
      !(selection.kind === 'transition' && selection.routeId === route.id) &&
      layout.routes.some(
        (r) =>
          r.scopeId === route.sourceId && layout.stageById.has(r.sourceId) && r.targetId === route.targetId,
      )
    )
      continue
    add(route)
  }
  const rawEdges: RawEdge[] = [...edgeMap.entries()].map(([id, item]) => {
    if (sideStage && (item.sourceId === sideStage.id || item.targetId === sideStage.id)) {
      return { ...item, id, kind: 'branch', span: 1, lo: 0, hi: 1 }
    }
    const sRank = rankById.get(item.sourceId)!
    const tRank = rankById.get(item.targetId)!
    const entry = item.routeIds[0].startsWith('start:')
    const kind: BlueprintEdgeKind =
      entry || tRank === sRank + 1 ? 'spine' : tRank <= sRank ? 'rework' : 'bypass'
    return {
      ...item,
      id,
      kind,
      span: Math.abs(tRank - sRank),
      lo: Math.min(sRank, tRank),
      hi: Math.max(sRank, tRank),
    }
  })
  return { sideStage, mainTopNodes, rawEdges }
}

export type BuildBlueprintGraphOptions = {
  layout: BlueprintLayout
  selection: BlueprintSelection
  stageCounts: Record<string, BlueprintStageCounts>
  resolveWorker: (stage: BlueprintStage) => FactoryWorker | undefined
  startLabel: string
  completedLabel: string
  edgeLabel: (edge: BlueprintTransitionSummary) => string | undefined
  onSelect: (selection: BlueprintSelection) => void
}

function edgeRouting(
  raw: RawEdge,
  sideId: string | null,
  lane: number,
): [string, string, SmoothStepPathOptions] {
  if (raw.routeIds[0].startsWith('start:')) return ['entry-out', 'top', { offset: 5 }]
  if (raw.kind === 'spine') return ['bottom', 'top', { offset: 12, borderRadius: 8 }]
  if (raw.kind === 'branch') {
    if (raw.sourceId === 'start') return ['left-out', 'top', { offset: 28, borderRadius: 14 }]
    if (raw.targetId === 'completed') return ['bottom', 'left-in', { offset: 28, borderRadius: 14 }]
    if (raw.sourceId === sideId) return ['right-out', 'left-in', { offset: 24, borderRadius: 10 }]
    return ['left-out', 'bottom', { offset: 32, borderRadius: 14 }]
  }
  if (raw.kind === 'rework') return ['left-out', 'left-in', { offset: 32 + lane * 26, borderRadius: 14 }]
  return ['right-out', 'right-in', { offset: 98 + lane * 40, borderRadius: 14 }]
}

function buildEdges(
  rawEdges: RawEdge[],
  sideId: string | null,
  selection: BlueprintSelection,
  layout: BlueprintLayout,
  edgeLabel: BuildBlueprintGraphOptions['edgeLabel'],
) {
  const bypassLanes = assignLanes(rawEdges.filter((e) => e.kind === 'bypass'))
  const reworkLanes = assignLanes(rawEdges.filter((e) => e.kind === 'rework'))
  const usedHandles = new Map<string, Set<string>>()
  const mark = (id: string, h: string) =>
    usedHandles.set(id, (usedHandles.get(id) ?? new Set<string>()).add(h))
  const scopeStages =
    selection.kind === 'scope'
      ? new Set(['scope:' + selection.scopeId, ...(layout.scopeById.get(selection.scopeId)?.stageIds ?? [])])
      : null

  const edges: BlueprintEdge[] = rawEdges.map((raw) => {
    const lane = raw.kind === 'bypass' ? (bypassLanes.get(raw.id) ?? 0) : (reworkLanes.get(raw.id) ?? 0)
    const [sourceHandle, targetHandle, pathOptions] = edgeRouting(raw, sideId, lane)
    mark(raw.sourceId, sourceHandle)
    mark(raw.targetId, targetHandle)
    const connected =
      selection.kind === 'transition'
        ? raw.routeIds.includes(selection.routeId)
        : selection.kind === 'stage'
          ? raw.sourceId === selection.stageId || raw.targetId === selection.stageId
          : scopeStages !== null
            ? scopeStages.has(raw.sourceId) || scopeStages.has(raw.targetId)
            : false
    const primary = raw.kind === 'spine' || raw.kind === 'branch'
    const stroke =
      raw.kind === 'rework'
        ? 'var(--status-attention)'
        : connected
          ? 'var(--status-working)'
          : primary
            ? 'var(--muted-foreground)'
            : 'var(--ring)'
    const focusedRoute = selection.kind === 'transition'
    const condition =
      focusedRoute && connected
        ? layout.routes.find((route) => route.id === selection.routeId)?.condition
        : undefined
    const showLabel = (!focusedRoute && raw.kind === 'rework') || (selection.kind !== 'scope' && connected)
    return {
      id: raw.id,
      source: raw.sourceId,
      target: raw.targetId,
      sourceHandle,
      targetHandle,
      type: 'smoothstep',
      pathOptions,
      interactionWidth: 18,
      focusable: false,
      selectable: false,
      zIndex: connected ? 25 : primary ? 12 : 10,
      label: showLabel ? edgeLabel(condition ? { ...raw, transitions: [condition] } : raw) : undefined,
      labelBgPadding: [4, 2],
      labelBgBorderRadius: 4,
      labelBgStyle: { fill: 'var(--card)', stroke: 'var(--border)', strokeWidth: 0.75 },
      labelStyle: { fill: 'var(--foreground)', fontSize: focusedRoute ? 13 : 12, fontWeight: 500 },
      // Opposite routes can share a side handle. An incoming arrow at the
      // start of the focused path would make it look bidirectional.
      markerEnd:
        focusedRoute && !connected
          ? undefined
          : { type: MarkerType.ArrowClosed, width: 14, height: 14, color: stroke },
      style: {
        stroke,
        strokeWidth: connected ? 1.8 : primary ? 1.4 : 1.2,
        strokeDasharray: raw.kind === 'rework' ? '6 4' : raw.kind === 'bypass' ? '4 4' : undefined,
        opacity: selection.kind !== 'overview' && !connected ? 0.35 : 1,
      },
      domAttributes: { 'aria-hidden': 'true' },
      data: { kind: raw.kind, connected, routeIds: raw.routeIds },
    }
  })
  return { edges, usedHandles }
}

export function buildBlueprintGraph(opts: BuildBlueprintGraphOptions): BlueprintGraph {
  const { layout, selection, stageCounts, resolveWorker, startLabel, completedLabel, onSelect } = opts
  const { sideStage, mainTopNodes, rawEdges } = collectRawGraphEdges(layout, selection)
  const highlighted =
    selection.kind === 'transition' ? rawEdges.find((e) => e.routeIds.includes(selection.routeId)) : null
  const endpoint = (id: string) => highlighted?.sourceId === id || highlighted?.targetId === id
  const { edges, usedHandles } = buildEdges(
    rawEdges,
    sideStage?.id ?? null,
    selection,
    layout,
    opts.edgeLabel,
  )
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
      selected: endpoint(stage.id) || (selection.kind === 'stage' && selection.stageId === stage.id),
      inScope: Boolean(parentId),
      counts: stageCounts[stage.id],
      tiles: buildStageRunTiles(stageCounts[stage.id]),
      gate: stage.gate ? layout.gateById.get(stage.gate) : undefined,
      worker: resolveWorker(stage),
      usedHandles: [...(usedHandles.get(stage.id) ?? [])],
      onSelect: (stageId) => onSelect({ kind: 'stage', stageId }),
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
      data: {
        scope: top.scope,
        stageCount: top.stages.length,
        selected: endpoint(scopeNodeId) || (selection.kind === 'scope' && selection.scopeId === top.scope.id),
        usedHandles: [...(usedHandles.get(scopeNodeId) ?? [])],
        onSelect: (scopeId) => onSelect({ kind: 'scope', scopeId }),
      },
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
  if (layout.hasTerminal) {
    nodes.push({
      id: 'completed',
      type: 'terminal',
      position: { x: centerX - TERM_W / 2, y },
      ...sized(TERM_W, TERM_H, 20),
      data: { label: completedLabel, usedHandles: [...(usedHandles.get('completed') ?? [])] },
    })
  }
  return { nodes, edges }
}
