import { useTranslation } from 'react-i18next'
import { Button, Disclosure } from '@mikka/ui'
import { ArrowDown, ArrowRight, Check, ChevronRight, OctagonAlert } from 'lucide-react'
import { WorkerMark } from './WorkerMark'
import { AgentBrandMark, harnessBrand } from './ProviderMark'
import { formatDurationMs, formatElapsedDuration } from './RunningNowPill'
import { formatStepProgress, ProgressRing, stepProgressFraction, type ProgressRingTone } from './ProgressRing'
import {
  agentRoleLabel,
  agentStatusLabel,
  groupAgentLaneWaves,
  projectFactoryAgentsToLanes,
  summarizeAgentLanes,
  type AgentLaneRole,
  type AgentLaneStatus,
  type AgentLaneWave,
  type AgentLaneWorker,
  type AgentLanesSummary,
  type FactoryActivityAgent,
} from './agentLanesProjection'

export {
  agentRoleLabel,
  agentStatusLabel,
  groupAgentLaneWaves,
  projectFactoryAgentsToLanes,
  summarizeAgentLanes,
  type AgentLaneRole,
  type AgentLaneStatus,
  type AgentLaneWave,
  type AgentLaneWorker,
  type AgentLanesSummary,
  type FactoryActivityAgent,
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

function SummaryRing({ summary }: { summary: AgentLanesSummary }) {
  const ratio = summary.total > 0 ? summary.completed / summary.total : 0
  if (ratio > 0) {
    const tone: ProgressRingTone =
      summary.blocked > 0
        ? 'blocked'
        : summary.needsYou > 0
          ? 'attention'
          : ratio === 1
            ? 'success'
            : summary.active
              ? 'working'
              : 'muted'
    return <ProgressRing value={ratio} tone={tone} />
  }
  if (summary.active > 0) return <ProgressRing mode="spinning" tone="working" />
  if (summary.needsYou > 0) return <ProgressRing mode="waiting" tone="attention" />
  return <ProgressRing mode="dashed" tone="muted" />
}

function laneTone(status: AgentLaneStatus) {
  if (status === 'working' || status === 'completed') return 'working'
  if (status === 'needs_you') return 'attention'
  if (status === 'blocked') return 'blocked'
  return undefined
}

function LaneStatusIcon({
  role,
  status,
  label,
  fraction,
}: {
  role: AgentLaneRole
  status: AgentLaneStatus
  label: string
  fraction?: number
}) {
  const glyph =
    status === 'completed' ? (
      <span className="agent-lane-check-circle" aria-hidden="true">
        <Check aria-hidden="true" />
      </span>
    ) : status === 'working' ? (
      fraction !== undefined ? (
        <ProgressRing value={fraction} tone="working" />
      ) : (
        <WorkerMark role={role} working />
      )
    ) : status === 'needs_you' ? (
      fraction !== undefined ? (
        <ProgressRing value={fraction} tone="attention" />
      ) : (
        <ProgressRing mode="waiting" tone="attention" />
      )
    ) : status === 'blocked' ? (
      <OctagonAlert aria-hidden="true" />
    ) : (
      <ProgressRing mode="dashed" tone="muted" />
    )
  return (
    <span
      data-slot="agent-lane-status"
      data-status={status}
      data-tone={laneTone(status)}
      className="tone-text inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground"
    >
      {glyph}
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
  const fraction = stepProgressFraction(worker.completedSteps, worker.totalSteps)
  const stepsText = formatStepProgress(worker.completedSteps, worker.totalSteps)
  const duration =
    worker.durationMs != null
      ? formatDurationMs(worker.durationMs, language)
      : worker.endedAt || worker.status === 'working'
        ? formatElapsedDuration(worker.startedAt, worker.endedAt, now, language)
        : null
  const mutedName = worker.status === 'completed' || worker.status === 'queued'

  const content = (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        {worker.status !== 'working' && <WorkerMark role={worker.role} />}
        <LaneStatusIcon role={worker.role} status={worker.status} label={statusLabel} fraction={fraction} />
        {mutedName ? (
          <span
            data-slot="agent-lane-name"
            className="min-w-0 truncate text-xs font-medium text-muted-foreground"
          >
            {worker.name}
          </span>
        ) : (
          <span data-slot="agent-lane-name" className="min-w-0 truncate text-xs font-medium text-foreground">
            {worker.name}
          </span>
        )}
        <span
          data-slot="agent-role-badge"
          data-role={worker.role}
          className="inline-flex shrink-0 items-center rounded-sm bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground"
        >
          {roleLabel}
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
        <span className="ml-auto inline-flex shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground">
          {worker.status === 'needs_you' && (
            <span data-slot="agent-lane-needs-pill" aria-hidden="true" className="mikka-needs-pill">
              {t('Needs you')}
            </span>
          )}
          {stepsText && <span data-slot="agent-lane-steps">{stepsText}</span>}
          {duration && <span data-slot="agent-lane-duration">{duration}</span>}
          {onSelectWorker && <ChevronRight aria-hidden="true" />}
        </span>
      </span>
      {worker.summary && (
        <span
          data-slot="agent-lane-summary"
          className="flex min-w-0 items-center gap-1.5 pl-6 text-xs text-muted-foreground"
        >
          {worker.harness && <AgentBrandMark brand={harnessBrand(worker.harness)} size="sm" />}
          <span className="truncate">{worker.summary}</span>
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
          className="agent-lane-static flex min-w-0 items-center gap-2 px-2 py-1.5"
        >
          {content}
        </div>
      )}
    </li>
  )
}

function AgentLanesSummaryTrigger({
  summary,
  workers,
}: {
  summary: AgentLanesSummary
  workers: readonly AgentLaneWorker[]
}) {
  const { t } = useTranslation('factory')
  const allCompleted =
    summary.active === 0 &&
    summary.needsYou === 0 &&
    summary.blocked === 0 &&
    summary.completed === summary.total
  return (
    <span data-slot="agent-lanes-summary" className="flex min-w-0 flex-wrap items-center gap-2">
      <SummaryRing summary={summary} />
      <span className="font-medium text-foreground">
        {t('{{count, number}} workers', { count: summary.total })}
      </span>
      <span data-slot="agent-lanes-progress" className="tabular-nums text-muted-foreground">
        {summary.completed}/{summary.total}
      </span>
      {summary.active > 0 && (
        <span className="tabular-nums text-status-working">
          {t('{{count, number}} active', { count: summary.active })}
        </span>
      )}
      {summary.needsYou > 0 && (
        <span className="mikka-needs-pill tabular-nums">
          {t('{{count, number}} needs you', { count: summary.needsYou })}
        </span>
      )}
      {summary.blocked > 0 && (
        <span className="tabular-nums text-destructive">
          {t('{{count, number}} blocked', { count: summary.blocked })}
        </span>
      )}
      {summary.cancelled > 0 && (
        <span className="tabular-nums text-muted-foreground">
          {t('{{count, number}} cancelled', { count: summary.cancelled })}
        </span>
      )}
      {allCompleted && <span className="text-status-success">{t('All completed')}</span>}
      <span aria-hidden="true" className="ml-auto inline-flex items-center gap-1">
        {workers.slice(0, 6).map((worker) => (
          <span
            key={worker.id}
            data-status={worker.status}
            data-tone={laneTone(worker.status)}
            className="agent-lane-dot tone-dot size-1.5 rounded-full bg-muted-foreground"
          />
        ))}
      </span>
    </span>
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

  return (
    <section
      aria-label={t('Worker lanes')}
      data-slot="agent-lanes-trail"
      data-worker-count={summary.total}
      data-active-count={summary.active}
      className="agent-lanes rounded-xl border border-border bg-card shadow-xs text-xs text-card-foreground"
    >
      <Disclosure
        defaultOpen={defaultOpen}
        open={open}
        onOpenChange={onOpenChange}
        trigger={<AgentLanesSummaryTrigger summary={summary} workers={workers} />}
      >
        <div
          data-slot="agent-lanes-body"
          className="flex flex-col gap-1.5 border-t border-border/70 px-1.5 pb-1.5 pt-1.5"
        >
          <div className="agent-lanes-tray flex flex-col gap-1.5 rounded-lg bg-muted/40 p-1">
            {waves.map((wave, waveIndex) => {
              const items = wave.workers.map((worker) => {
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
              })
              return (
                <div
                  key={wave.wave}
                  data-slot="agent-lane-wave"
                  data-wave={wave.wave}
                  className="flex flex-col gap-1"
                >
                  {waveIndex > 0 && wave.workers.some((w) => w.dependsOn?.length) && (
                    <div
                      aria-hidden="true"
                      data-slot="agent-lane-wave-handoff"
                      className="agent-lane-wave-handoff flex items-center gap-1.5 pl-3 text-muted-foreground"
                    >
                      <ArrowDown aria-hidden="true" />
                    </div>
                  )}
                  {wave.parallel && (
                    <div className="flex items-center gap-1.5 px-2 pt-0.5">
                      <span
                        data-slot="agent-lane-parallel-badge"
                        className="rounded-sm border border-border/70 bg-card px-1.5 py-0.5 text-xs font-medium text-muted-foreground"
                      >
                        {t('Parallel')}
                      </span>
                    </div>
                  )}
                  {wave.parallel ? (
                    <ol
                      data-slot="agent-lane-list"
                      data-parallel="true"
                      className="agent-lane-list grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                    >
                      {items}
                    </ol>
                  ) : (
                    <ol
                      data-slot="agent-lane-list"
                      className="agent-lane-list flex flex-col divide-y divide-border/60"
                    >
                      {items}
                    </ol>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </Disclosure>
    </section>
  )
}
