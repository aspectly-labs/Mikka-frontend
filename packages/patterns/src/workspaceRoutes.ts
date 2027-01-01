import { useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router'
import type { Draft } from './Composer'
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

export function isBlankDraft(view: string, draft: Draft | undefined, factoryId?: string) {
  return (
    isDraft(view) &&
    (draft?.factoryId ?? null) === (factoryId ?? null) &&
    !draft?.text &&
    !draft?.attachments?.length &&
    !draft?.pendingStart
  )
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

// These destinations exist only in this window. A reload or copied link
// starts with the route itself, with no tabs from another window.
export function useTabLocations(active: string, search: Search, factory?: string) {
  const visits = useRef(new Map<string, Tab>())
  const { state } = useLocation()
  const navigate = useNavigate()
  useLayoutEffect(() => {
    if (!factory) return
    const route = workspaceRoute(active, factory, search)
    visits.current.set(factory + ':' + active, { search: route, state: state.page })
  }, [factory, active, search, state.page])
  async function visit(view: string, replace = false) {
    if (!factory || (view === active && !replace)) return
    const tab = visits.current.get(factory + ':' + view)
    await navigate({
      to: '/',
      search: tab?.search ?? workspaceRoute(view, factory),
      state: { page: tab?.state },
      replace,
    })
  }
  return { visit, entry: state.__TSR_key }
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
