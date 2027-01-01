import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import type { ThreadChangesResult } from '@mikka/client'
import { Button } from '@mikka/ui'
import { RotateCcw } from 'lucide-react'
import { useComposerOnline } from './Composer'
import { useConversationPane } from './conversationPaneContext'
import { threadQuery } from './conversationQueries'
import { Notice, type DiffView } from './controls'
import {
  DiffFileRevertModal,
  FileRevertUndoBanner,
  type AppliedFileRevert,
  type FileRevertTarget,
} from './DiffFileRevertModal'
import type { ParsedDiffFile } from './diffParsing'
import { filterDiffFiles, type DiffReviewDraftComment } from './diffReviewHelpers'
import { DiffReviewBatchBar, EMPTY_DIFF_REVIEW_DRAFT, type ActiveLineEditor } from './DiffReviewBatch'
import { observeDiffView, readDocumentDiffView, useDiffView } from './diffViewPreference'
import { DiffFileContent, DiffViewPresentation } from './DiffViewer'
import {
  createFileLineReview,
  diffFileDomId,
  DiffToolbar,
  useDiffReviewState,
  useExpandableDiffFiles,
  useLiveDiffWorkspace,
} from './InteractiveDiffHelpers'

export { observeDiffView, readDocumentDiffView, useDiffView }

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

function useSyncedDiffLayout() {
  const baseLayout = useDiffView()
  const [localLayout, setLocalLayout] = useState<DiffView | null>(null)
  const [prevBase, setPrevBase] = useState(baseLayout)
  if (baseLayout !== prevBase) {
    setPrevBase(baseLayout)
    setLocalLayout(null)
  }
  return { layout: localLayout ?? baseLayout, setLocalLayout }
}

function useDiffFilterAndOpenState(resolvedFiles: ParsedDiffFile[]) {
  const [filterQuery, setFilterQuery] = useState('')
  const [openByPath, setOpenByPath] = useState<Record<string, boolean>>({})
  const visibleFiles = useMemo(
    () => filterDiffFiles(resolvedFiles, filterQuery),
    [resolvedFiles, filterQuery],
  )
  const allExpanded = visibleFiles.every((file) => openByPath[file.path] !== false)
  const jumpToFile = (path: string) => {
    setFilterQuery('')
    setOpenByPath((prev) => ({ ...prev, [path]: true }))
    requestAnimationFrame(() => {
      document.getElementById(diffFileDomId(path))?.scrollIntoView({ block: 'start' })
    })
  }
  const toggleAll = () => {
    const nextOpen = !allExpanded
    const patch: Record<string, boolean> = {}
    for (const file of visibleFiles) patch[file.path] = nextOpen
    setOpenByPath((prev) => ({ ...prev, ...patch }))
  }
  return {
    filterQuery,
    setFilterQuery,
    openByPath,
    setOpenByPath,
    visibleFiles,
    allExpanded,
    jumpToFile,
    toggleAll,
  }
}

function InteractiveDiffFileContent({
  file,
  layout,
  threadId,
  liveRepo,
  snapshotId,
  comments,
  activeEditor,
  busy,
  expandingKey,
  onOpenEditor,
  onSaveComment,
  onDeleteComment,
  onCloseEditor,
  onExpandUnchanged,
  onRequestRevert,
}: {
  file: ParsedDiffFile
  layout: DiffView
  threadId?: string
  liveRepo: { runId: string; repoId: string; workspaceId: string } | null
  snapshotId?: string
  comments: readonly DiffReviewDraftComment[]
  activeEditor: ActiveLineEditor | null
  busy: boolean
  expandingKey: string | null
  onOpenEditor: (editor: ActiveLineEditor) => void
  onSaveComment: (editor: ActiveLineEditor, body: string) => void
  onDeleteComment: (id: string) => void
  onCloseEditor: () => void
  onExpandUnchanged: (file: ParsedDiffFile, hunkIndex: number, edge: 'before' | 'after') => void
  onRequestRevert: (target: FileRevertTarget) => void
}) {
  const { t } = useTranslation('inspector')
  const fileActions =
    liveRepo && snapshotId ? (
      <Button
        variant="ghost"
        aria-label={t('Revert file')}
        onClick={() => onRequestRevert({ ...liveRepo, snapshotId, path: file.path })}
      >
        <RotateCcw aria-hidden="true" />
        <span>{t('Revert file')}</span>
      </Button>
    ) : undefined
  return (
    <DiffFileContent
      file={file}
      layout={layout}
      review={
        threadId
          ? createFileLineReview({
              file,
              comments,
              activeEditor,
              busy,
              onOpenEditor,
              onSaveComment,
              onDeleteComment,
              onCloseEditor,
              t,
            })
          : undefined
      }
      fileActions={fileActions}
      onExpandUnchanged={
        liveRepo && !file.binary && file.status !== 'deleted'
          ? (hunkIndex, edge) => onExpandUnchanged(file, hunkIndex, edge)
          : undefined
      }
      expandingGapKey={
        expandingKey?.startsWith(file.path + ':') ? expandingKey.slice(file.path.length + 1) : null
      }
    />
  )
}

function useCheckpointDiffActions(files: ParsedDiffFile[], refetchChanges: () => void) {
  const pane = useConversationPane()
  const cache = useQueryClient()
  const history = useQuery({ ...threadQuery(pane.scope ?? '', pane.threadId), enabled: false }).data
  const { latestRunId, liveRepo, revertibleMap } = useLiveDiffWorkspace(pane.scope, pane.workspaceId, history)
  const review = useDiffReviewState(pane.scope, pane.threadId, pane.account, history)
  const expanded = useExpandableDiffFiles(files, liveRepo)
  const view = useDiffFilterAndOpenState(expanded.resolvedFiles)
  const [activeEditor, setActiveEditor] = useState<ActiveLineEditor | null>(null)
  const [revertTarget, setRevertTarget] = useState<FileRevertTarget | null>(null)
  const [appliedRevert, setAppliedRevert] = useState<AppliedFileRevert | null>(null)

  const refreshAfterGitMutation = () => {
    expanded.resetExpanded()
    refetchChanges()
    if (!pane.scope) return
    void cache.invalidateQueries({ queryKey: [pane.scope, 'threadGitStatus', latestRunId] })
    void cache.invalidateQueries({ queryKey: [pane.scope, 'workspaceWorkingDiff', liveRepo?.runId] })
    void cache.invalidateQueries({ queryKey: [pane.scope, 'threadFiles', latestRunId] })
  }

  const saveComment = (anchor: ActiveLineEditor, body: string) => {
    const { draft, update } = review
    const comments = anchor.editingId
      ? draft.comments.map((item) => (item.id === anchor.editingId ? { ...item, body } : item))
      : [
          ...draft.comments,
          {
            id: crypto.randomUUID(),
            path: anchor.path,
            side: anchor.side,
            line: anchor.line,
            kind: anchor.kind,
            codeLine: anchor.codeLine,
            hunkContext: anchor.hunkContext,
            body,
          } satisfies DiffReviewDraftComment,
        ]
    update({ ...draft, comments })
    setActiveEditor(null)
  }

  const deleteComment = (id: string) =>
    review.update({ ...review.draft, comments: review.draft.comments.filter((item) => item.id !== id) })

  return {
    threadId: pane.threadId,
    liveRepo,
    revertibleMap,
    review,
    expanded,
    view,
    activeEditor,
    setActiveEditor,
    revertTarget,
    setRevertTarget,
    appliedRevert,
    setAppliedRevert,
    refreshAfterGitMutation,
    saveComment,
    deleteComment,
  }
}

function InteractiveDiffReviewFooter({
  ctrl,
  online,
}: {
  ctrl: ReturnType<typeof useCheckpointDiffActions>
  online: boolean
}) {
  if (!ctrl.threadId) return null
  const { review, view } = ctrl
  return (
    <DiffReviewBatchBar
      draft={review.draft}
      busy={review.busy}
      online={online}
      canReply={review.canReply}
      sendError={review.send.error}
      sent={review.send.isSuccess}
      onNoteChange={(note) => review.update({ ...review.draft, note })}
      onEditComment={(comment) => {
        view.jumpToFile(comment.path)
        ctrl.setActiveEditor({ ...comment, editingId: comment.id })
      }}
      onDeleteComment={ctrl.deleteComment}
      onClear={() => {
        ctrl.setActiveEditor(null)
        review.update(EMPTY_DIFF_REVIEW_DRAFT)
      }}
      onSend={() => review.send.mutate(review.draft)}
      onRetry={() => review.send.mutate(review.draft)}
    />
  )
}

function InteractiveCheckpointDiff({
  files,
  refetchChanges,
}: {
  files: ParsedDiffFile[]
  refetchChanges: () => void
}) {
  const { t } = useTranslation('inspector')
  const online = useComposerOnline()
  const { layout, setLocalLayout } = useSyncedDiffLayout()
  const ctrl = useCheckpointDiffActions(files, refetchChanges)
  const { view, review, expanded } = ctrl

  const toolbar = (
    <DiffToolbar
      files={expanded.resolvedFiles}
      filteredCount={view.visibleFiles.length}
      query={view.filterQuery}
      onQueryChange={view.setFilterQuery}
      onJump={view.jumpToFile}
      allExpanded={view.allExpanded}
      onToggleAll={view.toggleAll}
    />
  )

  return (
    <div className="flex flex-col gap-2.5">
      {ctrl.appliedRevert && (
        <FileRevertUndoBanner
          applied={ctrl.appliedRevert}
          onUndone={ctrl.refreshAfterGitMutation}
          onDismiss={() => ctrl.setAppliedRevert(null)}
        />
      )}
      <Notice error={expanded.expandError} />
      {expanded.expandNotice && (
        <p role="status" data-slot="diff-expand-notice" className="text-xs text-muted-foreground">
          {t(expanded.expandNotice.key as never, { ns: expanded.expandNotice.ns })}
        </p>
      )}
      {view.visibleFiles.length === 0 ? (
        <div className="flex flex-col gap-2">
          {toolbar}
          <p
            data-slot="diff-filter-empty"
            className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
          >
            {t('No matching files')}
          </p>
        </div>
      ) : (
        <DiffViewPresentation
          files={view.visibleFiles}
          layout={layout}
          source="checkpoint"
          onLayoutChange={setLocalLayout}
          toolbar={toolbar}
          fileAnchorId={diffFileDomId}
          fileCommentCount={(path) => review.draft.comments.filter((item) => item.path === path).length}
          fileOpenState={(path) => ({
            open: view.openByPath[path] ?? true,
            onOpenChange: (next) => view.setOpenByPath((prev) => ({ ...prev, [path]: next })),
          })}
          renderFileContent={(file) => (
            <InteractiveDiffFileContent
              file={file}
              layout={layout}
              threadId={ctrl.threadId}
              liveRepo={ctrl.liveRepo}
              snapshotId={ctrl.revertibleMap.get(file.path)}
              comments={review.draft.comments}
              activeEditor={ctrl.activeEditor}
              busy={review.busy}
              expandingKey={expanded.expandingKey}
              onOpenEditor={ctrl.setActiveEditor}
              onSaveComment={ctrl.saveComment}
              onDeleteComment={ctrl.deleteComment}
              onCloseEditor={() => ctrl.setActiveEditor(null)}
              onExpandUnchanged={(target, idx, edge) => void expanded.expandUnchanged(target, idx, edge)}
              onRequestRevert={ctrl.setRevertTarget}
            />
          )}
          footer={<InteractiveDiffReviewFooter ctrl={ctrl} online={online} />}
        />
      )}
      {ctrl.revertTarget && (
        <DiffFileRevertModal
          target={ctrl.revertTarget}
          onRefresh={ctrl.refreshAfterGitMutation}
          onClose={() => ctrl.setRevertTarget(null)}
          onApplied={(applied) => {
            ctrl.setAppliedRevert(applied)
            ctrl.refreshAfterGitMutation()
          }}
        />
      )}
    </div>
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
        <InteractiveCheckpointDiff files={checkpointDiffs} refetchChanges={refetchChanges} />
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
