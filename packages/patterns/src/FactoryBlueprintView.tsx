import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  type BlueprintStageCounts,
  type BlueprintStageRun,
  type FactoryBlueprint,
  type FactoryWorker,
} from '@mikka/client'
import { Button, Picker, SegmentedControl } from '@mikka/ui'
import { Check, ChevronDown, Code2, Copy, PanelRightOpen, Workflow } from 'lucide-react'
import { BlueprintCanvas } from './BlueprintCanvas'
import { BlueprintInspector } from './BlueprintInspector'
import { collectBlueprintLayout, type BlueprintLayout, type BlueprintSelection } from './BlueprintLayout'
import { blueprintStageName } from './blueprintMeta'
import { Notice, type OpenView } from './controls'
import { useCopyFeedback } from './useCopyFeedback'

export { collectBlueprintLayout, type BlueprintLayout, type BlueprintTopNode } from './BlueprintLayout'

const NARROW_QUERY = '(max-width: 960px)'
const isNarrowViewport = () => typeof matchMedia === 'function' && matchMedia(NARROW_QUERY).matches

function BlueprintDefinition({ blueprint }: { blueprint: FactoryBlueprint }) {
  const { t } = useTranslation('factory')
  const { state, statusText, copy } = useCopyFeedback('text')
  const copied = state === 'copied'
  return (
    <div data-slot="blueprint-definition" className="mx-auto w-full max-w-4xl pb-4">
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
  onSelectBlueprint,
}: {
  blueprint: FactoryBlueprint | null
  blueprints: FactoryBlueprint[]
  onSelectBlueprint: (id: string) => void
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
      </div>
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
    </header>
  )
}

function BlueprintModeBar({
  mode,
  inspectorOpen,
  onModeChange,
  onExpandInspector,
}: {
  mode: 'diagram' | 'definition'
  inspectorOpen: boolean
  onModeChange: (next: 'diagram' | 'definition') => void
  onExpandInspector: () => void
}) {
  const { t } = useTranslation('factory')
  return (
    <div
      data-slot="blueprint-mode-switcher"
      className="flex items-center gap-1 rounded-xl border bg-card p-1 shadow-sm"
    >
      <SegmentedControl
        label={t('Diagram') + ' / ' + t('Definition')}
        value={mode}
        onValueChange={(next) => onModeChange(next as 'diagram' | 'definition')}
        options={[
          { value: 'diagram', label: t('Diagram'), icon: <Workflow aria-hidden="true" /> },
          { value: 'definition', label: t('Definition'), icon: <Code2 aria-hidden="true" /> },
        ]}
      />
      {!inspectorOpen && (
        <Button
          variant="icon"
          aria-label={t('Show details')}
          title={t('Show details')}
          onClick={onExpandInspector}
        >
          <PanelRightOpen aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

function HumanReviewBar({
  count,
  onOpenInbox,
  floating,
}: {
  count: number
  onOpenInbox: () => void
  floating?: boolean
}) {
  const { t } = useTranslation('factory')
  const content = (
    <>
      <div className="flex items-center gap-2">
        {count > 0 ? (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 bg-status-attention" />
            <span role="status" className="text-sm font-medium text-foreground">
              {t('{{count, number}} require human review', { count })}
            </span>
          </>
        ) : (
          <>
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-status-success" />
            <span role="status" className="text-xs text-muted-foreground">
              {t('No human review pending')}
            </span>
          </>
        )}
      </div>
      <Button variant={count > 0 ? 'primary' : 'outline'} onClick={onOpenInbox}>
        {t('Open Inbox')}
      </Button>
    </>
  )
  return floating ? (
    <div
      data-slot="blueprint-human-review-bar"
      className="flex flex-wrap items-center gap-2.5 rounded-xl border bg-card px-2.5 py-1.5 shadow-sm"
    >
      {content}
    </div>
  ) : (
    <footer
      data-slot="blueprint-human-review-bar"
      className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-card px-4 py-2"
    >
      {content}
    </footer>
  )
}

export type FactoryBlueprintViewProps = {
  scope: string
  workspaceId: string
  botId?: string
  open: OpenView
  openWorkers: () => void
}

function BlueprintStatusPane({
  isError,
  isPending,
  error,
  retry,
}: {
  isError: boolean
  isPending: boolean
  error: unknown
  retry: () => void
}) {
  const { t } = useTranslation('factory')
  if (isError)
    return (
      <div className="p-4">
        <Notice error={error} retry={retry} />
      </div>
    )
  if (isPending)
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <p role="status" className="text-sm text-muted-foreground">
          {t('Loading…', { ns: 'common' })}
        </p>
      </div>
    )
  return (
    <div className="flex flex-1 items-center justify-center p-4">
      <p className="text-sm text-muted-foreground">{t('No linked Factory')}</p>
    </div>
  )
}

function BlueprintInspectorSlot({
  open,
  narrow,
  layout,
  selection,
  stageNames,
  stageCounts,
  recentRuns,
  workers,
  workersError,
  onRetryWorkers,
  onCollapse,
  onSelect,
  onOpenThread,
  onOpenWorkers,
}: {
  open: boolean
  narrow: boolean
  layout: BlueprintLayout
  selection: BlueprintSelection
  stageNames: ReadonlyMap<string, string>
  stageCounts: Record<string, BlueprintStageCounts>
  recentRuns: BlueprintStageRun[]
  workers: FactoryWorker[]
  workersError?: unknown
  onRetryWorkers: () => void
  onCollapse: () => void
  onSelect: (next: BlueprintSelection) => void
  onOpenThread: OpenView
  onOpenWorkers: () => void
}) {
  const panelRef = useRef<HTMLDivElement>(null)
  const lastSelection = useRef(selection)
  useEffect(() => {
    const previous = lastSelection.current
    lastSelection.current = selection
    if (!open || (previous === selection && !narrow)) return
    const panel = panelRef.current
    if (previous.kind === 'transition' && selection.kind !== 'transition') {
      const source = Array.from(panel?.querySelectorAll<HTMLElement>('[data-route-id]') ?? []).find(el => el.dataset.routeId === previous.routeId)
      if (source) {
        source.focus({ preventScroll: true })
        source.scrollIntoView({ block: 'nearest' })
        return
      }
    }
    panel?.querySelector('aside')?.scrollTo({ top: 0 })
    panel?.focus({ preventScroll: true })
  }, [selection, open, narrow])
  if (!open) return null
  const panel = (
    <BlueprintInspector
      layout={layout}
      selection={selection}
      stageNames={stageNames}
      stageCounts={stageCounts}
      recentRuns={recentRuns}
      workers={workers}
      workersError={workersError}
      onRetryWorkers={onRetryWorkers}
      onCollapse={onCollapse}
      onSelect={onSelect}
      onOpenThread={onOpenThread}
      onOpenWorkers={onOpenWorkers}
    />
  )
  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot={narrow ? 'blueprint-inspector-overlay' : 'blueprint-inspector'}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.stopPropagation()
        if (selection.kind === 'transition') onSelect(selection.origin ?? { kind: 'overview' })
        else if (selection.kind === 'overview') onCollapse()
        else {
          const scopeId = selection.kind === 'stage' && layout.stageById.get(selection.stageId)?.scopeId
          onSelect(scopeId ? { kind:'scope',scopeId } : { kind:'overview' })
        }
      }}
      className={
        narrow
          ? 'absolute inset-0 z-40 flex flex-col bg-muted/50 p-3'
          : 'flex min-h-0 w-full max-w-84 shrink-0 flex-col p-3'
      }
    >
      {panel}
    </div>
  )
}

function useNarrowBlueprint(setInspectorOpen: (open: boolean) => void) {
  const [narrow, setNarrow] = useState(isNarrowViewport)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const media = matchMedia(NARROW_QUERY)
    const update = () => {
      setNarrow(media.matches)
      if (media.matches) setInspectorOpen(false)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [setInspectorOpen])
  return narrow
}

export default function FactoryBlueprintView({
  scope,
  workspaceId,
  botId,
  open,
  openWorkers,
}: FactoryBlueprintViewProps) {
  const { t } = useTranslation('factory')
  const [mode, setMode] = useState<'diagram' | 'definition'>('diagram')
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string | null>(null)
  const [selection, setSelection] = useState<BlueprintSelection>({ kind: 'overview' })
  const [fitRequest, setFitRequest] = useState(0)
  const [inspectorOpen, setInspectorOpen] = useState(() => !isNarrowViewport())
  const narrow = useNarrowBlueprint(setInspectorOpen)

  const handleInspectorSelect = (next: BlueprintSelection) => {
    setSelection(next)
    if (next.kind === 'overview') setFitRequest((n) => n + 1)
  }

  const handleCanvasSelect = (next: BlueprintSelection) => {
    setSelection(next)
    if (next.kind !== 'overview') setInspectorOpen(true)
  }

  const blueprintsQuery = useQuery({
    queryKey: [scope, 'factoryBlueprints', workspaceId, botId],
    queryFn: ({ signal }) => api.factoryBlueprints(workspaceId, signal, botId),
  })
  const workersQuery = useQuery({
    queryKey: [scope, 'factoryWorkers', workspaceId],
    queryFn: ({ signal }) => api.factoryWorkers(workspaceId, signal),
  })

  const data = blueprintsQuery.data
  const blueprints = data?.blueprints ?? []
  const blueprint =
    blueprints.find((b) => b.id === (selectedBlueprintId ?? data?.activeBlueprintId)) ?? blueprints[0] ?? null
  const layout = useMemo(() => (blueprint ? collectBlueprintLayout(blueprint) : null), [blueprint])
  const stageNames = useMemo(
    () => new Map((layout?.allStages ?? []).map((s) => [s.id, blueprintStageName(s, t)] as const)),
    [layout, t],
  )
  const workers = workersQuery.isError ? [] : (workersQuery.data?.workers ?? [])
  const current = blueprint?.id === data?.activeBlueprintId
  const stageCounts = current ? (data?.stageCounts ?? {}) : {}
  const reviewCount = data?.humanReviewCount ?? 0
  const modeBar = (
    <BlueprintModeBar
      mode={mode}
      inspectorOpen={inspectorOpen}
      onModeChange={setMode}
      onExpandInspector={() => setInspectorOpen(true)}
    />
  )

  return (
    <div data-slot="factory-blueprint-view" className="flex h-full min-h-0 flex-col bg-background">
      <BlueprintHeader
        blueprint={blueprint}
        blueprints={blueprints}
        onSelectBlueprint={(id) => {
          setSelectedBlueprintId(id)
          setSelection({ kind: 'overview' })
        }}
      />
      {blueprintsQuery.isError || blueprintsQuery.isPending || !blueprint || !layout ? (
        <BlueprintStatusPane
          isError={blueprintsQuery.isError}
          isPending={blueprintsQuery.isPending}
          error={blueprintsQuery.error}
          retry={blueprintsQuery.refetch}
        />
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 overflow-hidden bg-muted/50">
            <div
              inert={narrow && inspectorOpen}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
            >
              {mode === 'diagram' ? (
                <BlueprintCanvas
                  blueprintId={blueprint.id}
                  layout={layout}
                  selection={selection}
                  stageCounts={stageCounts}
                  workers={workers}
                  fitRequest={fitRequest}
                  topRightOverlay={modeBar}
                  reviewBanner={
                    <HumanReviewBar count={reviewCount} onOpenInbox={() => void open('inbox')} floating />
                  }
                  onSelect={handleCanvasSelect}
                />
              ) : (
                <div className="capy-scroll flex h-full flex-col gap-3 p-4">
                  <div className="flex justify-end">{modeBar}</div>
                  <BlueprintDefinition blueprint={blueprint} />
                </div>
              )}
            </div>
            <BlueprintInspectorSlot
              open={inspectorOpen}
              narrow={narrow}
              layout={layout}
              selection={selection}
              stageNames={stageNames}
              stageCounts={stageCounts}
              recentRuns={current ? (data?.recentRuns ?? []) : []}
              workers={workers}
              workersError={workersQuery.error}
              onRetryWorkers={workersQuery.refetch}
              onCollapse={() => setInspectorOpen(false)}
              onSelect={handleInspectorSelect}
              onOpenThread={open}
              onOpenWorkers={openWorkers}
            />
          </div>
          {mode === 'definition' && (
            <HumanReviewBar count={reviewCount} onOpenInbox={() => void open('inbox')} />
          )}
        </>
      )}
    </div>
  )
}
