import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isDesktop, type Account, type Bot, type Detail, type FileMentionTarget } from '@mikka/client'
import { Composer, useComposerOnline, type Draft } from './Composer'
import type { AttachmentTarget } from './ComposerAttachments'
import { AgentSteeringBar } from './AgentSteeringBar'
import { useConversationPane } from './ConversationPanes'
import { ForemanModelPicker, useForemanMenu, useWorkerPicker } from './ModelPicker'
import { useDraftDefaults } from './NewThreadPickers'
import { ThreadPlanChecklist } from './ThreadPlanChecklist'
import { resolveActiveThreadStatus, ThreadStatusStrip } from './WorkerTimeline'
import { Notice } from './controls'
import { lostConnection } from './SendFailure'
import { replyDraft, threadReplyTarget } from './replyDraft'
import { useThreadQueue, useThreadSlashActions } from './useThreadQueue'
import type { WorkThreadState } from './useWorkThread'

type WorkComposerProps = {
  liveRepo: { repoId: string; workspaceId: string } | null
  scope: string
  account: Account
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  state: WorkThreadState
  view: Detail
  working: boolean
}

function WorkComposerDock({
  menuNotice,
  workerNotice,
  queue,
  slash,
  state,
  view,
  working,
  disabled,
  onSelectStep,
}: {
  menuNotice: ReactNode
  workerNotice: ReactNode
  queue: ReturnType<typeof useThreadQueue>
  slash: ReturnType<typeof useThreadSlashActions>
  state: WorkThreadState
  view: Detail
  working: boolean
  disabled: boolean
  onSelectStep: (stepId: string) => void
}) {
  const { t } = useTranslation('threads')
  const { thread } = view
  const activeStatus = resolveActiveThreadStatus(state.projection.flow.stage, state.workerRuns)
  return (
    <>
      {menuNotice}
      {workerNotice}
      <Notice error={queue.change.error ?? queue.clearError ?? slash.error} />
      {slash.statusKey && (
        <p role="status" className="text-xs text-muted-foreground">
          {t(slash.statusKey)}
        </p>
      )}
      {queue.change.data?.status === 'tooLate' && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Too late to change this message.')}
        </p>
      )}
      {queue.change.data?.status === 'invalid' && (
        <p role="status" className="text-xs text-destructive">
          {t('This message cannot be queued.')}
        </p>
      )}
      <AgentSteeringBar
        items={queue.items}
        onSteerNow={queue.onSteerNow}
        onMove={queue.onMove}
        onEdit={queue.onEdit}
        onCancel={queue.onCancel}
        onClearAll={queue.onClearAll}
        disabled={disabled}
      />
      <ThreadPlanChecklist items={view.plan} />
      {working && thread.status !== 'waiting_input' && (
        <ThreadStatusStrip
          stage={activeStatus.stage}
          stopping={thread.stopping}
          queued={thread.status === 'queued'}
          activeStep={activeStatus.activeStep}
          onSelectStep={onSelectStep}
        />
      )}
    </>
  )
}

function WorkComposerModels({
  scope,
  view,
  menu,
  choice,
  disabled,
  workerPicker,
  onForemanChange,
}: {
  scope: string
  view: Detail
  menu: ReturnType<typeof useForemanMenu>
  choice: Draft['foremanModel'] | null | undefined
  disabled: boolean
  workerPicker: ReactNode
  onForemanChange: (foremanModel: Draft['foremanModel']) => void
}) {
  return (
    <>
      {view.foreman?.target === 'foreman' && view.thread.detail.botId && (
        <ForemanModelPicker
          scope={scope}
          menu={menu}
          botId={view.thread.detail.botId}
          disabled={disabled}
          choice={choice}
          change={onForemanChange}
        />
      )}
      {workerPicker}
    </>
  )
}

function threadUploadScope({ thread, foreman }: Detail): AttachmentTarget | undefined {
  if (foreman?.target === 'foreman') {
    if (thread.detail.botId) return { kind: 'foreman', id: thread.detail.botId, threadId: thread.threadId }
    return
  }
  if (thread.latestRunId) return { kind: 'thread', id: thread.latestRunId }
}

function resolveWorkComposerFileTarget(
  view: Detail,
  workspaceId: string,
  liveRepo: { repoId: string; workspaceId: string } | null,
  steer: boolean,
  hasAttachments: boolean,
): FileMentionTarget | undefined {
  const { thread, foreman } = view
  if (!isDesktop() && steer && liveRepo && thread.latestRunId && !hasAttachments) {
    return { kind: 'live', ...liveRepo, runId: thread.latestRunId }
  }
  const pinnedRepos = foreman?.repositoryKeys
  const repoKey = thread.repositoryKey ?? undefined
  if (foreman?.target === 'foreman' && thread.ownedByCurrentUser && (pinnedRepos?.length || repoKey)) {
    return {
      kind: 'repo',
      workspaceId,
      threadId: thread.threadId,
      repositoryKeys: pinnedRepos,
      repositoryKey: repoKey,
    }
  }
  return undefined
}

export function WorkComposer({
  liveRepo,
  scope,
  account,
  bots,
  draft,
  update,
  state,
  view,
  working,
}: WorkComposerProps) {
  const online = useComposerOnline()
  const pane = useConversationPane()
  const { thread } = view
  const { latestRunId } = thread
  const { action, alternateAction, stopTarget, mutationKey, invalidateFactory } = state
  const liveFiles = draft.mentions?.some((item) => item.kind === 'file' && item.fileTarget?.kind === 'live')
  const steer = action === 'steer' || alternateAction === 'steer'
  const [, sending, reply, stop, submitReply] = state.mutations
  const queue = useThreadQueue(account, view.delivery ? view : undefined, mutationKey, invalidateFactory)
  const slash = useThreadSlashActions(scope, account, view, invalidateFactory)
  const target = view.foreman?.target === 'foreman' ? (thread.detail.botId ?? undefined) : undefined
  const choice = draft.foremanModel ?? (view.foreman?.turnId ? (view.foreman.choice ?? null) : undefined)
  const menu = useForemanMenu(scope, account.workspace.id, target, {
    choice,
    threadId: view.thread.threadId,
    error: reply.error,
  })
  const firstChoice = target && view.foreman?.turnId === null ? menu.picked : undefined
  useDraftDefaults({ draft, update }, firstChoice)
  const { edit: change, review } = replyDraft(draft, threadReplyTarget(view), reply.error, (patch) => {
    if (!reply.isPending) reply.reset()
    if (!stop.isPending) stop.reset()
    if (!queue.change.isPending) queue.change.reset()
    slash.clearStatus()
    update({ foremanModel: draft.foremanModel ?? firstChoice, ...patch })
  })
  const worker = useWorkerPicker(scope, view, working, draft, change, sending, reply.error)
  const fileTarget = resolveWorkComposerFileTarget(
    view,
    account.workspace.id,
    liveRepo,
    steer,
    Boolean(draft.attachments?.length),
  )
  return (
    <Composer
      online={online}
      scope={scope}
      workspaceId={account.workspace.id}
      botId={thread.detail.botId ?? undefined}
      bots={bots}
      attachmentScope={!liveFiles && action ? threadUploadScope(view) : undefined}
      fileTarget={fileTarget}
      threadCommandTarget={latestRunId ? { issueId: thread.issueId, runId: latestRunId } : undefined}
      draft={draft}
      update={change}
      review={review}
      welcome={false}
      working={working}
      activeReply={working ? (liveFiles && steer ? 'steer' : action) : undefined}
      alternateReply={working && !liveFiles ? alternateAction : undefined}
      commands={view.runtimeCommands?.commands}
      slashCapabilities={{
        canCompact: Boolean(latestRunId),
        canSideQuestion: Boolean(latestRunId),
        canNewThread: Boolean(pane.open),
      }}
      onSlashAction={(slashAction) =>
        slashAction.kind === 'new' ? void pane.open?.('new') : slash.run(slashAction)
      }
      sendDisabled={!worker.ready || (!!target && !menu.ready)}
      dock={
        <WorkComposerDock
          menuNotice={menu.notice}
          workerNotice={worker.notice}
          queue={queue}
          slash={slash}
          state={state}
          view={view}
          working={working}
          disabled={!online || sending || stop.isPending}
          onSelectStep={pane.selectWorkerStep}
        />
      }
      disabled={sending && !!draft.submissionId}
      controlsDisabled={sending || stop.isPending || thread.stopping}
      stop={stopTarget ? () => (queue.change.reset(), stop.mutate(stopTarget)) : undefined}
      model={
        <WorkComposerModels
          scope={scope}
          view={view}
          menu={menu}
          choice={choice}
          disabled={sending || stop.isPending}
          workerPicker={worker.picker}
          onForemanChange={(foremanModel) => change({ foremanModel })}
        />
      }
      retrySend={
        lostConnection(reply.error) && !sending && !review && action && reply.variables
          ? () => reply.mutate(reply.variables!)
          : undefined
      }
      submit={(extras, delivery) => {
        queue.change.reset()
        slash.clearStatus()
        submitReply(
          {
            ...draft,
            ...extras,
            foremanModel: worker.choice ? menu.picked : (draft.foremanModel ?? firstChoice),
            modelChoice: worker.choice,
          },
          liveFiles && steer ? 'steer' : delivery,
        )
      }}
    />
  )
}

export default WorkComposer
