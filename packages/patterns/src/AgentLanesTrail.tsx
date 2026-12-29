import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { FactoryActivityData } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import {
  ArrowDown,
  ArrowRight,
  Check,
  ChevronRight,
  Circle,
  CircleAlert,
  GitBranch,
  LoaderCircle,
  OctagonAlert,
} from 'lucide-react'
import { formatDurationMs, formatElapsedDuration } from './RunningNowPill'

export type FactoryActivityAgent = FactoryActivityData['agents'][number]
export type AgentLaneRole = 'triage' | 'plan' | 'implement' | 'review' | 'fix' | 'worker'
export type AgentLaneStatus = 'working' | 'completed' | 'needs_you' | 'blocked' | 'queued'

export type AgentLaneWorker = {
  id: string
  name: string
  role: AgentLaneRole
  status: AgentLaneStatus
  summary?: string | null
  startedAt?: string | null
  endedAt?: string | null
  durationMs?: number | null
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
}

export type AgentLanesTrailProps = {
  workers: readonly AgentLaneWorker[]
  selectedWorkerId?: string | null
  onSelectWorker?: (workerId: string) => void
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  minWorkers?: number
  now?: number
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
} as const satisfies Record<AgentLaneStatus, string>

const STATUS_ICONS = {
  working: LoaderCircle,
  completed: Check,
  needs_you: CircleAlert,
  blocked: OctagonAlert,
  queued: Circle,
} as const satisfies Record<AgentLaneStatus, typeof Circle>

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
  if (['passed', 'completed', 'done'].includes(normalized)) return 'completed'
  if (['waiting', 'waiting_input', 'needs_you', 'paused'].includes(normalized)) return 'needs_you'
  if (['failed', 'blocked', 'error', 'cancelled', 'revoked'].includes(normalized)) return 'blocked'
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
  return agents.map((agent) => {
    const role = mapFactoryAgentRole(agent)
    const upstream = agent.revisionOf && knownIds.has(agent.revisionOf) ? [agent.revisionOf] : undefined
    const trimmedName = agent.name?.trim()
    const summary = agent.title?.trim() || formatAgentHarness(agent.harness)
    return {
      id: agent.attemptId,
      name: trimmedName || agentRoleLabel(role),
      role,
      status: mapFactoryAgentStatus(agent.status),
      summary,
      startedAt: agent.startedAt ?? agent.createdAt,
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
  }
  for (const worker of workers) {
    if (worker.status === 'working') counts.active++
    else if (worker.status === 'completed') counts.completed++
    else if (worker.status === 'needs_you') counts.needsYou++
    else if (worker.status === 'blocked') counts.blocked++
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

function LaneStatusIcon({ status, label }: { status: AgentLaneStatus; label: string }) {
  const Symbol = STATUS_ICONS[status]
  return (
    <span data-slot="agent-lane-status" data-status={status} className="agent-lane-status">
      <Symbol aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function WorkerLaneRow({
  worker,
  upstreamNames,
  selected,
  onSelectWorker,
  now,
  language,
}: {
  worker: AgentLaneWorker
  upstreamNames: readonly string[]
  selected: boolean
  onSelectWorker?: (workerId: string) => void
  now: number
  language: string
}) {
  const { t } = useTranslation('factory')
  const roleLabel = agentRoleLabel(worker.role, language)
  const statusLabel = agentStatusLabel(worker.status, language)
  const duration =
    worker.durationMs != null
      ? formatDurationMs(worker.durationMs, language)
      : formatElapsedDuration(worker.startedAt, worker.endedAt, now, language)

  const content = (
    <span className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <LaneStatusIcon status={worker.status} label={statusLabel} />
        <span data-slot="agent-role-badge" data-role={worker.role} className="agent-role-badge">
          {roleLabel}
        </span>
        <span data-slot="agent-lane-name" className="min-w-0 truncate text-xs font-medium text-foreground">
          {worker.name}
        </span>
        {upstreamNames.length > 0 && (
          <span
            data-slot="agent-lane-handoff"
            className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
          >
            <ArrowRight aria-hidden="true" />
            <span className="truncate">
              {t('Handoff from {{names}}', { names: upstreamNames.join(', ') })}
            </span>
          </span>
        )}
        <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
          {duration && <span data-slot="agent-lane-duration">{duration}</span>}
          {onSelectWorker && <ChevronRight aria-hidden="true" />}
        </span>
      </span>
      {worker.summary && (
        <span data-slot="agent-lane-summary" className="truncate pl-5 text-xs text-muted-foreground">
          {worker.summary}
        </span>
      )}
    </span>
  )

  return (
    <li
      data-slot="agent-lane"
      data-worker-id={worker.id}
      data-role={worker.role}
      data-status={worker.status}
      className="agent-lane min-w-0"
    >
      {onSelectWorker ? (
        <Button
          variant="row"
          aria-pressed={selected}
          title={[worker.name, roleLabel, statusLabel, worker.summary].filter(Boolean).join(' · ')}
          onClick={() => onSelectWorker(worker.id)}
        >
          {content}
        </Button>
      ) : (
        <div
          data-slot="agent-lane-static"
          className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2"
        >
          {content}
        </div>
      )}
    </li>
  )
}

export function AgentLanesTrail({
  workers,
  selectedWorkerId,
  onSelectWorker,
  defaultOpen = false,
  open,
  onOpenChange,
  minWorkers = 2,
  now = Date.now(),
}: AgentLanesTrailProps) {
  const { t, i18n: activeI18n } = useTranslation('factory')
  if (workers.length < minWorkers) return null

  const summary = summarizeAgentLanes(workers)
  const waves = groupAgentLaneWaves(workers)
  const namesById = new Map(workers.map((worker) => [worker.id, worker.name]))

  const trigger = (
    <span data-slot="agent-lanes-summary" className="flex min-w-0 flex-wrap items-center gap-2">
      <GitBranch aria-hidden="true" />
      <span className="font-medium text-foreground">
        {t('{{count, number}} workers', { count: summary.total })}
      </span>
      {summary.active > 0 && (
        <span className="tabular-nums text-status-working">
          {t('{{count, number}} active', { count: summary.active })}
        </span>
      )}
      {summary.needsYou > 0 && (
        <span className="tabular-nums text-status-attention">
          {t('{{count, number}} needs you', { count: summary.needsYou })}
        </span>
      )}
      {summary.blocked > 0 && (
        <span className="tabular-nums text-destructive">
          {t('{{count, number}} blocked', { count: summary.blocked })}
        </span>
      )}
      {summary.active === 0 &&
        summary.needsYou === 0 &&
        summary.blocked === 0 &&
        summary.completed === summary.total && (
          <span className="text-status-success">{t('All completed')}</span>
        )}
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        {workers.slice(0, 6).map((worker) => (
          <span key={worker.id} data-status={worker.status} className="agent-lane-dot" />
        ))}
      </span>
    </span>
  )

  return (
    <section
      aria-label={t('Worker lanes')}
      data-slot="agent-lanes-trail"
      data-worker-count={summary.total}
      data-active-count={summary.active}
      className="agent-lanes rounded-xl border bg-card p-1.5 text-xs"
    >
      <Disclosure defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange} trigger={trigger}>
        <div data-slot="agent-lanes-body" className="flex flex-col gap-2 px-1 pb-1 pt-2">
          {waves.map((wave, waveIndex) => (
            <div
              key={wave.wave}
              data-slot="agent-lane-wave"
              data-wave={wave.wave}
              className="flex flex-col gap-1.5"
            >
              {waveIndex > 0 && (
                <div
                  aria-hidden="true"
                  data-slot="agent-lane-wave-handoff"
                  className="flex items-center gap-1.5 pl-3 text-muted-foreground"
                >
                  <ArrowDown aria-hidden="true" />
                </div>
              )}
              {wave.parallel && (
                <div className="flex items-center gap-1.5 px-1">
                  <span
                    data-slot="agent-lane-parallel-badge"
                    className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                  >
                    {t('Parallel')}
                  </span>
                </div>
              )}
              <ol
                data-slot="agent-lane-list"
                data-parallel={wave.parallel ? 'true' : undefined}
                className="agent-lane-list flex flex-col gap-1.5"
              >
                {wave.workers.map((worker) => {
                  const upstreamNames = (worker.dependsOn ?? [])
                    .map((depId) => namesById.get(depId))
                    .filter((name): name is string => Boolean(name))
                  return (
                    <WorkerLaneRow
                      key={worker.id}
                      worker={worker}
                      upstreamNames={upstreamNames}
                      selected={selectedWorkerId === worker.id}
                      onSelectWorker={onSelectWorker}
                      now={now}
                      language={activeI18n.language}
                    />
                  )
                })}
              </ol>
            </div>
          ))}
        </div>
      </Disclosure>
    </section>
  )
}
