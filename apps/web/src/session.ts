import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query'
import { ApiError, onSessionChanged, selectedWebServer, type Account } from '@mikka/client'

// History indices restart at zero in each document. Only a router key
// identifies a visit when a tab reloads or follows a new link.
export function createSessionHistory(current: () => string | undefined) {
  const slot = 'mikka:history'
  let saved: string | undefined
  const visits = new Map<string, boolean>()
  try {
    const [scope, entries] = JSON.parse(sessionStorage.getItem(slot) ?? '[]')
    // An open tab can still contain visits recorded by index. Keep their
    // original router keys so an upgrade cannot reclassify a private URL.
    for (const [key, value] of entries ?? []) {
      if (typeof key === 'number') visits.set(value.key, Boolean(value.retired))
      else visits.set(key, value)
    }
    saved = scope
  } catch {
    // boundary-fallback: sessionStorage can be blocked or contain invalid JSON
  }
  let restoring = visits.has(current() ?? '')
  function save() {
    try {
      sessionStorage.setItem(slot, JSON.stringify([saved, [...visits]]))
    } catch {
      // boundary-fallback: blocked or full storage still permits in-memory protection
    }
  }
  function retire(keep?: string) {
    for (const key of visits.keys()) if (key !== keep) visits.set(key, true)
  }
  return {
    async enter(scope: string, signal: AbortSignal, change: () => void) {
      const destination = current()
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope))
      signal.throwIfAborted()
      const next = btoa(String.fromCharCode(...new Uint8Array(digest)))
      const replay = restoring
      restoring = false
      if (saved === next) return
      if (saved) {
        if (replay || destination !== current()) return change()
        // A fresh link or confirmed workspace switch keeps only its own destination.
        retire(destination)
      }
      saved = next
      save()
    },
    expired(key?: string) {
      return key && visits.get(key)
    },
    remember(key: string) {
      if (visits.has(key)) return
      visits.set(key, false)
      save()
    },
    retire() {
      saved = undefined
      retire()
      save()
    },
  }
}

export function createSessionClient(identityChanged?: () => void) {
  let principal: string | undefined
  let workspace: string | undefined
  let expiredWorkspace: string | undefined
  function checkSession(error: unknown) {
    const rejected =
      error instanceof ApiError &&
      (error.code === 'web_connection_session_changed' || error.code === 'desktop_session_changed')
    if ((ApiError.isSessionExpired(error) || rejected) && client.getQueryData(['account'])) {
      expiredWorkspace = workspace
      void client.cancelQueries({ queryKey: ['account'] })
      client.setQueryData(['account'], null)
    }
  }
  const client = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (client.getQueryCache().get(query.queryHash) === query) checkSession(error)
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        const active = client
          .getMutationCache()
          .getAll()
          .some((item) => item.mutationId === mutation.mutationId)
        if (active) checkSession(error)
      },
    }),
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500),
      },
    },
  })
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryKey[0] !== 'account')
      return
    const account = client.getQueryData<Account | null>(['account'])
    const next = account && JSON.stringify([selectedWebServer(), account.currentAccountId])
    // api.account maps a 401 to null. The manual clear at sign-in must preserve
    // that scope, while a confirmed workspace link can keep its destination.
    if (!account && workspace && !event.action.manual) expiredWorkspace = workspace
    const previous = account ? (workspace ?? expiredWorkspace) : workspace
    if ((principal && next && principal !== next) || (previous && previous !== account?.workspace.id)) {
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'account' })
      client.getMutationCache().clear()
      // A cookie may have changed in another window, without a transport event.
      if (account) identityChanged?.()
    }
    if (next) {
      principal = next
      expiredWorkspace = undefined
    }
    workspace = account?.workspace.id
  })
  return client
}

// A completed mutation can still run its callbacks after a cache clear. Give
// each transport session its own client and retire it before routing home.
export function createSessionBoundary(goHome: () => Promise<void>) {
  let revision = 0
  const scopedClient = (id: number) =>
    createSessionClient(() => {
      if (id === revision) change()
    })
  let snapshot = { client: scopedClient(revision), revision, switching: false }
  const listeners = new Set<() => void>()
  function publish() {
    for (const notify of listeners) notify()
  }
  function change() {
    const next = ++revision
    const old = snapshot.client
    snapshot = { client: scopedClient(next), revision: next, switching: true }
    old.clear()
    publish()
    void goHome().then(() => {
      if (next !== revision) return
      snapshot = { ...snapshot, switching: false }
      publish()
    })
  }
  let unsubscribe: (() => void) | undefined
  return {
    change,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      if (listeners.size === 1) unsubscribe = onSessionChanged(change)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) unsubscribe?.()
      }
    },
  }
}
