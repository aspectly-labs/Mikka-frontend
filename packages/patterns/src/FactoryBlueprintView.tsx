import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  type BlueprintGate,
  type BlueprintScope,
  type BlueprintStage,
  type BlueprintStageCounts,
  type FactoryBlueprint,
  type FactoryWorker,
} from '@mikka/client'
import { Button, Picker, SegmentedControl, SplitView } from '@mikka/ui'
import { ArrowRight, Bot, Check, ChevronDown, Copy, ShieldCheck, Workflow } from 'lucide-react'
import {
  BlueprintInspector,
  blueprintGateLabel,
  blueprintStageName,
  resolveStageWorker,
  StageCountChips,
} from './BlueprintInspector'
import { Notice, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

export type BlueprintTopNode =
  | { kind: 'stage'; stage: BlueprintStage }
  | { kind: 'scope'; scope: BlueprintScope; stages: BlueprintStage[] }

export type BlueprintLayout = {
  allStages: BlueprintStage[]
  stageById: Map<string, BlueprintStage>
  stageScopeName: Map<string, string>
  scopeEntries: Map<string, string>
  gateById: Map<string, BlueprintGate>
  topNodes: BlueprintTopNode[]
}

export function collectBlueprintLayout(blueprint: FactoryBlueprint): BlueprintLayout {
  const stageById = new Map(blueprint.stages.map((s) => [s.id, s]))
  const gateById = new Map(blueprint.gates.map((g) => [g.id, g]))
  const scopeById = new Map(blueprint.scopes.map((sc) => [sc.id, sc]))
  const scopeEntries = new Map(blueprint.scopes.map((sc) => [sc.id, sc.entry]))
  const stageScopeName = new Map<string, string>()
  const scopeStagesMap = new Map<string, BlueprintStage[]>()
  for (const scope of blueprint.scopes) {
    const nested = scope.stageIds.map((id) => stageById.get(id)).filter((s): s is BlueprintStage => !!s)
    for (const s of nested) stageScopeName.set(s.id, scope.name)
    scopeStagesMap.set(scope.id, nested)
  }

  const topNodes: BlueprintTopNode[] = []
  const visited = new Set<string>()
  const queue = [blueprint.entry]
  const pushTop = (id: string) => {
    if (!id || id === 'completed' || visited.has(id)) return
    const scope = scopeById.get(id)
    if (scope) {
      visited.add(id)
      const stages = scopeStagesMap.get(id) ?? []
      topNodes.push({ kind: 'scope', scope, stages })
      for (const tr of scope.to) queue.push(tr.to)
      for (const s of stages) for (const tr of s.to) if (!stageScopeName.has(tr.to)) queue.push(tr.to)
      return
    }
    const stage = stageById.get(id)
    if (stage && !stageScopeName.has(stage.id)) {
      visited.add(id)
      topNodes.push({ kind: 'stage', stage })
      for (const tr of stage.to) queue.push(tr.to)
    }
  }
  while (queue.length) pushTop(queue.shift()!)
  for (const stage of blueprint.stages) if (!stageScopeName.has(stage.id)) pushTop(stage.id)
  for (const scope of blueprint.scopes) pushTop(scope.id)

  return { allStages: blueprint.stages, stageById, stageScopeName, scopeEntries, gateById, topNodes }
}

function StageCard({
  stage,
  selected,
  counts,
  gate,
  worker,
  onSelect,
}: {
  stage: BlueprintStage
  selected: boolean
  counts?: BlueprintStageCounts
  gate?: BlueprintGate
  worker?: FactoryWorker
  onSelect: () => void
}) {
  const { t } = useTranslation('factory')
  const targets = [...new Set(stage.to.map((tr) => tr.to))]
  const targetSpans = targets.map((to) => (
    <span key={to} className="inline-flex items-center gap-1">
      <ArrowRight aria-hidden="true" />
      <span className="font-mono">{to}</span>
    </span>
  ))
  const inner = (
    <Button variant="row" aria-pressed={selected} onClick={onSelect}>
      <span className="flex flex-col items-start gap-1 py-2 text-left">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
          <span>{blueprintStageName(stage, t)}</span>
          {stage.gate && (
            <span
              title={blueprintGateLabel(gate, stage.gate, t)}
              className="inline-flex items-center text-status-attention"
            >
              <ShieldCheck aria-hidden="true" />
            </span>
          )}
        </span>
        <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-foreground">
          {worker &&
            (selected ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-card px-1.5 py-0.5 text-foreground">
                <Bot aria-hidden="true" />
                <span>{worker.name}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
                <Bot aria-hidden="true" />
                <span>{worker.name}</span>
              </span>
            ))}
          <StageCountChips counts={counts} elevated={selected} />
        </span>
        {targets.length > 0 &&
          (selected ? (
            <span className="inline-flex flex-wrap items-center gap-1 text-xs text-foreground">
              {targetSpans}
            </span>
          ) : (
            <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              {targetSpans}
            </span>
          ))}
      </span>
    </Button>
  )
  return selected ? (
    <div
      data-slot="blueprint-stage-card"
      data-stage-id={stage.id}
      data-selected="true"
      className="flex flex-col overflow-hidden rounded-xl border border-status-working bg-card shadow-sm"
    >
      {inner}
    </div>
  ) : (
    <div
      data-slot="blueprint-stage-card"
      data-stage-id={stage.id}
      className="flex flex-col overflow-hidden rounded-xl border bg-card"
    >
      {inner}
    </div>
  )
}

function BlueprintDiagram({
  layout,
  selectedStageId,
  stageCounts,
  workers,
  onSelectStage,
}: {
  layout: BlueprintLayout
  selectedStageId: string
  stageCounts: Record<string, BlueprintStageCounts>
  workers: FactoryWorker[]
  onSelectStage: (id: string) => void
}) {
  const { t } = useTranslation('factory')
  const card = (stage: BlueprintStage) => (
    <StageCard
      key={stage.id}
      stage={stage}
      selected={selectedStageId === stage.id}
      counts={stageCounts[stage.id]}
      gate={stage.gate ? layout.gateById.get(stage.gate) : undefined}
      worker={resolveStageWorker(stage, workers)}
      onSelect={() => onSelectStage(stage.id)}
    />
  )
  return (
    <div data-slot="blueprint-diagram" className="mx-auto flex max-w-5xl flex-col items-start gap-2 pb-4">
      {layout.topNodes.map((node, index) => (
        <div
          key={node.kind === 'stage' ? node.stage.id : node.scope.id}
          className="flex w-full flex-col items-start gap-2"
        >
          {index > 0 && (
            <span aria-hidden="true" className="px-4 text-sm text-muted-foreground">
              ↓
            </span>
          )}
          {node.kind === 'stage' ? (
            card(node.stage)
          ) : (
            <section
              data-slot="blueprint-scope"
              aria-label={node.scope.name}
              className="flex w-full flex-col gap-3 rounded-xl border bg-muted p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-foreground">{node.scope.name}</span>
                <span className="rounded-md bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {t('Scope')}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {node.stages.map((stage) => card(stage))}
              </div>
            </section>
          )}
        </div>
      ))}
    </div>
  )
}

function BlueprintDefinition({ blueprint }: { blueprint: FactoryBlueprint }) {
  const { t } = useTranslation('factory')
  const { state, statusText, copy } = useCopyFeedback('text')
  const copied = state === 'copied'
  return (
    <div data-slot="blueprint-definition" className="mx-auto max-w-4xl pb-4">
      <div className="code-block">
        <div className="code-block-header">
          <span className="font-mono">{blueprint.id + '.yaml · ' + blueprint.digest.slice(0, 12)}</span>
          <div className="flex items-center gap-2">
            {statusText && (
              <span role="status" className="text-xs text-muted-foreground">
                {statusText}
              </span>
            )}
            <Button variant="outline" onClick={() => void copy(blueprint.yaml)}>
              {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
              {copied ? t('Copied', { ns: 'common' }) : t('Copy YAML')}
            </Button>
          </div>
        </div>
        <pre className="overflow-x-auto font-mono text-xs">
          <code>{blueprint.yaml}</code>
        </pre>
      </div>
    </div>
  )
}

function BlueprintHeader({
  blueprint,
  blueprints,
  mode,
  onSelectBlueprint,
  onModeChange,
}: {
  blueprint: FactoryBlueprint | null
  blueprints: FactoryBlueprint[]
  mode: 'diagram' | 'definition'
  onSelectBlueprint: (id: string) => void
  onModeChange: (next: 'diagram' | 'definition') => void
}) {
  const { t } = useTranslation('factory')
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Workflow aria-hidden="true" />
        <h1 className="truncate text-sm font-semibold text-foreground">
          {blueprint?.name ?? t('Factory blueprint')}
        </h1>
        {blueprint && (
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
            {'v' + blueprint.specVersion}
          </span>
        )}
        {blueprints.length > 1 && blueprint && (
          <Picker
            label={t('Factory blueprint')}
            value={blueprint.id}
            items={blueprints.map((b) => ({ id: b.id, label: b.name }))}
            change={onSelectBlueprint}
          >
            <span className="truncate">{blueprint.name}</span>
            <ChevronDown />
          </Picker>
        )}
      </div>
      <SegmentedControl
        label={t('Diagram') + ' / ' + t('Definition')}
        value={mode}
        onValueChange={(next) => onModeChange(next as 'diagram' | 'definition')}
        options={[
          { value: 'diagram', label: t('Diagram') },
          { value: 'definition', label: t('Definition') },
        ]}
      />
    </header>
  )
}

function HumanReviewBar({ count, onOpenInbox }: { count: number; onOpenInbox: () => void }) {
  const { t } = useTranslation('factory')
  return (
    <footer
      data-slot="blueprint-human-review-bar"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-2"
    >
      <div className="flex items-center gap-2">
        {count > 0 ? (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-status-attention" />
            <span role="status" className="text-sm font-medium text-foreground">
              {t('{{count, number}} require human review', { count })}
            </span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-status-success" />
            <span role="status" className="text-xs text-muted-foreground">
              {t('All clear')}
            </span>
          </>
        )}
      </div>
      <Button variant={count > 0 ? 'primary' : 'outline'} onClick={onOpenInbox}>
        {t('Open Inbox')}
      </Button>
    </footer>
  )
}

export type FactoryBlueprintViewProps = {
  scope: string
  workspaceId: string
  open: OpenView
  openWorkers: () => void
}

export default function FactoryBlueprintView({
  scope,
  workspaceId,
  open,
  openWorkers,
}: FactoryBlueprintViewProps) {
  const { t } = useTranslation('factory')
  const [mode, setMode] = useState<'diagram' | 'definition'>('diagram')
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string | null>(null)
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null)

  const blueprintsQuery = useQuery({
    queryKey: [scope, 'factoryBlueprints', workspaceId],
    queryFn: ({ signal }) => api.factoryBlueprints(workspaceId, signal),
  })
  const workersQuery = useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
  })

  const data = blueprintsQuery.data
  const blueprints = data?.blueprints ?? []
  const blueprint =
    blueprints.find((b) => b.id === (selectedBlueprintId ?? data?.activeBlueprintId)) ?? blueprints[0] ?? null
  const layout = blueprint ? collectBlueprintLayout(blueprint) : null
  const selectedStage =
    (selectedStageId && layout?.stageById.get(selectedStageId)) ||
    (blueprint && layout?.stageById.get(blueprint.entry)) ||
    layout?.allStages[0] ||
    null
  const stageNames = new Map((layout?.allStages ?? []).map((s) => [s.id, blueprintStageName(s, t)] as const))
  const workers = workersQuery.data?.workers ?? []

  return (
    <div data-slot="factory-blueprint-view" className="flex h-full min-h-0 flex-col bg-background">
      <BlueprintHeader
        blueprint={blueprint}
        blueprints={blueprints}
        mode={mode}
        onSelectBlueprint={(id) => {
          setSelectedBlueprintId(id)
          setSelectedStageId(null)
        }}
        onModeChange={setMode}
      />
      {blueprintsQuery.isError ? (
        <div className="p-4">
          <Notice error={blueprintsQuery.error} retry={blueprintsQuery.refetch} />
        </div>
      ) : blueprintsQuery.isPending ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <p role="status" className="text-sm text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        </div>
      ) : !blueprint || !layout || !selectedStage ? (
        <div className="flex flex-1 items-center justify-center p-4">
          <p className="text-sm text-muted-foreground">{t('No linked Factory')}</p>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-hidden">
            <SplitView
              primary="conversation"
              storageKey={scope + ':factory-blueprint'}
              resizeLabel={t('Resize details', { ns: 'shell' })}
              detail={
                <BlueprintInspector
                  stage={selectedStage}
                  scopeName={layout.stageScopeName.get(selectedStage.id)}
                  gate={selectedStage.gate ? layout.gateById.get(selectedStage.gate) : undefined}
                  stageIds={new Set(layout.stageById.keys())}
                  stageNames={stageNames}
                  scopeEntries={layout.scopeEntries}
                  stageCounts={data?.stageCounts ?? {}}
                  recentRuns={data?.recentRuns ?? []}
                  workers={workers}
                  workersError={workersQuery.error}
                  onRetryWorkers={workersQuery.refetch}
                  onSelectStage={setSelectedStageId}
                  onOpenThread={open}
                  onOpenWorkers={openWorkers}
                />
              }
            >
              <div className="capy-scroll h-full p-4">
                {mode === 'diagram' ? (
                  <BlueprintDiagram
                    layout={layout}
                    selectedStageId={selectedStage.id}
                    stageCounts={data?.stageCounts ?? {}}
                    workers={workers}
                    onSelectStage={setSelectedStageId}
                  />
                ) : (
                  <BlueprintDefinition blueprint={blueprint} />
                )}
              </div>
            </SplitView>
          </div>
          <HumanReviewBar count={data?.humanReviewCount ?? 0} onOpenInbox={() => void open('inbox')} />
        </>
      )}
    </div>
  )
}
