import type { FactoryWorker, WorkerCapabilityRole, WorkerHarness } from '@mikka/client'

type FactoryTranslate = (key: never) => string

const ROLE_LABELS: Record<WorkerCapabilityRole, 'Classifier' | 'Analyst' | 'Implementer' | 'Reviewer'> = {
  classifier: 'Classifier',
  analyst: 'Analyst',
  implementer: 'Implementer',
  reviewer: 'Reviewer',
}

export function workerRoleLabel(role: WorkerCapabilityRole, t: FactoryTranslate): string {
  return t(ROLE_LABELS[role] as never)
}

function workerHarnessLabel(harness: WorkerHarness, t: FactoryTranslate): string {
  if (harness === 'claude_code') return 'Claude Code'
  if (harness === 'codex') return 'Codex'
  return t((harness === 'eve_factory' ? 'Eve Factory' : 'Inherit task settings') as never)
}

export function workerRoutingMeta(worker: FactoryWorker, t: FactoryTranslate): string {
  if (worker.capabilityRole === 'classifier') return 'Eve'
  const { harness, provider, model, effort } = worker.routing
  const engine = provider ? 'eve_factory' : harness
  const mode =
    worker.conversationMode === 'isolated' || engine === 'eve_factory'
      ? 'Isolated'
      : engine === 'inherit'
        ? 'CLI can resume, Eve starts fresh'
        : 'Persistent'
  return [workerHarnessLabel(engine, t), model, effort, t(mode as never)].filter(Boolean).join(' · ')
}

export function workerSummaryMeta(worker: FactoryWorker, t: FactoryTranslate): string {
  return [workerRoleLabel(worker.capabilityRole, t), workerRoutingMeta(worker, t)].join(' · ')
}
