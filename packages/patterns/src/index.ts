import { lazy } from 'react'
export const PasswordRecovery = lazy(() => import('./PasswordRecovery'))
export const SharedThread = lazy(() => import('./SharedThread'))
export const ArtifactWindow = lazy(() =>
  import('./ArtifactHtmlPreview').then((m) => ({ default: m.ArtifactWindow })),
)
export const SharedArtifact = lazy(() =>
  import('./ArtifactDetailDrawer').then((m) => ({ default: m.SharedArtifact })),
)
export { ApplicationShell } from './ApplicationShell'
export { LanguageProvider } from './Language'
export { WorkAreaTabs } from './WorkAreaTabs'
export {
  CodeViewer,
  CsvTableViewer,
  DocumentViewer,
  FileTreeView,
  ImageViewer,
  WorkAreaViewers,
} from './WorkAreaViewers'
