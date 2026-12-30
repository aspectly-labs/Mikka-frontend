import type { FactoryWorker, WorkerCapabilityRole } from '@mikka/client'
import { agentLabel } from './ProviderMark'

type FactoryTranslate = (key: never) => string

const ROLE_LABELS: Record<WorkerCapabilityRole, 'Classifier' | 'Planner' | 'Implementer' | 'Reviewer'> = {
  classifier: 'Classifier',
  analyst: 'Planner',
  implementer: 'Implementer',
  reviewer: 'Reviewer',
}

export function workerRoleLabel(role: WorkerCapabilityRole, t: FactoryTranslate): string {
  return t(ROLE_LABELS[role] as never)
}

export function workerRoutingMeta(worker: FactoryWorker, t: FactoryTranslate): string {
  if (worker.capabilityRole === 'classifier') return 'Mikka'
  const { harness, model, effort } = worker.routing
  const engine = harness === 'inherit' ? t('Not configured' as never) : agentLabel(harness)
  const mode = worker.conversationMode === 'isolated' ? 'Isolated' : 'Persistent'
  return [engine, model, effort, t(mode as never)].filter(Boolean).join(' · ')
}

export function workerSummaryMeta(worker: FactoryWorker, t: FactoryTranslate): string {
  return [workerRoleLabel(worker.capabilityRole, t), workerRoutingMeta(worker, t)].join(' · ')
}
