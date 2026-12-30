import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, useIsMutating } from '@tanstack/react-query'
import {
  ApiError,
  loadTaskReview,
  type ReviewFile,
  type ReviewLine,
  type ReviewReference,
  type ReviewTarget,
} from '@mikka/client'
import { Button, Textarea, SegmentedControl } from '@mikka/ui'
import { Check, MessageSquarePlus, RefreshCw, X } from 'lucide-react'
import { Notice, type DiffView } from './controls'
import { useComposerOnline } from './Composer'
import { DiffFileCard, DiffFileContent } from './DiffViewer'
import { parseUnifiedDiff } from './diffParsing'
import { useDiffView } from './InspectorDiffTab'

type Props = { scope: string; target: ReviewTarget; threadId: string }
type Snapshot = Props & { source: ReviewReference }
type Draft = { comments: ReviewLine[]; note: string; submissionId?: string }
type Editing = { draft: Draft; update: (draft: Draft) => void; busy: boolean }
const empty: Draft = { comments: [], note: '' }
const sameSource = (a: ReviewReference, b: ReviewReference) =>
  a.snapshotId === b.snapshotId && a.sourceVersion === b.sourceVersion

function ReviewPatch({
  scope,
  target,
  source,
  path,
  layout,
  editing,
}: Snapshot & {
  path: string
  layout: DiffView
  editing: Editing
}) {
  const { t } = useTranslation('inspector')
  const result = useQuery({
    queryKey: [scope, 'reviewFile', target, source, path],
    queryFn: async ({ signal }) => (await loadTaskReview()).readReviewFile(target, source, path, signal),
    retry: false,
    staleTime: Infinity,
  })
  const patch = result.data?.file.patch
  const parsed = useMemo(() => (patch ? parseUnifiedDiff(patch, path) : []), [patch, path])
  if (result.isError) return <Notice error={result.error} retry={() => void result.refetch()} />
  if (!result.data) return <p role="status">{t('Loading changes…')}</p>
  const { file, reviewRef } = result.data
  if (file.path !== path || !sameSource(reviewRef, source))
    return <p role="alert">{t('Changes are out of date. Refresh to review the latest code.')}</p>
  if (!file.patch || file.format !== 'text')
    return (
      <p className="px-3 py-2 text-muted-foreground">
        {file.format === 'binary' ? t('No line diff for binary files') : t('No text diff available')}
      </p>
    )
  if (parsed.length !== 1 || !parsed[0].hunks.length) return <p>{t('No text changes in this file')}</p>
  const { draft, update, busy } = editing
  const { comments } = draft
  return (
    <DiffFileContent
      file={{ ...parsed[0], path }}
      layout={layout}
      review={(line, side, label) => {
        const current = comments.find((c) => c.path === path && c.side === side && c.line === line)
        const add = () => update({ ...draft, comments: [...comments, { path, side, line, body: '' }] })
        const remove = () => update({ ...draft, comments: comments.filter((c) => c !== current) })
        const title =
          side === 'old'
            ? t('Comment on {{path}}, original line {{line}}', { path, line })
            : t('Comment on {{path}}, line {{line}}', { path, line })
        return {
          trigger: (
            <span className="-my-1 flex shrink-0 items-center gap-1 tabular-nums">
              <Button
                variant="icon"
                aria-label={title}
                title={title}
                aria-expanded={!!current}
                disabled={busy || (!current && comments.length >= 50)}
                onClick={() => {
                  if (!current) add()
                  else
                    document
                      .getElementById('review-' + source.snapshotId + '-' + comments.indexOf(current))
                      ?.focus()
                }}
              >
                <MessageSquarePlus aria-hidden />
              </Button>
              {label}
            </span>
          ),
          inline: current && (
            <div className="sticky left-0 flex min-w-0 items-start gap-1 bg-card p-2 font-sans text-foreground">
              <span className="shrink-0 py-2 font-mono tabular-nums" aria-hidden>
                {side === 'old' ? (
                  <span className="text-diff-remove-fg">−{line}</span>
                ) : (
                  <span className="text-diff-add-fg">+{line}</span>
                )}
              </span>
              <Textarea
                id={'review-' + source.snapshotId + '-' + comments.indexOf(current)}
                aria-label={title}
                rows={2}
                maxLength={4000}
                autoFocus
                disabled={busy}
                placeholder={t('Describe the change…')}
                value={current.body}
                onChange={(event) =>
                  update({
                    ...draft,
                    comments: comments.map((c) => (c === current ? { ...c, body: event.target.value } : c)),
                  })
                }
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && !current.body) {
                    event.stopPropagation()
                    remove()
                  }
                }}
              />
              <Button variant="icon" aria-label={t('Remove comment')} disabled={busy} onClick={remove}>
                <X aria-hidden />
              </Button>
            </div>
          ),
        }
      }}
    />
  )
}

function useReviewDraft({ scope, target, threadId, source }: Snapshot) {
  const cache = useQueryClient()
  const key = [scope, 'reviewDraft', target, source]
  const { data: draft } = useQuery({
    queryKey: key,
    enabled: false,
    initialData: empty,
    queryFn: () => empty,
  })
  const send = useMutation({
    mutationKey: key,
    networkMode: 'always',
    retry: false,
    mutationFn: async (value: Draft) => {
      // Keep the request identity with the draft if the panel unmounts
      // before the acknowledgement arrives.
      const submissionId = value.submissionId ?? crypto.randomUUID()
      cache.setQueryData(key, { ...value, submissionId })
      const result = await (
        await loadTaskReview()
      ).sendReview(target, source, value.comments, value.note, submissionId)
      if (result.state !== 'sent' || result.agent.state !== 'accepted')
        throw new ApiError(409, 'reviewNotSent')
    },
    onSuccess: () => {
      cache.setQueryData(key, empty)
      void cache.invalidateQueries({ queryKey: [scope, 'thread', threadId] })
    },
  })
  const update = (value: Draft) => {
    if (!send.isIdle) send.reset()
    cache.setQueryData(key, { comments: value.comments, note: value.note })
  }
  const busy = useIsMutating({ mutationKey: key }) > 0
  return { draft, update, busy, send }
}

function ReviewDraft({
  files,
  refresh,
  next,
  ...props
}: Snapshot & {
  files: ReviewFile[]
  refresh: () => void
  next?: () => void
}) {
  const { scope, target, threadId, source } = props
  const { t } = useTranslation('inspector')
  const [view, setView] = useState<DiffView>()
  const layout = useDiffView(view)
  const { draft, update, busy, send } = useReviewDraft(props)
  const online = useComposerOnline()
  const editing = { draft, update, busy }
  const dirty = !!(draft.comments.length || draft.note)
  return (
    <section data-slot="agent-review" className="@container flex min-w-0 flex-col gap-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label={t('Diff view', { ns: 'personal' })}
          value={layout}
          onValueChange={(v) => setView(v === 'split' ? 'split' : 'unified')}
          options={[
            { value: 'unified', label: t('Unified', { ns: 'personal' }) },
            { value: 'split', label: t('Side by side', { ns: 'personal' }) },
          ]}
        />
        <Button variant="icon" disabled={busy || dirty} aria-label={t('Refresh files')} onClick={refresh}>
          <RefreshCw aria-hidden />
        </Button>
      </div>
      {files.map((file, index) => (
        <DiffFileCard
          key={file.path}
          layout={layout}
          defaultOpen={index === 0}
          file={{
            path: file.path,
            previousPath: file.previousPath,
            status: file.status === 'unavailable' ? undefined : file.status,
            additions: file.additions ?? 0,
            deletions: file.deletions ?? 0,
            hunks: [],
          }}
        >
          <ReviewPatch
            scope={scope}
            target={target}
            threadId={threadId}
            source={source}
            path={file.path}
            layout={layout}
            editing={editing}
          />
        </DiffFileCard>
      ))}
      {next && <Button onClick={next}>{t('Show more files')}</Button>}
      {dirty && (
        <div className="sticky bottom-0 flex flex-col gap-2 border-t bg-background py-2">
          <Textarea
            aria-label={t('Review note')}
            placeholder={t('Add a note for the agent (optional)')}
            rows={1}
            maxLength={4000}
            value={draft.note}
            disabled={busy}
            onChange={(e) => update({ ...draft, note: e.target.value })}
          />
          <Notice error={send.error} />
          {!online && (
            <p role="status">
              {t('You’re offline. Send your message when you’re back online.', { ns: 'threads' })}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button disabled={busy} onClick={() => update(empty)}>
              {t('Discard comments')}
            </Button>
            <Button
              variant="primary"
              disabled={
                busy || !online || !draft.comments.length || draft.comments.some((c) => !c.body.trim())
              }
              onClick={() => send.mutate(draft)}
            >
              {t('Send to agent ({{count, number}})', { count: draft.comments.length })}
            </Button>
          </div>
        </div>
      )}
      {send.isSuccess && (
        <p role="status" className="flex items-center gap-1">
          <Check aria-hidden />
          {t('Sent to agent')}
        </p>
      )}
    </section>
  )
}

export default function AgentReview(props: Props) {
  const { scope, target, threadId } = props
  const { t } = useTranslation('inspector')
  const list = useInfiniteQuery({
    queryKey: [scope, 'agentReview', target],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ signal, pageParam }) => (await loadTaskReview()).readReview(target, signal, pageParam),
    getNextPageParam: (page) => page.diff.nextCursor,
    retry: false,
    staleTime: Infinity,
  })
  const refresh = () => void list.refetch()
  if (list.error) return <Notice error={list.error} retry={refresh} />
  if (!list.data) return <p role="status">{t('Loading changes…')}</p>
  const pages = list.data.pages
  const source = pages[0].diff.reviewRef
  const files = pages.flatMap((p) => p.diff.files)
  if (!source || !files.length)
    return (
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        {source ? t('No changed files in this thread') : t('Could not read the current changes.')}
        <Button variant="icon" aria-label={t('Refresh files')} disabled={list.isFetching} onClick={refresh}>
          <RefreshCw aria-hidden />
        </Button>
      </div>
    )
  if (
    pages.some(
      (p) =>
        p.summary.taskId !== target.issueId ||
        p.summary.activeRunId !== target.runId ||
        !p.diff.reviewRef ||
        !sameSource(source, p.diff.reviewRef),
    )
  )
    return (
      <p role="status">
        {t('Changes are out of date. Refresh to review the latest code.')}
        <Button onClick={refresh}>{t('Refresh files')}</Button>
      </p>
    )
  return (
    <ReviewDraft
      scope={scope}
      target={target}
      threadId={threadId}
      key={source.snapshotId}
      source={source}
      files={files}
      refresh={refresh}
      next={list.hasNextPage && !list.isFetching ? () => void list.fetchNextPage() : undefined}
    />
  )
}
