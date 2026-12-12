import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider, QueryCache, MutationCache } from '@tanstack/react-query'
import { createRouter, createRootRoute, RouterProvider } from '@tanstack/react-router'
import { ApiError } from '@mikka/client'
import { ApplicationShell } from '@mikka/patterns'
import '@fontsource-variable/inter/wght.css'
import '@mikka/ui/workspace.css'

function checkSession(error: unknown) {
  if (error instanceof ApiError && error.status === 401 && client.getQueryData(['account'])) {
    client.setQueryData(['account'], null)
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'account' })
    client.getMutationCache().clear()
  }
}
const client = new QueryClient({
  queryCache: new QueryCache({ onError: checkSession }),
  mutationCache: new MutationCache({ onError: checkSession }),
  defaultOptions: {
    queries: { retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500) },
  },
})
const root = createRootRoute({
  validateSearch: (params) => ({ view: typeof params.view === 'string' ? params.view : undefined }),
  component: ApplicationShell,
})
const router = createRouter({ routeTree: root })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
