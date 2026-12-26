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
const indexRoute = createRoute({ getParentRoute: () => root, path: '/' })
const settingsRoute = createRoute({ getParentRoute: () => root, path: '/settings' })
const signIn = createRoute({ getParentRoute: () => root, path: '/sign-in' })
const signUp = createRoute({ getParentRoute: () => root, path: '/sign-up' })
const invite = createRoute({ getParentRoute: () => root, path: '/invite/$token' })
const organizationInvite = createRoute({ getParentRoute: () => root, path: '/organization-invite/$token' })
const routeTree = root.addChildren([indexRoute, settingsRoute, signIn, signUp, invite, organizationInvite])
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
