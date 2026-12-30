import { factoryName } from './factoryIdentity'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient, useInfiniteQuery, useIsMutating } from '@tanstack/react-query'
import { WorkspaceAwaySummaryCard } from './AwaySummaryCard'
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
import { ListTodo, MessagesSquare, GitPullRequest } from 'lucide-react'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { ForemanModelPicker, useForemanMenu } from './ModelPicker'
import { Conversation, ConversationItem, ScrollToLatest, useMessageScroller } from './ai-elements/chat'
import { WorkerMark } from './WorkerMark'
import { MessageRenderer } from './MessageRenderer'
import { BotReplyAttachments } from './BotReplyAttachments'
import { Notice, useIntentKey, type OpenView } from './controls'

type Translate = UseTranslationResponse<'threads', undefined>['t']

const examples = [
  [
    'Prioritize tasks',
    ListTodo,
    'List the next steps for unfinished tasks in this workspace, in priority order.',
  ],
  ['Catch up', MessagesSquare, 'Summarize recent threads and flag any that need my reply.'],
  ['Review open PRs', GitPullRequest, 'Summarize open PRs, unresolved review comments, and failed checks.'],
] as const

function useBotChatQueries(scope: string, botId: string) {
  const client = useQueryClient()
  const queryKey = [scope, 'chat', botId]
  const history = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.history(botId, signal, client.getQueryData<Chat>(queryKey)),
    refetchInterval: (query) => (query.state.data?.deviceTurn ? 1200 : false),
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
      const { sources, artifacts, ...page } = await api.older(botId, pageParam, signal)
      // Include older sources in future access checks, never over a newer poll or denial.
      if (!signal.aborted && held?.data && held === client.getQueryState(queryKey))
        client.setQueryData(queryKey, {
          ...held.data,
          sources: { ...sources, ...held.data.sources },
          artifacts: { ...artifacts, ...held.data.artifacts },
        })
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
  active: Chat['deviceTurn'],
  update: (patch: Partial<Draft>, completedId?: string) => void,
) {
  const { scrollToEnd } = useMessageScroller()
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
        const delivery = input.deviceModel
          ? await api
              .startThread({
                surface: 'bot',
                botId: input.botId,
                requestId: input.id,
                expectedOwnerId: input.owner,
                expectedWorkspaceId: input.workspace,
                message: input.text,
                foremanModel: { id: input.deviceModel },
              })
              .then(() => null)
          : await send(input, AbortSignal.any([session.signal, AbortSignal.timeout(45000)]))
        session.signal.throwIfAborted()
        accepted = true
        // Device Stop needs the attempt ID from the first history refresh.
        if (delivery) setAdmitting(false)
        update({ text: '', image: undefined, mentions: undefined, submissionId: undefined }, input.id)
        if (delivery) await follow(delivery, session.signal, setReply)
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
    scrollToEnd()
    setAdmitting(true)
    update({ submissionId: input.id })
    setPending(input)
    turn.mutate(input)
  }
  const stop = useMutation({
    networkMode: 'always',
    mutationFn: () =>
      active
        ? api.stopDeviceTurn(active, intents.keyFor('stop:' + active.attemptId))
        : api.stop(botId, intents.keyFor('stop:' + botId)),
    onSuccess: async (result) => {
      intents.clear('stop:' + (active?.attemptId ?? botId))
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

type QueriesTuple = ReturnType<typeof useBotChatQueries>
type TurnTuple = ReturnType<typeof useBotChatTurn>
function renderBotMessageLog(
  t: Translate,
  queries: QueriesTuple,
  botName: string,
  chat: Chat,
  visible: ReturnType<typeof pendingTurn> | undefined,
  pending: Submission | undefined,
  working: boolean,
  open?: OpenView,
) {
  const [, , , before, older] = queries
  const previous = older.data?.pages.toReversed().flatMap((page) => page.items) ?? []
  return (
    <Conversation label={t('Chat messages')} streaming={!!visible?.reply}>
      {!!before && (!older.data || older.hasNextPage) && (
        <ConversationItem messageId="older">
          <Button disabled={older.isFetching} onClick={() => void older.fetchNextPage()}>
            {t('Load earlier messages')}
          </Button>
        </ConversationItem>
      )}
      {!!older.error && (
        <ConversationItem messageId="error">
          <Notice error={older.error} />
        </ConversationItem>
      )}
      {[...previous, ...(visible?.items ?? chat.items)].map((item) => {
        const id = String(item.id ?? item.submissionId ?? item.position)
        return (
          <ConversationItem key={id} messageId={id} scrollAnchor={item.from === 'person'}>
            <MessageRenderer
              name={botName}
              sources={chat.sources}
              item={item}
              attachment={
                item.from === 'coordinator' && <BotReplyAttachments item={item} chat={chat} open={open} />
              }
            />
          </ConversationItem>
        )
      })}
      {pending && visible?.showPerson && (
        <ConversationItem messageId={pending.id} scrollAnchor>
          <MessageRenderer
            name={botName}
            item={{ from: 'person', text: pending.text, tools: [], images: pending.image ? 1 : 0 }}
          />
        </ConversationItem>
      )}
      {visible?.reply ? (
        <ConversationItem messageId="stream">
          <MessageRenderer
            name={botName}
            sources={chat.sources}
            item={{
              from: 'coordinator',
              text: visible.reply,
              tools: [],
              parts: [{ type: 'text', text: visible.reply, state: 'streaming' }],
            }}
          />
        </ConversationItem>
      ) : (
        working && (
          <ConversationItem messageId="working">
            <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <WorkerMark working />
              {t('Working…')}
            </div>
          </ConversationItem>
        )
      )}
    </Conversation>
  )
}

function renderBotChatNotices(
  t: Translate,
  chat: Chat,
  working: boolean,
  queries: QueriesTuple,
  turnState: TurnTuple,
  draftText: string,
  online: boolean,
  local: boolean,
  deviceModel?: string,
) {
  const [, history] = queries
  const [, , failed, , , turn, submit, stop, retry] = turnState
  return (
    <div className="mx-auto w-full max-w-3xl px-5">
      {chat.error && !working && (
        <div role="alert" className="text-destructive">
          {t('Reply interrupted')}
          {!local && (
            <Button disabled={!online || !chat.enabled} onClick={() => retry.mutate()}>
              {t('Regenerate')}
            </Button>
          )}
          {retry.data?.queued === false && t('Unable to regenerate right now')}
        </div>
      )}
      <Notice error={retry.error} />
      {!chat.enabled && <p role="alert">{t('This bot cannot send messages right now.')}</p>}
      <Notice error={history.error} retry={history.refetch} />
      {(!chat.error || failed) && (
        <Notice
          error={turn.error}
          retry={
            online && failed && failed.deviceModel === deviceModel && failed.text === draftText.trim()
              ? () => submit(failed)
              : undefined
          }
        />
      )}
      <Notice error={stop.error} />
    </div>
  )
}

function BotHeader({ name }: { name: string }) {
  return (
    <header
      data-slot="bot-header"
      className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-4"
    >
      <span className="min-w-0 truncate text-sm font-medium text-foreground" dir="auto">
        {name}
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        <ScrollToLatest />
        <InspectorToggleButton />
      </div>
    </header>
  )
}

export function BotChat({
  account,
  scope,
  bot,
  bots,
  draft,
  update,
  open: openProp,
}: {
  account: Account
  scope: string
  bot: Bot
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  open?: OpenView
}) {
  const { t } = useTranslation('threads')
  const pane = useConversationPane()
  const open = openProp ?? pane.open
  const online = useComposerOnline()
  const queries = useBotChatQueries(scope, bot.id)
  const [queryKey, history, chat, , , commands] = queries
  const menu = useForemanMenu(scope, account.workspace.id, bot.id)
  const { local, selected, ready } = menu
  const turnState = useBotChatTurn(bot.id, queryKey, history.refetch, chat?.deviceTurn, update)
  const [reply, pending, failed, setFailed, admitting, turn, submit, stop, retry] = turnState
  const header = <BotHeader name={factoryName(bot, account.workspace.name)} />
  const changingModel = useIsMutating({ mutationKey: [scope, 'modelPreference', bot.id] }) > 0
  if (!chat)
    return (
      <div className="flex flex-1 flex-col min-h-0">
        {header}
        {history.error ? (
          <Notice error={history.error} retry={history.refetch} />
        ) : (
          <p className="m-auto text-muted-foreground" role="status">
            {t('Loading chat…')}
          </p>
        )}
      </div>
    )
  const visible = pending && pendingTurn(chat.items, pending.id, reply)
  const working = turn.isPending || chat.working || retry.isPending
  const empty = !chat.items.length && !working && !chat.error
  return (
    <div className="flex flex-col min-h-0 flex-1">
      {header}
      <div className="flex flex-col min-h-0 flex-1 overflow-auto">
        {open && (
          <WorkspaceAwaySummaryCard
            scope={scope}
            botId={bot.id}
            onOpenThread={(id) => void open('thread:' + id)}
            onOpenInbox={() => void open('inbox')}
          />
        )}
        {!empty && renderBotMessageLog(t, queries, bot.name, chat, visible, pending, working, open)}
        {renderBotChatNotices(
          t,
          chat,
          working,
          queries,
          turnState,
          draft.text,
          online && ready,
          local,
          local ? selected?.id : undefined,
        )}
        <Composer
          online={online}
          allowImages={!local}
          placeholder={
            local
              ? t('Describe a task or ask a question…')
              : empty
                ? t('Describe a task or mention a bot with @')
                : t('Message {{name}}', { name: bot.name })
          }
          examples={
            empty ? examples.map(([label, icon, prompt]) => [t(label), icon, t(prompt)] as const) : undefined
          }
          welcome={empty}
          bots={local ? undefined : bots}
          commands={local ? undefined : commands.data?.commands}
          working={working}
          stop={() => stop.mutate()}
          disabled={admitting || stop.isPending || retry.isPending || (!working && !!history.error)}
          sendDisabled={
            !chat.enabled || changingModel || !ready || (local && !!(draft.image || draft.mentions?.length))
          }
          draft={pending ? { text: '' } : draft}
          update={(patch) => {
            turn.reset()
            setFailed(undefined)
            update({ ...patch, submissionId: undefined })
          }}
          model={<ForemanModelPicker botId={bot.id} menu={menu} scope={scope} disabled={working} />}
          submit={(extras) =>
            submit(
              (failed && failed.deviceModel === (local ? selected?.id : undefined) ? failed : undefined) ?? {
                id: draft.submissionId ?? crypto.randomUUID(),
                botId: bot.id,
                owner: account.currentAccountId,
                deviceModel: local ? selected?.id : undefined,
                workspace: account.workspace.id,
                text: draft.text.trim(),
                ...extras,
              },
            )
          }
        />
      </div>
    </div>
  )
}
