import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { Button } from '@mikka/ui'
import { ArrowDown, Clock } from 'lucide-react'
import type { Account, Bot, Detail } from '@mikka/client'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { WorkerMark } from './WorkerMark'
import { MessageRenderer } from './MessageRenderer'
import { agentLabel, harnessBrand } from './ProviderMark'
import { BotChat } from './BotChat'
import { DiffViewSection, splitTextAndDiffs, useDiffView } from './ContextPanel'
import { InspectorToggleButton, useConversationPane } from './ConversationPanes'
import { ThreadHeader } from './FactoryFlow'
import { FactoryHandoff } from './FactoryHandoffCards'
import { resolveActiveThreadStatus, ThreadStatusStrip, WorkerRunTimeline } from './WorkerTimeline'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'
import { Notice, type DiffView } from './controls'
import { useWorkThread, type WorkThreadState } from './useWorkThread'

type Translate = UseTranslationResponse<'threads', undefined>['t']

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
  const failureSummary = thread.failureDetails?.providerMessage?.trim() || thread.error?.trim() || null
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
          {t('Interrupted')}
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
        </div>
      )}
      <Notice error={error} />
    </>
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
  const [log, , , pinned, , onScroll, jumpToBottom] = state.scroll
  const [older, , reply, stop] = state.mutations
  const {
    rows,
    standaloneDiffs,
    projection,
    handoff,
    workerRuns,
    activityError,
    refetchActivity,
    invalidateFactory,
  } = state
  const {
    thread,
    historyPage: { before },
  } = view
  const brand = harnessBrand(thread.detail.harness)
  const agentName =
    thread.detail.profile?.name ??
    thread.detail.agentName ??
    (brand === 'neutral' ? 'Mikka' : agentLabel(brand))
  const isEmpty =
    !rows.length &&
    !standaloneDiffs.length &&
    !workerRuns.length &&
    !activityError &&
    !projection.flowError &&
    !handoff
  return (
    <div className="relative flex flex-1 flex-col min-h-0">
      <div
        ref={log}
        tabIndex={0}
        role="region"
        aria-label={t('Thread messages')}
        className="capy-scroll flex-1 overflow-auto scroll-pb-14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onScroll={(e) => onScroll(e.currentTarget)}
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 pb-14">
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
                    <MessageRenderer name={agentName} brand={brand} item={{ ...item, text: prose }} />
                    <DiffViewSection files={diffs} diffView={resolvedDiffView} />
                  </div>
                )
              }
            }
            return <MessageRenderer key={rowKey} name={agentName} brand={brand} item={item} />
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
                selectedStepId={pane.selectedWorkerStepId}
                onSelectStep={pane.selectWorkerStep}
              />
            )
          )}
          {projection.flowError && <Notice error={projection.flowError} retry={projection.refetchFlow} />}
          {!projection.flowError && handoff && (
            <FactoryHandoff
              scope={scope}
              handoff={handoff}
              busy={projection.refreshingFlow || state.history.isRefetching}
              onMutated={invalidateFactory}
            />
          )}
          <ThreadStreamStatus
            t={t}
            thread={thread}
            isEmpty={isEmpty}
            working={working}
            error={reply.error ?? stop.error}
          />
        </div>
      </div>
      {!pinned && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-end px-4">
          <div className="thread-scroll-bottom pointer-events-auto">
            <Button
              variant="outline"
              aria-label={t('Scroll to bottom')}
              title={t('Scroll to bottom')}
              onClick={jumpToBottom}
            >
              <ArrowDown aria-hidden="true" />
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
  const pane = useConversationPane()
  const state = useWorkThread(threadId, scope, account, update)
  const { history, view, projection, workerRuns } = state
  const [, sending, reply, stop, submitReply] = state.mutations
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
  const canSteer = thread.replyAvailable
  const showComposer = thread.ownedByCurrentUser && (canSteer || working)
  const activeStatus = resolveActiveThreadStatus(projection.flow.stage, workerRuns)
  return (
    <div data-slot="thread-screen" className="flex flex-1 flex-col min-h-0">
      <ThreadHeader
        workspaceName={account.workspace.name}
        threadName={thread.detail.name}
        flow={projection.flow}
        trailing={<InspectorToggleButton />}
      />
      {renderThreadMessageList(t, scope, state, view, pane, resolvedDiffView, working && !showComposer)}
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
                queued={thread.status === 'queued'}
                activeStep={activeStatus.activeStep}
                onSelectStep={pane.selectWorkerStep}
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
