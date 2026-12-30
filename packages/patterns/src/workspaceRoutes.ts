import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import { linkId } from './viewNavigation'

type Search = Record<string, unknown>
type Route = {
  view: string
  factory?: string
  section?: string
  worker?: string
  issue?: string
  automation?: string
}
type PageState = { owner: string; data: Record<string, unknown> }
type Tab = { search: Route; state?: PageState }

declare module '@tanstack/react-router' {
  interface HistoryState {
    page?: PageState
    overlay?: string
  }
}

export function isDraft(view: string) {
  return view === 'new' || view.startsWith('new:')
}

// Bot and work thread links identify their scope on the server. Directory,
// Inbox, settings and draft links need the exact Factory (or global Home).
export function carriesFactory(view: string) {
  return view !== 'home' && !view.startsWith('bot:') && !view.startsWith('thread:')
}
export function workspaceRoute(view: string, factory?: string, detail: Search = {}): Route {
  const route: Route = { view }
  if (factory && carriesFactory(view)) route.factory = factory
  if (view === 'settings' && typeof detail.section === 'string') {
    route.section = detail.section
    if (detail.section === 'workers' && typeof detail.worker === 'string') route.worker = detail.worker
  }
  if (view.startsWith('thread:') && detail.section === 'pulls') route.section = 'pulls'
  if (view === 'tasks' && linkId(detail.issue)) route.issue = linkId(detail.issue)
  if (view === 'automations' && linkId(detail.automation)) route.automation = linkId(detail.automation)
  return route
}

export function selectedScope(value: unknown) {
  if (value === undefined || value === 'home') return value
  return linkId(value) ?? 'unavailable'
}

// Persist only navigable IDs in tab storage. Search text, list selection and
// scroll positions belong to the browser history entry that owns them.
export function useTabLocations(
  scope: string,
  active: string,
  search: Search,
  initial?: Record<string, Search>,
) {
  const visits = useRef(new Map<string, Tab>())
  const page = useLocation({ select: (l) => l.state.page })
  const navigate = useNavigate()
  const router = useRouter()
  useLayoutEffect(() => {
    const factory = selectedScope(search.factory)
    visits.current.set(active, { search: workspaceRoute(active, factory, search), state: page })
  }, [active, search, page])
  function destination(view: string, factory?: string): Tab {
    const target = visits.current.get(view)
    if (target) return target
    const stored = initial?.[view]
    return { search: workspaceRoute(view, selectedScope(stored?.factory) ?? factory, stored) }
  }
  function snapshot(tabs: string[]) {
    return Object.fromEntries(tabs.filter(carriesFactory).map((view) => [view, destination(view).search]))
  }
  async function visit(view: string, factory?: string, replace = false) {
    if (view === active && !replace) return
    const tab = destination(view, factory)
    await navigate({ to: '/', search: tab.search, state: { page: tab.state }, replace })
  }
  return { visit, snapshot, entry: router.state.location.state.__TSR_key, scope }
}

// Persist only serializable, non-authoritative presentation state. A restored
// selection must still be found in the current authenticated query result.
export function usePageState(owner: string) {
  const navigate = useNavigate()
  const router = useRouter()
  const page = useLocation({ select: (l) => l.state.page })
  const overlay = useLocation({ select: (l) => l.state.overlay })
  const data = page?.owner === owner ? page.data : {}
  const set = (changes: Record<string, unknown>, push = false) => {
    void navigate({
      to: '.',
      search: true,
      replace: !push,
      resetScroll: false,
      state: (prev) => ({
        ...prev,
        page: { owner, data: { ...data, ...changes } },
        overlay: push ? owner : prev.overlay,
      }),
    })
  }
  function close(changes: Record<string, unknown>) {
    if (overlay === owner) router.history.back()
    else set(changes)
  }
  return [data, set, close] as const
}
