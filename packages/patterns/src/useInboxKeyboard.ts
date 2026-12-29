import { useEffect, useRef, type RefObject } from 'react'
import type { InboxItem } from '@mikka/client'
import { inboxItemKey } from './FactoryProjection'
import type { MasterTab } from './InboxListPane'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable
  )
}

function isInteractiveArrowContainer(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest('[role="radiogroup"], [role="combobox"], [role="tablist"], nav'))
  )
}

function isInteractiveControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLButtonElement ||
    target instanceof HTMLAnchorElement ||
    (target instanceof HTMLElement &&
      Boolean(target.closest('[role="radiogroup"], [role="combobox"], [role="tab"]')))
  )
}

function hasOpenOverlay(): boolean {
  return Boolean(
    document.querySelector(
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    ),
  )
}

export function useInboxKeyboard(opts: {
  items: InboxItem[]
  selectedItem: InboxItem | null
  tab: MasterTab
  narrow: boolean
  mobileDetail: boolean
  busy: boolean
  replyRef: RefObject<HTMLTextAreaElement | null>
  noteContainerRef: RefObject<HTMLDivElement | null>
  onSelectKey: (key: string) => void
  onBackMobile: () => void
  onSnooze: (item: InboxItem) => void
  onPickOption?: (index: number) => boolean
  onPrimary: (item: InboxItem) => void
}) {
  const latest = useRef(opts)
  latest.current = opts
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing)
        return
      if (document.documentElement.dataset.recordingShortcut === 'true' || hasOpenOverlay()) return
      const cur = latest.current
      if (isEditableTarget(event.target)) {
        if (event.key === 'Escape' && event.target instanceof HTMLElement) {
          event.preventDefault()
          event.target.blur()
        }
        return
      }
      const key = event.key
      if (key === 'Escape' && cur.narrow && cur.mobileDetail) {
        event.preventDefault()
        cur.onBackMobile()
        return
      }
      if (!cur.items.length) return
      const index = cur.selectedItem
        ? cur.items.findIndex((entry) => inboxItemKey(entry) === inboxItemKey(cur.selectedItem!))
        : -1
      if ((key === 'ArrowDown' || key === 'ArrowUp') && isInteractiveArrowContainer(event.target)) return
      if (key === 'j' || key === 'J' || key === 'ArrowDown') {
        event.preventDefault()
        const next = cur.items[Math.min(cur.items.length - 1, Math.max(0, index + 1))]
        if (next) cur.onSelectKey(inboxItemKey(next))
        return
      }
      if (key === 'k' || key === 'K' || key === 'ArrowUp') {
        event.preventDefault()
        const prev = cur.items[Math.max(0, index <= 0 ? 0 : index - 1)]
        if (prev) cur.onSelectKey(inboxItemKey(prev))
        return
      }
      const active = cur.selectedItem
      if (!active || cur.busy) return
      if (
        cur.tab === 'open' &&
        /^[1-9]$/.test(key) &&
        (!cur.narrow || cur.mobileDetail) &&
        cur.onPickOption?.(Number(key) - 1)
      ) {
        event.preventDefault()
        return
      }
      if ((key === 'l' || key === 'L') && cur.tab === 'open' && active.actions.includes('snooze')) {
        event.preventDefault()
        cur.onSnooze(active)
        return
      }
      if (key === 'r' || key === 'R' || key === '/') {
        const input = cur.replyRef.current ?? cur.noteContainerRef.current?.querySelector('input') ?? null
        if (input) {
          event.preventDefault()
          input.focus()
        }
        return
      }
      if (key === 'Enter' && !isInteractiveControl(event.target)) {
        event.preventDefault()
        cur.onPrimary(active)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
