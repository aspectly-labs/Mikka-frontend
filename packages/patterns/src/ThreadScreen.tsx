import { lazy, Suspense, useEffect } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { Link } from '@tanstack/react-router'
import { Button } from '@mikka/ui'
import type { Account, Bot, Detail } from '@mikka/client'
import { lostConnection } from './SendFailure'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { AgentSteeringBar } from './AgentSteeringBar'
import { ForemanModelPicker, useWorkerPicker, useForemanMenu } from './ModelPicker'
import { Conversation, ConversationItem, ConversationProvider, ScrollToLatest } from './ai-elements/chat'
import { harnessBrand } from './ProviderMark'
import { BotChat } from './BotChat'
import { replyDraft, threadReplyTarget } from './replyDraft'
import { useDraftDefaults } from './NewThreadPickers'
import { useDiffView } from './diffViewPreference'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { threadContextName } from './factoryIdentity'
import { MergeIssueNotice, ThreadHeader } from './FactoryFlow'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import { ThreadPlanChecklist } from './ThreadPlanChecklist'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'
import { Notice, type DiffView } from './controls'
import { ThreadMessage, ThreadStreamStatus } from './ThreadMessageRow'
import { resolveTurnCheckpointTarget, resolveTurnForkTarget, useThreadTurnActions } from './threadTurnTargets'
import { useWorkThread, type WorkThreadState } from './useWorkThread'

type Translate = UseTranslationResponse<'threads', undefined>['t']
type TurnActions = ReturnType<typeof useThreadTurnActions>
const FactoryHandoff = lazy(() => import('./FactoryHandoffCards'))
const NativeQuestions = lazy(() => import('./NativeQuestions'))
const QuotaRecovery = lazy(() => import('./QuotaRecovery'))
const ThreadTurnOverlays = lazy(() => import('./ThreadTurnModals'))

type Props = {
  account: Account
  scope: string
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
}

export function ThreadScreen(p: Props & { bot?: Bot; threadId?: string }) {
  const { t } = useTranslation('threads')
  const { bot, threadId, account, scope, bots, draft, update } = p
  if (bot)
    return (
      <ConversationProvider key={bot.id}>
        <BotChat account={account} scope={scope} bots={bots} draft={draft} update={update} bot={bot} />
      </ConversationProvider>
    )
  if (threadId)
    return (
      <ConversationProvider key={threadId}>
        <WorkThread screen={p} threadId={threadId} />
      </ConversationProvider>
    )
  return <p className="m-auto text-muted-foreground">{t('Select a bot or work thread')}</p>
}

function findLatestAssistantIndex(rows: WorkThreadState['rows']) {
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].from === 'coordinator' && !rows[i].childThreadId) return i
  }
  return -1
}

function renderThreadMessageList(
  t: Translate,
  scope: string,
  state: WorkThreadState,
  view: Detail,
  pane: ReturnType<typeof useConversationPane>,
  resolvedDiffView: DiffView,
  working: boolean,
  showComposer: boolean,
  turnActions: TurnActions,
) {
  const [older, , reply, stop] = state.mutations
  const { rows, projection, handoff, workerRuns, activityError, refetchActivity, invalidateFactory } = state
  const busy = projection.refreshingFlow || state.history.isRefetching
  const { thread } = view
  const before = view.foreman?.before ?? view.historyPage.before
  const hasActivity = workerRuns.length || activityError || projection.flowError || handoff || state.native
  const isEmpty = !rows.length && !hasActivity && projection.flow.outcome !== 'delivery'
  const latestAssistantIdx = findLatestAssistantIndex(rows)
  const runMessageIds = new Set(view.messages.map((message) => message.id))
  return (
    <Conversation label={t('Thread messages')} viewport={state.log} streaming={working}>
      {before && (
        <ConversationItem messageId="older">
          <Button disabled={older.isPending} onClick={() => older.mutate(before)}>
            {t('Load earlier messages')}
          </Button>
        </ConversationItem>
      )}
      {!!older.error && (
        <ConversationItem messageId="error">
          <Notice error={older.error} />
        </ConversationItem>
      )}
      {rows.map((item, i) => {
        const id = item.id ?? item.delivery?.turnRunId ?? item.from + ':' + i
        if (item.childThreadId)
          return (
            <ConversationItem key={id} messageId={id}>
              <Link to="/" search={{ view: 'thread:' + item.childThreadId }}>
                <span className="font-medium underline underline-offset-4">{t('Open new task')}</span>
              </Link>
            </ConversationItem>
          )
        const forkTarget = resolveTurnForkTarget(item, thread, runMessageIds)
        const checkpointTarget = resolveTurnCheckpointTarget(
          item,
          thread,
          turnActions.liveRepo,
          i === latestAssistantIdx,
        )
        return (
          <ConversationItem key={id} messageId={id} scrollAnchor={item.from === 'person'}>
            <ThreadMessage
              item={item}
              scope={scope}
              thread={thread}
              diffView={resolvedDiffView}
              onFork={forkTarget ? () => turnActions.setForkTarget(forkTarget) : undefined}
              onRestoreCheckpoint={
                checkpointTarget ? () => turnActions.setRestoreTarget(checkpointTarget) : undefined
              }
            />
          </ConversationItem>
        )
      })}
      <ConversationItem messageId="activity">
        <div className="flex min-w-0 flex-col gap-3 empty:hidden">
          {activityError && <Notice error={activityError} retry={refetchActivity} />}
          <WorkerRunTimeline
            scope={scope}
            flow={projection.flow}
            runs={workerRuns}
            messages={rows}
            selectedStepId={pane.selectedWorkerStepId}
            onSelectStep={pane.selectWorkerStep}
          />
          {projection.flowError && <Notice error={projection.flowError} retry={projection.refetchFlow} />}
          {!projection.flowError && <MergeIssueNotice flow={projection.flow} />}
          {!projection.flowError && handoff && (
            <Suspense fallback={null}>
              <FactoryHandoff scope={scope} handoff={handoff} busy={busy} onMutated={invalidateFactory} />
            </Suspense>
          )}
          {state.native && (
            <Suspense fallback={null}>
              <NativeQuestions
                target={state.native}
                refresh={invalidateFactory}
                stopping={thread.stopping || stop.isPending}
              />
            </Suspense>
          )}
          {state.quota ? (
            <Suspense fallback={t('Loading thread…')}>
              <QuotaRecovery key={state.quota.paused.runId} recovery={state.quota} />
            </Suspense>
          ) : (
            <ThreadStreamStatus
              thread={thread}
              isEmpty={isEmpty}
              working={working && !showComposer}
              error={lostConnection(reply.error) ? stop.error : (reply.error ?? stop.error)}
            />
          )}
        </div>
      </ConversationItem>
    </Conversation>
  )
}

function WorkComposer({
  scope,
  account,
  draft,
  update,
  state,
  view,
  working,
}: Omit<Props, 'bots'> & { state: WorkThreadState; view: Detail; working: boolean }) {
  const { t } = useTranslation('threads')
  const online = useComposerOnline()
  const pane = useConversationPane()
  const { thread } = view
  const { action, queue, stopTarget } = state
  const activeStatus = resolveActiveThreadStatus(state.projection.flow.stage, state.workerRuns)
  const [, sending, reply, stop, submitReply] = state.mutations
  const target = view.foreman?.target === 'foreman' ? (view.thread.detail.botId ?? undefined) : undefined
  const choice = draft.foremanModel ?? (view.foreman?.turnId ? (view.foreman.choice ?? null) : undefined)
  const menu = useForemanMenu(scope, account.workspace.id, target, {
    choice,
    threadId: view.thread.threadId,
    error: reply.error,
  })
  const firstChoice = target && view.foreman?.turnId === null ? menu.picked : undefined
  useDraftDefaults({ draft, update }, firstChoice)
  const { edit: change, review } = replyDraft(draft, threadReplyTarget(view), reply.error, (patch) => {
    reply.reset()
    stop.reset()
    queue.change.reset()
    update({ foremanModel: draft.foremanModel ?? firstChoice, ...patch })
  })
  const worker = useWorkerPicker(scope, view, working, draft, change, sending, reply.error)
  return (
    <Composer
      online={online}
      draft={draft}
      update={change}
      review={review}
      welcome={false}
      working={working}
      activeReply={working ? action : undefined}
      commands={view.runtimeCommands?.commands}
      sendDisabled={!worker.ready || (!!target && !menu.ready)}
      dock={
        <>
          {menu.notice}
          {worker.notice}
          <Notice error={queue.change.error} />
          {queue.change.data?.status === 'tooLate' && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Too late to change this message.')}
            </p>
          )}
          <AgentSteeringBar
            items={queue.items}
            onSteerNow={queue.onSteerNow}
            onCancel={queue.onCancel}
            disabled={!online || sending || stop.isPending}
          />
          <ThreadPlanChecklist items={view.plan} />
          {working && thread.status !== 'waiting_input' && (
            <ThreadStatusStrip
              stage={activeStatus.stage}
              stopping={thread.stopping}
              queued={thread.status === 'queued'}
              activeStep={activeStatus.activeStep}
              onSelectStep={pane.selectWorkerStep}
            />
          )}
        </>
      }
      disabled={sending || stop.isPending || thread.stopping}
      stop={stopTarget ? () => stop.mutate(stopTarget) : undefined}
      model={
        <>
          {view.foreman?.target === 'foreman' && thread.detail.botId && (
            <ForemanModelPicker
              scope={scope}
              menu={menu}
              botId={thread.detail.botId}
              disabled={sending || stop.isPending}
              choice={choice}
              change={(foremanModel) => change({ foremanModel })}
            />
          )}
          {worker.picker}
        </>
      }
      retrySend={
        lostConnection(reply.error) && !sending && !review && action && reply.variables
          ? () => reply.mutate(reply.variables!)
          : undefined
      }
      submit={() =>
        submitReply({
          ...draft,
          foremanModel: worker.choice ? menu.picked : (draft.foremanModel ?? firstChoice),
          modelChoice: worker.choice,
        })
      }
    />
  )
}

function WorkThread({ threadId, screen }: { threadId: string; screen: Props }) {
  const { scope, account, bots, draft, update } = screen
  const { t } = useTranslation('threads')
  const resolvedDiffView = useDiffView()
  const pane = useConversationPane()
  const state = useWorkThread(threadId, scope, account, update)
  const { history, view, projection, stopTarget: activeStopTarget } = state
  const turnActions = useThreadTurnActions(scope, account.workspace.id, view)
  const [, , , stop] = state.mutations
  const registerStop = pane.registerStop
  useEffect(() => {
    if (!registerStop) return
    registerStop(activeStopTarget && !stop.isPending ? () => stop.mutate(activeStopTarget) : undefined)
    return () => registerStop(undefined)
  }, [registerStop, activeStopTarget, stop])
  if (history.error || !view)
    return (
      <div className="flex flex-1 flex-col min-h-0">
        <div className="flex h-11 shrink-0 items-center justify-end border-b border-border px-4">
          <InspectorToggleButton />
        </div>
        {history.error ? (
          <Notice error={history.error} retry={history.refetch} />
        ) : (
          <p role="status" className="m-auto">
            {t('Loading thread…')}
          </p>
        )}
      </div>
    )
  const { thread } = view
  const working = ACTIVE_THREAD_STATUSES.has(thread.status) || !!state.native
  const showComposer = Boolean(thread.ownedByCurrentUser && (state.action || working))
  return (
    <div data-slot="thread-screen" className="flex flex-1 flex-col min-h-0">
      <ThreadHeader
        contextName={threadContextName(bots, thread.detail.botId, account.workspace.name)}
        threadName={thread.detail.name}
        executor={harnessBrand(thread.detail.harness)}
        flow={projection.flow}
        reviewing={state.handoff?.kind === 'pr_review'}
        trailing={
          <>
            <ScrollToLatest />
            <InspectorToggleButton />
          </>
        }
      />
      {(turnActions.forkTarget || turnActions.restoreTarget || turnActions.restored) && (
        <Suspense fallback={null}>
          <ThreadTurnOverlays
            scope={scope}
            actions={turnActions}
            invalidateFactory={state.invalidateFactory}
            onForked={(forkedThreadId) => void pane.open?.({ threadId: forkedThreadId })}
          />
        </Suspense>
      )}
      {renderThreadMessageList(
        t,
        scope,
        state,
        view,
        pane,
        resolvedDiffView,
        working,
        showComposer,
        turnActions,
      )}
      {showComposer ? (
        <WorkComposer
          scope={scope}
          account={account}
          draft={draft}
          update={update}
          state={state}
          view={view}
          working={working}
        />
      ) : (
        !state.quota && (
          <p className="border-t p-4 text-center text-xs text-muted-foreground">
            {t('This thread is read-only')}
          </p>
        )
      )}
    </div>
  )
}
