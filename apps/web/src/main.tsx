import { StrictMode, useLayoutEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createRouter,
  createRootRoute,
  createRoute,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router'
import { createSessionBoundary, createSessionHistory } from './session'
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

function SessionRoot() {
  const { client, revision, switching } = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const { state, href } = useLocation()
  const key = state.__TSR_key
  const expired = href !== '/' && visits.expired(key)
  useLayoutEffect(() => {
    if (key && !switching && !expired) visits.remember(key)
  }, [key, switching, expired])
  return (
    <QueryClientProvider key={revision} client={client}>
      <LanguageProvider>
        {!switching && (expired ? <Navigate to="/" search={{}} replace /> : <Outlet />)}
      </LanguageProvider>
    </QueryClientProvider>
  )
}

const root = createRootRoute({
  component: SessionRoot,
  validateSearch: (params): { factory?: string; view?: string; section?: string; worker?: string } => {
    return {
      ...(typeof params.factory === 'string' ? { factory: params.factory } : {}),
      ...(typeof params.view === 'string' ? { view: params.view } : {}),
      ...(typeof params.section === 'string' ? { section: params.section } : {}),
      ...(params.section === 'workers' && typeof params.worker === 'string' ? { worker: params.worker } : {}),
    }
  },
})
function enterScope(scope: string, signal: AbortSignal) {
  return visits.enter(scope, signal, session.change)
}

const app = createRoute({
  getParentRoute: () => root,
  id: 'app',
  component: () => <ApplicationShell enterScope={enterScope} />,
})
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
// A document revived by Back can contain a previous account's entire UI.
window.addEventListener('pagehide', (event) => {
  if (event.persisted) container.hidden = true
})
window.addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload()
})
const router = createRouter({ routeTree, basepath: container.dataset.base, scrollRestoration: true })
const visits = createSessionHistory(() => router.state.location.state.__TSR_key)
const session = createSessionBoundary(() => {
  visits.retire()
  return router.navigate({ to: '/', search: {}, replace: true })
})
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
