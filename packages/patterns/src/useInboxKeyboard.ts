import { useEffect, useRef } from 'react'
import type { InboxItem } from '@mikka/client'
import { inboxItemKey } from './FactoryProjection'
import { shortcutIsReserved } from './shortcutGuards'

export function useInboxKeyboard(opts: {
  items: InboxItem[]
  selectedItem: InboxItem | null
  narrow: boolean
  mobileDetail: boolean
  onSelectKey: (key: string) => void
  onBackMobile: () => void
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
      if (shortcutIsReserved()) return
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
        (key.startsWith('Arrow') && target.matches('[data-slot="specification-preview"]')) ||
        target.closest('[role="radiogroup"], [role="combobox"], [role="tablist"], [aria-haspopup], nav')
      )
        return
      const layout = pane.closest('[data-slot="inbox-layout"]')
      const forward = key === 'j' || key === 'J' || key === 'ArrowDown'
      if (forward || key === 'k' || key === 'K' || key === 'ArrowUp') {
        const index = cur.selectedItem ? cur.items.indexOf(cur.selectedItem) : -1
        const next = Math.max(0, Math.min(cur.items.length - 1, index + (forward ? 1 : -1)))
        if (next === index) return
        event.preventDefault()
        cur.onSelectKey(inboxItemKey(cur.items[next]))
        const row = layout?.querySelectorAll<HTMLElement>('[data-slot="inbox-item"] button')[next]
        const focusTarget = row ?? pane
        focusTarget.focus()
        return
      }
      // Use the rendered decision's enabled controls, including their live busy and stale states.
      if (event.repeat || !/^[1-9lr/]$/i.test(key)) return
      const control = layout?.querySelector<HTMLElement>(
        `[data-slot="inbox-detail"] [aria-keyshortcuts~="${key}" i]:enabled`,
      )
      if (!control) return
      event.preventDefault()
      if (control instanceof HTMLButtonElement) control.click()
      else control.focus()
    }
    window.addEventListener('focusout', onFocusOut)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])
}
