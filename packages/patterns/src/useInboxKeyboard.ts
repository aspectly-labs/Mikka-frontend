import { useEffect, useRef, type RefObject } from 'react'
import type { InboxItem } from '@mikka/client'
import { inboxItemKey } from './FactoryProjection'
import type { MasterTab } from './InboxListPane'

function hasOpenOverlay(): boolean {
  // UI SDK can keep a dismissed picker mounted for typeahead.
  return Boolean(
    document.querySelector(
      ':is(dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([hidden], [data-closed])',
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
}) {
  const latest = useRef(opts)
  latest.current = opts
  useEffect(() => {
    // Submitting a decision disables its focused button. Keep keyboard focus
    // on that decision instead of dropping subsequent keystrokes on the page.
    function onFocusOut({ target, relatedTarget }: FocusEvent) {
      if (!relatedTarget && target instanceof HTMLButtonElement && target.disabled)
        target.closest<HTMLElement>('[data-slot="inbox-detail"]')?.focus({ preventScroll: true })
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing)
        return
      const { target, key } = event
      if (!(target instanceof HTMLElement)) return
      const pane = target.closest<HTMLElement>('[data-slot="inbox-list-pane"], [data-slot="inbox-detail"]')
      // Mobile navigation can unmount the focused row. Only Escape works without Inbox focus.
      if (!pane && !(key === 'Escape' && target === document.body)) return
      if (document.documentElement.dataset.recordingShortcut === 'true' || hasOpenOverlay()) return
      const cur = latest.current
      if (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]')) {
        if (key === 'Escape') {
          event.preventDefault()
          pane?.focus()
        }
        return
      }
      if (key === 'Escape' && cur.narrow && cur.mobileDetail) {
        event.preventDefault()
        cur.onBackMobile()
        return
      }
      if (
        !pane ||
        !cur.items.length ||
        target.closest('[role="radiogroup"], [role="combobox"], [role="tablist"], [aria-haspopup], nav')
      )
        return
      const forward = key === 'j' || key === 'J' || key === 'ArrowDown'
      if (forward || key === 'k' || key === 'K' || key === 'ArrowUp') {
        event.preventDefault()
        const index = cur.selectedItem ? cur.items.indexOf(cur.selectedItem) : -1
        const next = Math.max(0, Math.min(cur.items.length - 1, index + (forward ? 1 : -1)))
        cur.onSelectKey(inboxItemKey(cur.items[next]))
        const row = pane
          .closest('[data-slot="inbox-layout"]')
          ?.querySelectorAll<HTMLElement>('[data-slot="inbox-item"] button')[next]
        const focusTarget = row ?? pane
        focusTarget.focus()
        return
      }
      const active = cur.selectedItem
      if (!active || cur.busy || event.repeat || (cur.narrow && !cur.mobileDetail)) return
      if (cur.tab === 'open' && /^[1-9]$/.test(key) && cur.onPickOption?.(Number(key) - 1)) {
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
    }
    window.addEventListener('focusout', onFocusOut)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
