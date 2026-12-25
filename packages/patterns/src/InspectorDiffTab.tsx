import { useEffect, useState } from 'react'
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
  onLayoutChange,
  source,
}: {
  files: ParsedDiffFile[]
  diffView?: DiffView
  onLayoutChange?: (next: DiffView) => void
  source?: 'checkpoint' | 'prose'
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
    <DiffViewPresentation
      files={files}
      layout={layout}
      source={source}
      onLayoutChange={(next) => {
        setLocalLayout(next)
        onLayoutChange?.(next)
      }}
    />
  )
}

export function InspectorDiffTab({
  owned,
  changesData,
  changesError,
  changesLoading,
  refetchChanges,
  checkpointDiffs,
  threadDiffs,
  diffView,
}: {
  owned: boolean
  changesData: ThreadChangesResult | undefined
  changesError: unknown
  changesLoading: boolean
  refetchChanges: () => void
  checkpointDiffs: ParsedDiffFile[]
  threadDiffs: ParsedDiffFile[]
  diffView?: DiffView
}) {
  return (
    <div data-slot="inspector-diff" className="flex flex-col gap-3">
      {owned && <Notice error={changesError} retry={refetchChanges} />}
      {owned && !changesError && changesData?.state === 'ready' ? (
        <DiffViewSection files={checkpointDiffs} diffView={diffView} source="checkpoint" />
      ) : owned && !changesError && changesData?.state === 'tooLarge' ? (
        <div
          data-slot="diff-too-large"
          role="status"
          className="flex flex-col gap-1.5 rounded-lg border bg-card p-4 text-xs text-foreground"
        >
          <p className="font-medium">代码变更过大，请在 PR 中查看完整 Diff</p>
          <p className="text-muted-foreground">
            当前检查点超出单页预览上限，可在「总览」标签页打开关联 PR 查看。
          </p>
        </div>
      ) : (
        <>
          {owned && changesLoading && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取代码变更…
            </p>
          )}
          {threadDiffs.length > 0 ? (
            <DiffViewSection files={threadDiffs} diffView={diffView} source="prose" />
          ) : (
            !(owned && changesLoading) &&
            !(owned && changesError) && (
              <div
                data-slot="diff-empty"
                className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
              >
                当前线程暂无代码变更
              </div>
            )
          )}
        </>
      )}
    </div>
  )
}
