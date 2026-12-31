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
  useReactFlow,
  type EdgeTypes,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'
import type { BlueprintStageCounts, FactoryWorker } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { ArrowUpRight, Box, Check, MapIcon, Maximize2, Minus, Play, Plus, ShieldCheck } from 'lucide-react'
import {
  blueprintGateLabel,
  blueprintStageName,
  buildBlueprintNavMapItems,
  resolveStageWorker,
  summarizeBlueprintEdgeLabel,
} from './blueprintMeta'
import {
  buildBlueprintGraph,
  nodeId,
  type BlueprintLayout,
  type BlueprintNode,
  type BlueprintSelection,
  type StageTileStatus,
} from './BlueprintLayout'
import { BlueprintStageIcon } from './BlueprintRuns'
import { BlueprintSelfLoopEdge } from './BlueprintSelfLoopEdge'

const PRO_OPTIONS = { hideAttribution: true } as const
const FIT_VIEW_OPTIONS = {
  padding: { top: '44px', bottom: '80px', left: '96px', right: '148px' },
} as const

const HANDLE_SPECS: readonly [string, 'source' | 'target', Position][] = [
  ['top', 'target', Position.Top],
  ['entry-out', 'source', Position.Bottom],
  ['bottom', 'source', Position.Bottom],
  ['right-out', 'source', Position.Right],
  ['right-in', 'target', Position.Right],
  ['left-out', 'source', Position.Left],
  ['left-in', 'target', Position.Left],
  ['loop-out', 'source', Position.Left],
  ['loop-in', 'target', Position.Left],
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
    return <span aria-hidden="true" data-tile-status="failed" className="size-2 bg-destructive" />
  if (status === 'waiting')
    return <span aria-hidden="true" data-tile-status="waiting" className="size-2 bg-status-attention" />
  if (status === 'active')
    return <span aria-hidden="true" data-tile-status="active" className="size-2 bg-status-working" />
  return <span aria-hidden="true" data-tile-status="done" className="size-2 bg-foreground/20" />
}

function EntryNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'entry' }>>) {
  return (
    <>
      <StageHandles used={data.usedHandles} />
      <div
        data-slot="blueprint-entry-node"
        className="flex h-full w-full items-center justify-center gap-1.5 rounded-full border bg-card px-3 text-xs font-semibold text-foreground shadow-sm"
      >
        <Play aria-hidden="true" />
        <span>{data.label}</span>
      </div>
    </>
  )
}

function StageNode({ data }: NodeProps<Extract<BlueprintNode, { type: 'stage' }>>) {
  const { t } = useTranslation('factory')
  const { stage, selected, inScope, tiles, gate, worker, usedHandles, onSelect } = data
  const threadCountLabel = t('{{count, number}} threads', { count: tiles.total })
  const gateText = stage.gate ? blueprintGateLabel(gate, stage.gate, t) : null
  const customWorker = worker?.kind === 'custom' ? worker : null
  const inner = (
    <Button variant="row" aria-pressed={selected} onClick={() => onSelect(stage.id)}>
      <span className="flex w-full min-w-0 flex-col items-start gap-1.5 py-2 text-left">
        <span className="flex w-full min-w-0 items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-semibold text-foreground">
            <BlueprintStageIcon stageId={stage.id} worker={worker} working={!!data.counts?.active} />
            <span className="truncate">{blueprintStageName(stage, t)}</span>
            {gateText && (
              <span title={gateText} className="inline-flex shrink-0 items-center text-status-attention">
                <ShieldCheck aria-hidden="true" />
              </span>
            )}
          </span>
          {selected ? (
            <span className="shrink-0 text-xs tabular-nums text-foreground">{threadCountLabel}</span>
          ) : (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{threadCountLabel}</span>
          )}
        </span>
        {(customWorker || gateText) && (
          <span className="flex w-full min-w-0 flex-wrap items-center gap-1.5 text-xs">
            {customWorker &&
              (selected ? (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-card px-1.5 py-0.5 text-foreground">
                  <span className="truncate">{customWorker.name}</span>
                </span>
              ) : (
                <span className="inline-flex min-w-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground">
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
      ) : inScope ? (
        <div
          data-slot="blueprint-stage-card"
          data-stage-id={stage.id}
          className="flex w-full flex-col overflow-hidden rounded-xl border bg-muted/50"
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
  const header = (
    <div className="pointer-events-auto flex items-center justify-between gap-2">
      <Button variant="row" aria-pressed={data.selected} onClick={() => data.onSelect(data.scope.id)}>
        <span className="flex w-full min-w-0 items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Box aria-hidden="true" />
            <span className="truncate text-xs font-semibold text-foreground">
              {data.scope.name === 'Work' ? t('Work') : data.scope.name}
            </span>
            {data.selected ? (
              <span className="shrink-0 text-xs text-foreground">
                {'· ' + t('{{count, number}} nested stages', { count: data.stageCount })}
              </span>
            ) : (
              <span className="shrink-0 text-xs text-muted-foreground">
                {'· ' + t('{{count, number}} nested stages', { count: data.stageCount })}
              </span>
            )}
          </span>
          <ArrowUpRight aria-hidden="true" />
        </span>
      </Button>
    </div>
  )
  return (
    <>
      <StageHandles used={data.usedHandles} />
      {data.selected ? (
        <div
          data-slot="blueprint-scope"
          data-scope-id={data.scope.id}
          data-selected="true"
          className="flex h-full w-full flex-col justify-between rounded-xl border border-status-working bg-card p-2 shadow-sm"
        >
          {header}
        </div>
      ) : (
        <div
          data-slot="blueprint-scope"
          data-scope-id={data.scope.id}
          className="flex h-full w-full flex-col justify-between rounded-xl border bg-card p-2 shadow-sm"
        >
          {header}
        </div>
      )}
    </>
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
const EDGE_TYPES: EdgeTypes = { selfloop: BlueprintSelfLoopEdge }

export type BlueprintCanvasProps = {
  blueprintId: string
  layout: BlueprintLayout
  selection: BlueprintSelection
  stageCounts: Record<string, BlueprintStageCounts>
  workers: readonly FactoryWorker[]
  reviewBanner: ReactNode
  topRightOverlay?: ReactNode
  fitRequest?: number
  onSelect: (selection: BlueprintSelection) => void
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

const motion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200

function useBlueprintNavigation({
  blueprintId,
  layout,
  stageCounts,
  onSelect,
  selection,
  fitRequest,
}: BlueprintCanvasProps) {
  const { t } = useTranslation('factory')
  const { fitView, zoomIn, zoomOut } = useReactFlow()
  useEffect(() => {
    void fitView(fitRequest ? { ...FIT_VIEW_OPTIONS, duration: motion() } : FIT_VIEW_OPTIONS)
  }, [blueprintId, fitRequest, fitView])

  const routeId = selection.kind === 'transition' ? selection.routeId : null
  useEffect(() => {
    const route = layout.routes.find((r) => r.id === routeId)
    if (!route) return
    const nodes = [route.sourceId, route.targetId].map((id) => ({ id: nodeId(id, layout) }))
    void fitView({ ...FIT_VIEW_OPTIONS, nodes, duration: motion(), maxZoom: 1.1 })
  }, [layout, routeId, fitView])

  const navItems = useMemo(
    () =>
      buildBlueprintNavMapItems(
        layout,
        stageCounts,
        t,
        () => {
          onSelect({ kind: 'overview' })
          void fitView({ ...FIT_VIEW_OPTIONS, duration: motion() })
        },
        (scopeId) => {
          onSelect({ kind: 'scope', scopeId })
          void fitView({
            nodes: [{ id: 'scope:' + scopeId }],
            duration: motion(),
            padding: 0.25,
            maxZoom: 1.1,
          })
        },
        (stageId) => {
          onSelect({ kind: 'stage', stageId })
          void fitView({ nodes: [{ id: stageId }], duration: motion(), padding: 1.1, maxZoom: 1.15 })
        },
      ),
    [layout, stageCounts, t, onSelect, fitView],
  )

  return { navItems, fitView, zoomIn, zoomOut }
}

export function BlueprintCanvas(props: BlueprintCanvasProps) {
  const { layout, selection, stageCounts, workers, reviewBanner, topRightOverlay, onSelect } = props
  const { t } = useTranslation('factory')
  const { navItems, fitView, zoomIn, zoomOut } = useBlueprintNavigation(props)
  const graph = useMemo(
    () =>
      buildBlueprintGraph({
        layout,
        selection,
        stageCounts,
        resolveWorker: (stage) => resolveStageWorker(stage, workers),
        startLabel: t('Start'),
        completedLabel: t('Completed'),
        edgeLabel: (edge) => summarizeBlueprintEdgeLabel(edge, layout.stageById, t),
        onSelect,
      }),
    [layout, selection, stageCounts, workers, t, onSelect],
  )

  return (
    <div data-slot="blueprint-diagram" className="relative h-full w-full overflow-hidden bg-muted/50">
      <ReactFlow
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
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
        onEdgeClick={(_, edge) => {
          const id = edge.data?.routeIds[0]
          if (id)
            onSelect({
              kind: 'transition',
              routeId: id,
              origin: selection.kind === 'transition' ? selection.origin : selection,
            })
        }}
        onPaneClick={() => onSelect({ kind: 'overview' })}
        aria-label={t('Blueprint diagram')}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="var(--border)"
          bgColor="transparent"
        />
        <Panel position="top-left">
          <div data-slot="blueprint-nav-map" className="flex rounded-lg border bg-card shadow-sm">
            <DropdownMenu
              variant="icon"
              label={t('Navigation map')}
              title={t('Navigation map')}
              items={navItems}
            >
              <MapIcon aria-hidden="true" />
            </DropdownMenu>
          </div>
        </Panel>
        {topRightOverlay && <Panel position="top-right">{topRightOverlay}</Panel>}
        <Panel position="bottom-left">{reviewBanner}</Panel>
        <Panel position="bottom-right">
          <ZoomToolbar
            onZoomOut={() => void zoomOut({ duration: motion() })}
            onZoomIn={() => void zoomIn({ duration: motion() })}
            onFit={() => void fitView({ ...FIT_VIEW_OPTIONS, duration: motion() })}
          />
        </Panel>
      </ReactFlow>
    </div>
  )
}
