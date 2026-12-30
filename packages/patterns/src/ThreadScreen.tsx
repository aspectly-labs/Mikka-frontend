import { lazy, Suspense } from 'react'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { Button } from '@mikka/ui'
import { Clock } from 'lucide-react'
import type { Account, Bot, Detail } from '@mikka/client'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { AgentSteeringBar } from './AgentSteeringBar'
import { WorkerMark } from './WorkerMark'
import { ModelSettingsLink, ForemanModelPicker, useWorkerPicker, useForemanMenu } from './ModelPicker'
import { Conversation, ConversationItem, ConversationProvider, ScrollToLatest } from './ai-elements/chat'
import { MessageRenderer, type MessageItem } from './MessageRenderer'
import { TurnChanges } from './TurnChanges'
import { WorkerArtifactChips } from './WorkerArtifactChips'
import { agentLabel, harnessBrand } from './ProviderMark'
import { BotChat } from './BotChat'
import { replyDraft, threadReplyTarget } from './replyDraft'
import { useDraftDefaults, useMachineSelection } from './NewThreadPickers'
import { useDiffView } from './InspectorDiffTab'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { threadContextName } from './factoryIdentity'
import { MergeIssueNotice, ThreadHeader } from './FactoryFlow'
import { FactoryHandoff } from './FactoryHandoffCards'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'
import { Notice, type DiffView } from './controls'
import { useWorkThread, type WorkThreadState } from './useWorkThread'

type Translate = UseTranslationResponse<'threads', undefined>['t']
const QuotaRecovery = lazy(() => import('./QuotaRecovery'))

type Props = {
  account: Account
  scope: string
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
}

export function ThreadScreen(p: Props & { bot?: Bot; threadId?: string }) {
  const { t } = useTranslation('threads')
  const { account, scope, bot, bots, threadId, draft, update } = p
  if (bot)
    return (
      <ConversationProvider key={bot.id}>
        <BotChat account={account} scope={scope} bot={bot} bots={bots} draft={draft} update={update} />
      </ConversationProvider>
    )
  if (threadId)
    return (
      <ConversationProvider key={threadId}>
        <WorkThread
          bots={bots}
          threadId={threadId}
          account={account}
          scope={scope}
          draft={draft}
          update={update}
        />
      </ConversationProvider>
    )
  return <p className="m-auto text-muted-foreground">{t('Select a bot or work thread')}</p>
}

function threadFailure(t: Translate, thread: Detail['thread']) {
  switch (thread.error) {
    case 'executionAccountUnavailable':
      return t('Execution account unavailable. Reconnect or select an account.')
    case 'threadModelUnavailable':
      return t('Model unavailable')
    case 'agentHarnessMissing':
      return t('The selected agent is not installed on this device.', { ns: 'common' })
    case 'agentNoDevice':
    case 'executionPlaceInvalid':
      return t('Device unavailable')
    case 'coordinatorUnavailable':
      return t('This bot cannot send messages right now.')
    case 'modelRouteDenied':
      return t(
        'This workspace cannot use the selected model. Check your model settings or choose another model in a new thread.',
      )
    case 'modelPolicyRevoked':
    case 'modelPrincipalUnavailable':
      return t('Model access was withdrawn. Ask a workspace admin to restore access before retrying.')
    case 'modelRegionUnverified':
      return t('The model’s data region could not be verified. Choose a model approved for this workspace.')
    case 'modelPolicyInvalid':
      return t('A workspace admin needs to check the model policy before this thread can run.')
    default:
      return thread.failureDetails?.providerMessage?.trim() || thread.error?.trim()
  }
}

function ThreadStreamStatus({
  t,
  thread,
  isEmpty,
  working,
  error,
}: {
  t: Translate
  thread: Detail['thread']
  isEmpty: boolean
  working: boolean
  error: unknown
}) {
  const blocked = thread.issueId === null && thread.factoryFlow?.workStatus === 'blocked'
  const interrupted = thread.status === 'stopped' || thread.status === 'cancelled'
  const failureSummary = threadFailure(t, thread)
  return (
    <>
      {isEmpty && !blocked && !working && !interrupted && thread.status !== 'failed' && (
        <p className="text-muted-foreground">{t('No messages yet')}</p>
      )}
      {working && (
        <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          {thread.stopping || thread.status === 'queued' ? (
            <Clock aria-hidden="true" />
          ) : (
            <WorkerMark working />
          )}
          {thread.stopping ? t('Stopping…') : thread.status === 'queued' ? t('Queued') : t('Working…')}
        </div>
      )}
      {interrupted && (
        <p role="status" data-slot="thread-interrupted" className="text-xs text-muted-foreground">
          {thread.stopRequestedAt || thread.status === 'stopped' ? t('Stopped') : t('Interrupted')}
        </p>
      )}
      {blocked && !interrupted && thread.status !== 'failed' && (
        <p role="status" data-slot="thread-blocked" className="text-xs text-status-attention wrap-anywhere">
          {failureSummary ||
            (thread.status === 'queued'
              ? t('This task is blocked in the queue.')
              : t('This turn is blocked. No completed result was recorded.'))}
        </p>
      )}
      {thread.status === 'failed' && (
        <div role="alert" data-slot="thread-failed" className="flex flex-col gap-1 text-xs">
          <p className="text-destructive">{t('Execution failed', { ns: 'factory' })}</p>
          {failureSummary && <p className="text-muted-foreground wrap-anywhere">{failureSummary}</p>}
          {thread.ownedByCurrentUser && thread.error === 'modelRouteDenied' && <ModelSettingsLink />}
        </div>
      )}
      <Notice error={error} />
    </>
  )
}

function ThreadMessage({
  item,
  scope,
  thread,
  name,
  diffView,
}: {
  item: MessageItem
  scope: string
  thread: Detail['thread']
  name: string
  diffView: DiffView
}) {
  return (
    <MessageRenderer
      name={name}
      item={item}
      attachment={
        <>
          {item.delivery && (
            <TurnChanges
              scope={scope}
              threadId={thread.threadId}
              owned={thread.ownedByCurrentUser}
              delivery={item.delivery}
              layout={diffView}
            />
          )}
          {item.documents?.length && thread.ownedByCurrentUser && (
            <WorkerArtifactChips
              scope={scope}
              slot="turn-documents"
              items={item.documents.map((doc) => ({ ...doc, kind: 'document', artifactId: doc.id }))}
            />
          )}
        </>
      }
    />
  )
}

function renderThreadMessageList(
  t: Translate,
  scope: string,
  state: WorkThreadState,
  view: Detail,
  pane: ReturnType<typeof useConversationPane>,
  resolvedDiffView: DiffView,
  working: boolean,
) {
  const [older, , reply, stop] = state.mutations
  const { rows, projection, handoff, workerRuns, activityError, refetchActivity, invalidateFactory } = state
  const { thread } = view
  const before = view.foreman?.before ?? view.historyPage.before
  const brand = harnessBrand(thread.detail.harness)
  const agentName =
    thread.detail.profile?.name ??
    thread.detail.agentName ??
    (brand === 'neutral' ? 'Mikka' : agentLabel(brand))
  const isEmpty = !rows.length && !workerRuns.length && !activityError && !projection.flowError && !handoff
  return (
    <Conversation label={t('Thread messages')} viewport={state.log}>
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
        const id = item.id ?? item.toolCalls?.[0]?.id ?? item.delivery?.turnRunId ?? item.from + ':' + i
        return (
          <ConversationItem key={id} messageId={id} scrollAnchor={item.from === 'person'}>
            <ThreadMessage
              item={item}
              scope={scope}
              thread={thread}
              name={item.foreman ? 'Mikka' : agentName}
              diffView={resolvedDiffView}
            />
          </ConversationItem>
        )
      })}
      <ConversationItem messageId="activity">
        <div className="flex min-w-0 flex-col gap-3 empty:hidden">
          {activityError ? (
            <Notice error={activityError} retry={refetchActivity} />
          ) : (
            workerRuns.length > 0 && (
              <WorkerRunTimeline
                scope={scope}
                runs={workerRuns}
                selectedStepId={pane.selectedWorkerStepId}
                onSelectStep={pane.selectWorkerStep}
              />
            )
          )}
          {projection.flowError && <Notice error={projection.flowError} retry={projection.refetchFlow} />}
          {!projection.flowError && <MergeIssueNotice flow={projection.flow} />}
          {!projection.flowError && handoff && (
            <FactoryHandoff
              scope={scope}
              handoff={handoff}
              busy={projection.refreshingFlow || state.history.isRefetching}
              onMutated={invalidateFactory}
            />
          )}
          {state.quota ? (
            <Suspense fallback={t('Loading thread…')}>
              <QuotaRecovery key={state.quota.paused.runId} recovery={state.quota} />
            </Suspense>
          ) : (
            <ThreadStreamStatus
              t={t}
              thread={thread}
              isEmpty={isEmpty}
              working={working}
              error={reply.error ?? stop.error}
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
  const place = view.foreman?.machine
  const prior = place?.kind === 'device' ? place.deviceId : place?.kind
  const fixed = !!view.thread.latestRunId
  const choice = draft.foremanModel ?? (view.foreman?.turnId ? (view.foreman.choice ?? null) : undefined)
  const menu = useForemanMenu(scope, account.workspace.id, target, {
    choice,
    threadId: view.thread.threadId,
    pinnedDevice: fixed && place?.kind === 'device' ? place.deviceId : undefined,
    error: reply.error,
  })
  const machine = useMachineSelection(
    scope,
    account.workspace.id,
    !!target && !fixed && menu.models.isSuccess && !menu.local,
    draft,
    prior,
  )
  const firstChoice = target && view.foreman?.turnId === null ? menu.picked : undefined
  useDraftDefaults({ draft, update }, firstChoice, machine.machineId)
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
      sendDisabled={!worker.ready || (!!target && !menu.ready) || !machine.ready}
      context={machine.picker(sending || stop.isPending, change)}
      dock={
        <>
          {menu.notice}
          {machine.notice}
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
          {working && (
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
      submit={() =>
        submitReply({
          ...draft,
          machineId: target && menu.local && !fixed ? menu.device?.connectionId : machine.override,
          foremanModel: worker.choice ? menu.picked : (draft.foremanModel ?? firstChoice),
          modelChoice: worker.choice,
        })
      }
    />
  )
}

function WorkThread({ threadId, scope, account, bots, draft, update }: Props & { threadId: string }) {
  const { t } = useTranslation('threads')
  const resolvedDiffView = useDiffView()
  const pane = useConversationPane()
  const state = useWorkThread(threadId, scope, account, update)
  const { history, view, projection } = state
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
  const working = ACTIVE_THREAD_STATUSES.has(thread.status)
  const showComposer = thread.ownedByCurrentUser && (state.action || working)
  return (
    <div data-slot="thread-screen" className="flex flex-1 flex-col min-h-0">
      <ThreadHeader
        contextName={threadContextName(bots, thread.detail.botId, account.workspace.name)}
        threadName={thread.detail.name}
        executor={harnessBrand(thread.detail.harness)}
        flow={projection.flow}
        trailing={
          <>
            <ScrollToLatest />
            <InspectorToggleButton />
          </>
        }
      />
      {renderThreadMessageList(t, scope, state, view, pane, resolvedDiffView, working && !showComposer)}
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
