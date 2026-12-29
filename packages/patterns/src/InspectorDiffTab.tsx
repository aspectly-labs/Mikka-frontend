import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThreadChangesResult } from '@mikka/client'
import { Notice, type DiffView } from './controls'
import { DiffViewPresentation, type ParsedDiffFile } from './DiffViewer'

type DiffViewRoot = { dataset?: { diffView?: string }; getAttribute?: (name: string) => string | null }

export function readDocumentDiffView(root?: DiffViewRoot | null): DiffView {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null)
  const raw = target?.dataset?.diffView ?? target?.getAttribute?.('data-diff-view')
  return raw === 'split' ? 'split' : 'unified'
}

export function observeDiffView(onChange: (next: DiffView) => void, root?: HTMLElement | null): () => void {
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : null)
  if (!target) return () => {}
  onChange(readDocumentDiffView(target))
  if (typeof MutationObserver === 'undefined') return () => {}
  const observer = new MutationObserver(() => onChange(readDocumentDiffView(target)))
  observer.observe(target, { attributes: true, attributeFilter: ['data-diff-view'] })
  return () => observer.disconnect()
}

export function useDiffView(override?: DiffView): DiffView {
  const [observed, setObserved] = useState<DiffView>(() => override ?? readDocumentDiffView())
  useEffect(() => (override ? undefined : observeDiffView(setObserved)), [override])
  return override ?? observed
}

export function DiffViewSection({
  files,
  diffView,
  source,
}: {
  files: ParsedDiffFile[]
  diffView?: DiffView
  source?: 'checkpoint' | 'discussion'
}) {
  const baseLayout = useDiffView(diffView)
  const [localLayout, setLocalLayout] = useState<DiffView | null>(null)
  const [prevBase, setPrevBase] = useState(baseLayout)
  if (baseLayout !== prevBase) {
    setPrevBase(baseLayout)
    setLocalLayout(null)
  }
  const layout = localLayout ?? baseLayout
  return (
    <DiffViewPresentation files={files} layout={layout} source={source} onLayoutChange={setLocalLayout} />
  )
}

export function InspectorDiffTab({
  owned,
  changesData,
  changesError,
  changesLoading,
  refetchChanges,
  checkpointDiffs,
}: {
  owned: boolean
  changesData: ThreadChangesResult | undefined
  changesError: unknown
  changesLoading: boolean
  refetchChanges: () => void
  checkpointDiffs: ParsedDiffFile[]
}) {
  const { t } = useTranslation('inspector')
  return (
    <div data-slot="inspector-diff" className="flex flex-col gap-3">
      {owned && <Notice error={changesError} retry={refetchChanges} />}
      {owned && changesLoading && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading changes…')}
        </p>
      )}
      {owned && !changesError && changesData?.state === 'ready' && (
        <DiffViewSection files={checkpointDiffs} source="checkpoint" />
      )}
      {owned && !changesError && changesData?.state === 'tooLarge' && (
        <div
          data-slot="diff-too-large"
          role="status"
          className="flex flex-col gap-1.5 rounded-lg border bg-card p-4 text-xs text-foreground"
        >
          {t('These changes are too large to preview.', { ns: 'threads' })}
        </div>
      )}
      {(!owned || (!changesError && changesData?.state === 'none')) && (
        <div
          data-slot="diff-empty"
          className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
        >
          {owned ? t('No checkpoint changes') : t('Only the thread owner can view workspace changes.')}
        </div>
      )}
    </div>
  )
}
