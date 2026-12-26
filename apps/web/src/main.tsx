import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, createRootRoute, createRoute, RouterProvider } from '@tanstack/react-router'
import { createSessionClient } from './session'
import { ApplicationShell } from '@mikka/patterns'
import '@fontsource-variable/inter/wght.css'
import '@mikka/ui/workspace.css'

const client = createSessionClient()
const root = createRootRoute({
  validateSearch: (params): { view?: string; section?: string } => {
    if (params.section === 'plugins' && params.app === 'github')
      return { view: 'settings', section: 'integrations' }
    return {
      ...(typeof params.view === 'string' ? { view: params.view } : {}),
      ...(typeof params.section === 'string' ? { section: params.section } : {}),
    }
  },
  component: ApplicationShell,
})
const paths = [
  '/',
  '/settings',
  '/sign-in',
  '/sign-up',
  '/invite/$token',
  '/organization-invite/$token',
  '/$slug',
  '/w/$slug',
] as const
const routeTree = root.addChildren(paths.map((path) => createRoute({ getParentRoute: () => root, path })))
const container = document.getElementById('root')!
const router = createRouter({ routeTree, basepath: container.dataset.base })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
