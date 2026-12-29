import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  BlueprintStageCounts,
  BlueprintScope,
  BlueprintStage,
  BlueprintStageRun,
  FactoryWorker,
} from '@mikka/client'
import { Button, SectionTabs } from '@mikka/ui'
import { ArrowUpRight, Box, Check, PanelRightClose, Play, Settings2, ShieldCheck } from 'lucide-react'
import { AgentBrandMark, harnessBrand } from './ProviderMark'
import { WorkerMark } from './WorkerMark'
import { TransitionList, BlueprintTransitionDetail } from './BlueprintTransitions'
import type { BlueprintSelection, BlueprintThreadHistory } from './BlueprintLayout'
import {
  blueprintGateLabel,
  blueprintStageName,
  collectScopeTransitions,
  filterStageRuns,
  resolveStageWorker,
  type BlueprintLayout,
} from './blueprintMeta'
import {
  StageThreadsTab,
  BlueprintDetailShell,
  BlueprintRunsList,
  BlueprintStageBadge,
  BlueprintStageRow,
} from './BlueprintRuns'
import { Notice, type OpenView } from './controls'
import { workerHarnessLabel } from './workerMeta'

function BlueprintOverviewTab({ p }: { p: BlueprintInspectorProps }) {
  const { t } = useTranslation('factory')
  const selectStage = (stageId: string) => p.onSelect({ kind: 'stage', stageId })
  const assigned = p.layout.allStages.flatMap((stage) => {
    const worker = resolveStageWorker(stage, p.workers)
    return worker ? [{ worker, stage }] : []
  })
  const treeCount = p.layout.allStages.length + p.layout.scopeById.size + 1 + (p.layout.hasTerminal ? 1 : 0)

  return (
    <div data-slot="blueprint-overview" className="flex flex-col gap-4">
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
              <BlueprintStageRow
                worker={resolveStageWorker(top.stage, p.workers)}
                working={!!p.stageCounts?.[top.stage.id]?.active}
                key={top.stage.id}
                stage={top.stage}
                onSelect={selectStage}
              />
            ) : (
              <div key={top.scope.id} className="flex flex-col gap-0.5">
                <Button variant="row" onClick={() => p.onSelect({ kind: 'scope', scopeId: top.scope.id })}>
                  <span className="flex w-full min-w-0 items-center justify-between gap-2 text-xs font-medium text-foreground">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Box aria-hidden="true" />
                      <span className="truncate">
                        {top.scope.name === 'Work' ? t('Work') : top.scope.name}
                      </span>
                    </span>
                    <ArrowUpRight aria-hidden="true" />
                  </span>
                </Button>
                <div className="flex flex-col gap-0.5 pl-5">
                  {top.stages.map((stage) => (
                    <BlueprintStageRow
                      worker={resolveStageWorker(stage, p.workers)}
                      working={!!p.stageCounts?.[stage.id]?.active}
                      key={stage.id}
                      stage={stage}
                      onSelect={selectStage}
                    />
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

      <div className="border-t pt-3">
        <TransitionList slot="blueprint-overview-transitions" p={p} routes={p.layout.routes} />
      </div>
      <div className="flex flex-col gap-1 border-t pt-3">
        <h3 className="text-xs font-medium text-muted-foreground">{t('Workers')}</h3>
        {p.workersError ? (
          <Notice error={p.workersError} retry={p.onRetryWorkers} />
        ) : (
          assigned.map(({ worker, stage }) => (
            <Button key={stage.id} variant="row" onClick={() => selectStage(stage.id)}>
              <WorkerMark worker={worker} working={!!p.stageCounts?.[stage.id]?.active} />
              <span className="truncate text-xs">{worker.name}</span>
              <span className="ml-auto truncate text-xs text-muted-foreground">
                {blueprintStageName(stage, t)}
              </span>
            </Button>
          ))
        )}
        <Button variant="ghost" onClick={() => p.onOpenWorkers()}>
          <Settings2 aria-hidden="true" />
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
      {scope.description && (
        <p className="text-xs leading-5 text-muted-foreground">{t(scope.description as never) as string}</p>
      )}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Nested stages')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{stages.length}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {stages.map((stage) => (
            <BlueprintStageRow
              worker={resolveStageWorker(stage, p.workers)}
              working={!!p.stageCounts?.[stage.id]?.active}
              key={stage.id}
              stage={stage}
              onSelect={selectStage}
            />
          ))}
        </div>
      </div>

      <div className="border-t pt-3">
        <TransitionList slot="blueprint-scope-transitions" p={p} routes={transitions} />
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
  const transitions = p.layout.routes.filter((route) => route.sourceId === stage.id)
  const routingMeta = worker
    ? [
        workerHarnessLabel(worker.routing.harness, t),
        t(worker.conversationMode === 'persistent' ? 'Persistent' : 'Isolated'),
      ].join(' · ')
    : null
  const workerTag = worker?.name ?? stage.workerId

  return (
    <div data-slot="blueprint-stage-config" className="flex flex-col gap-4">
      {workerTag && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{t('Worker')}</h3>
            {worker && (
              <Button variant="ghost" onClick={() => p.onOpenWorkers(worker.id)}>
                <span className="text-xs font-medium text-muted-foreground">
                  {worker.kind === 'builtin' ? t('View details') : t('Configure')}
                </span>
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
            <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
              <WorkerMark worker={worker} role={stage.id} working={!!p.stageCounts?.[stage.id]?.active} />
              <span className="truncate">{workerTag}</span>
            </span>
            {!p.workersError && routingMeta && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                {worker && harnessBrand(worker.routing.harness) !== 'neutral' && (
                  <AgentBrandMark brand={harnessBrand(worker.routing.harness)} />
                )}
                {routingMeta}
              </span>
            )}
          </div>
          {p.workersError ? <Notice error={p.workersError} retry={p.onRetryWorkers} /> : null}
        </div>
      )}

      {stage.description && (
        <div className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Description')}</h3>
          <p className="text-xs leading-5 text-foreground wrap-anywhere">
            {t(stage.description as never) as string}
          </p>
        </div>
      )}

      <TransitionList slot="blueprint-stage-transitions" p={p} routes={transitions} />

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Human gates')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{stage.gate ? 1 : 0}</span>
        </div>
        {stage.gate && (
          <div className="flex flex-col gap-1 text-xs">
            <div className="inline-flex items-center gap-1.5 font-medium text-status-attention">
              <ShieldCheck aria-hidden="true" />
              <span>{blueprintGateLabel(gate, stage.gate, t)}</span>
            </div>
            {gate?.description && (
              <p className="text-muted-foreground">{t(gate.description as never) as string}</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export type BlueprintInspectorProps = {
  layout: BlueprintLayout
  selection: BlueprintSelection
  stageNames: ReadonlyMap<string, string>
  recentRuns: BlueprintStageRun[]
  stageCounts?: Record<string, BlueprintStageCounts>
  workers: FactoryWorker[]
  workersError?: unknown
  onRetryWorkers?: () => void
  onCollapse?: () => void
  onSelect: (selection: BlueprintSelection) => void
  onOpenThread: OpenView
  threadHistory?: BlueprintThreadHistory
  onOpenWorkers: (id?: string) => void
}

export function BlueprintInspector(p: BlueprintInspectorProps) {
  const { t } = useTranslation('factory')
  const previous = p.threadHistory?.previous
  const [overviewTab, setOverviewTab] = useState<'overview' | 'runs'>(
    previous?.selection.kind === 'overview' ? 'runs' : 'overview',
  )
  const [detailTab, setDetailTab] = useState<'config' | 'runs'>(
    previous && previous.selection.kind !== 'overview' ? 'runs' : 'config',
  )
  const [showAll, setShowAll] = useState(previous?.showAll ?? false)
  const onOpenThread: OpenView = (target) => {
    if (typeof target === 'string')
      p.threadHistory?.remember({ selection: p.selection, showAll, thread: target })
    return p.onOpenThread(target)
  }

  if (p.selection.kind === 'transition') {
    const { routeId } = p.selection
    const route = p.layout.routes.find((r) => r.id === routeId)
    if (route) return <BlueprintTransitionDetail p={p} route={route} />
  }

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
          badge={<BlueprintStageBadge stageId="scope" />}
          title={scope.name === 'Work' ? t('Work') : scope.name}
          onBack={() => p.onSelect({ kind: 'overview' })}
          onCollapse={p.onCollapse}
          tab={detailTab}
          onTabChange={setDetailTab}
          configContent={<ScopeConfigTab p={p} scope={scope} stages={stages} />}
          runsBadge={runs.length}
          runsContent={
            <BlueprintRunsList
              workers={p.workers}
              runs={runs}
              stageNames={p.stageNames}
              showStage
              onOpenThread={onOpenThread}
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
          backLabel={
            parentScope ? (parentScope.name === 'Work' ? t('Work') : parentScope.name) : t('Overview')
          }
          badge={
            <BlueprintStageBadge
              stageId={stage.id}
              worker={resolveStageWorker(stage, p.workers)}
              working={!!p.stageCounts?.[stage.id]?.active}
            />
          }
          title={stageTitle}
          onBack={() =>
            p.onSelect(parentScope ? { kind: 'scope', scopeId: parentScope.id } : { kind: 'overview' })
          }
          onCollapse={p.onCollapse}
          tab={detailTab}
          onTabChange={setDetailTab}
          configContent={<StageConfigTab p={p} stage={stage} worker={resolveStageWorker(stage, p.workers)} />}
          runsBadge={runs.length}
          runsContent={
            <StageThreadsTab
              workers={p.workers}
              stageTitle={stageTitle}
              runs={runs}
              stageNames={p.stageNames}
              showAll={showAll}
              onShowAllChange={setShowAll}
              onOpenThread={onOpenThread}
            />
          }
        />
      )
    }
  }

  return (
    <BlueprintOverview p={{ ...p, onOpenThread }} overviewTab={overviewTab} setOverviewTab={setOverviewTab} />
  )
}

function BlueprintOverview({
  p,
  overviewTab,
  setOverviewTab,
}: {
  p: BlueprintInspectorProps
  overviewTab: 'overview' | 'runs'
  setOverviewTab: (next: 'overview' | 'runs') => void
}) {
  const { t } = useTranslation('factory')
  return (
    <aside
      aria-label={overviewTab === 'overview' ? t('Overview') : t('Threads')}
      data-slot="blueprint-inspector-card"
      className="capy-scroll flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm"
    >
      <SectionTabs
        variant="pill"
        value={overviewTab}
        onValueChange={(next) => setOverviewTab(next as 'overview' | 'runs')}
        label={t('Overview') + ' / ' + t('Threads')}
        trailing={
          p.onCollapse && (
            <Button
              variant="icon"
              aria-label={t('Hide details')}
              title={t('Hide details')}
              onClick={p.onCollapse}
            >
              <PanelRightClose aria-hidden="true" />
            </Button>
          )
        }
        items={[
          { value: 'overview', label: t('Overview'), content: <BlueprintOverviewTab p={p} /> },
          {
            value: 'runs',
            label: t('Threads'),
            badge: p.recentRuns.length,
            content: (
              <BlueprintRunsList
                workers={p.workers}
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
