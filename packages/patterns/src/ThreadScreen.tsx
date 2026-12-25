import { useRef, useLayoutEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient, useMutation, useIsMutating } from '@tanstack/react-query'
import { Button } from '@mikka/ui'
import { ArrowDown } from 'lucide-react'
import {
  api,
  prepend,
  type Account,
  type Bot,
  type Detail,
  threadMessages,
  type Position,
} from '@mikka/client'
import { Composer, type Draft } from './Composer'
import { MessageRenderer } from './MessageRenderer'
import { BotChat } from './BotChat'
import { DiffViewSection, extractStandaloneDiffChunks, splitTextAndDiffs, useDiffView } from './ContextPanel'
import { FactoryFlowBar } from './FactoryFlow'
import { Notice, useIntentKey, type DiffView } from './controls'

type Props = {
  account: Account
  scope: string
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  diffView?: DiffView
}
export function ThreadScreen({
  account,
  scope,
  bot,
  bots,
  threadId,
  draft,
  update,
  diffView,
}: Props & { bot?: Bot; threadId?: string }) {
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
        diffView={diffView}
      />
    )
  return <p className="m-auto text-muted-foreground">请选择 Bot 或工作线程</p>
}

function WorkThread({
  threadId,
  scope,
  account,
  draft,
  update,
  diffView,
}: Omit<Props, 'bots'> & { threadId: string }) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const resolvedDiffView = useDiffView(diffView)
  const key = [scope, 'thread', threadId]
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.thread(threadId, client.getQueryData<Detail>(key), signal),
  })
  const view = history.data
  const pulls = useQuery({
    queryKey: [scope, 'pulls', threadId],
    queryFn: ({ signal }) => api.pulls(threadId, signal),
    enabled: !!view?.thread.ownedByCurrentUser && !history.error,
  })
  const needsIssueLookup =
    !!view &&
    !view.thread.factoryTaskId &&
    view.thread.issueId === undefined &&
    view.thread.ownedByCurrentUser &&
    !history.error
  const threadIssue = useQuery({
    queryKey: [scope, 'threadIssue', threadId],
    queryFn: ({ signal }) => api.threadIssue(threadId, signal),
    enabled: needsIssueLookup,
    retry: false,
  })
  const issueId = view?.thread.issueId ?? threadIssue.data ?? undefined
  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', issueId],
    queryFn: ({ signal }) => api.taskPresentationForIssue(account.workspace.id, issueId!, signal),
    enabled: !!issueId && !view?.thread.factoryTaskId && !!view?.thread.ownedByCurrentUser && !history.error,
    retry: false,
  })
  const factoryTaskId = view?.thread.factoryTaskId ?? presentation.data?.factoryTaskId ?? undefined
  const flowKey = [scope, 'factoryFlow', factoryTaskId]
  const factoryFlow = useQuery({
    queryKey: flowKey,
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: !!factoryTaskId && !!view?.thread.ownedByCurrentUser && !history.error,
    retry: false,
  })
  async function invalidateFactory() {
    const tasks: Promise<unknown>[] = [
      client.invalidateQueries({ queryKey: key }),
      client.invalidateQueries({ queryKey: [scope, 'pulls', threadId] }),
    ]
    if (view?.thread.issueId === undefined) {
      tasks.push(client.invalidateQueries({ queryKey: [scope, 'threadIssue', threadId] }))
    }
    if (factoryTaskId) {
      tasks.push(
        client.invalidateQueries({ queryKey: flowKey }),
        client.invalidateQueries({ queryKey: [scope, 'factoryActivity', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryApproval', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryQuestions', factoryTaskId] }),
        client.invalidateQueries({ queryKey: [scope, 'factoryQuestion'] }),
      )
    }
    if (issueId) {
      tasks.push(client.invalidateQueries({ queryKey: [scope, 'taskPresentation', issueId] }))
    }
    await Promise.all(tasks)
  }
  const rows = useMemo(() => (view ? threadMessages(view) : []), [view])
  const standaloneDiffs = useMemo(() => (view ? extractStandaloneDiffChunks(view) : []), [view])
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
  const older = useMutation({
    mutationFn: (before: Position) => api.olderThread(threadId, before),
    onSuccess: async (page, before) => {
      await client.cancelQueries({ queryKey: key })
      const current = client.getQueryData<Detail>(key)
      if (!current) return
      const next = prepend(current, page, before)
      if (next !== current) {
        if (log.current) anchor.current = log.current.scrollHeight - log.current.scrollTop
        client.setQueryData(key, next)
      }
      await client.invalidateQueries({ queryKey: key })
    },
  })
  const mutationKey = [scope, 'reply', threadId]
  const sending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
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
    mutationFn: (current: Detail) =>
      api.stopThread(threadId, current, intents.keyFor('stop:' + current.thread.latestRunId)),
    onSuccess: (_, current) => intents.clear('stop:' + current.thread.latestRunId),
    onSettled: async () => {
      await invalidateFactory()
    },
  })
  if (history.error) return <Notice error={history.error} retry={history.refetch} />
  if (!view)
    return (
      <p role="status" className="m-auto">
        正在加载线程…
      </p>
    )
  const {
    thread,
    historyPage: { before },
  } = view
  const agentName = thread.detail.agentName ?? 'Mikka'
  const working = ['running', 'queued', 'starting', 'preparing', 'finishing'].includes(thread.status)
  const pullsState =
    !thread.ownedByCurrentUser || pulls.error || pulls.data === null
      ? 'unavailable'
      : pulls.isPending
        ? 'loading'
        : 'ready'
  return (
    <div data-slot="thread-screen" className="flex flex-1 flex-col min-h-0">
      <FactoryFlowBar
        view={view}
        pulls={pulls.error ? null : pulls.data}
        pullsState={pullsState}
        serverFlow={factoryFlow.error ? null : factoryFlow.data}
        presentation={presentation.error ? null : presentation.data}
        scope={scope}
        onMutated={invalidateFactory}
      />
      <div className="relative flex flex-1 flex-col min-h-0">
        <div
          ref={log}
          tabIndex={0}
          role="region"
          aria-label="线程消息"
          className="capy-scroll flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onScroll={(e) => {
            const el = e.currentTarget
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60
            if (el.scrollTop < lastScrollTop.current) jumping.current = false
            lastScrollTop.current = el.scrollTop
            if (atBottom) jumping.current = false
            if (!jumping.current) {
              pin.current = atBottom
              setPinned(atBottom)
            }
          }}
        >
          <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-6">
            {before && (
              <Button disabled={older.isPending} onClick={() => older.mutate(before)}>
                加载更早的消息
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
            {!rows.length && !standaloneDiffs.length && !working && thread.status !== 'failed' && (
              <p className="text-muted-foreground">暂无消息</p>
            )}
            {working && (
              <p role="status" className="text-muted-foreground">
                {thread.stopping ? '正在停止…' : '处理中…'}
              </p>
            )}
            {thread.status === 'failed' && (
              <p role="alert" className="text-destructive">
                执行失败
              </p>
            )}
            <Notice error={reply.error ?? stop.error} />
          </div>
        </div>
        {!pinned && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
            <div className="pointer-events-auto rounded-lg bg-background shadow-sm">
              <Button
                variant="outline"
                aria-label="回到底部"
                onClick={() => {
                  jumping.current = true
                  pin.current = true
                  setPinned(true)
                  const el = log.current
                  if (el) {
                    if (typeof el.scrollTo === 'function') {
                      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
                    } else {
                      el.scrollTop = el.scrollHeight
                    }
                  }
                }}
              >
                <ArrowDown aria-hidden="true" />
                回到底部
              </Button>
            </div>
          </div>
        )}
      </div>
      {thread.ownedByCurrentUser && (thread.replyAvailable || working) ? (
        <Composer
          draft={draft}
          update={(patch) => {
            update({ ...patch, submissionId: undefined })
          }}
          welcome={false}
          working={working}
          disabled={sending || stop.isPending || thread.stopping}
          stop={() => stop.mutate(view)}
          submit={() => {
            if (client.isMutating({ mutationKey })) return
            const requestId = draft.submissionId ?? crypto.randomUUID()
            update({ submissionId: requestId })
            reply.mutate({ requestId, text: draft.text.trim() })
          }}
        />
      ) : (
        <p className="border-t p-4 text-center text-xs text-muted-foreground">此线程当前只读</p>
      )}
    </div>
  )
}
