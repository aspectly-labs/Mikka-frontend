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

export function workerHarnessLabel(harness: WorkerHarness, t: FactoryTranslate): string {
  if (harness === 'claude_code') return 'Claude Code'
  if (harness === 'codex') return 'Codex'
  return t((harness === 'eve_factory' ? 'Eve Factory' : 'Workspace default') as never)
}

export function workerSummaryMeta(worker: FactoryWorker, t: FactoryTranslate): string {
  return [
    workerRoleLabel(worker.capabilityRole, t),
    workerHarnessLabel(worker.routing.harness, t),
    t((worker.conversationMode === 'persistent' ? 'Persistent' : 'Isolated') as never),
  ].join(' · ')
}
