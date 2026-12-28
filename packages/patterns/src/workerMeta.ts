import type { FactoryWorker, WorkerCapabilityRole, WorkerEffort, WorkerHarness } from '@mikka/client'

type FactoryTranslate = (key: never) => string

export const WORKER_ROLE_ENTRIES: readonly (readonly [
  WorkerCapabilityRole,
  'Classifier' | 'Analyst' | 'Implementer' | 'Reviewer',
])[] = [
  ['classifier', 'Classifier'],
  ['analyst', 'Analyst'],
  ['implementer', 'Implementer'],
  ['reviewer', 'Reviewer'],
]

export const WORKER_EFFORT_ENTRIES: readonly (readonly [
  'none' | WorkerEffort,
  'Model default' | 'Low' | 'Medium' | 'High' | 'Extra high' | 'Max',
])[] = [
  ['none', 'Model default'],
  ['low', 'Low'],
  ['medium', 'Medium'],
  ['high', 'High'],
  ['xhigh', 'Extra high'],
  ['max', 'Max'],
]

export function workerRoleLabel(role: WorkerCapabilityRole, t: FactoryTranslate): string {
  const match = WORKER_ROLE_ENTRIES.find(([id]) => id === role)
  return match ? t(match[1] as never) : role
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
