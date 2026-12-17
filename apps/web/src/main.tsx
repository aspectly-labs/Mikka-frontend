import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, createRootRoute, RouterProvider } from '@tanstack/react-router'
import { createSessionClient } from './session'
import { ApplicationShell } from '@mikka/patterns'
import '@fontsource-variable/inter/wght.css'
import '@mikka/ui/workspace.css'

const client = createSessionClient()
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
