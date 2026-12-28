import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  BlueprintGate,
  BlueprintStage,
  BlueprintStageCounts,
  BlueprintStageRun,
  BlueprintTransitionRule,
  FactoryWorker,
} from '@mikka/client'
import { Button, SectionTabs, SegmentedControl } from '@mikka/ui'
import { ArrowRight, Bot, ShieldCheck } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import { workerSummaryMeta } from './workerMeta'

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

export function formatTransitionRule(rule?: BlueprintTransitionRule): string | null {
  if (!rule) return null
  const parts = [
    rule.outcomeIn?.length && 'outcome=' + rule.outcomeIn.join('|'),
    rule.outcomeNotIn?.length && 'outcome!=' + rule.outcomeNotIn.join('|'),
    rule.needsSpec !== undefined && 'needsSpec=' + String(rule.needsSpec),
    rule.reviewed !== undefined && 'reviewed=' + String(rule.reviewed),
  ].filter((x): x is string => Boolean(x))
  return parts.length ? parts.join(' · ') : null
}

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

export function StageCountChips({ counts, elevated }: { counts?: BlueprintStageCounts; elevated?: boolean }) {
  const { t } = useTranslation('factory')
  if (!counts || counts.total <= 0) return null
  if (elevated)
    return (
      <>
        {counts.active > 0 && (
          <span className="rounded-full bg-card px-1.5 py-0.5 tabular-nums text-status-working">
            {t('{{count, number}} active', { count: counts.active })}
          </span>
        )}
        {counts.waiting > 0 && (
          <span className="rounded-full bg-card px-1.5 py-0.5 tabular-nums text-status-attention">
            {t('{{count, number}} waiting', { count: counts.waiting })}
          </span>
        )}
        {counts.failed > 0 && (
          <span className="rounded-full bg-card px-1.5 py-0.5 tabular-nums text-destructive">
            {t('{{count, number}} failed', { count: counts.failed })}
          </span>
        )}
      </>
    )
  return (
    <>
      {counts.active > 0 && (
        <span className="rounded-full bg-muted px-1.5 py-0.5 tabular-nums text-status-working">
          {t('{{count, number}} active', { count: counts.active })}
        </span>
      )}
      {counts.waiting > 0 && (
        <span className="rounded-full bg-muted px-1.5 py-0.5 tabular-nums text-status-attention">
          {t('{{count, number}} waiting', { count: counts.waiting })}
        </span>
      )}
      {counts.failed > 0 && (
        <span className="rounded-full bg-muted px-1.5 py-0.5 tabular-nums text-destructive">
          {t('{{count, number}} failed', { count: counts.failed })}
        </span>
      )}
    </>
  )
}

function RunStatus({ run }: { run: BlueprintStageRun }) {
  const { t } = useTranslation('factory')
  if (run.workStatus === 'blocked' || run.status === 'failed' || run.status === 'blocked')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
        <span>{run.status === 'failed' ? t('Failed') : t('Blocked')}</span>
      </span>
    )
  if (run.workStatus === 'needs_you' || run.workStatus === 'waiting' || run.status === 'waiting')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-attention">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
        <span>{t('Awaiting reply')}</span>
      </span>
    )
  if (run.workStatus === 'done' || run.status === 'passed')
    return (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-success">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
        <span>{t('Passed')}</span>
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-working">
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
      <span>{run.status === 'pending' ? t('Pending') : t('In progress')}</span>
    </span>
  )
}

function StageConfigTab({
  p,
  counts,
  worker,
}: {
  p: BlueprintInspectorProps
  counts?: BlueprintStageCounts
  worker?: FactoryWorker
}) {
  const { t } = useTranslation('factory')
  const { stage } = p
  return (
    <div data-slot="blueprint-stage-config" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-foreground">{blueprintStageName(stage, t)}</h2>
          <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
            {stage.id}
          </span>
          {p.scopeName && (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {t('Scope') + ' · ' + p.scopeName}
            </span>
          )}
          {stage.skippable && (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {t('Skippable')}
            </span>
          )}
        </div>
        {stage.description && <p className="text-xs text-muted-foreground">{stage.description}</p>}
        {stage.gate && (
          <div className="inline-flex items-center gap-1.5 text-xs text-status-attention">
            <ShieldCheck aria-hidden="true" />
            <span>{t('Gate') + ' · ' + blueprintGateLabel(p.gate, stage.gate, t)}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <StageCountChips counts={counts} />
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">{t('Assigned worker')}</span>
          <Button variant="outline" onClick={p.onOpenWorkers}>
            {t('Configure workers')}
          </Button>
        </div>
        {p.workersError ? (
          <Notice error={p.workersError} retry={p.onRetryWorkers} />
        ) : worker ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <Bot aria-hidden="true" />
              <span className="truncate">{worker.name}</span>
            </div>
            <span className="text-xs text-muted-foreground">{workerSummaryMeta(worker, t)}</span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">{stage.workerId ?? '—'}</span>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
        {!stage.to.length ? (
          <p className="text-xs text-muted-foreground">{t('No outgoing transitions')}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {stage.to.map((tr, idx) => {
              const targetId = resolveTransitionTargetStageId(tr.to, p.stageIds, p.scopeEntries)
              const label =
                tr.to === 'completed' ? t('Completed') : (p.stageNames.get(targetId ?? tr.to) ?? tr.to)
              const ruleText = formatTransitionRule(tr.rule)
              return (
                <li
                  key={tr.to + ':' + idx}
                  className="flex flex-col gap-1.5 rounded-lg border bg-card p-3 text-xs"
                >
                  <p className="text-foreground wrap-anywhere">{tr.when}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {ruleText && (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                        {ruleText}
                      </span>
                    )}
                    {targetId ? (
                      <Button variant="outline" onClick={() => p.onSelectStage(targetId)}>
                        <ArrowRight aria-hidden="true" />
                        {label}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                        <ArrowRight aria-hidden="true" />
                        {label}
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
        )}
      </div>
    </div>
  )
}

export type BlueprintInspectorProps = {
  stage: BlueprintStage
  scopeName?: string
  gate?: BlueprintGate
  stageIds: ReadonlySet<string>
  stageNames: ReadonlyMap<string, string>
  scopeEntries: ReadonlyMap<string, string>
  stageCounts: Record<string, BlueprintStageCounts>
  recentRuns: BlueprintStageRun[]
  workers: FactoryWorker[]
  workersError?: unknown
  onRetryWorkers?: () => void
  onSelectStage: (stageId: string) => void
  onOpenThread: OpenView
  onOpenWorkers: () => void
}

export function BlueprintInspector(p: BlueprintInspectorProps) {
  const { t, i18n } = useTranslation('factory')
  const [tab, setTab] = useState<'config' | 'executions'>('config')
  const [showAll, setShowAll] = useState(false)
  const runs = filterStageRuns(p.recentRuns, p.stage, showAll)
  const worker = resolveStageWorker(p.stage, p.workers)
  const counts = p.stageCounts[p.stage.id]
  const stageTitle = blueprintStageName(p.stage, t)
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  return (
    <aside
      aria-label={tab === 'config' ? t('Config') : t('Executions')}
      className="capy-scroll h-full border-l bg-sidebar p-4"
    >
      <SectionTabs
        value={tab}
        onValueChange={(next) => setTab(next as 'config' | 'executions')}
        label={t('Config') + ' / ' + t('Executions')}
        items={[
          {
            value: 'config',
            label: t('Config'),
            content: <StageConfigTab p={p} counts={counts} worker={worker} />,
          },
          {
            value: 'executions',
            label: t('Executions'),
            badge: runs.length,
            content: (
              <div data-slot="blueprint-stage-executions" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">{stageTitle}</span>
                  <SegmentedControl
                    label={t('Executions')}
                    value={showAll ? 'all' : 'stage'}
                    onValueChange={(v) => setShowAll(v === 'all')}
                    options={[
                      { value: 'stage', label: t('Selected stage') },
                      { value: 'all', label: t('All stages') },
                    ]}
                  />
                </div>
                {!runs.length ? (
                  <p className="text-xs text-muted-foreground">{t('No executions yet')}</p>
                ) : (
                  <div className="flex flex-col divide-y rounded-xl border bg-card">
                    {runs.map((run) => (
                      <Button
                        key={run.id}
                        variant="row"
                        onClick={() => void p.onOpenThread(run.threadId ? 'thread:' + run.threadId : 'tasks')}
                      >
                        <RunStatus run={run} />
                        <span className="min-w-0 flex-1 truncate text-xs text-foreground">
                          {run.title.trim() || run.id.slice(0, 8)}
                        </span>
                        <time
                          dateTime={run.updatedAt}
                          className="shrink-0 text-xs tabular-nums text-muted-foreground"
                        >
                          {fmt.format(new Date(run.updatedAt))}
                        </time>
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ),
          },
        ]}
      />
    </aside>
  )
}
