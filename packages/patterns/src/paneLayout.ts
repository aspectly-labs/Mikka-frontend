export type PaneGroup = { tabs: string[]; active: string }
export type PaneLayout = {
  main: PaneGroup
  side: PaneGroup
  visible: boolean
  focus: 'main' | 'side'
  order: string[]
}
export type FocusTarget = { id: string; close: boolean }

export function restorePaneLayout(key: string, owner: string): PaneLayout {
  function valid(group: PaneGroup, anchor: string) {
    return (
      Array.isArray(group.tabs) &&
      group.tabs.includes(group.active) &&
      new Set(group.tabs).size === group.tabs.length &&
      group.tabs.every(
        (id) =>
          typeof id === 'string' &&
          id !== owner &&
          (id === anchor ||
            (anchor === 'chat' && id === 'main-tools') ||
            /^(threads|pulls|environments|thread:[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(id)),
      )
    )
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (
      saved &&
      valid(saved.main, 'chat') &&
      saved.main.tabs.includes('chat') &&
      valid(saved.side, 'tools') &&
      typeof saved.visible === 'boolean' &&
      ['main', 'side'].includes(saved.focus) &&
      !saved.main.tabs.some((id: string) => saved.side.tabs.includes(id))
    ) {
      const tabs = [...saved.main.tabs, ...saved.side.tabs]
      const order = [...new Set([...(Array.isArray(saved.order) ? saved.order : []), ...tabs])].filter((id) =>
        tabs.includes(id),
      )
      return { ...saved, order }
    }
  } catch {
    // boundary-fallback: browser sessionStorage may be blocked or contain corrupt layout JSON
  }
  return {
    main: { tabs: ['chat'], active: 'chat' },
    side: { tabs: ['tools'], active: 'tools' },
    visible: matchMedia('(min-width: 1360px)').matches,
    focus: 'main',
    order: ['chat', 'tools'],
  }
}

function weave(order: string[], owned: string[], next: string[]) {
  const queue = [...next]
  const woven = order.flatMap((id) => {
    if (!owned.includes(id)) return [id]
    const replacement = queue.shift()
    return replacement ? [replacement] : []
  })
  return [...woven, ...queue]
}

export function insertTab(order: string[], target: string, owned: string[]) {
  const at = order.findLastIndex((id) => owned.includes(id))
  if (at < 0) return [...order, target]
  return [...order.slice(0, at + 1), target, ...order.slice(at + 1)]
}

export function activatePaneTab(
  layout: PaneLayout,
  owner: string,
  group: 'main' | 'side',
  id: string,
): PaneLayout {
  const target = id === owner ? 'chat' : id
  const place = layout.main.tabs.includes(target)
    ? 'main'
    : layout.side.tabs.includes(target)
      ? 'side'
      : group
  const owned = layout[place].tabs
  return {
    ...layout,
    order: layout.order.includes(target) ? layout.order : insertTab(layout.order, target, owned),
    [place]: { tabs: owned.includes(target) ? owned : [...owned, target], active: target },
    visible: layout.visible || place === 'side',
    focus: place,
  }
}

export function replacePaneTabs(
  layout: PaneLayout,
  place: 'main' | 'side',
  merged: boolean,
  tabs: string[],
  active: string,
): PaneLayout {
  const group = layout[place]
  if (!merged) {
    const reordered = tabs.length === group.tabs.length
    return {
      ...layout,
      order: reordered
        ? weave(layout.order, group.tabs, tabs)
        : layout.order.filter((tab) => !group.tabs.includes(tab) || tabs.includes(tab)),
      [place]: { tabs, active },
      focus: place,
    }
  }
  function remaining(old: PaneGroup) {
    const kept = tabs.filter((tab) => old.tabs.includes(tab))
    const fallback = kept.includes(old.active) ? old.active : kept[0]
    return { tabs: kept, active: kept.includes(active) ? active : fallback }
  }
  const next = remaining(layout.side)
  return {
    main: remaining(layout.main),
    side: next.tabs.length ? next : { tabs: ['tools'], active: 'tools' },
    visible: !!next.tabs.length,
    focus: next.tabs.includes(active) ? 'side' : 'main',
    order: tabs,
  }
}

export function focusedControl(): FocusTarget | null {
  const active = document.activeElement
  if (!(active instanceof HTMLElement)) return null
  const tab = active.closest('[data-tab]')
  if (tab) {
    // The select button is first; a second button is the close control.
    const buttons = tab.querySelectorAll('button')
    return {
      id: tab.getAttribute('data-tab') ?? '',
      close: buttons.length > 1 && active === buttons[buttons.length - 1],
    }
  }
  return active.closest('[data-context-toggle]') ? { id: 'toggle', close: false } : null
}

function control(target: FocusTarget) {
  if (target.id === 'toggle') return document.querySelector<HTMLElement>('[data-context-toggle] button')
  const buttons = document.querySelector(`[data-tab="${target.id}"]`)?.querySelectorAll<HTMLElement>('button')
  if (!buttons?.length) return null
  if (target.close && buttons.length > 1) return buttons[buttons.length - 1]
  return buttons[0]
}

export function focusControl(target: FocusTarget, fallback: string) {
  requestAnimationFrame(() => (control(target) ?? control({ id: fallback, close: false }))?.focus())
}
