import type {
  BlueprintGate,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageRun,
  BlueprintTransition,
  FactoryWorker,
} from '@mikka/client'

export type BlueprintTopNode =
  | { kind: 'stage'; stage: BlueprintStage }
  | { kind: 'scope'; scope: BlueprintScope; stages: BlueprintStage[] }

export type BlueprintLayout = {
  allStages: BlueprintStage[]
  stageById: Map<string, BlueprintStage>
  scopeById: Map<string, BlueprintScope>
  stageScopeId: Map<string, string>
  scopeEntries: Map<string, string>
  gateById: Map<string, BlueprintGate>
  topNodes: BlueprintTopNode[]
  hasTerminal: boolean
}

export type BlueprintEdgeKind = 'spine' | 'branch' | 'bypass' | 'rework'

export type BlueprintTransitionSummary = {
  id: string
  sourceId: string
  targetId: string
  kind: BlueprintEdgeKind
  transitions: BlueprintTransition[]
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

export const resolveStageWorker = (stage: BlueprintStage, workers: readonly FactoryWorker[]) =>
  (stage.workerId ? workers.find((w) => w.id === stage.workerId) : undefined) ??
  workers.find((w) => w.enabled && !w.archivedAt && w.stageIds.includes(stage.id))

export const resolveTransitionTargetStageId = (
  target: string,
  stageIds: ReadonlySet<string>,
  scopeEntries: ReadonlyMap<string, string>,
) =>
  stageIds.has(target)
    ? target
    : stageIds.has(scopeEntries.get(target) ?? '')
      ? scopeEntries.get(target)!
      : null

export const filterStageRuns = (
  runs: readonly BlueprintStageRun[],
  stage: BlueprintStage,
  showAll: boolean,
) => (showAll ? [...runs] : runs.filter((r) => r.stage === stage.id))

export const resolveBlueprintTarget = (to: string, scopeEntries: ReadonlyMap<string, string>) =>
  to === 'completed' ? 'completed' : (scopeEntries.get(to) ?? to)

export const isAnswerOnlyTransition = (tr: BlueprintTransition) =>
  tr.rule?.outcomeIn?.length === 1 && tr.rule.outcomeIn[0] === 'answer'

export const isAnswerOnlyEdge = (transitions: readonly BlueprintTransition[]) =>
  transitions.length > 0 && transitions.every(isAnswerOnlyTransition)

export function orderTransitionReasons(transitions: readonly BlueprintTransition[]) {
  const sorted = [...transitions].sort(
    (a, b) => Number(isAnswerOnlyTransition(a)) - Number(isAnswerOnlyTransition(b)),
  )
  return [...new Set(sorted.map((tr) => tr.when.trim()).filter(Boolean))]
}

export function groupStageTransitions(
  stage: BlueprintStage,
  stageIds: ReadonlySet<string>,
  scopeEntries: ReadonlyMap<string, string>,
) {
  const map = new Map<
    string,
    { key: string; targetId: string | null; rawTo: string; transitions: BlueprintTransition[] }
  >()
  for (const tr of stage.to) {
    const targetId = resolveTransitionTargetStageId(tr.to, stageIds, scopeEntries)
    const key = targetId ?? tr.to
    const existing = map.get(key)
    if (existing) existing.transitions.push(tr)
    else map.set(key, { key, targetId, rawTo: tr.to, transitions: [tr] })
  }
  return [...map.values()].sort(
    (a, b) => Number(isAnswerOnlyEdge(a.transitions)) - Number(isAnswerOnlyEdge(b.transitions)),
  )
}

function sortOutgoingPerSource(edges: BlueprintTransitionSummary[]): BlueprintTransitionSummary[] {
  const sourceOrder = new Map<string, number>()
  for (const e of edges) if (!sourceOrder.has(e.sourceId)) sourceOrder.set(e.sourceId, sourceOrder.size)
  return [...edges].sort(
    (a, b) =>
      sourceOrder.get(a.sourceId)! - sourceOrder.get(b.sourceId)! ||
      Number(isAnswerOnlyEdge(a.transitions)) - Number(isAnswerOnlyEdge(b.transitions)),
  )
}

export function appendScopeFallbacks(
  topNodes: readonly BlueprintTopNode[],
  scopeEntries: ReadonlyMap<string, string>,
  add: (sourceId: string, targetId: string, tr: BlueprintTransition) => void,
) {
  for (const top of topNodes) {
    if (top.kind !== 'scope' || !top.stages.length) continue
    const lastStage = top.stages[top.stages.length - 1]
    const innerTargets = new Set(
      top.stages.flatMap((s) => s.to.map((tr) => resolveBlueprintTarget(tr.to, scopeEntries))),
    )
    for (const tr of top.scope.to) {
      const targetId = resolveBlueprintTarget(tr.to, scopeEntries)
      if (!innerTargets.has(targetId)) add(lastStage.id, targetId, tr)
    }
  }
}

export function detectSideBranch(layout: BlueprintLayout) {
  const [first, second] = layout.topNodes
  if (first?.kind === 'stage' && second?.kind === 'scope' && first.stage.skippable) {
    return { sideStage: first.stage, mainTopNodes: layout.topNodes.slice(1) }
  }
  return { sideStage: null, mainTopNodes: layout.topNodes }
}

export function collectOverviewTransitions(layout: BlueprintLayout): BlueprintTransitionSummary[] {
  const ownerOf = (id: string) =>
    id === 'completed' ? 'completed' : layout.scopeById.has(id) ? id : (layout.stageScopeId.get(id) ?? id)
  const map = new Map<string, { sourceId: string; targetId: string; transitions: BlueprintTransition[] }>()
  const add = (sourceId: string, targetId: string, tr: BlueprintTransition) => {
    if (sourceId === targetId) return
    const key = sourceId + '->' + targetId
    const existing = map.get(key)
    if (existing) existing.transitions.push(tr)
    else map.set(key, { sourceId, targetId, transitions: [tr] })
  }
  const { sideStage, mainTopNodes } = detectSideBranch(layout)
  if (sideStage) add('start', sideStage.id, { to: sideStage.id, when: '' })
  const firstMain = mainTopNodes[0]
  if (firstMain) {
    const firstId = firstMain.kind === 'scope' ? firstMain.scope.id : firstMain.stage.id
    add('start', firstId, { to: firstId, when: '' })
  }
  for (const top of layout.topNodes) {
    if (top.kind === 'stage') {
      for (const tr of top.stage.to) add(top.stage.id, ownerOf(tr.to), tr)
      continue
    }
    for (const tr of top.scope.to) add(top.scope.id, ownerOf(tr.to), tr)
    for (const stage of top.stages) {
      for (const tr of stage.to) {
        const targetOwner = ownerOf(tr.to)
        if (targetOwner !== top.scope.id) add(top.scope.id, targetOwner, tr)
      }
    }
  }
  return sortOutgoingPerSource([...map.entries()].map(([id, item]) => ({ ...item, id, kind: 'spine' })))
}

export function collectScopeTransitions(
  layout: BlueprintLayout,
  scopeId: string,
): BlueprintTransitionSummary[] {
  const top = layout.topNodes.find((n) => n.kind === 'scope' && n.scope.id === scopeId)
  if (!top || top.kind !== 'scope') return []
  const map = new Map<string, { sourceId: string; targetId: string; transitions: BlueprintTransition[] }>()
  const add = (sourceId: string, targetId: string, tr: BlueprintTransition) => {
    if (sourceId === targetId) return
    const key = sourceId + '->' + targetId
    const existing = map.get(key)
    if (existing) existing.transitions.push(tr)
    else map.set(key, { sourceId, targetId, transitions: [tr] })
  }
  for (const stage of top.stages) {
    for (const tr of stage.to) add(stage.id, resolveBlueprintTarget(tr.to, layout.scopeEntries), tr)
  }
  appendScopeFallbacks([top], layout.scopeEntries, add)
  return sortOutgoingPerSource([...map.entries()].map(([id, item]) => ({ ...item, id, kind: 'spine' })))
}

export function summarizeBlueprintEdgeLabel(
  edge: { kind: string; sourceId: string; targetId: string; transitions: BlueprintStage['to'] },
  stageById: ReadonlyMap<string, BlueprintStage>,
  t: (key: never) => string,
): string | undefined {
  if (edge.kind === 'rework') return t('Rework' as never)
  if (edge.kind === 'branch' && edge.sourceId === 'start') {
    const stage = stageById.get(edge.targetId)
    const hasAnswer = stage?.to.some((tr) => tr.to === 'completed' || tr.rule?.outcomeIn?.includes('answer'))
    return hasAnswer ? t('Q&A' as never) : undefined
  }
  if (edge.kind !== 'bypass') return undefined
  if (
    edge.targetId === 'completed' &&
    (edge.sourceId === 'triage' || edge.transitions.some((tr) => tr.rule?.directAnswer === true))
  ) {
    return t('Direct answer' as never)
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
