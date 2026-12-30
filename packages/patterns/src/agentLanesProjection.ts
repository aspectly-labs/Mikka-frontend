import { i18n } from '@mikka/i18n'
import type { FactoryActivityData } from '@mikka/client'

export type FactoryActivityAgent = FactoryActivityData['agents'][number]
export type AgentLaneRole = 'triage' | 'plan' | 'implement' | 'review' | 'fix' | 'worker'
export type AgentLaneStatus = 'working' | 'completed' | 'needs_you' | 'blocked' | 'queued' | 'cancelled'

export type AgentLaneWorker = {
  id: string
  name: string
  role: AgentLaneRole
  status: AgentLaneStatus
  summary?: string | null
  harness?: string | null
  startedAt?: string | null
  endedAt?: string | null
  durationMs?: number | null
  completedSteps?: number
  totalSteps?: number
  dependsOn?: readonly string[]
  wave?: number
}

export type AgentLaneWave = {
  wave: number
  parallel: boolean
  workers: AgentLaneWorker[]
}

export type AgentLanesSummary = {
  total: number
  active: number
  completed: number
  needsYou: number
  blocked: number
  queued: number
  cancelled: number
}

const ROLE_LABEL_KEYS = {
  triage: 'Triager',
  plan: 'Planner',
  implement: 'Implementer',
  review: 'Reviewer',
  fix: 'Fixer',
  worker: 'Worker',
} as const satisfies Record<AgentLaneRole, string>

const STATUS_LABEL_KEYS = {
  working: 'In progress',
  completed: 'Completed',
  needs_you: 'Needs you',
  blocked: 'Blocked',
  queued: 'Queued',
  cancelled: 'Cancelled',
} as const satisfies Record<AgentLaneStatus, string>

export function agentRoleLabel(role: AgentLaneRole, language = i18n.language): string {
  return i18n.getFixedT(language, 'factory')(ROLE_LABEL_KEYS[role])
}

export function agentStatusLabel(status: AgentLaneStatus, language = i18n.language): string {
  return i18n.getFixedT(language, 'factory')(STATUS_LABEL_KEYS[status])
}

function mapFactoryAgentStatus(status: string | null | undefined): AgentLaneStatus {
  if (!status) return 'queued'
  const normalized = status.toLowerCase()
  if (['running', 'working', 'starting', 'preparing', 'finishing'].includes(normalized)) return 'working'
  if (['passed', 'succeeded', 'completed', 'done'].includes(normalized)) return 'completed'
  if (['waiting', 'waiting_input', 'needs_you', 'paused'].includes(normalized)) return 'needs_you'
  if (['cancelled', 'stopped', 'revoked'].includes(normalized)) return 'cancelled'
  if (['failed', 'blocked', 'error'].includes(normalized)) return 'blocked'
  return 'queued'
}

function mapFactoryAgentRole(agent: FactoryActivityAgent): AgentLaneRole {
  if (agent.role) return agent.role
  if (agent.stage === 'triage') return 'triage'
  if (agent.stage === 'spec') return 'plan'
  if (agent.stage === 'implement') return 'implement'
  if (agent.stage === 'review') return 'review'
  return 'worker'
}

function formatAgentHarness(harness: string | null | undefined): string | null {
  const trimmed = harness?.trim()
  if (!trimmed) return null
  if (trimmed === 'claude_code') return 'Claude Code'
  if (trimmed === 'codex') return 'Codex'
  return trimmed
}

export function projectFactoryAgentsToLanes(agents: readonly FactoryActivityAgent[]): AgentLaneWorker[] {
  const knownIds = new Set(agents.map((agent) => agent.attemptId))
  // A shared predecessor does not prove overlap. Only group attempts if
  // the whole group has a common running interval, in attempt order.
  let wave = 0
  let start = 0
  let end = 0
  const members = new Set<string>()
  return agents.map((agent) => {
    const role = mapFactoryAgentRole(agent)
    const upstream = agent.revisionOf && knownIds.has(agent.revisionOf) ? [agent.revisionOf] : undefined
    const status = mapFactoryAgentStatus(agent.status)
    const from = agent.startedAt ? Date.parse(agent.startedAt) : NaN
    const until = agent.endedAt ? Date.parse(agent.endedAt) : status === 'working' ? Infinity : NaN
    const overlaps = Math.max(start, from) < Math.min(end, until)
    if (!overlaps || (agent.revisionOf && members.has(agent.revisionOf))) {
      if (members.size) wave++
      members.clear()
      start = from
      end = until
    } else {
      start = Math.max(start, from)
      end = Math.min(end, until)
    }
    members.add(agent.attemptId)
    const trimmedName = agent.name?.trim()
    const summary = agent.title?.trim() || formatAgentHarness(agent.harness)
    return {
      id: agent.attemptId,
      name: trimmedName || agentRoleLabel(role),
      role,
      status,
      wave,
      harness: agent.harness,
      summary,
      startedAt: agent.startedAt,
      endedAt: agent.endedAt,
      dependsOn: upstream,
    }
  })
}

export function summarizeAgentLanes(workers: readonly AgentLaneWorker[]): AgentLanesSummary {
  const counts: AgentLanesSummary = {
    total: workers.length,
    active: 0,
    completed: 0,
    needsYou: 0,
    blocked: 0,
    queued: 0,
    cancelled: 0,
  }
  for (const worker of workers) {
    if (worker.status === 'working') counts.active++
    else if (worker.status === 'completed') counts.completed++
    else if (worker.status === 'needs_you') counts.needsYou++
    else if (worker.status === 'blocked') counts.blocked++
    else if (worker.status === 'cancelled') counts.cancelled++
    else counts.queued++
  }
  return counts
}

export function groupAgentLaneWaves(workers: readonly AgentLaneWorker[]): AgentLaneWave[] {
  if (workers.length === 0) return []
  const byId = new Map(workers.map((worker) => [worker.id, worker]))
  const depthCache = new Map<string, number>()

  function resolveDepth(id: string, trail: Set<string>): number | null {
    const cached = depthCache.get(id)
    if (cached !== undefined) return cached
    const worker = byId.get(id)
    if (!worker) return 0
    if (typeof worker.wave === 'number' && Number.isFinite(worker.wave) && worker.wave >= 0) {
      depthCache.set(id, worker.wave)
      return worker.wave
    }
    const deps = worker.dependsOn?.filter((dep) => byId.has(dep) && dep !== id) ?? []
    if (deps.length === 0) {
      depthCache.set(id, 0)
      return 0
    }
    if (trail.has(id)) return null
    trail.add(id)
    let depth = 0
    for (const dep of deps) {
      const depDepth = resolveDepth(dep, trail)
      if (depDepth === null) {
        trail.delete(id)
        return null
      }
      depth = Math.max(depth, depDepth + 1)
    }
    trail.delete(id)
    depthCache.set(id, depth)
    return depth
  }

  const grouped = new Map<number, AgentLaneWorker[]>()
  for (const worker of workers) {
    const wave = resolveDepth(worker.id, new Set()) ?? 0
    const bucket = grouped.get(wave)
    if (bucket) bucket.push(worker)
    else grouped.set(wave, [worker])
  }

  return [...grouped.entries()]
    .sort(([a], [b]) => a - b)
    .map(([wave, list]) => ({ wave, parallel: list.length > 1, workers: list }))
}
