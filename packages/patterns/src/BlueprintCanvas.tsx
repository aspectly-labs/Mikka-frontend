import { useEffect, useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import '@xyflow/react/dist/style.css'
import {
  Background,
  BackgroundVariant,
  Handle,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import type { BlueprintStageCounts, FactoryWorker } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import {
  Bot,
  Check,
  ChevronDown,
  FileDiff,
  FileText,
  ListFilter,
  Maximize2,
  Minus,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Workflow,
  Wrench,
} from 'lucide-react'
import { blueprintGateLabel, blueprintStageName, resolveStageWorker } from './blueprintMeta'
import {
  buildBlueprintGraph,
  type BlueprintLayout,
  type BlueprintNode,
  type BlueprintTransitionSummary,
  type StageTileStatus,
} from './BlueprintLayout'

const PRO_OPTIONS = { hideAttribution: true } as const
const FIT_VIEW_OPTIONS = {
  padding: { top: '20px', bottom: '80px', left: '24px', right: '24px' },
} as const

function StageIcon({ stageId }: { stageId: string }) {
  if (stageId === 'research') return <Search aria-hidden="true" />
  if (stageId === 'triage') return <ListFilter aria-hidden="true" />
  if (stageId === 'spec') return <FileText aria-hidden="true" />
  if (stageId === 'implement') return <Wrench aria-hidden="true" />
  if (stageId === 'review') return <FileDiff aria-hidden="true" />
  if (stageId === 'handoff') return <ShieldCheck aria-hidden="true" />
  return <Workflow aria-hidden="true" />
}

const HANDLE_SPECS: readonly [string, 'source' | 'target', Position][] = [
  ['top', 'target', Position.Top],
  ['bottom', 'source', Position.Bottom],
  ['right-out', 'source', Position.Right],
  ['right-in', 'target', Position.Right],
  ['left-out', 'source', Position.Left],
  ['left-in', 'target', Position.Left],
]

function StageHandles({ used }: { used: readonly string[] }) {
  return (
    <>
      {HANDLE_SPECS.map(([id, type, position]) =>
        used.includes(id) ? (
          <Handle
            key={id}
            id={id}
            type={type}
            position={position}
            isConnectable={false}
            tabIndex={-1}
            aria-hidden="true"
          />
        ) : null,
      )}
    </>
  )
}

function RunTile({ status }: { status: StageTileStatus }) {
  if (status === 'failed')
    return <span aria-hidden="true" data-tile-status="failed" className="size-2 rounded bg-destructive" />
  if (status === 'waiting')
    return (
      <span aria-hidden="true" data-tile-status="waiting" className="size-2 rounded bg-status-attention" />
    )
  if (status === 'active')
    return <span aria-hidden="true" data-tile-status="active" className="size-2 rounded bg-status-working" />
  return <span aria-hidden="true" data-tile-status="done" className="size-2 rounded bg-foreground/20" />
}

function EntryNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'entry' }>>) {
  return (
    <>
      <StageHandles used={data.usedHandles} />
      <div
        data-slot="blueprint-entry-node"
        className="flex h-full w-full flex-col items-center justify-center rounded-xl border bg-card px-3 py-1.5 shadow-sm"
      >
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Play aria-hidden="true" />
          <span>{data.label}</span>
        </div>
        <span className="text-xs text-muted-foreground">{data.subtitle}</span>
      </div>
    </>
  )
}

function StageNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'stage' }>>) {
  const { t } = useTranslation('factory')
  const { stage, selected, tiles, gate, worker, usedHandles, onSelect } = data
  const runCountLabel = t('{{count, number}} runs', { count: tiles.total })
  const gateText = stage.gate ? blueprintGateLabel(gate, stage.gate, t) : null
  const customWorker = worker?.kind === 'custom' ? worker : null
  const inner = (
    <Button variant="row" aria-pressed={selected} onClick={() => onSelect(stage.id)}>
      <span className="flex w-full min-w-0 flex-col items-start gap-1.5 py-2 text-left">
        <span className="flex w-full min-w-0 items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
            <StageIcon stageId={stage.id} />
            <span className="truncate">{blueprintStageName(stage, t)}</span>
            {gateText && (
              <span title={gateText} className="inline-flex shrink-0 items-center text-status-attention">
                <ShieldCheck aria-hidden="true" />
              </span>
            )}
          </span>
          {selected ? (
            <span className="shrink-0 text-xs tabular-nums text-foreground">{runCountLabel}</span>
          ) : (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{runCountLabel}</span>
          )}
        </span>
        {(customWorker || gateText) && (
          <span className="flex w-full min-w-0 flex-wrap items-center gap-1.5 text-xs">
            {customWorker &&
              (selected ? (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-card px-1.5 py-0.5 text-foreground">
                  <Bot aria-hidden="true" />
                  <span className="truncate">{customWorker.name}</span>
                </span>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
                  <Bot aria-hidden="true" />
                  <span className="truncate">{customWorker.name}</span>
                </span>
              ))}
            {gateText &&
              (selected ? (
                <span className="truncate text-foreground">{gateText}</span>
              ) : (
                <span className="truncate text-status-attention">{gateText}</span>
              ))}
          </span>
        )}
        {tiles.total > 0 && (
          <span data-slot="blueprint-run-tiles" className="flex w-full items-center gap-1">
            {tiles.tiles.map((status, idx) => (
              <RunTile key={idx} status={status} />
            ))}
            {tiles.overflow > 0 && (
              <span className="text-xs tabular-nums text-foreground">{'+' + tiles.overflow}</span>
            )}
          </span>
        )}
      </span>
    </Button>
  )
  return (
    <>
      <StageHandles used={usedHandles} />
      {selected ? (
        <div
          data-slot="blueprint-stage-card"
          data-stage-id={stage.id}
          data-selected="true"
          className="flex w-full flex-col overflow-hidden rounded-xl border border-status-working bg-card shadow-sm"
        >
          {inner}
        </div>
      ) : (
        <div
          data-slot="blueprint-stage-card"
          data-stage-id={stage.id}
          className="flex w-full flex-col overflow-hidden rounded-xl border bg-card shadow-sm"
        >
          {inner}
        </div>
      )}
    </>
  )
}

function ScopeGroupNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'scopeGroup' }>>) {
  const { t } = useTranslation('factory')
  return (
    <div
      data-slot="blueprint-scope"
      data-scope-id={data.scope.id}
      className="flex h-full w-full flex-col justify-between rounded-xl border bg-muted/50 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-semibold text-foreground">{data.scope.name}</span>
          <span className="shrink-0 text-xs text-muted-foreground">
            {'· ' + t('{{count, number}} nested stages', { count: data.stageCount })}
          </span>
        </div>
        <span className="shrink-0 rounded-md bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
          {t('Scope')}
        </span>
      </div>
    </div>
  )
}

function TerminalNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'terminal' }>>) {
  return (
    <>
      <StageHandles used={data.usedHandles} />
      <div
        data-slot="blueprint-terminal-node"
        className="flex h-full w-full items-center justify-center gap-2 rounded-full border bg-card px-3 text-xs font-medium text-foreground shadow-sm"
      >
        <span className="inline-flex shrink-0 items-center text-status-success">
          <Check aria-hidden="true" />
        </span>
        <span>{data.label}</span>
      </div>
    </>
  )
}

const NODE_TYPES: NodeTypes = {
  entry: EntryNode,
  stage: StageNode,
  scopeGroup: ScopeGroupNode,
  terminal: TerminalNode,
}

function summarizeEdgeLabel(edge: BlueprintTransitionSummary, t: (key: never) => string): string | undefined {
  if (edge.kind === 'rework') return t('Rework' as never)
  if (edge.kind === 'branch' && edge.sourceId === 'start') return t('Q&A' as never)
  if (edge.kind !== 'bypass') return undefined
  if (edge.targetId === 'completed') return t('Direct answer' as never)
  if (edge.transitions.some((tr) => tr.rule?.needsSpec === false)) return t('Skip plan' as never)
  if (edge.transitions.some((tr) => tr.rule?.reviewed === true)) return t('After review' as never)
  return undefined
}

function buildNavMapItems(
  layout: BlueprintLayout,
  stageCounts: Record<string, BlueprintStageCounts>,
  t: (key: never) => string,
  onOverview: () => void,
  onFocusStage: (id: string) => void,
) {
  const stageEntry = (stage: BlueprintLayout['allStages'][number]) => {
    const total = stageCounts[stage.id]?.total ?? 0
    const name = blueprintStageName(stage, t)
    return {
      id: stage.id,
      label: total > 0 ? name + ' · ' + total : name,
      action: () => onFocusStage(stage.id),
    }
  }
  return [
    { id: 'overview', label: t('Overview' as never), action: onOverview },
    { kind: 'separator' as const, id: 'sep-nav' },
    ...layout.topNodes.map((top) =>
      top.kind === 'stage'
        ? stageEntry(top.stage)
        : {
            kind: 'group' as const,
            id: 'group-' + top.scope.id,
            label: top.scope.name,
            items: top.stages.map(stageEntry),
          },
    ),
  ]
}

export type BlueprintCanvasProps = {
  blueprintId: string
  layout: BlueprintLayout
  selectedStageId: string | null
  stageCounts: Record<string, BlueprintStageCounts>
  workers: readonly FactoryWorker[]
  reviewBanner: ReactNode
  fitRequest?: number
  onSelectStage: (stageId: string | null) => void
}

function ZoomToolbar({
  onZoomOut,
  onZoomIn,
  onFit,
}: {
  onZoomOut: () => void
  onZoomIn: () => void
  onFit: () => void
}) {
  const { t } = useTranslation('factory')
  return (
    <div
      role="toolbar"
      aria-label={t('Canvas controls')}
      data-slot="blueprint-zoom-controls"
      className="flex items-center gap-1 rounded-xl border bg-card p-1 shadow-sm"
    >
      <Button variant="icon" aria-label={t('Zoom out')} title={t('Zoom out')} onClick={onZoomOut}>
        <Minus aria-hidden="true" />
      </Button>
      <Button variant="icon" aria-label={t('Zoom in')} title={t('Zoom in')} onClick={onZoomIn}>
        <Plus aria-hidden="true" />
      </Button>
      <Button variant="icon" aria-label={t('Fit graph')} title={t('Fit graph')} onClick={onFit}>
        <Maximize2 aria-hidden="true" />
      </Button>
    </div>
  )
}

function BlueprintCanvasInner({
  blueprintId,
  layout,
  selectedStageId,
  stageCounts,
  workers,
  reviewBanner,
  fitRequest,
  onSelectStage,
}: BlueprintCanvasProps) {
  const { t } = useTranslation('factory')
  const { fitView, zoomIn, zoomOut } = useReactFlow()

  const graph = useMemo(
    () =>
      buildBlueprintGraph({
        layout,
        selectedStageId,
        stageCounts,
        resolveWorker: (stage) => resolveStageWorker(stage, workers),
        startLabel: t('Start'),
        startSubtitle: t('Orchestrated by Foreman'),
        completedLabel: t('Completed'),
        edgeLabel: (edge) => summarizeEdgeLabel(edge, t),
        onSelectStage: (id) => onSelectStage(id),
      }),
    [layout, selectedStageId, stageCounts, workers, t, onSelectStage],
  )

  useEffect(() => {
    void fitView(fitRequest ? { ...FIT_VIEW_OPTIONS, duration: 200 } : FIT_VIEW_OPTIONS)
  }, [blueprintId, fitRequest, fitView])

  const navItems = useMemo(
    () =>
      buildNavMapItems(
        layout,
        stageCounts,
        t,
        () => {
          onSelectStage(null)
          void fitView({ ...FIT_VIEW_OPTIONS, duration: 200 })
        },
        (id) => {
          onSelectStage(id)
          void fitView({ nodes: [{ id }], duration: 200, padding: 1.1, maxZoom: 1.15 })
        },
      ),
    [layout, stageCounts, t, onSelectStage, fitView],
  )

  return (
    <div data-slot="blueprint-diagram" className="relative h-full w-full overflow-hidden bg-background">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={FIT_VIEW_OPTIONS}
        minZoom={0.35}
        maxZoom={1.75}
        panOnDrag
        zoomOnScroll
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        elementsSelectable={false}
        proOptions={PRO_OPTIONS}
        onPaneClick={() => onSelectStage(null)}
        aria-label={t('Blueprint diagram')}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.25}
          color="var(--border)"
          bgColor="var(--background)"
        />
        <Panel position="top-left">
          <div data-slot="blueprint-nav-map" className="rounded-lg bg-card shadow-sm">
            <DropdownMenu variant="outline" label={t('Navigation map')} items={navItems}>
              <Workflow aria-hidden="true" />
              <span>{t('Navigation map')}</span>
              <ChevronDown aria-hidden="true" />
            </DropdownMenu>
          </div>
        </Panel>
        <Panel position="bottom-left">{reviewBanner}</Panel>
        <Panel position="bottom-right">
          <ZoomToolbar
            onZoomOut={() => void zoomOut({ duration: 200 })}
            onZoomIn={() => void zoomIn({ duration: 200 })}
            onFit={() => void fitView({ ...FIT_VIEW_OPTIONS, duration: 200 })}
          />
        </Panel>
      </ReactFlow>
    </div>
  )
}

export function BlueprintCanvas(props: BlueprintCanvasProps) {
  return (
    <ReactFlowProvider>
      <BlueprintCanvasInner
        blueprintId={props.blueprintId}
        layout={props.layout}
        selectedStageId={props.selectedStageId}
        stageCounts={props.stageCounts}
        workers={props.workers}
        reviewBanner={props.reviewBanner}
        fitRequest={props.fitRequest}
        onSelectStage={props.onSelectStage}
      />
    </ReactFlowProvider>
  )
}
