import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  type ArtifactListItem,
  type Detail,
  type FactoryApprovalEvidence,
  type FactoryFlowData,
  type FactoryPublicStage,
  type InboxItem,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, ExternalLink, ListChecks } from 'lucide-react'
import { MergeIssueNotice } from './FactoryFlow'
import { WorkerMark } from './WorkerMark'
import { Notice } from './controls'
import {
  factoryCompletionLabel,
  inboxCompletionLabel,
  inboxSourceLabel,
  type FactoryStageState,
  type FactoryProgress,
  factoryStageLabel,
  formatShortInboxDate,
  middleTruncate,
  projectWarpFactory,
  resolveDeliverableBinding,
  resolveFactoryHandoff,
  resolveInboxAttentionKind,
  resolveInboxPrimaryAction,
  resolveStageState,
} from './FactoryProjection'
import {
  ArtifactFileIcon,
  InlineArtifactViewer,
  ThreadPanelTabBar,
  type InboxArtifact,
} from './InboxArtifactViewer'

type ThreadStep = {
  stage: FactoryPublicStage
  label: string
  state: FactoryStageState
}

export function buildThreadSteps(
  item: InboxItem,
  tab: 'open' | 'done',
  flowData: FactoryProgress | null | undefined,
): ThreadStep[] {
  // Completed inbox decisions describe the original receipt, not the current task.
  if (item.completion) return []
  if (flowData && flowData.stages.length > 0) {
    const flow = projectWarpFactory(flowData)
    // A repair can return to an already visited stage. Put it last without
    // inventing any future steps or reporting a percentage for a branch.
    const visited = new Set(flow.stages)
    if (flow.stage) {
      visited.delete(flow.stage)
      visited.add(flow.stage)
    }
    return Array.from(visited, (stage) => ({
      stage,
      label: factoryStageLabel(stage),
      state: resolveStageState(stage, flow),
    }))
  }
  if (item.factoryStage) {
    return [
      {
        stage: item.factoryStage,
        label: factoryStageLabel(item.factoryStage),
        state:
          tab === 'done'
            ? 'done'
            : item.workStatus === 'working'
              ? 'active'
              : item.workStatus === 'waiting'
                ? 'waiting'
                : 'attention',
      },
    ]
  }
  return []
}

function ThreadProperties({
  item,
  isDone,
  statusLabel,
  startedAt,
}: {
  item: InboxItem
  isDone: boolean
  statusLabel: string
  startedAt?: string
}) {
  const { t, i18n } = useTranslation('factory')
  const source = inboxSourceLabel(item.source)
  return (
    <dl className="inbox-task-props">
      <div>
        <dt>{t('Status')}</dt>
        <dd>
          {isDone && <Check aria-hidden="true" />}
          <span className="truncate">{statusLabel}</span>
        </dd>
      </div>
      {item.source && (
        <div>
          <dt>{t('Source')}</dt>
          <dd>
            <span className="truncate" dir="auto" title={source}>
              {source}
            </span>
          </dd>
        </div>
      )}
      {startedAt && (
        <div>
          <dt>{item.completion ? t('Action time') : t('Started')}</dt>
          <dd>
            <span className="truncate tabular-nums">{formatShortInboxDate(startedAt, i18n.language)}</span>
          </dd>
        </div>
      )}
    </dl>
  )
}

function ThreadStepsSection({ steps }: { steps: ThreadStep[] }) {
  const { t } = useTranslation('factory')
  if (!steps.length) return null
  return (
    <section className="inbox-task-section" aria-label={t('Steps')}>
      <h3 className="inbox-task-label">{t('Steps')}</h3>
      <ol data-slot="inbox-thread-steps" className="inbox-steps-tray">
        {steps.map((step) => (
          <li key={step.stage} className="inbox-step" data-state={step.state}>
            <span className="inbox-step-mark" aria-hidden="true">
              {step.state === 'done' && <Check />}
            </span>
            {step.stage !== 'handoff' && step.stage !== 'completed' && step.stage !== 'cancelled' && (
              <WorkerMark role={step.stage} working={step.state === 'active'} />
            )}
            <span className="inbox-step-label" dir="auto" title={step.label}>
              {step.label}
            </span>
            {step.state === 'waiting' && <span className="inbox-step-note">{t('Waiting')}</span>}
            {step.state === 'attention' && <span className="inbox-step-note">{t('Needs you')}</span>}
          </li>
        ))}
      </ol>
    </section>
  )
}

export function inboxReviewArtifacts(
  artifacts: ArtifactListItem[],
  item: InboxItem | null,
  flow: FactoryFlowData | null | undefined,
  approval: FactoryApprovalEvidence | null,
  reportLabel: string,
): InboxArtifact[] {
  if (!item || resolveInboxAttentionKind(item) !== 'pr_review') return artifacts
  const report = flow?.acceptance
  // A report may belong to a different producer than the current thread. Never
  // offer its mutable latest version through the ordinary thread list.
  const thread = artifacts.filter((art) => art.id !== report?.artifactId && !art.acceptanceTaskId)
  const handoff = resolveFactoryHandoff(flow, item)
  if (
    !report ||
    handoff?.kind !== 'pr_review' ||
    (!handoff.pullUrl && !resolveDeliverableBinding(handoff, approval))
  )
    return thread
  return [
    {
      id: report.artifactId,
      title: reportLabel + ' · v' + report.version,
      kind: 'markdown',
      review: {
        taskId: handoff.taskId,
        issueId: handoff.issueId,
        runId: report.runId,
        candidateId: report.candidateId,
        version: report.version,
      },
    },
    ...thread,
  ]
}

function ThreadArtifactsSection({
  artifacts,
  error,
  onRetry,
  onOpenArtifact,
}: {
  artifacts: InboxArtifact[]
  error: unknown
  onRetry: () => void
  onOpenArtifact: (art: InboxArtifact) => void
}) {
  const { t } = useTranslation('shell')
  if (!artifacts.length && !error) return null
  return (
    <section className="inbox-task-section" aria-label={t('Artifacts')}>
      <h3 className="inbox-task-label">
        <span>{t('Artifacts')}</span>
        {artifacts.length > 0 && <span className="tabular-nums opacity-70">{artifacts.length}</span>}
      </h3>
      <Notice error={error} retry={onRetry} />
      {artifacts.length > 0 && (
        <div data-slot="inbox-artifact-chips" className="inbox-artifact-chips">
          {artifacts.map((art) => (
            <span key={art.id} className="inbox-artifact-chip">
              <Button variant="ghost" title={art.title} onClick={() => onOpenArtifact(art)}>
                <ArtifactFileIcon title={art.title} kind={art.kind} />
                <span className="truncate">{middleTruncate(art.title)}</span>
              </Button>
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

function ThreadSummaryTab(p: {
  item: InboxItem
  tab: 'open' | 'done'
  threadData: Detail | null | undefined
  threadError: unknown
  retryThread: () => void
  flowData: FactoryFlowData | null | undefined
  artifacts: InboxArtifact[]
  artifactsError: unknown
  retryArtifacts: () => void
  onOpenArtifact: (art: InboxArtifact) => void
  onOpenThread: (item: InboxItem) => void
}) {
  const { t } = useTranslation('factory')
  const direct =
    p.item.type === 'conversation' && p.item.threadId === p.threadData?.thread.threadId
      ? p.threadData?.thread.factoryFlow
      : null
  const current = p.item.completion ? null : (p.flowData ?? direct)
  const flow = projectWarpFactory(current)
  const steps = buildThreadSteps(p.item, p.tab, current)
  const isDone = p.tab === 'done' || flow.stage === 'completed'
  const statusLabel = p.item.completion
    ? inboxCompletionLabel(p.item)
    : flow.completion
      ? factoryCompletionLabel(flow.completion)
      : isDone
        ? t('Done')
        : flow.stage === 'cancelled'
          ? t('Cancelled')
          : (flow.needsYou ??
            (p.item.workStatus === 'blocked'
              ? t('Blocked')
              : p.item.reason
                ? t('Waiting on you')
                : flow.working || p.item.workStatus === 'working'
                  ? t('Running')
                  : t('Waiting')))
  const startedAt = p.item.completion?.at ?? p.threadData?.messages[0]?.at ?? p.threadData?.chunks[0]?.at
  const goal = p.threadData?.thread.prompt?.trim() || null
  const showOpen = p.tab === 'open' || resolveInboxPrimaryAction(p.item, p.tab) !== 'open'

  return (
    <div data-slot="inbox-thread-summary" className="inbox-task-body">
      <Notice error={p.threadError} retry={p.retryThread} />
      {goal && (
        <p className="inbox-task-goal" dir="auto">
          {goal}
        </p>
      )}
      <ThreadProperties item={p.item} isDone={isDone} statusLabel={statusLabel} startedAt={startedAt} />
      <MergeIssueNotice flow={flow} />
      <ThreadStepsSection steps={steps} />
      <ThreadArtifactsSection
        artifacts={p.artifacts}
        error={p.artifactsError}
        onRetry={p.retryArtifacts}
        onOpenArtifact={p.onOpenArtifact}
      />
      {showOpen && p.item.actions.includes('open') && (p.item.threadId || p.item.runId) && (
        <div className="inbox-open-thread border-t pt-3">
          <Button variant="ghost" onClick={() => p.onOpenThread(p.item)}>
            <ExternalLink aria-hidden="true" />
            {t('View full thread')}
          </Button>
        </div>
      )}
    </div>
  )
}

export function InboxThreadPanel(p: {
  scope: string
  item: InboxItem | null
  runId: string | null
  tab: 'open' | 'done'
  threadData: Detail | null | undefined
  threadError: unknown
  retryThread: () => void
  flowData: FactoryFlowData | null | undefined
  approval: FactoryApprovalEvidence | null
  inline?: boolean
  onClosePanel?: () => void
  onOpenThread: (item: InboxItem) => void
}) {
  const { t } = useTranslation('factory')
  const [openIds, setOpenIds] = useState<string[]>([])
  const [activeTabId, setActiveTabId] = useState<string>('thread')

  const artifactsQuery = useQuery({
    queryKey: [p.scope, 'runArtifacts', p.runId],
    queryFn: ({ signal }) => api.listRunArtifacts(p.runId!, signal),
    enabled: Boolean(p.runId),
    retry: false,
  })
  const threadArtifacts =
    artifactsQuery.isSuccess && artifactsQuery.isFetchedAfterMount ? artifactsQuery.data : []
  const artifacts = inboxReviewArtifacts(
    threadArtifacts,
    p.tab === 'open' ? p.item : null,
    p.flowData,
    p.approval,
    t('Acceptance report'),
  )
  const byId = new Map(artifacts.map((art) => [art.id, art]))
  const openTabs = openIds.flatMap((id) => byId.get(id) ?? [])
  const activeArtifact = openTabs.find((art) => art.id === activeTabId) ?? null
  // Forget withdrawn tabs even if access is later restored.
  if (openTabs.length !== openIds.length) {
    setOpenIds(openTabs.map((art) => art.id))
    if (!activeArtifact) setActiveTabId('thread')
  }
  const body = (
    <>
      <ThreadPanelTabBar
        threadTitle={p.item?.title || t('Thread')}
        openTabs={openTabs}
        activeTabId={activeTabId}
        onSelectTab={setActiveTabId}
        onCloseTab={(artifactId) => {
          setOpenIds((prev) => prev.filter((id) => id !== artifactId))
          if (activeTabId === artifactId) setActiveTabId('thread')
        }}
        onClosePanel={p.onClosePanel}
      />
      <div className="capy-scroll inbox-panel-sheet">
        {!p.item ? (
          <div className="inbox-center">
            <div className="flex max-w-xs flex-col items-center gap-1.5 text-center">
              <span aria-hidden="true" className="text-muted-foreground">
                <ListChecks />
              </span>
              <p className="text-sm font-medium text-foreground">{t('No thread open')}</p>
              <p className="text-xs text-muted-foreground">
                {t('The thread behind the item you pick shows up here.')}
              </p>
            </div>
          </div>
        ) : activeArtifact ? (
          <InlineArtifactViewer
            key={JSON.stringify([
              activeArtifact.id,
              'review' in activeArtifact ? activeArtifact.review : activeArtifact.latestVersion,
            ])}
            scope={p.scope}
            artifact={activeArtifact}
          />
        ) : (
          <ThreadSummaryTab
            item={p.item}
            tab={p.tab}
            threadData={p.threadData}
            threadError={p.threadError}
            retryThread={p.retryThread}
            flowData={p.flowData}
            artifacts={artifacts}
            artifactsError={artifactsQuery.error}
            retryArtifacts={() => void artifactsQuery.refetch()}
            onOpenArtifact={(art) => {
              setOpenIds((prev) => (prev.includes(art.id) ? prev : [...prev, art.id]))
              setActiveTabId(art.id)
            }}
            onOpenThread={p.onOpenThread}
          />
        )}
      </div>
    </>
  )

  if (p.inline) {
    return (
      <aside data-slot="inbox-thread-panel" aria-label={t('Thread details')} className="inbox-thread-pane">
        {body}
      </aside>
    )
  }
  return (
    <div data-slot="inbox-thread-panel" className="flex h-full min-h-0 flex-col">
      {body}
    </div>
  )
}
