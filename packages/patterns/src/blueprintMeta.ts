import type {
  BlueprintGate,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageRun,
  BlueprintTransition,
  FactoryWorker,
  FactoryBlueprint,
} from '@mikka/client'

export type BlueprintTopNode =
  | { kind: 'stage'; stage: BlueprintStage }
  | { kind: 'scope'; scope: BlueprintScope; stages: BlueprintStage[] }

export type BlueprintLayout = {
  allStages: BlueprintStage[]
  stageById: Map<string, BlueprintStage>
  scopeById: Map<string, BlueprintScope>
  stageScopeId: Map<string, string>
  routes: BlueprintRoute[]
  gateById: Map<string, BlueprintGate>
  topNodes: BlueprintTopNode[]
  hasTerminal: boolean
}

export type BlueprintRoute = {
  id: string
  sourceId: string
  targetId: string
  scopeId?: string
  index: number
  condition?: BlueprintTransition
}

export type BlueprintEdgeKind = 'spine' | 'branch' | 'bypass' | 'rework'

export type BlueprintTransitionSummary = {
  id: string
  sourceId: string
  targetId: string
  kind: BlueprintEdgeKind
  transitions: BlueprintTransition[]
  routeIds: string[]
}

const STAGE_KEYS = {
  research: 'Research',
  triage: 'Triage',
  spec: 'Plan',
  implement: 'Implement',
  review: 'Review',
  handoff: 'Handoff',
  completed: 'Completed',
  cancelled: 'Cancelled',
} as const

export const blueprintStageName = (stage: Pick<BlueprintStage, 'id' | 'name'>, t: (key: never) => string) => {
  const key = STAGE_KEYS[stage.id as keyof typeof STAGE_KEYS]
  return key ? t(key as never) : stage.name
}

export const blueprintGateLabel = (
  gate: BlueprintGate | undefined,
  gateId: string,
  t: (key: never) => string,
) =>
  gate?.kind === 'spec_approval'
    ? t('Spec approval' as never)
    : gate?.kind === 'human_review'
      ? t('Human review' as never)
      : gate?.name || gateId

export function resolveStageWorker(stage: BlueprintStage, workers: readonly FactoryWorker[]) {
  // A matching skill or role is not evidence that this stage assigned a worker.
  return workers.find((w) => w.id === stage.workerId && w.enabled && !w.archivedAt)
}

export const filterStageRuns = (
  runs: readonly BlueprintStageRun[],
  stage: BlueprintStage,
  showAll: boolean,
) => (showAll ? [...runs] : runs.filter((r) => r.stage === stage.id))

// A connector can carry several rules. Only the drawing shares a path.
// The inspector always uses the declared source and position in the ordered list.
export function collectBlueprintLayout(
  blueprint: FactoryBlueprint,
  assignments?: { spec: string; implement: string },
): BlueprintLayout {
  // Preserve the signed definition and historical runs. Only the stage's
  // configuration link and current worker use this factory's assignments.
  const stages = assignments
    ? blueprint.stages.map((stage) =>
        stage.id === 'spec' || stage.id === 'implement'
          ? { ...stage, workerId: assignments[stage.id] }
          : stage,
      )
    : blueprint.stages
  const stageById = new Map(stages.map((s) => [s.id, s]))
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
    allStages: stages,
    stageById,
    scopeById,
    stageScopeId,
    routes: collectRoutes(blueprint.entry, topNodes),
    gateById,
    topNodes,
    hasTerminal,
  }
}

function collectRoutes(entry: string, nodes: BlueprintTopNode[]): BlueprintRoute[] {
  const routes: BlueprintRoute[] = []
  function start(targetId: string, scopeId?: string) {
    const sourceId = scopeId ? 'start:' + scopeId : 'start'
    routes.push({ id: sourceId, sourceId, targetId, index: 0, scopeId })
  }
  function outgoing(node: BlueprintStage | BlueprintScope, scopeId?: string) {
    node.to.forEach((condition, index) =>
      routes.push({
        id: node.id + ':' + index,
        sourceId: node.id,
        targetId: condition.to,
        scopeId,
        index,
        condition,
      }),
    )
  }
  start(entry)
  for (const top of nodes) {
    if (top.kind === 'stage') outgoing(top.stage)
    else {
      outgoing(top.scope, top.scope.id)
      start(top.scope.entry, top.scope.id)
      for (const stage of top.stages) outgoing(stage, top.scope.id)
    }
  }
  return routes
}

export function detectSideBranch(layout: BlueprintLayout) {
  const [first, second] = layout.topNodes
  if (first?.kind === 'stage' && second?.kind === 'scope' && first.stage.skippable) {
    return { sideStage: first.stage, mainTopNodes: layout.topNodes.slice(1) }
  }
  return { sideStage: null, mainTopNodes: layout.topNodes }
}

export const collectScopeTransitions = (layout: BlueprintLayout, scopeId: string) =>
  layout.routes.filter((route) => route.scopeId === scopeId)

export function summarizeBlueprintEdgeLabel(
  edge: { kind: string; sourceId: string; targetId: string; transitions: BlueprintStage['to'] },
  stageById: ReadonlyMap<string, BlueprintStage>,
  t: (key: never) => string,
): string | undefined {
  if (edge.sourceId === edge.targetId && stageById.get(edge.sourceId)?.gate === 'spec_approval')
    return t('Revise plan' as never)
  if (edge.kind === 'rework') return t((edge.sourceId === 'handoff' ? 'Revise' : 'Rework') as never)
  if (edge.kind === 'branch' && edge.sourceId === 'start') {
    const stage = stageById.get(edge.targetId)
    const hasAnswer = stage?.to.some((tr) => tr.rule?.directAnswer)
    return hasAnswer ? t('Q&A' as never) : undefined
  }
  if (edge.kind !== 'bypass') return undefined
  if (edge.transitions.some((tr) => tr.rule?.directAnswer === true)) {
    return t('Direct answer' as never)
  }
  if (edge.transitions.length === 1) {
    const rule = edge.transitions[0].rule
    if (rule?.directDelivery) return t('Direct delivery' as never)
    if (rule?.outcomeIn?.includes('answer'))
      return t((edge.targetId === 'completed' ? 'Answer' : 'Research') as never)
    if (rule?.reviewed && edge.targetId === 'handoff') return t('Human review' as never)
  }
  if (edge.transitions.some((tr) => tr.rule?.needsSpec === false)) return t('Skip plan' as never)
  return undefined
}

export function buildBlueprintNavMapItems(
  layout: BlueprintLayout,
  stageCounts: Record<string, { total: number } | undefined>,
  t: (key: never) => string,
  onOverview: () => void,
  onFocusScope: (scopeId: string) => void,
  onFocusStage: (id: string) => void,
) {
  const stageEntry = (stage: BlueprintStage) => {
    const total = stageCounts[stage.id]?.total ?? 0
    const name = blueprintStageName(stage, t)
    return {
      id: stage.id,
      label: total > 0 ? name + ' · ' + total : name,
      action: () => onFocusStage(stage.id),
    }
  }
  return [
    { id: 'overview', label: t('Overview' as never), action: onOverview },
    { kind: 'separator' as const, id: 'sep-nav' },
    ...layout.topNodes.map((top) =>
      top.kind === 'stage'
        ? stageEntry(top.stage)
        : {
            kind: 'group' as const,
            id: 'group-' + top.scope.id,
            label: top.scope.name,
            items: [
              {
                id: 'scope:' + top.scope.id,
                label: top.scope.name,
                action: () => onFocusScope(top.scope.id),
              },
              ...top.stages.map(stageEntry),
            ],
          },
    ),
  ]
}
