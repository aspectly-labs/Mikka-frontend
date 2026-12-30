import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query'
import { ApiError, onSessionChanged, selectedWebServer, type Account } from '@mikka/client'

export function createSessionClient(identityChanged?: () => void) {
  function checkSession(error: unknown) {
    const rejected =
      error instanceof ApiError &&
      (error.code === 'web_connection_session_changed' || error.code === 'desktop_session_changed')
    if ((ApiError.isSessionExpired(error) || rejected) && client.getQueryData(['account'])) {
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
      queries: { retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500) },
    },
  })
  let principal: string | undefined
  let workspace: string | undefined
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryKey[0] !== 'account')
      return
    const account = client.getQueryData<Account | null>(['account'])
    const next = account && JSON.stringify([selectedWebServer(), account.currentAccountId])
    if ((principal && next && principal !== next) || (workspace && workspace !== account?.workspace.id)) {
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'account' })
      client.getMutationCache().clear()
      // A cookie may have changed in another window, without a transport event.
      if (account) identityChanged?.()
    }
    // An expired cookie can be followed by a different login without a transport event.
    // A confirmed workspace link may clear the account and resume under the same owner.
    if (next) principal = next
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
