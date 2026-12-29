import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  BlueprintScope,
  BlueprintStage,
  BlueprintStageRun,
  FactoryBlueprint,
  FactoryWorker,
} from '@mikka/client'
import { Button, SectionTabs, SegmentedControl } from '@mikka/ui'
import { ArrowRight, ArrowUpRight, Bot, Check, Play, ShieldCheck, Workflow } from 'lucide-react'
import type { BlueprintSelection } from './BlueprintLayout'
import {
  blueprintGateLabel,
  blueprintStageName,
  collectOverviewTransitions,
  collectScopeTransitions,
  filterStageRuns,
  resolveStageWorker,
  resolveTransitionTargetStageId,
  type BlueprintLayout,
  type BlueprintTransitionSummary,
} from './blueprintMeta'
import { BlueprintDetailShell, BlueprintRunsList, BlueprintStageRow } from './BlueprintRuns'
import { Notice, type OpenView } from './controls'
import { workerHarnessLabel } from './workerMeta'

function orderTransitionReasons(transitions: readonly BlueprintTransitionSummary['transitions'][number][]) {
  const isAnswerOnly = (tr: BlueprintTransitionSummary['transitions'][number]) =>
    tr.rule?.outcomeIn?.length === 1 && tr.rule.outcomeIn[0] === 'answer'
  const sorted = [...transitions].sort((a, b) => Number(isAnswerOnly(a)) - Number(isAnswerOnly(b)))
  return [...new Set(sorted.map((tr) => tr.when.trim()).filter(Boolean))]
}

function BlueprintOverviewTab({ p }: { p: BlueprintInspectorProps }) {
  const { t } = useTranslation('factory')
  const topTransitions = collectOverviewTransitions(p.layout)
  const labelFor = (id: string) => {
    if (id === 'start') return t('Start')
    if (id === 'completed') return t('Completed')
    return p.layout.scopeById.get(id)?.name ?? p.stageNames.get(id) ?? id
  }
  const selectStage = (stageId: string) => p.onSelect({ kind: 'stage', stageId })
  const treeCount = p.layout.allStages.length + p.layout.scopeById.size + 1 + (p.layout.hasTerminal ? 1 : 0)

  return (
    <div data-slot="blueprint-overview" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 pb-1">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Stages')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{treeCount}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-foreground">
            <Play aria-hidden="true" />
            <span>{t('Start')}</span>
          </div>
          {p.layout.topNodes.map((top) =>
            top.kind === 'stage' ? (
              <BlueprintStageRow key={top.stage.id} stage={top.stage} onSelect={selectStage} />
            ) : (
              <div key={top.scope.id} className="flex flex-col gap-0.5">
                <Button variant="row" onClick={() => p.onSelect({ kind: 'scope', scopeId: top.scope.id })}>
                  <span className="flex w-full min-w-0 items-center justify-between gap-2 text-xs font-medium text-foreground">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Workflow aria-hidden="true" />
                      <span className="truncate">{top.scope.name}</span>
                    </span>
                    <ArrowUpRight aria-hidden="true" />
                  </span>
                </Button>
                <div className="flex flex-col gap-0.5 pl-5">
                  {top.stages.map((stage) => (
                    <BlueprintStageRow key={stage.id} stage={stage} onSelect={selectStage} />
                  ))}
                </div>
              </div>
            ),
          )}
          {p.layout.hasTerminal && (
            <div className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-foreground">
              <Check aria-hidden="true" />
              <span>{t('Completed')}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{topTransitions.length}</span>
        </div>
        <ol data-slot="blueprint-overview-transitions" className="flex flex-col gap-1">
          {topTransitions.map((edge) => (
            <li key={edge.id} className="flex items-center gap-1.5 px-1.5 py-1 text-xs text-foreground">
              <ArrowRight aria-hidden="true" />
              <span className="truncate font-medium">{labelFor(edge.sourceId)}</span>
              <span className="text-muted-foreground">→</span>
              <span className="truncate font-medium">{labelFor(edge.targetId)}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="border-t pt-3">
        <Button variant="ghost" onClick={p.onOpenWorkers}>
          <Bot aria-hidden="true" />
          {t('Configure workers')}
        </Button>
      </div>
    </div>
  )
}

function ScopeConfigTab({
  p,
  scope,
  stages,
}: {
  p: BlueprintInspectorProps
  scope: BlueprintScope
  stages: BlueprintStage[]
}) {
  const { t } = useTranslation('factory')
  const transitions = collectScopeTransitions(p.layout, scope.id)
  const selectStage = (stageId: string) => p.onSelect({ kind: 'stage', stageId })
  return (
    <div data-slot="blueprint-scope-config" className="flex flex-col gap-4">
      {scope.description && <p className="text-xs text-muted-foreground">{scope.description}</p>}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Nested stages')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{stages.length}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {stages.map((stage) => (
            <BlueprintStageRow key={stage.id} stage={stage} onSelect={selectStage} />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{transitions.length}</span>
        </div>
        <ol className="flex flex-col gap-1.5">
          {transitions.map((edge) => {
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
                  <Button variant="outline" onClick={() => p.onSelect({ kind: 'stage', stageId: targetId })}>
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
  selection: BlueprintSelection
  stageNames: ReadonlyMap<string, string>
  recentRuns: BlueprintStageRun[]
  workers: FactoryWorker[]
  workersError?: unknown
  onRetryWorkers?: () => void
  onSelect: (selection: BlueprintSelection) => void
  onOpenThread: OpenView
  onOpenWorkers: () => void
}

export function BlueprintInspector(p: BlueprintInspectorProps) {
  const { t } = useTranslation('factory')
  const [overviewTab, setOverviewTab] = useState<'overview' | 'runs'>('overview')
  const [detailTab, setDetailTab] = useState<'config' | 'runs'>('config')
  const [showAll, setShowAll] = useState(false)

  if (p.selection.kind === 'scope') {
    const scope = p.layout.scopeById.get(p.selection.scopeId)
    if (scope) {
      const stages = scope.stageIds
        .map((id) => p.layout.stageById.get(id))
        .filter((s): s is BlueprintStage => !!s)
      const scopeStageSet = new Set(scope.stageIds)
      const runs = p.recentRuns.filter((r) => scopeStageSet.has(r.stage))
      return (
        <BlueprintDetailShell
          slot="blueprint-scope-details"
          ariaLabel={t('Scope details')}
          backLabel={t('Overview')}
          title={scope.name}
          onBack={() => p.onSelect({ kind: 'overview' })}
          tab={detailTab}
          onTabChange={setDetailTab}
          configContent={<ScopeConfigTab p={p} scope={scope} stages={stages} />}
          runsBadge={runs.length}
          runsContent={
            <BlueprintRunsList
              runs={runs}
              stageNames={p.stageNames}
              showStage
              onOpenThread={p.onOpenThread}
            />
          }
        />
      )
    }
  }

  if (p.selection.kind === 'stage') {
    const stage = p.layout.stageById.get(p.selection.stageId)
    if (stage) {
      const parentScopeId = p.layout.stageScopeId.get(stage.id)
      const parentScope = parentScopeId ? p.layout.scopeById.get(parentScopeId) : undefined
      const runs = filterStageRuns(p.recentRuns, stage, showAll)
      const stageTitle = blueprintStageName(stage, t)
      return (
        <BlueprintDetailShell
          slot="blueprint-stage-details"
          ariaLabel={t('Stage details')}
          backLabel={parentScope ? parentScope.name : t('Overview')}
          title={stageTitle}
          onBack={() =>
            p.onSelect(parentScope ? { kind: 'scope', scopeId: parentScope.id } : { kind: 'overview' })
          }
          tab={detailTab}
          onTabChange={setDetailTab}
          configContent={<StageConfigTab p={p} stage={stage} worker={resolveStageWorker(stage, p.workers)} />}
          runsBadge={runs.length}
          runsContent={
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
              <BlueprintRunsList
                runs={runs}
                stageNames={p.stageNames}
                showStage={showAll}
                onOpenThread={p.onOpenThread}
              />
            </div>
          }
        />
      )
    }
  }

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
              <BlueprintRunsList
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
