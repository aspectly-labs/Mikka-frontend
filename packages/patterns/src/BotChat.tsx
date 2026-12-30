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
type ChatTurn = Submission & { local: boolean }

const examples = [
  [
    'Prioritize tasks',
    ListTodo,
    'List the next steps for unfinished tasks in this workspace, in priority order.',
  ],
  ['Catch up', MessagesSquare, 'Summarize recent threads and flag any that need my reply.'],
  ['Review open PRs', GitPullRequest, 'Summarize open PRs, unresolved review comments, and failed checks.'],
] as const

function earlierMetadata<T>(held: Record<string, T>, current: Record<string, T>, page?: Record<string, T>) {
  const merged = { ...current }
  // A refresh can revoke a grant by omitting it. Only add IDs the refresh didn't check.
  for (const id in page) if (!(id in held) && !(id in current)) merged[id] = page[id]
  return merged
}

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
    queryFn: async ({ pageParam, signal, queryKey: olderKey }) => {
      const held = client.getQueryData<Chat>(queryKey)
      const { sources, artifacts, ...page } = await api.older(botId, pageParam, signal)
      // Join any poll that started without this page's IDs before adding them to future access checks.
      while (!signal.aborted && client.isFetching({ queryKey, exact: true }))
        await history.refetch({ cancelRefetch: false })
      signal.throwIfAborted()
      const current = client.getQueryState<Chat>(queryKey)
      if (!held || current?.status !== 'success' || !current.data || current.data.historyBefore !== before) {
        // History owns its error. Discard the page so retry doesn't restore it or a stale denial.
        await client.cancelQueries({ queryKey: olderKey, exact: true })
        return page
      }
      client.setQueryData(queryKey, {
        ...current.data,
        sources: earlierMetadata(held.sources, current.data.sources, sources),
        artifacts: earlierMetadata(held.artifacts, current.data.artifacts, artifacts),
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
  const [pending, setPending] = useState<ChatTurn>()
  const [failed, setFailed] = useState<ChatTurn>()
  const [admitting, setAdmitting] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])

  const turn = useMutation({
    networkMode: 'always',
    mutationFn: async (input: ChatTurn) => {
      const session = new AbortController()
      controller.current = session
      let accepted = false
      try {
        const delivery = input.local
          ? await api
              .startThread({
                surface: 'bot',
                botId: input.botId,
                requestId: input.id,
                expectedOwnerId: input.owner,
                expectedWorkspaceId: input.workspace,
                message: input.text,
                foremanModel: { id: input.expectedModelId },
              })
              .then(() => null)
          : await send(input, AbortSignal.any([session.signal, AbortSignal.timeout(45000)]))
        accepted = true
        // Admission can finish after the tab closes. Clear only the submitted draft.
        update(
          {
            text: '',
            image: undefined,
            mentions: undefined,
            submissionId: undefined,
            foremanModel: undefined,
          },
          input.id,
        )
        // Device Stop needs the attempt ID from the first history refresh.
        if (delivery && !session.signal.aborted) {
          setAdmitting(false)
          await follow(delivery, session.signal, setReply)
        }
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
  function submit(input: ChatTurn) {
    if (turn.isPending || controller.current) return
    setFailed(undefined)
    scrollToEnd()
    setAdmitting(true)
    update({ submissionId: input.id, foremanModel: { id: input.expectedModelId } })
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
  online: boolean,
  local: boolean,
  retryInput?: ChatTurn,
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
        <Notice error={turn.error} retry={online && retryInput ? () => submit(retryInput) : undefined} />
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

type BotChatProps = {
  account: Account
  scope: string
  bot: Bot
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  open?: OpenView
}

export function BotChat({ account, scope, bot, bots, draft, update, open: openProp }: BotChatProps) {
  const { t } = useTranslation('threads')
  const pane = useConversationPane()
  const open = openProp ?? pane.open
  const online = useComposerOnline()
  const queries = useBotChatQueries(scope, bot.id)
  const [queryKey, history, chat, , , commands] = queries
  const turnState = useBotChatTurn(bot.id, queryKey, history.refetch, chat?.deviceTurn, update)
  const [reply, pending, failed, setFailed, admitting, turn, submit, stop, retry] = turnState
  const menu = useForemanMenu(scope, account.workspace.id, bot.id, {
    sharedId: draft.foremanModel?.id,
    error: turn.error ?? retry.error,
  })
  const { local, selected, ready } = menu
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
  const retryInput =
    failed && failed.expectedModelId === selected?.id && failed.text === draft.text.trim()
      ? failed
      : undefined
  const canSend = ready && !changingModel && chat.enabled
  function edit(patch: Partial<Draft>) {
    turn.reset()
    setFailed(undefined)
    update({
      ...patch,
      submissionId: undefined,
      foremanModel:
        (patch.text ?? draft.text) ? (patch.foremanModel ?? draft.foremanModel ?? menu.picked) : undefined,
    })
  }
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
        {renderBotChatNotices(t, chat, working, queries, turnState, online && canSend, local, retryInput)}
        <Composer
          online={online}
          dock={menu.notice}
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
          sendDisabled={!canSend || (local && !!(draft.image || draft.mentions?.length))}
          draft={pending ? { text: '' } : draft}
          update={edit}
          model={
            <ForemanModelPicker
              botId={bot.id}
              menu={menu}
              scope={scope}
              disabled={working}
              saved={(id) => edit({ foremanModel: { id } })}
            />
          }
          submit={(extras) =>
            selected &&
            submit(
              retryInput ?? {
                id: draft.submissionId ?? crypto.randomUUID(),
                botId: bot.id,
                owner: account.currentAccountId,
                local,
                expectedModelId: selected.id,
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
