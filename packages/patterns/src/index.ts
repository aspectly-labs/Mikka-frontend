import { lazy } from 'react'
export const PasswordRecovery = lazy(() => import('./PasswordRecovery'))
export const SharedThread = lazy(() => import('./SharedThread'))
export const SharedArtifact = lazy(() =>
  import('./ArtifactDetailDrawer').then((m) => ({ default: m.SharedArtifact })),
)
export { ApplicationShell } from './ApplicationShell'
