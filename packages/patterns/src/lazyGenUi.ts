import { lazy } from 'react'

const load = () => import('./genuiBundle').then((b) => b.initGenUiBundle().then(() => b))

export const LazyRichHtmlPreview = lazy(() => load().then((b) => ({ default: b.RichHtmlPreview })))
export const LazyStructuredCard = lazy(() => load().then((b) => ({ default: b.StructuredCardEntry })))
