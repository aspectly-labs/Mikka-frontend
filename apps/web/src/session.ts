import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query'
import { ApiError, type Account } from '@mikka/client'

export function createSessionClient() {
  function checkSession(error: unknown) {
    if (
      error instanceof ApiError &&
      error.status === 401 &&
      !error.sessionActive &&
      client.getQueryData(['account'])
    ) {
      void client.cancelQueries({ queryKey: ['account'] })
      client.setQueryData(['account'], null)
    }
  }
  const client = new QueryClient({
    queryCache: new QueryCache({ onError: checkSession }),
    mutationCache: new MutationCache({ onError: checkSession }),
    defaultOptions: {
      queries: { retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500) },
    },
  })
  let previous: Account | null | undefined
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success' || event.query.queryKey[0] !== 'account')
      return
    // Account reads also resolve to null when the browser session expires.
    const account = client.getQueryData<Account | null>(['account'])
    if (
      previous &&
      (previous.currentAccountId !== account?.currentAccountId ||
        previous.workspace.id !== account.workspace.id)
    ) {
      client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'account' })
      client.getMutationCache().clear()
    }
    previous = account
  })
  return client
}
