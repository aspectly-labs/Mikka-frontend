import { useEffect, useRef, useLayoutEffect, useMemo, useState } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useQuery, useQueryClient, useMutation, useIsMutating } from '@tanstack/react-query'
import { Button } from '@mikka/ui'
import { ArrowDown, LoaderCircle } from 'lucide-react'
import {
  api,
  prepend,
  type Account,
  type Bot,
  type Detail,
  threadMessages,
  type Position,
} from '@mikka/client'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { MessageRenderer } from './MessageRenderer'
import { BotChat } from './BotChat'
import { DiffViewSection, extractStandaloneDiffChunks, splitTextAndDiffs, useDiffView } from './ContextPanel'
import { useConversationPane } from './ConversationPanes'
import type { ParsedDiffFile } from './DiffViewer'
import { FactoryFlowBar, useThreadFactory } from './FactoryFlow'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import { ACTIVE_THREAD_STATUSES, projectWorkerRuns, type WorkerRunStep } from './FactoryProjection'
import { Notice, useIntentKey, type DiffView } from './controls'

type Translate = UseTranslationResponse<'threads', undefined>['t']

type Props = {
  account: Account
  scope: string
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
}

export function ThreadScreen({
  account,
  scope,
  bot,
  bots,
  threadId,
  draft,
  update,
}: Props & { bot?: Bot; threadId?: string }) {
  const { t } = useTranslation('threads')
  if (bot)
    return <BotChat account={account} scope={scope} bot={bot} bots={bots} draft={draft} update={update} />
  if (threadId)
    return (
      <WorkThread
        key={threadId}
        threadId={threadId}
        account={account}
        scope={scope}
        draft={draft}
        update={update}
      />
    )
  return <p className="m-auto text-muted-foreground">{t('Select a bot or work thread')}</p>
}

function useWorkThreadData(threadId: string, scope: string) {
  const client = useQueryClient()
  const key = [scope, 'thread', threadId]
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.thread(threadId, client.getQueryData<Detail>(key), signal),
  })
  const view = history.data
  const { issueId, factoryTaskId, ...projection } = useThreadFactory(
    scope,
    history.error ? undefined : view?.thread,
    'screen',
  )
  const activity = useQuery({
    queryKey: [scope, 'factoryActivity', factoryTaskId],
    queryFn: ({ signal }) => api.factoryActivity(factoryTaskId!, signal),
    enabled: !!projection.serverFlow && !!factoryTaskId,
    retry: false,
  })
  const workerRuns = useMemo(
    () => projectWorkerRuns(activity.error ? null : activity.data),
    [activity.error, activity.data],
  )
  const refetchActivity = () => void activity.refetch()
  async function invalidateFactory() {
    const tasks: Promise<unknown>[] = [
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({ queryKey: [scope, 'pulls', threadId] }),
    ]
    if (factoryTaskId) {
      tasks.push(
        client.invalidateQueries({ queryKey: [scope, 'factoryFlow', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryActivity', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryApproval', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryQuestions', factoryTaskId] }),
      )
    }
    if (issueId) tasks.push(client.invalidateQueries({ queryKey: [scope, 'taskPresentation', issueId] }))
    await Promise.all(tasks)
  }
  return [
    key,
    history,
    view,
    projection,
    workerRuns,
    activity.error,
    refetchActivity,
    invalidateFactory,
  ] as const
}

function useThreadScroll(rows: ReturnType<typeof threadMessages>) {
  const pin = useRef(true)
  const [pinned, setPinned] = useState(true)
  const jumping = useRef(false)
  const lastScrollTop = useRef(0)
  const log = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!log.current) return
    if (anchor.current !== null) {
      log.current.scrollTop = log.current.scrollHeight - anchor.current
      anchor.current = null
    } else if (pin.current) log.current.scrollTop = log.current.scrollHeight
  }, [rows])
  const onScroll = (el: HTMLDivElement) => {
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
    if (el.scrollTop < lastScrollTop.current) jumping.current = false
    lastScrollTop.current = el.scrollTop
    if (atBottom) jumping.current = false
    if (!jumping.current) {
      pin.current = atBottom
      setPinned(atBottom)
    }
  }
  const jumpToBottom = () => {
    jumping.current = true
    pin.current = true
    const el = log.current
    if (el) {
      if (typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
      else el.scrollTop = el.scrollHeight
    }
  }
  return [log, anchor, pin, pinned, setPinned, onScroll, jumpToBottom] as const
}

type ThreadScrollTuple = ReturnType<typeof useThreadScroll>

function useThreadRead(scope: string, receipts: Detail['readReceipts'], scroll: ThreadScrollTuple) {
  const [log, , , pinned] = scroll
  const client = useQueryClient()
  const unread = useMemo(() => receipts?.filter((r) => r.unread) ?? [], [receipts])
  const { mutate, data: acknowledged } = useMutation({
    networkMode: 'always',
    mutationFn: async (signal: AbortSignal) => {
      await Promise.all(unread.map((receipt) => api.readThread(receipt, signal)))
      return unread
    },
    onSuccess: (_, signal) => {
      if (!signal.aborted) return client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
  })
  const pending = pinned && unread !== acknowledged ? unread : undefined
  useEffect(() => {
    if (!pending?.length) return
    const controller = new AbortController()
    const { signal } = controller
    const acknowledge = () => {
      if (document.hidden || !document.hasFocus() || !log.current?.clientHeight) return
      window.removeEventListener('focus', acknowledge)
      document.removeEventListener('visibilitychange', acknowledge)
      mutate(signal)
    }
    window.addEventListener('focus', acknowledge, { signal })
    document.addEventListener('visibilitychange', acknowledge, { signal })
    acknowledge()
    return () => controller.abort()
  }, [scope, pending, log, mutate])
}

function useWorkThreadMutations(
  threadId: string,
  scope: string,
  account: Account,
  key: string[],
  scroll: ThreadScrollTuple,
  update: Props['update'],
  invalidateFactory: () => Promise<void>,
) {
  const [log, anchor, pin, , setPinned] = scroll
  const client = useQueryClient()
  const intents = useIntentKey()
  const older = useMutation({
    mutationFn: (before: Position) => api.olderThread(threadId, before),
    onSuccess: (page, before) => {
      const current = client.getQueryState<Detail>(key)
      if (current?.status !== 'success' || current.fetchStatus !== 'idle') return
      const next = prepend(current.data!, page, before)
      if (next === current.data) return
      if (log.current) anchor.current = log.current.scrollHeight - log.current.scrollTop
      client.setQueryData(key, next)
    },
  })
  const mutationKey = [scope, 'reply', threadId]
  const sending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: ({ requestId, text }: { requestId: string; text: string }) =>
      api.replyToThread(threadId, account, text, requestId),
    onSuccess: async (_, { requestId }) => {
      update({ text: '', submissionId: undefined }, requestId)
      pin.current = true
      setPinned(true)
      await invalidateFactory()
    },
  })
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: (current: Detail) =>
      api.stopThread(threadId, current, intents.keyFor('stop:' + current.thread.latestRunId)),
    onSuccess: (_, current) => intents.clear('stop:' + current.thread.latestRunId),
    onSettled: async () => {
      await invalidateFactory()
    },
  })
  const submitReply = (draft: Draft) => {
    if (client.isMutating({ mutationKey })) return
    stop.reset()
    const requestId = draft.submissionId ?? crypto.randomUUID()
    update({ submissionId: requestId })
    reply.mutate({ requestId, text: draft.text.trim() })
  }
  return [older, sending, reply, stop, submitReply] as const
}

type ThreadMutationsTuple = ReturnType<typeof useWorkThreadMutations>

function renderThreadMessageList(
  t: Translate,
  scope: string,
  scroll: ThreadScrollTuple,
  mutations: ThreadMutationsTuple,
  view: Detail,
  rows: ReturnType<typeof threadMessages>,
  standaloneDiffs: ParsedDiffFile[],
  workerRuns: WorkerRunStep[],
  activityError: unknown,
  refetchActivity: () => void,
  selectedWorkerStepId: string | null,
  selectWorkerStep: (stepId: string) => void,
  resolvedDiffView: DiffView,
  working: boolean,
) {
  const [log, , , pinned, , onScroll, jumpToBottom] = scroll
  const [older, , reply, stop] = mutations
  const {
    thread,
    historyPage: { before },
  } = view
  const agentName = thread.detail.agentName ?? 'Mikka'
  const interrupted = thread.status === 'stopped' || thread.status === 'cancelled'
  const failureSummary = thread.failureDetails?.providerMessage?.trim() || thread.error?.trim() || null
  return (
    <div className="relative flex flex-1 flex-col min-h-0">
      <div
        ref={log}
        tabIndex={0}
        role="region"
        aria-label={t('Thread messages')}
        className="capy-scroll flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onScroll={(e) => onScroll(e.currentTarget)}
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
          {before && (
            <Button disabled={older.isPending} onClick={() => older.mutate(before)}>
              {t('Load earlier messages')}
            </Button>
          )}
          <Notice error={older.error} />
          {rows.map((item, i) => {
            const rowKey = item.from + ':' + i
            if (item.from === 'coordinator') {
              const { prose, diffs } = splitTextAndDiffs(item.text)
              if (diffs.length > 0) {
                return (
                  <div key={rowKey} className="flex flex-col gap-3">
                    <MessageRenderer name={agentName} item={{ ...item, text: prose }} />
                    <DiffViewSection files={diffs} diffView={resolvedDiffView} />
                  </div>
                )
              }
            }
            return <MessageRenderer key={rowKey} name={agentName} item={item} />
          })}
          {standaloneDiffs.length > 0 && (
            <DiffViewSection files={standaloneDiffs} diffView={resolvedDiffView} />
          )}
          {activityError ? (
            <Notice error={activityError} retry={refetchActivity} />
          ) : (
            workerRuns.length > 0 && (
              <WorkerRunTimeline
                scope={scope}
                runs={workerRuns}
                selectedStepId={selectedWorkerStepId}
                onSelectStep={selectWorkerStep}
              />
            )
          )}
          {!rows.length &&
            !standaloneDiffs.length &&
            !workerRuns.length &&
            !activityError &&
            !working &&
            !interrupted &&
            thread.status !== 'failed' && <p className="text-muted-foreground">{t('No messages yet')}</p>}
          {working && (
            <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex animate-spin">
                <LoaderCircle aria-hidden="true" />
              </span>
              {thread.stopping ? t('Stopping…') : t('Working…')}
            </div>
          )}
          {interrupted && (
            <p role="status" data-slot="thread-interrupted" className="text-xs text-muted-foreground">
              {t('Interrupted')}
            </p>
          )}
          {thread.status === 'failed' && (
            <div role="alert" data-slot="thread-failed" className="flex flex-col gap-1 text-xs">
              <p className="text-destructive">{t('Execution failed', { ns: 'factory' })}</p>
              {failureSummary && <p className="text-muted-foreground wrap-anywhere">{failureSummary}</p>}
            </div>
          )}
          <Notice error={reply.error ?? stop.error} />
        </div>
      </div>
      {!pinned && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
          <div className="pointer-events-auto rounded-lg bg-background shadow-sm">
            <Button variant="outline" aria-label={t('Scroll to bottom')} onClick={jumpToBottom}>
              <ArrowDown aria-hidden="true" />
              {t('Scroll to bottom')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function WorkThread({ threadId, scope, account, draft, update }: Omit<Props, 'bots'> & { threadId: string }) {
  const { t } = useTranslation('threads')
  const online = useComposerOnline()
  const resolvedDiffView = useDiffView()
  const { selectedWorkerStepId, selectWorkerStep } = useConversationPane()
  const [key, history, view, projection, workerRuns, activityError, refetchActivity, invalidateFactory] =
    useWorkThreadData(threadId, scope)
  const rows = useMemo(() => (view ? threadMessages(view) : []), [view])
  const standaloneDiffs = useMemo(() => (view ? extractStandaloneDiffChunks(view) : []), [view])
  const scroll = useThreadScroll(rows)
  useThreadRead(
    scope,
    history.isFetchedAfterMount && history.isSuccess ? view?.readReceipts : undefined,
    scroll,
  )
  const mutations = useWorkThreadMutations(threadId, scope, account, key, scroll, update, invalidateFactory)
  const [, sending, reply, stop, submitReply] = mutations
  if (history.error) return <Notice error={history.error} retry={history.refetch} />
  if (!view)
    return (
      <p role="status" className="m-auto">
        {t('Loading thread…')}
      </p>
    )
  const { thread } = view
  const working = ACTIVE_THREAD_STATUSES.has(thread.status)
  const canSteer = thread.replyAvailable
  const showComposer =
    thread.ownedByCurrentUser && (thread.replyAvailable || thread.retryAvailable || working)
  const activeStatus = resolveActiveThreadStatus(projection.flow.stage, workerRuns)
  return (
    <div data-slot="thread-screen" className="flex flex-1 flex-col min-h-0">
      <FactoryFlowBar
        flow={projection.flow}
        serverFlow={projection.serverFlow}
        flowError={projection.flowError}
        refetchFlow={projection.refetchFlow}
        scope={scope}
        onMutated={invalidateFactory}
      />
      {renderThreadMessageList(
        t,
        scope,
        scroll,
        mutations,
        view,
        rows,
        standaloneDiffs,
        workerRuns,
        activityError,
        refetchActivity,
        selectedWorkerStepId,
        selectWorkerStep,
        resolvedDiffView,
        working && !showComposer,
      )}
      {showComposer ? (
        <Composer
          online={online}
          draft={draft}
          update={(patch) => {
            reply.reset()
            stop.reset()
            update({ ...patch, submissionId: undefined })
          }}
          welcome={false}
          working={working}
          allowSteer={canSteer}
          dock={
            working ? (
              <ThreadStatusStrip
                stage={activeStatus.stage}
                stopping={thread.stopping}
                activeStep={activeStatus.activeStep}
                onSelectStep={selectWorkerStep}
              />
            ) : undefined
          }
          placeholder={working && canSteer ? t('Follow up or steer…', { ns: 'factory' }) : undefined}
          disabled={sending || stop.isPending || thread.stopping}
          stop={() => {
            reply.reset()
            stop.mutate(view)
          }}
          submit={() => submitReply(draft)}
        />
      ) : (
        <p className="border-t p-4 text-center text-xs text-muted-foreground">
          {t('This thread is read-only')}
        </p>
      )}
    </div>
  )
}
