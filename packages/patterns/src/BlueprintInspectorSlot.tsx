import { useEffect, useRef } from 'react'
import { BlueprintInspector, type BlueprintInspectorProps } from './BlueprintInspector'

export function BlueprintInspectorSlot({
  open,
  narrow,
  ...props
}: BlueprintInspectorProps & { open: boolean; narrow: boolean }) {
  const { selection, onSelect, onCollapse, layout } = props
  const panelRef = useRef<HTMLDivElement>(null)
  const lastSelection = useRef(selection)
  const wasOpen = useRef(open)
  useEffect(() => {
    const previous = lastSelection.current
    const reopening = !wasOpen.current && open
    wasOpen.current = open
    lastSelection.current = selection
    if (!open || (!reopening && previous === selection && !narrow)) return
    const panel = panelRef.current
    if (previous.kind === 'transition' && selection.kind !== 'transition') {
      const source = Array.from(panel?.querySelectorAll<HTMLElement>('[data-route-id]') ?? []).find(
        (el) => el.dataset.routeId === previous.routeId,
      )
      if (source) {
        source.focus({ preventScroll: true })
        source.scrollIntoView({ block: 'nearest' })
        return
      }
    }
    panel?.querySelector('aside')?.scrollTo({ top: 0 })
    panel?.focus({ preventScroll: true })
  }, [selection, open, narrow])
  const previousThread = useRef(props.threadHistory?.previous?.thread)
  useEffect(() => {
    if (!previousThread.current) return
    const entries = panelRef.current?.querySelectorAll<HTMLElement>('[data-thread-view]') ?? []
    const entry = Array.from(entries).find((el) => el.dataset.threadView === previousThread.current)
    entry?.focus({ preventScroll: true })
    entry?.scrollIntoView({ block: 'nearest' })
  }, [])
  useEffect(() => {
    if (!open) return
    function escape(event: KeyboardEvent) {
      if (
        event.key !== 'Escape' ||
        event.defaultPrevented ||
        !(event.target instanceof Node) ||
        !panelRef.current?.contains(event.target)
      )
        return
      event.preventDefault()
      if (selection.kind === 'transition') onSelect(selection.origin ?? { kind: 'overview' })
      else if (selection.kind === 'overview') onCollapse?.()
      else {
        const scopeId = selection.kind === 'stage' && layout.stageById.get(selection.stageId)?.scopeId
        onSelect(scopeId ? { kind: 'scope', scopeId } : { kind: 'overview' })
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [open, selection, onSelect, onCollapse, layout])
  if (!open) return null
  const inspector = (
    <BlueprintInspector
      layout={layout}
      selection={selection}
      stageNames={props.stageNames}
      recentRuns={props.recentRuns}
      stageCounts={props.stageCounts}
      workers={props.workers}
      workersError={props.workersError}
      onRetryWorkers={props.onRetryWorkers}
      onCollapse={onCollapse}
      onSelect={onSelect}
      onOpenThread={props.onOpenThread}
      threadHistory={props.threadHistory}
      onOpenWorkers={props.onOpenWorkers}
    />
  )
  return narrow ? (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot="blueprint-inspector-overlay"
      className="absolute inset-0 z-40 flex min-h-0 flex-col bg-muted/50 p-3"
    >
      {inspector}
    </div>
  ) : (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot="blueprint-inspector"
      className="flex w-full max-w-84 shrink-0 min-h-0 flex-col p-3"
    >
      {inspector}
    </div>
  )
}
