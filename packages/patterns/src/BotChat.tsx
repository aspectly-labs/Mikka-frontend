import { lazy, Suspense, useEffect } from 'react'
import { BotQuoteDock } from './BotQuoteDock'
import { lostConnection } from './SendFailure'
import { replyDraft } from './replyDraft'
import { workerSetupFailure } from './WorkerSetup'
import { factoryName } from './factoryIdentity'
import { useBotChatQueries, useBotChatTurn, type ChatTurn } from './useBotChatQueries'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { useIsMutating } from '@tanstack/react-query'
import { WorkspaceAwaySummaryCard } from './AwaySummaryCard'
import { useScheduleActions } from './schedule'
import {
  billingRefusalKey,
  pendingTurn,
  type Account,
  type Bot,
  type Chat,
  type StreamSnapshot,
  type Submission,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ListTodo, MessagesSquare, GitPullRequest } from 'lucide-react'
import type { ComposerAttachment, Draft } from './Composer'
import { useComposerOnline } from './composerShared'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { ForemanModelPicker, useForemanMenu } from './ModelPicker'

const LazyComposer = lazy(() => import('./Composer'))
import { useDraftDefaults } from './NewThreadPickers'
import { Conversation, ConversationItem, ScrollToLatest } from './ai-elements/chat'
import { WorkerMark } from './WorkerMark'
import { MessageRenderer } from './MessageRenderer'
import { BotReplyAttachments } from './BotReplyAttachments'
import { Notice, type OpenView } from './controls'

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

type QueriesTuple = ReturnType<typeof useBotChatQueries>
type TurnTuple = ReturnType<typeof useBotChatTurn>
function renderBotMessageLog(
  t: Translate,
  queries: QueriesTuple,
  botName: string,
  chat: Chat,
  visible: ReturnType<typeof pendingTurn> | undefined,
  stream: StreamSnapshot,
  pending: Submission | undefined,
  working: boolean,
  open?: OpenView,
) {
  const [[scope], , , before, older] = queries
  const previous = older.data?.pages.toReversed().flatMap((page) => page.items) ?? []
  const showStream = Boolean(visible && !visible.echoed && (visible.reply || stream.parts.length > 0))
  return (
    <Conversation label={t('Chat messages')} streaming={showStream}>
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
              imageScope={scope}
              sources={chat.sources}
              factory={chat.botId}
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
            item={{
              from: 'person',
              text: pending.text,
              quote: pending.quote,
              tools: [],
              images: pending.image ? 1 : 0,
            }}
          />
        </ConversationItem>
      )}
      {showStream && visible ? (
        <ConversationItem messageId="stream">
          <MessageRenderer
            name={botName}
            sources={chat.sources}
            item={{
              from: 'coordinator',
              text: visible.reply,
              tools: [],
              parts: stream.parts,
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

function formatBotDraftText(text: string, attachments?: readonly ComposerAttachment[]) {
  const refs = (attachments ?? [])
    .filter(
      (item): item is ComposerAttachment & { fileId: string } => item.status === 'ready' && !!item.fileId,
    )
    .map((item) => `[mikka-file:${item.fileId}:${encodeURIComponent(item.name)}]`)
    .join('\n')
  const clean = text.trim()
  return refs ? (clean ? `${refs}\n\n${clean}` : refs) : clean
}

function botDraft(
  draft: Draft,
  update: BotChatProps['update'],
  menu: ReturnType<typeof useForemanMenu>,
  turnState: TurnTuple,
  current: string | null,
) {
  const [, pending, failed, setFailed, , turn] = turnState
  const retryInput =
    failed &&
    failed.expectedQuestionId === current &&
    failed.expectedModelId === menu.selected?.id &&
    failed.quote === draft.quote &&
    failed.text === formatBotDraftText(draft.text, draft.attachments)
      ? failed
      : undefined
  const editor = replyDraft(draft, current, turn.error, (patch) => {
    if (!turn.isPending) turn.reset()
    setFailed(undefined)
    const text = patch.text ?? draft.text
    update({
      ...patch,
      foremanModel:
        text || ('quote' in patch ? patch.quote : draft.quote)
          ? (patch.foremanModel ?? draft.foremanModel ?? menu.picked)
          : undefined,
    })
  })
  return { ...editor, retryInput, awaitingAcceptance: pending && pending.id === draft.submissionId }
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
  const [, , failed, , , turn, , stop, retry] = turnState
  return (
    <div className="mx-auto w-full max-w-3xl px-5">
      {chat.error && !working && (
        <div role="alert" className="text-destructive">
          {workerSetupFailure(chat.error, chat.botId) ??
            t(billingRefusalKey(chat.error) ?? 'Reply interrupted')}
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
      {(!chat.error || failed) && !retryInput && <Notice error={turn.error} />}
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

function BotLoadingState({ name, error, retry }: { name: string; error: unknown; retry: () => void }) {
  const { t } = useTranslation('threads')
  return (
    <div className="flex flex-1 flex-col min-h-0">
      <BotHeader name={name} />
      {error ? (
        <Notice error={error} retry={retry} />
      ) : (
        <p className="m-auto text-muted-foreground" role="status">
          {t('Loading chat…')}
        </p>
      )}
    </div>
  )
}

function botSubmission(
  draft: Draft,
  botId: string,
  account: Account,
  local: boolean,
  expectedModelId: string,
  expectedQuestionId: string | null,
  extras: Partial<ChatTurn> & { attachments?: ComposerAttachment[] },
): ChatTurn {
  const { attachments, ...rest } = extras
  return {
    id: draft.submissionId ?? crypto.randomUUID(),
    botId,
    owner: account.currentAccountId,
    local,
    expectedModelId,
    expectedQuestionId,
    workspace: account.workspace.id,
    quote: draft.quote,
    text: formatBotDraftText(draft.text, attachments),
    ...rest,
  }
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

function renderBotComposerDock(
  t: Translate,
  automation: ReturnType<typeof useScheduleActions>,
  menu: ReturnType<typeof useForemanMenu>,
  botId: string,
  enabled: boolean,
  quote: Draft['quote'],
  edit: (patch: Partial<Draft>) => void,
) {
  return (
    <>
      <BotQuoteDock
        botId={botId}
        enabled={enabled && !menu.local}
        local={menu.local}
        quote={quote}
        edit={edit}
      />
      {menu.notice}
      <Notice error={automation.error} />
      {automation.isSuccess && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Automation started.')}
        </p>
      )}
    </>
  )
}

function botPlaceholder(t: Translate, local: boolean, empty: boolean, name: string) {
  if (local) return t('Describe a task or ask a question…')
  return empty ? t('Describe a task or mention a bot with @') : t('Message {{name}}', { name })
}

export function BotChat({ account, scope, bot, bots, draft, update, open: openProp }: BotChatProps) {
  const { t } = useTranslation('threads')
  const { open: paneOpen, registerStop } = useConversationPane()
  const open = openProp ?? paneOpen
  const online = useComposerOnline()
  const automation = useScheduleActions(scope, account.workspace.id)
  const queries = useBotChatQueries(scope, bot.id)
  const [queryKey, history, chat, , , commands] = queries
  const turnState = useBotChatTurn(bot.id, queryKey, history.refetch, chat?.deviceTurn, update)
  const [stream, pending, , , admitting, turn, submit, stop, retry] = turnState
  const menu = useForemanMenu(scope, account.workspace.id, bot.id, {
    sharedId: draft.foremanModel?.id,
    error: turn.error ?? retry.error,
  })
  const { local, selected, ready } = menu
  useDraftDefaults({ draft, update }, menu.picked)
  const name = factoryName(bot, account.workspace.name)
  const changingModel = useIsMutating({ mutationKey: [scope, 'modelPreference', bot.id] }) > 0
  const working = turn.isPending || Boolean(chat?.working) || retry.isPending
  const controlsDisabled = !online || admitting || stop.isPending || retry.isPending
  useEffect(() => {
    if (!registerStop) return
    registerStop(working && !controlsDisabled ? () => stop.mutate() : undefined)
    return () => registerStop(undefined)
  }, [registerStop, working, controlsDisabled, stop])
  if (!chat) {
    return <BotLoadingState name={name} error={history.error} retry={history.refetch} />
  }
  const visible = pending && pendingTurn(chat.items, pending.id, stream.text)
  const empty = !chat.items.length && !working && !chat.error
  const editor = botDraft(draft, update, menu, turnState, chat.expectedQuestionId)
  const canSend = ready && !changingModel && chat.enabled
  const { edit, review, retryInput, awaitingAcceptance } = editor
  return (
    <div className="flex flex-col min-h-0 flex-1">
      <BotHeader name={name} />
      <div className="flex flex-col min-h-0 flex-1 overflow-auto">
        {open && (
          <WorkspaceAwaySummaryCard
            scope={scope}
            botId={bot.id}
            onOpenThread={(id) => void open('thread:' + id)}
            onOpenInbox={() => void open('inbox')}
          />
        )}
        {!empty && renderBotMessageLog(t, queries, bot.name, chat, visible, stream, pending, working, open)}
        {renderBotChatNotices(t, chat, working, queries, turnState, online && canSend, local, retryInput)}
        <Suspense fallback={null}>
          <LazyComposer
            online={online}
            scope={local ? undefined : scope}
            workspaceId={local ? undefined : account.workspace.id}
            botId={local ? undefined : bot.id}
            attachmentScope={!local ? { kind: 'bot', id: bot.id } : undefined}
            dock={renderBotComposerDock(
              t,
              automation,
              menu,
              bot.id,
              canSend && !working && !history.error && history.isFetchedAfterMount,
              pending ? undefined : draft.quote,
              edit,
            )}
            allowImages={!local}
            placeholder={botPlaceholder(t, local, empty, bot.name)}
            examples={empty ? examples.map(([l, i, p]) => [t(l), i, t(p)] as const) : undefined}
            welcome={empty}
            bots={local ? undefined : bots}
            commands={local ? undefined : commands.data?.commands}
            slashCapabilities={{ canNewThread: Boolean(open) }}
            onSlashAction={(a) => (
              automation.reset(),
              a.kind === 'new' ? void open?.('new') : a.kind === 'automation' && automation.run(a.schedule)
            )}
            working={working}
            stop={() => stop.mutate()}
            disabled={awaitingAcceptance || (!working && !!history.error)}
            controlsDisabled={controlsDisabled}
            sendDisabled={
              !canSend ||
              (local && !!(draft.quote || draft.image || draft.mentions?.length || draft.attachments?.length))
            }
            draft={awaitingAcceptance ? { text: '' } : draft}
            retryError={retryInput && !lostConnection(turn.error) ? turn.error : undefined}
            retrySend={retryInput && canSend && !working ? () => submit(retryInput) : undefined}
            update={edit}
            review={review}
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
                retryInput ??
                  botSubmission(draft, bot.id, account, local, selected.id, chat.expectedQuestionId, extras),
              )
            }
          />
        </Suspense>
      </div>
    </div>
  )
}
