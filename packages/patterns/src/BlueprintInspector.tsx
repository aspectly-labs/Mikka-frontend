import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  BlueprintStage,
  BlueprintStageCounts,
  BlueprintStageRun,
  FactoryBlueprint,
  FactoryWorker,
} from '@mikka/client'
import { Button, SectionTabs, SegmentedControl } from '@mikka/ui'
import { ArrowLeft, ArrowRight, Bot, ShieldCheck } from 'lucide-react'
import {
  blueprintGateLabel,
  blueprintStageName,
  filterStageRuns,
  resolveStageWorker,
  resolveTransitionTargetStageId,
} from './blueprintMeta'
import type { BlueprintLayout, BlueprintTransitionSummary } from './BlueprintLayout'
import { Notice, type OpenView } from './controls'
import { workerHarnessLabel } from './workerMeta'

function RunStatus({ run }: { run: BlueprintStageRun }) {
  const { t } = useTranslation('factory')
  const badge = (kind: 'bad' | 'wait' | 'ok' | 'work', label: string) =>
    kind === 'bad' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
        <span>{label}</span>
      </span>
    ) : kind === 'wait' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-attention">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
        <span>{label}</span>
      </span>
    ) : kind === 'ok' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-success">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
        <span>{label}</span>
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-working">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
        <span>{label}</span>
      </span>
    )
  if (run.workStatus === 'blocked' || run.status === 'failed' || run.status === 'blocked')
    return badge('bad', run.status === 'failed' ? t('Failed') : t('Blocked'))
  if (run.workStatus === 'needs_you' || run.workStatus === 'waiting' || run.status === 'waiting')
    return badge('wait', t('Awaiting reply'))
  if (run.workStatus === 'done' || run.status === 'passed') return badge('ok', t('Passed'))
  return badge('work', run.status === 'pending' ? t('Pending') : t('In progress'))
}

function RunsList(p: {
  runs: readonly BlueprintStageRun[]
  stageNames: ReadonlyMap<string, string>
  showStage: boolean
  onOpenThread: OpenView
}) {
  const { t, i18n } = useTranslation('factory')
  if (!p.runs.length) return <p className="text-xs text-muted-foreground">{t('No executions yet')}</p>
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <div data-slot="blueprint-runs-list" className="flex flex-col divide-y rounded-xl border bg-card">
      {p.runs.map((run) => (
        <Button
          key={run.id}
          variant="row"
          onClick={() => void p.onOpenThread(run.threadId ? 'thread:' + run.threadId : 'tasks')}
        >
          <RunStatus run={run} />
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">
            {run.title.trim() || run.id.slice(0, 8)}
          </span>
          {p.showStage && (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {p.stageNames.get(run.stage) ?? run.stage}
            </span>
          )}
          <time dateTime={run.updatedAt} className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {fmt.format(new Date(run.updatedAt))}
          </time>
        </Button>
      ))}
    </div>
  )
}

function orderTransitionReasons(transitions: readonly BlueprintTransitionSummary['transitions'][number][]) {
  const isAnswerOnly = (tr: BlueprintTransitionSummary['transitions'][number]) =>
    tr.rule?.outcomeIn?.length === 1 && tr.rule.outcomeIn[0] === 'answer'
  const sorted = [...transitions].sort((a, b) => Number(isAnswerOnly(a)) - Number(isAnswerOnly(b)))
  return [...new Set(sorted.map((tr) => tr.when.trim()).filter(Boolean))]
}

function BlueprintOverviewTab({ p }: { p: BlueprintInspectorProps }) {
  const { t } = useTranslation('factory')
  const stageRow = (stage: BlueprintStage) => {
    const total = p.stageCounts[stage.id]?.total ?? 0
    return (
      <Button key={stage.id} variant="row" onClick={() => p.onSelectStage(stage.id)}>
        <span className="flex w-full min-w-0 items-center justify-between gap-2 py-0.5">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground">
            <span className="truncate">{blueprintStageName(stage, t)}</span>
            {stage.gate && (
              <span className="inline-flex shrink-0 items-center text-status-attention">
                <ShieldCheck aria-hidden="true" />
              </span>
            )}
          </span>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {t('{{count, number}} runs', { count: total })}
          </span>
        </span>
      </Button>
    )
  }

  return (
    <div data-slot="blueprint-overview" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-foreground">{p.blueprint.name}</h2>
            <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
              {'v' + p.blueprint.specVersion}
            </span>
          </div>
          <Button variant="ghost" onClick={p.onOpenWorkers}>
            {t('Configure workers')}
          </Button>
        </div>
        {p.blueprint.description && (
          <p className="text-xs text-muted-foreground">{p.blueprint.description}</p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Stages')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">
            {t('{{count, number}} stages', { count: p.layout.allStages.length })}
          </span>
        </div>
        <div className="flex flex-col gap-2">
          {p.layout.topNodes.map((top) =>
            top.kind === 'stage' ? (
              <div key={top.stage.id} className="overflow-hidden rounded-xl border bg-card">
                {stageRow(top.stage)}
              </div>
            ) : (
              <div key={top.scope.id} className="flex flex-col gap-1 rounded-xl border bg-muted/50 p-2">
                <div className="flex items-center justify-between gap-2 px-1.5 py-0.5">
                  <span className="text-xs font-semibold text-foreground">{top.scope.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {t('{{count, number}} nested stages', { count: top.stages.length })}
                  </span>
                </div>
                <div className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card">
                  {top.stages.map(stageRow)}
                </div>
              </div>
            ),
          )}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{p.transitions.length}</span>
        </div>
        <ol className="flex flex-col gap-1.5">
          {p.transitions.map((edge) => {
            const fromLabel = p.stageNames.get(edge.sourceId) ?? edge.sourceId
            const toLabel =
              edge.targetId === 'completed'
                ? t('Completed')
                : (p.stageNames.get(edge.targetId) ?? edge.targetId)
            const reasons = orderTransitionReasons(edge.transitions)
            return (
              <li key={edge.id} className="flex flex-col gap-1 rounded-lg border bg-card p-2.5 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <span className="truncate">{fromLabel}</span>
                  <ArrowRight aria-hidden="true" />
                  <span className="truncate">{toLabel}</span>
                </div>
                {reasons.map((when, idx) => (
                  <p key={idx} className="text-muted-foreground wrap-anywhere">
                    {when}
                  </p>
                ))}
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}

function StageConfigTab({
  p,
  stage,
  worker,
}: {
  p: BlueprintInspectorProps
  stage: BlueprintStage
  worker?: FactoryWorker
}) {
  const { t } = useTranslation('factory')
  const gate = stage.gate ? p.layout.gateById.get(stage.gate) : undefined
  const stageIds = new Set(p.layout.stageById.keys())
  const routingMeta = worker
    ? [
        workerHarnessLabel(worker.routing.harness, t),
        t(worker.conversationMode === 'persistent' ? 'Persistent' : 'Isolated'),
      ].join(' · ')
    : null
  const workerTag = worker?.kind === 'custom' ? worker.name : (worker?.id ?? stage.workerId ?? '—')

  return (
    <div data-slot="blueprint-stage-config" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 border-b pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground">{t('Worker')}</span>
            <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-foreground">
              <Bot aria-hidden="true" />
              <span className="truncate">{workerTag}</span>
            </span>
          </div>
          <Button variant="ghost" onClick={p.onOpenWorkers}>
            {t('Configure')}
          </Button>
        </div>
        {p.workersError ? (
          <Notice error={p.workersError} retry={p.onRetryWorkers} />
        ) : (
          routingMeta && <span className="text-xs text-muted-foreground">{routingMeta}</span>
        )}
      </div>

      {stage.description && (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Prompt')}</h3>
          <p className="rounded-lg border bg-card p-3 text-xs leading-5 text-foreground wrap-anywhere">
            {stage.description}
          </p>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{stage.to.length}</span>
        </div>
        <ol className="flex flex-col gap-2">
          {stage.to.map((tr, idx) => {
            const targetId = resolveTransitionTargetStageId(tr.to, stageIds, p.layout.scopeEntries)
            const label =
              tr.to === 'completed' ? t('Completed') : (p.stageNames.get(targetId ?? tr.to) ?? tr.to)
            return (
              <li
                key={tr.to + ':' + idx}
                className="flex flex-col items-start gap-1.5 rounded-lg border bg-card p-3 text-xs"
              >
                {targetId ? (
                  <Button variant="outline" onClick={() => p.onSelectStage(targetId)}>
                    <ArrowRight aria-hidden="true" />
                    {label}
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
                    <ArrowRight aria-hidden="true" />
                    {label}
                  </span>
                )}
                <p className="text-muted-foreground wrap-anywhere">{tr.when}</p>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="flex flex-col gap-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Human gates')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{stage.gate ? 1 : 0}</span>
        </div>
        {stage.gate && (
          <div className="flex flex-col gap-1 rounded-lg border bg-card p-2.5 text-xs">
            <div className="inline-flex items-center gap-1.5 font-medium text-status-attention">
              <ShieldCheck aria-hidden="true" />
              <span>{blueprintGateLabel(gate, stage.gate, t)}</span>
            </div>
            {gate?.description && <p className="text-muted-foreground">{gate.description}</p>}
          </div>
        )}
      </div>
    </div>
  )
}

export type BlueprintInspectorProps = {
  blueprint: FactoryBlueprint
  layout: BlueprintLayout
  transitions: BlueprintTransitionSummary[]
  stage: BlueprintStage | null
  stageNames: ReadonlyMap<string, string>
  stageCounts: Record<string, BlueprintStageCounts>
  recentRuns: BlueprintStageRun[]
  workers: FactoryWorker[]
  workersError?: unknown
  onRetryWorkers?: () => void
  onSelectStage: (stageId: string | null) => void
  onOpenThread: OpenView
  onOpenWorkers: () => void
}

export function BlueprintInspector(p: BlueprintInspectorProps) {
  const { t } = useTranslation('factory')
  const [overviewTab, setOverviewTab] = useState<'overview' | 'runs'>('overview')
  const [stageTab, setStageTab] = useState<'config' | 'runs'>('config')
  const [showAll, setShowAll] = useState(false)

  if (!p.stage) {
    return (
      <aside
        aria-label={overviewTab === 'overview' ? t('Overview') : t('Runs')}
        className="capy-scroll h-full border-l bg-sidebar p-4"
      >
        <SectionTabs
          value={overviewTab}
          onValueChange={(next) => setOverviewTab(next as 'overview' | 'runs')}
          label={t('Overview') + ' / ' + t('Runs')}
          items={[
            { value: 'overview', label: t('Overview'), content: <BlueprintOverviewTab p={p} /> },
            {
              value: 'runs',
              label: t('Runs'),
              badge: p.recentRuns.length,
              content: (
                <RunsList
                  runs={p.recentRuns}
                  stageNames={p.stageNames}
                  showStage
                  onOpenThread={p.onOpenThread}
                />
              ),
            },
          ]}
        />
      </aside>
    )
  }

  const runs = filterStageRuns(p.recentRuns, p.stage, showAll)
  const worker = resolveStageWorker(p.stage, p.workers)
  const stageTitle = blueprintStageName(p.stage, t)

  return (
    <aside
      aria-label={t('Stage details')}
      data-slot="blueprint-stage-details"
      className="capy-scroll flex h-full flex-col gap-3 border-l bg-sidebar p-4"
    >
      <div className="flex flex-col items-start gap-1">
        <Button variant="ghost" onClick={() => p.onSelectStage(null)}>
          <ArrowLeft aria-hidden="true" />
          {t('Overview')}
        </Button>
        <h2 className="px-2 text-base font-semibold text-foreground">{stageTitle}</h2>
      </div>
      <SectionTabs
        value={stageTab}
        onValueChange={(next) => setStageTab(next as 'config' | 'runs')}
        label={t('Config') + ' / ' + t('Runs')}
        items={[
          {
            value: 'config',
            label: t('Config'),
            content: <StageConfigTab p={p} stage={p.stage} worker={worker} />,
          },
          {
            value: 'runs',
            label: t('Runs'),
            badge: runs.length,
            content: (
              <div data-slot="blueprint-stage-executions" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">{stageTitle}</span>
                  <SegmentedControl
                    label={t('Runs')}
                    value={showAll ? 'all' : 'stage'}
                    onValueChange={(v) => setShowAll(v === 'all')}
                    options={[
                      { value: 'stage', label: t('Selected stage') },
                      { value: 'all', label: t('All stages') },
                    ]}
                  />
                </div>
                <RunsList
                  runs={runs}
                  stageNames={p.stageNames}
                  showStage={showAll}
                  onOpenThread={p.onOpenThread}
                />
              </div>
            ),
          },
        ]}
      />
    </aside>
  )
}
