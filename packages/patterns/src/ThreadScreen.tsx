import { lazy, Suspense, useEffect } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { Link } from '@tanstack/react-router'
import type { Account, Bot, Detail } from '@mikka/client'
import { lostConnection } from './SendFailure'
import type { Draft } from './Composer'
import { useComposerOnline } from './composerShared'
import { Conversation, ConversationItem, ConversationProvider, ScrollToLatest } from './ai-elements/chat'
import { harnessBrand } from './ProviderMark'
import { BotChat } from './BotChat'
import { useDiffView } from './diffViewPreference'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { threadContextName } from './factoryIdentity'
import { MergeIssueNotice, ThreadHeader } from './FactoryFlow'
import { WorkerRunTimeline } from './WorkerTimeline'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'
import { Notice, type DiffView } from './controls'
import { ThreadMessage, ThreadStreamStatus } from './ThreadMessageRow'
import {
  resolveTurnBranchTarget,
  resolveTurnCheckpointTarget,
  resolveTurnForkTarget,
  useThreadTurnActions,
} from './threadTurnTargets'
import { useWorkThread, type WorkThreadState } from './useWorkThread'

const WorkComposer = lazy(() => import('./WorkComposer'))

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
  return (
    <Conversation
      positionKey={scope + ':thread:' + thread.threadId}
      label={t('Thread messages')}
      onReady={state.setLog}
      streaming={working}
      earlier={{
        cursor: before ? JSON.stringify(before) : undefined,
        loading: older.isPending,
        error: older.error,
        load: () => before && older.mutate(before),
      }}
    >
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
        const forkTarget = resolveTurnForkTarget(item, thread)
        const branchTarget = resolveTurnBranchTarget(item, thread)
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
              onBranch={branchTarget ? () => turnActions.setBranchTarget(branchTarget) : undefined}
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
            <>
              <ThreadStreamStatus thread={thread} isEmpty={isEmpty} working={working && !showComposer} />
              {reply.error && !lostConnection(reply.error) ? (
                <Notice sendFailure error={reply.error} />
              ) : (
                <Notice error={stop.error} />
              )}
            </>
          )}
        </div>
      </ConversationItem>
    </Conversation>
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
  const [, sending, , stop] = state.mutations
  const online = useComposerOnline()
  const canStop = online && !sending && !stop.isPending && !view?.thread.stopping
  const registerStop = pane.registerStop
  useEffect(() => {
    if (!registerStop) return
    registerStop(activeStopTarget && canStop ? () => stop.mutate(activeStopTarget) : undefined)
    return () => registerStop(undefined)
  }, [registerStop, activeStopTarget, canStop, stop])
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
      {(turnActions.forkTarget ||
        turnActions.branchTarget ||
        turnActions.restoreTarget ||
        turnActions.restored) && (
        <Suspense fallback={null}>
          <ThreadTurnOverlays
            scope={scope}
            actions={turnActions}
            invalidateFactory={state.invalidateFactory}
            onForked={(target) => void pane.open?.(target)}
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
        <Suspense fallback={null}>
          <WorkComposer
            liveRepo={turnActions.liveRepo}
            scope={scope}
            account={account}
            bots={bots}
            draft={draft}
            update={update}
            state={state}
            view={view}
            working={working}
          />
        </Suspense>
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
