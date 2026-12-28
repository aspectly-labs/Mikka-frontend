import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient, useInfiniteQuery } from '@tanstack/react-query'
import {
  api,
  ApiError,
  send,
  follow,
  pendingTurn,
  type Account,
  type Bot,
  type Chat,
  type Submission,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowDown, LoaderCircle, ListTodo, MessagesSquare, GitPullRequest } from 'lucide-react'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { BotModelPicker } from './ModelPicker'
import { MessageRenderer } from './MessageRenderer'
import { BotFactoryStrip } from './FactoryFlow'
import { Icon, Notice, useIntentKey } from './controls'

const examples = [
  ['梳理待办', ListTodo, '帮我梳理工作区里未完成的任务，按优先级列出下一步。'],
  ['跟进线程', MessagesSquare, '汇总最近的工作线程，指出哪些需要我回应。'],
  ['汇总 PR', GitPullRequest, '汇总当前开放的 PR，列出待处理的评审意见和失败的检查。'],
] as const

function useBotChatQueries(scope: string, botId: string) {
  const client = useQueryClient()
  const queryKey = [scope, 'chat', botId]
  const history = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.history(botId, signal, client.getQueryData<Chat>(queryKey)),
  })
  const denied = history.error instanceof ApiError && [401, 403].includes(history.error.status)
  const chat = denied ? undefined : history.data
  const before = chat?.historyBefore
  const older = useInfiniteQuery({
    queryKey: [scope, 'older', botId, before],
    initialPageParam: before ?? 0,
    enabled: false,
    queryFn: async ({ pageParam, signal }) => {
      const held = client.getQueryState<Chat>(queryKey)
      const { sources, ...page } = await api.older(botId, pageParam, signal)
      // Include older sources in future access checks, never over a newer poll or denial.
      if (!signal.aborted && held?.data && held === client.getQueryState(queryKey))
        client.setQueryData(queryKey, { ...held.data, sources: { ...sources, ...held.data.sources } })
      return page
    },
    getNextPageParam: (page) => page.historyBefore ?? undefined,
  })
  const commands = useQuery({
    queryKey: [scope, 'commands', botId],
    queryFn: ({ signal }) => api.commands(botId, signal),
  })
  return [queryKey, history, chat, before, older, commands] as const
}

function useBotChatTurn(
  botId: string,
  queryKey: string[],
  refetchHistory: () => Promise<unknown>,
  update: (patch: Partial<Draft>, completedId?: string) => void,
  onPin: (pinned: boolean) => void,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [reply, setReply] = useState('')
  const [pending, setPending] = useState<Submission>()
  const [failed, setFailed] = useState<Submission>()
  const [admitting, setAdmitting] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const turn = useMutation({
    networkMode: 'always',
    mutationFn: async (input: Submission) => {
      const session = new AbortController()
      controller.current = session
      let accepted = false
      try {
        const delivery = await send(input, AbortSignal.any([session.signal, AbortSignal.timeout(45000)]))
        session.signal.throwIfAborted()
        accepted = true
        setAdmitting(false)
        update({ text: '', image: undefined, mentions: undefined, submissionId: undefined }, input.id)
        await follow(delivery, session.signal, setReply)
      } catch (error) {
        if (!accepted && !session.signal.aborted) setFailed(input)
        if (!session.signal.aborted) throw error
      } finally {
        controller.current = null
        await client.invalidateQueries({ queryKey })
      }
    },
    onSettled: () => {
      setAdmitting(false)
      setPending(undefined)
      setReply('')
    },
  })
  function submit(input: Submission) {
    if (turn.isPending || controller.current) return
    setFailed(undefined)
    onPin(true)
    setAdmitting(true)
    update({ submissionId: input.id })
    setPending(input)
    turn.mutate(input)
  }
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: () => api.stop(botId, intents.keyFor('stop:' + botId)),
    onSuccess: async (result) => {
      intents.clear('stop:' + botId)
      if (result.stopped) controller.current?.abort()
      await refetchHistory()
    },
  })
  const retry = useMutation({
    networkMode: 'always',
    mutationFn: () => api.retry(botId, intents.keyFor('retry:' + botId)),
    onSuccess: async () => {
      intents.clear('retry:' + botId)
      turn.reset()
      await refetchHistory()
    },
  })
  return [reply, pending, failed, setFailed, admitting, turn, submit, stop, retry] as const
}

function useBotChatScroll(
  reply: string,
  chat: Chat | undefined,
  pending: Submission | undefined,
  pinned: boolean,
  olderData: unknown,
) {
  const log = useRef<HTMLDivElement>(null)
  const anchor = useRef<number>(0)
  useLayoutEffect(() => {
    const element = log.current
    if (!element) return
    if (anchor.current) {
      element.scrollTop = element.scrollHeight - anchor.current
      anchor.current = 0
    } else if (pinned) element.scrollTop = element.scrollHeight
  }, [reply, chat, pending, pinned, olderData])
  return [log, anchor] as const
}

type QueriesTuple = ReturnType<typeof useBotChatQueries>
type TurnTuple = ReturnType<typeof useBotChatTurn>
type ScrollTuple = ReturnType<typeof useBotChatScroll>

function renderBotMessageLog(
  scroll: ScrollTuple,
  queries: QueriesTuple,
  botName: string,
  chat: Chat,
  visible: ReturnType<typeof pendingTurn> | undefined,
  pending: Submission | undefined,
  working: boolean,
  onPin: (pinned: boolean) => void,
) {
  const [log, anchor] = scroll
  const [, , , before, older] = queries
  const previous = older.data?.pages.toReversed().flatMap((page) => page.items) ?? []
  return (
    <div
      ref={log}
      tabIndex={0}
      role="region"
      aria-label="聊天消息"
      className="capy-scroll flex-1 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onScroll={(event) => {
        const el = event.currentTarget
        onPin(el.scrollHeight - el.scrollTop - el.clientHeight < 60)
      }}
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-5 sm:px-7 py-6">
        {!!before && (!older.data || older.hasNextPage) && (
          <Button
            disabled={older.isFetching}
            onClick={() => {
              if (log.current) anchor.current = log.current.scrollHeight - log.current.scrollTop
              void older.fetchNextPage()
            }}
          >
            加载更早的消息
          </Button>
        )}
        <Notice error={older.error} />
        {[...previous, ...(visible?.items ?? chat.items)].map((item) => (
          <MessageRenderer
            name={botName}
            sources={chat.sources}
            key={item.id ?? item.submissionId ?? item.position}
            item={item}
          />
        ))}
        {pending && visible?.showPerson && (
          <MessageRenderer
            name={botName}
            item={{ from: 'person', text: pending.text, tools: [], images: pending.image ? 1 : 0 }}
          />
        )}
        {visible?.reply && (
          <MessageRenderer
            name={botName}
            sources={chat.sources}
            item={{ from: 'coordinator', text: visible.reply, tools: [] }}
          />
        )}
        {working && (
          <div role="status" className="flex items-center gap-2 text-muted-foreground">
            <LoaderCircle />
            处理中
          </div>
        )}
      </div>
    </div>
  )
}

function renderBotChatNotices(
  chat: Chat,
  working: boolean,
  queries: QueriesTuple,
  turnState: TurnTuple,
  draftText: string,
  online: boolean,
) {
  const [, history] = queries
  const [, , failed, , , turn, submit, stop, retry] = turnState
  return (
    <div className="mx-auto w-full max-w-4xl px-5">
      {chat.error && !working && (
        <div role="alert" className="text-destructive">
          回复中断
          <Button disabled={!online || !chat.enabled} onClick={() => retry.mutate()}>
            重新生成
          </Button>
          {retry.data?.queued === false && '暂时无法重新生成'}
        </div>
      )}
      <Notice error={retry.error} />
      {!chat.enabled && <p role="alert">此 Bot 暂时无法发送消息</p>}
      <Notice error={history.error} retry={history.refetch} />
      {(!chat.error || failed) && (
        <Notice
          error={turn.error}
          retry={online && failed && failed.text === draftText.trim() ? () => submit(failed) : undefined}
        />
      )}
      <Notice error={stop.error} />
    </div>
  )
}

export function BotChat({
  account,
  scope,
  bot,
  bots,
  draft,
  update,
}: {
  account: Account
  scope: string
  bot: Bot
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
}) {
  const online = useComposerOnline()
  const [pinned, pin] = useState(true)
  const queries = useBotChatQueries(scope, bot.id)
  const [queryKey, history, chat, , older, commands] = queries
  const turnState = useBotChatTurn(bot.id, queryKey, history.refetch, update, pin)
  const [reply, pending, failed, setFailed, admitting, turn, submit, stop, retry] = turnState
  const scroll = useBotChatScroll(reply, chat, pending, pinned, older.data)
  if (!chat)
    return history.error ? (
      <Notice error={history.error} retry={history.refetch} />
    ) : (
      <p className="m-auto text-muted-foreground" role="status">
        正在加载聊天…
      </p>
    )
  const visible = pending && pendingTurn(chat.items, pending.id, reply)
  const working = turn.isPending || chat.working || retry.isPending
  const empty = !chat.items.length && !working && !chat.error
  return (
    <div className="flex flex-col min-h-0 flex-1 overflow-auto">
      {!empty && <BotFactoryStrip working={working} failed={Boolean(chat.error)} />}
      {!empty && renderBotMessageLog(scroll, queries, bot.name, chat, visible, pending, working, pin)}
      {!pinned && (
        <div className="mx-auto">
          <Icon label="回到底部" action={() => pin(true)}>
            <ArrowDown />
          </Icon>
        </div>
      )}
      {renderBotChatNotices(chat, working, queries, turnState, draft.text, online)}
      <Composer
        online={online}
        allowImages
        placeholder={empty ? '描述任务，或用 @ 提及 Bot' : '给 ' + bot.name + ' 发消息'}
        examples={empty ? examples : undefined}
        welcome={empty}
        bots={bots}
        commands={commands.data?.commands}
        working={working}
        stop={() => stop.mutate()}
        disabled={admitting || stop.isPending || retry.isPending || (!working && !!history.error)}
        sendDisabled={!chat.enabled}
        draft={pending ? { text: '' } : draft}
        update={(patch) => {
          turn.reset()
          setFailed(undefined)
          update({ ...patch, submissionId: undefined })
        }}
        model={<BotModelPicker bot={bot} workspace={account.workspace.id} scope={scope} disabled={working} />}
        submit={(extras) =>
          submit(
            failed ?? {
              id: draft.submissionId ?? crypto.randomUUID(),
              botId: bot.id,
              owner: account.currentAccountId,
              workspace: account.workspace.id,
              text: draft.text.trim(),
              ...extras,
            },
          )
        }
      />
    </div>
  )
}
