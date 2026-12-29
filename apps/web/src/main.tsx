import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createRouter, createRootRoute, createRoute, RouterProvider } from '@tanstack/react-router'
import { createSessionClient } from './session'
import {
  ApplicationShell,
  ArtifactWindow,
  LanguageProvider,
  PasswordRecovery,
  SharedArtifact,
  SharedThread,
} from '@mikka/patterns'
import '@fontsource-variable/inter/wght.css'
import '@mikka/ui/workspace.css'

const client = createSessionClient()
const root = createRootRoute({
  validateSearch: (params): { view?: string; section?: string; worker?: string } => {
    return {
      ...(typeof params.view === 'string' ? { view: params.view } : {}),
      ...(typeof params.section === 'string' ? { section: params.section } : {}),
      ...(params.section === 'workers' && typeof params.worker === 'string' ? { worker: params.worker } : {}),
    }
  },
})
const app = createRoute({ getParentRoute: () => root, id: 'app', component: ApplicationShell })
const page = <Path extends string>(path: Path) => createRoute({ getParentRoute: () => app, path })
const preview = createRoute({
  getParentRoute: () => root,
  path: '/preview/artifacts/$artifactId/versions/$version/frame',
  component: () => {
    const { artifactId, version } = preview.useParams()
    return <ArtifactWindow artifactId={artifactId} version={version} />
  },
})
const share = createRoute({
  getParentRoute: () => root,
  path: '/a/$token',
  component: () => <SharedArtifact token={share.useParams().token} />,
})
const sharedThread = createRoute({
  getParentRoute: () => root,
  path: '/threads/shared/$token',
  component: () => <SharedThread token={sharedThread.useParams().token} />,
})
const routeTree = root.addChildren([
  createRoute({ getParentRoute: () => root, path: '/forgot-password', component: PasswordRecovery }),
  createRoute({
    getParentRoute: () => root,
    path: '/reset-password',
    component: () => <PasswordRecovery reset />,
  }),
  createRoute({
    getParentRoute: () => root,
    path: '/verify-email',
    component: () => <PasswordRecovery verificationFailed />,
  }),
  preview,
  sharedThread,
  share,
  app.addChildren([
    page('/'),
    page('/settings'),
    page('/sign-in'),
    page('/device'),
    page('/oauth/consent'),
    page('/sign-up'),
    page('/invite/$token'),
    page('/organization-invite/$token'),
    page('/$slug'),
    page('/w/$slug'),
  ]),
])
const container = document.getElementById('root')!
const router = createRouter({ routeTree, basepath: container.dataset.base })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
createRoot(container).render(
  <StrictMode>
    <LanguageProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </LanguageProvider>
  </StrictMode>,
)
