import type { BlueprintGate, BlueprintStage, BlueprintStageRun, FactoryWorker } from '@mikka/client'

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
