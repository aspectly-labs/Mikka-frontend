import { useMemo, useState } from 'react'
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import {
  api,
  ApiError,
  loadWorkspaceGit,
  type Account,
  type Detail,
  type WorkingDiffFile,
} from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, ChevronRight, MessageSquarePlus, Search, X } from 'lucide-react'
import type { ParsedDiffFile } from './diffParsing'
import {
  applyExpandedLines,
  computeUnchangedGapRange,
  DIFF_REVIEW_MAX_COMMENTS,
  diffLineAnchorKey,
  expandNonTextMessageKey,
  extractHunkContext,
  formatDiffReviewMarkdown,
  type DiffReviewDraftComment,
} from './diffReviewHelpers'
import {
  EMPTY_DIFF_REVIEW_DRAFT,
  InlineDiffCommentCard,
  InlineDiffCommentEditor,
  type ActiveLineEditor,
  type DiffReviewDraft,
} from './DiffReviewBatch'
import type { LineReview, LineReviewContext } from './DiffViewer'
import { replyAction } from './useWorkThread'

export type LiveWorkspaceRepo = {
  runId: string
  repoId: string
  workspaceId: string
}

export function diffFileDomId(path: string) {
  return 'diff-file-' + encodeURIComponent(path).replace(/%/g, '_')
}

function isRevertibleWorkingFile(file: WorkingDiffFile) {
  return (
    file.previousPath === null &&
    !file.unavailableReason &&
    (file.status === 'added' || file.status === 'modified' || file.status === 'deleted')
  )
}

function buildReviewReplyTarget(view: Detail, action: 'send' | 'steer' | 'queue') {
  if (view.foreman?.target === 'worker')
    return action === 'queue' ? { delivery: 'queue' as const } : undefined
  if (view.foreman?.target === 'foreman') return { expectedTurnId: view.foreman.turnId }
  return undefined
}

export function useLiveDiffWorkspace(
  scope: string | undefined,
  workspaceId: string | undefined,
  history: Detail | undefined,
) {
  const latestRunId = history?.thread.latestRunId ?? null
  const owned = Boolean(history?.thread.ownedByCurrentUser)
  const gitStatus = useQuery({
    queryKey: [scope, 'threadGitStatus', latestRunId],
    queryFn: ({ signal }) => api.threadGitStatus(latestRunId!, signal),
    enabled: Boolean(scope && owned && latestRunId),
    retry: false,
  }).data

  const liveRepo: LiveWorkspaceRepo | null =
    owned && latestRunId && workspaceId && gitStatus?.availability === 'online' && gitStatus.identity?.repoId
      ? { runId: latestRunId, repoId: gitStatus.identity.repoId, workspaceId }
      : null

  const workingDiff = useQuery({
    queryKey: [scope, 'workspaceWorkingDiff', liveRepo?.runId, liveRepo?.repoId],
    queryFn: async ({ signal }) =>
      (await loadWorkspaceGit()).workspaceGitApi.workspaceWorkingDiff(
        liveRepo!.runId,
        liveRepo!.repoId,
        liveRepo!.workspaceId,
        signal,
      ),
    enabled: Boolean(liveRepo),
    retry: false,
    staleTime: 15_000,
  })

  const revertibleMap = useMemo(() => {
    const data = workingDiff.data
    if (!data || data.snapshot.availability !== 'available' || data.snapshot.revision.source !== 'working')
      return new Map<string, string>()
    const next = new Map<string, string>()
    for (const file of data.files) {
      if (isRevertibleWorkingFile(file)) next.set(file.path, data.snapshot.id)
    }
    return next
  }, [workingDiff.data])

  return { latestRunId, liveRepo, revertibleMap }
}

export function useDiffReviewState(
  scope: string | undefined,
  threadId: string | undefined,
  account: Account | undefined,
  history: Detail | undefined,
) {
  const cache = useQueryClient()
  const key = [scope ?? 'default', 'diffReviewDraft', threadId ?? 'none']
  const { data: draft } = useQuery({
    queryKey: key,
    enabled: false,
    initialData: EMPTY_DIFF_REVIEW_DRAFT,
    queryFn: () => EMPTY_DIFF_REVIEW_DRAFT,
  })
  const action = history ? replyAction(history) : undefined
  const canReply = Boolean(account && threadId && history && action)

  const send = useMutation({
    mutationKey: key,
    networkMode: 'always',
    retry: false,
    mutationFn: async (value: DiffReviewDraft) => {
      if (!account || !threadId || !history) throw new ApiError(409, 'threadReplaced', '')
      const activeAction = replyAction(history)
      if (!activeAction) throw new ApiError(409, 'threadReplaced', '')
      const markdown = formatDiffReviewMarkdown(value.comments, value.note)
      if (!markdown) return false
      const submissionId = value.submissionId ?? crypto.randomUUID()
      cache.setQueryData(key, { ...value, submissionId })
      await api.replyToThread(
        threadId,
        account,
        markdown,
        submissionId,
        history.thread.latestRunId ?? undefined,
        buildReviewReplyTarget(history, activeAction),
      )
      return true
    },
    onSuccess: async (dispatched) => {
      if (!dispatched) return
      cache.setQueryData(key, EMPTY_DIFF_REVIEW_DRAFT)
      if (!scope || !threadId) return
      await Promise.all([
        cache.invalidateQueries({ queryKey: [scope, 'thread', threadId] }),
        cache.invalidateQueries({ queryKey: [scope, 'directory'] }),
        cache.invalidateQueries({ queryKey: [scope, 'inbox'] }),
      ])
    },
  })

  const update = (next: DiffReviewDraft) => {
    if (!send.isIdle) send.reset()
    cache.setQueryData(key, { comments: next.comments, note: next.note })
  }

  const busy = useIsMutating({ mutationKey: key }) > 0
  return { draft, update, busy, canReply, send }
}

export function useExpandableDiffFiles(files: ParsedDiffFile[], liveRepo: LiveWorkspaceRepo | null) {
  const [prevFiles, setPrevFiles] = useState(files)
  const [expandedFiles, setExpandedFiles] = useState<Record<string, ParsedDiffFile>>({})
  const [expandingKey, setExpandingKey] = useState<string | null>(null)
  const [expandError, setExpandError] = useState<unknown>(null)
  const [expandNotice, setExpandNotice] = useState<ReturnType<typeof expandNonTextMessageKey> | null>(null)
  if (files !== prevFiles) {
    setPrevFiles(files)
    setExpandedFiles({})
    setExpandError(null)
    setExpandNotice(null)
  }

  const resolvedFiles = useMemo(
    () => files.map((file) => expandedFiles[file.path] ?? file),
    [files, expandedFiles],
  )

  const expandUnchanged = async (file: ParsedDiffFile, hunkIndex: number, edge: 'before' | 'after') => {
    if (!liveRepo) return
    const gap = computeUnchangedGapRange(file, hunkIndex, edge)
    if (!gap) return
    const key = file.path + ':' + hunkIndex + ':' + edge
    setExpandingKey(key)
    setExpandError(null)
    setExpandNotice(null)
    try {
      const { workspaceGitApi } = await loadWorkspaceGit()
      const result = await workspaceGitApi.readWorkspaceFileLines(
        liveRepo.runId,
        liveRepo.repoId,
        liveRepo.workspaceId,
        file.path,
        gap.startLine,
        gap.endLine,
      )
      if (result.format === 'text') {
        const lines = result.content.length ? result.content.split('\n') : []
        const bounds = { endLine: result.endLine, totalLines: result.totalLines }
        setExpandedFiles((prev) => ({
          ...prev,
          [file.path]: applyExpandedLines(prev[file.path] ?? file, gap, lines, bounds),
        }))
      } else {
        setExpandNotice(expandNonTextMessageKey(result.format))
      }
    } catch (error) {
      setExpandError(error)
    } finally {
      setExpandingKey((current) => (current === key ? null : current))
    }
  }

  const resetExpanded = () => {
    setExpandedFiles({})
    setExpandError(null)
    setExpandNotice(null)
  }

  return { resolvedFiles, expandingKey, expandError, expandNotice, expandUnchanged, resetExpanded }
}

export function DiffToolbar({
  files,
  filteredCount,
  query,
  onQueryChange,
  onJump,
  allExpanded,
  onToggleAll,
}: {
  files: ParsedDiffFile[]
  filteredCount: number
  query: string
  onQueryChange: (next: string) => void
  onJump: (path: string) => void
  allExpanded: boolean
  onToggleAll: () => void
}) {
  const { t } = useTranslation('inspector')
  const [selectedJump, setSelectedJump] = useState(files[0]?.path ?? '')
  if (files.length < 2) return null
  const currentJump = files.some((file) => file.path === selectedJump) ? selectedJump : (files[0]?.path ?? '')
  return (
    <div data-slot="diff-toolbar" className="flex flex-wrap items-center gap-2 text-xs">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Search aria-hidden="true" />
        <Input
          aria-label={t('Filter changed files')}
          placeholder={t('Filter files…')}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        {query && (
          <Button variant="icon" aria-label={t('Clear filter')} onClick={() => onQueryChange('')}>
            <X aria-hidden="true" />
          </Button>
        )}
      </div>
      {query.trim() && (
        <span data-slot="diff-filter-count" className="shrink-0 tabular-nums text-muted-foreground">
          {t('{{shown, number}} / {{total, number}} files', { shown: filteredCount, total: files.length })}
        </span>
      )}
      <Picker
        label={t('Jump to file')}
        value={currentJump}
        items={files.map((file) => ({ id: file.path, label: file.path }))}
        change={(path) => {
          setSelectedJump(path)
          onJump(path)
        }}
      >
        <span className="max-w-36 truncate">{t('Jump to file')}</span>
        <ChevronDown aria-hidden="true" />
      </Picker>
      <Button
        variant="icon"
        aria-label={allExpanded ? t('Collapse all') : t('Expand all')}
        title={allExpanded ? t('Collapse all') : t('Expand all')}
        onClick={onToggleAll}
      >
        {allExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
      </Button>
    </div>
  )
}

export function createFileLineReview({
  file,
  comments,
  activeEditor,
  busy,
  onOpenEditor,
  onSaveComment,
  onDeleteComment,
  onCloseEditor,
  t,
}: {
  file: ParsedDiffFile
  comments: readonly DiffReviewDraftComment[]
  activeEditor: ActiveLineEditor | null
  busy: boolean
  onOpenEditor: (editor: ActiveLineEditor) => void
  onSaveComment: (editor: ActiveLineEditor, body: string) => void
  onDeleteComment: (id: string) => void
  onCloseEditor: () => void
  t: UseTranslationResponse<'inspector', undefined>['t']
}): LineReview {
  return (line: number, side: 'old' | 'new', label: string, context?: LineReviewContext) => {
    const anchorKey = diffLineAnchorKey(file.path, side, line)
    const saved = comments.filter((item) => diffLineAnchorKey(item.path, item.side, item.line) === anchorKey)
    const isComposingHere =
      activeEditor !== null &&
      diffLineAnchorKey(activeEditor.path, activeEditor.side, activeEditor.line) === anchorKey
    const title =
      side === 'old'
        ? t('Comment on {{path}}, original line {{line}}', { path: file.path, line })
        : t('Comment on {{path}}, line {{line}}', { path: file.path, line })
    const openComposer = (editing?: DiffReviewDraftComment) =>
      onOpenEditor({
        path: file.path,
        side,
        line,
        kind: editing?.kind ?? context?.line.kind ?? 'context',
        codeLine: editing?.codeLine ?? context?.line.text ?? '',
        hunkContext:
          editing?.hunkContext ?? (context ? extractHunkContext(context.hunk, context.lineIndex) : []),
        editingId: editing?.id,
      })
    const canAddMore = comments.length < DIFF_REVIEW_MAX_COMMENTS
    const inline =
      saved.length > 0 || isComposingHere ? (
        <>
          {saved.map((comment) =>
            activeEditor?.editingId === comment.id ? (
              <InlineDiffCommentEditor
                key={comment.id}
                anchor={activeEditor}
                initialBody={comment.body}
                busy={busy}
                onSave={(body) => onSaveComment(activeEditor, body)}
                onCancel={onCloseEditor}
              />
            ) : (
              <InlineDiffCommentCard
                key={comment.id}
                comment={comment}
                busy={busy}
                onEdit={() => openComposer(comment)}
                onDelete={() => onDeleteComment(comment.id)}
              />
            ),
          )}
          {isComposingHere && !activeEditor.editingId && (
            <InlineDiffCommentEditor
              key={anchorKey + ':new'}
              anchor={activeEditor}
              initialBody=""
              busy={busy}
              onSave={(body) => onSaveComment(activeEditor, body)}
              onCancel={onCloseEditor}
            />
          )}
        </>
      ) : null
    return {
      trigger: (
        <span className="-my-1 flex shrink-0 items-center gap-1 tabular-nums">
          <Button
            variant="icon"
            aria-label={title}
            title={title}
            aria-expanded={isComposingHere}
            disabled={busy || (!isComposingHere && !canAddMore)}
            onClick={() => openComposer()}
          >
            <MessageSquarePlus aria-hidden="true" />
          </Button>
          <span className="min-w-10 select-none text-right">{label}</span>
        </span>
      ),
      inline,
    }
  }
}
