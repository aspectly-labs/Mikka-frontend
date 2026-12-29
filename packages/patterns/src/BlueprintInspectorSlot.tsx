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
  useEffect(() => {
    const previous = lastSelection.current
    lastSelection.current = selection
    if (!open || (previous === selection && !narrow)) return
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
  if (!open) return null
  return (
    <div
      ref={panelRef}
      tabIndex={-1}
      data-slot={narrow ? 'blueprint-inspector-overlay' : 'blueprint-inspector'}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return
        e.stopPropagation()
        if (selection.kind === 'transition') onSelect(selection.origin ?? { kind: 'overview' })
        else if (selection.kind === 'overview') onCollapse?.()
        else {
          const scopeId = selection.kind === 'stage' && layout.stageById.get(selection.stageId)?.scopeId
          onSelect(scopeId ? { kind: 'scope', scopeId } : { kind: 'overview' })
        }
      }}
      className={
        narrow
          ? 'absolute inset-0 z-40 flex flex-col bg-muted/50 p-3'
          : 'flex min-h-0 w-full max-w-84 shrink-0 flex-col p-3'
      }
    >
      <BlueprintInspector {...props} />
    </div>
  )
}
