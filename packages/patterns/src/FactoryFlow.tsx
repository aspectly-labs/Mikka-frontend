import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@mikka/client'
import type { Detail, FactoryFlowData, FactoryPublicStage as FactoryStage } from '@mikka/client'
import { WorkerMark } from './WorkerMark'
import { AgentBrandMark, agentLabel, type ProviderBrand } from './ProviderMark'
import { Check, ChevronRight, CircleAlert, Clock, ExternalLink, X } from 'lucide-react'
import {
  factoryStageLabel,
  projectWarpFactory,
  type FactoryProjection,
  type FactoryStageState,
} from './FactoryProjection'

export function MergeIssueNotice({ flow }: { flow: FactoryProjection }) {
  const { t } = useTranslation('factory')
  const issue = flow.mergeIssue
  if (!issue) return null
  return (
    <div role="status" data-slot="merge-issue" className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-status-attention">
        {issue.kind === 'different_head'
          ? t('GitHub merged a different commit from the one reviewed.')
          : t('The PR was merged, but GitHub did not confirm which commit was included.')}
      </span>
      {issue.url && (
        <a
          href={issue.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs underline underline-offset-4"
        >
          <AgentBrandMark brand="github" />
          {t('View merged PR')}
          <ExternalLink aria-hidden="true" />
        </a>
      )}
    </div>
  )
}

function StageIcon({ state, stage }: { state: FactoryStageState; stage: FactoryStage }) {
  if (state === 'active' && stage !== 'handoff') return <WorkerMark role={stage} working />
  if (state === 'waiting' || state === 'active') return <Clock aria-hidden="true" />
  if (state === 'attention') return <CircleAlert aria-hidden="true" />
  if (state === 'cancelled') return <X aria-hidden="true" />
  return <Check aria-hidden="true" />
}

export function StagePill({
  stage,
  current,
  state,
  failed,
}: {
  stage: FactoryStage
  current: boolean
  state: FactoryStageState
  failed: boolean
}) {
  const body = (
    <>
      <StageIcon state={state} stage={stage} />
      {factoryStageLabel(stage)}
    </>
  )
  if (!current) return <span className="inline-flex items-center gap-1 text-muted-foreground">{body}</span>
  if (state === 'cancelled' || (state === 'attention' && failed))
    return <span className="inline-flex items-center gap-1 text-destructive">{body}</span>
  if (state === 'attention')
    return <span className="inline-flex items-center gap-1 text-status-attention">{body}</span>
  if (state === 'active')
    return <span className="inline-flex items-center gap-1 text-status-working">{body}</span>
  if (stage === 'completed')
    return <span className="inline-flex items-center gap-1 text-status-success">{body}</span>
  return <span className="inline-flex items-center gap-1 text-foreground">{body}</span>
}

// ConversationPanes keeps the owner mounted. The inspector observes its queries
// without reloading them on every switch between search, tabs and overview.
export function useThreadFactory(
  scope: string,
  thread: Detail['thread'] | undefined,
  mode: 'screen' | 'inspector',
) {
  useTranslation('factory')
  // Native turns carry their current Factory snapshot in thread history.
  // Only issue-backed work has the separate worker activity and gate APIs.
  const factoryTaskId = thread?.issueId === null && thread.factoryFlow ? null : thread?.factoryTaskId
  const task = useQuery({
    queryKey: [scope, 'factoryFlow', factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(factoryTaskId!, signal),
    enabled: mode === 'screen' && !!thread?.ownedByCurrentUser && !!factoryTaskId,
    retry: false,
  })
  const result = factoryTaskId && thread?.ownedByCurrentUser && !task.error ? task.data : null
  const serverFlow =
    result &&
    thread &&
    result.id === thread.factoryTaskId &&
    result.issueId === thread.issueId &&
    (!result.threadId || result.threadId === thread.threadId)
      ? result
      : null
  const flowError = factoryTaskId && thread?.ownedByCurrentUser ? task.error : null
  return {
    issueId: thread?.issueId,
    factoryTaskId,
    serverFlow,
    flowError,
    refreshingFlow: task.isFetching,
    refetchFlow: () => void task.refetch(),
    flow: projectWarpFactory(factoryTaskId ? serverFlow : (thread?.factoryFlow ?? null)),
  }
}

// Keep every consumer on the same snapshot, including when the inspector
// is mounted during a thread switch or a new task revision.
export function useFactoryActivity(scope: string, flow: FactoryFlowData | null) {
  const query = useQuery({
    queryKey: [scope, 'factoryActivity', flow?.id, flow?.revision],
    queryFn: ({ signal }) => api.factoryActivity(flow!.id, signal),
    enabled: !!flow,
    retry: false,
  })
  const task = query.data?.task
  const matches =
    flow &&
    task &&
    !query.error &&
    task.id === flow.id &&
    task.issueId === flow.issueId &&
    task.revision === flow.revision &&
    (!task.threadId || !flow.threadId || task.threadId === flow.threadId) &&
    (!task.botId || !flow.botId || task.botId === flow.botId)
  return {
    data: matches ? query.data : null,
    error: query.error,
    refetch: query.refetch,
    isLoading: query.isLoading,
    isPending: query.isPending,
  }
}

export function ThreadHeader({
  contextName,
  threadName,
  executor,
  flow,
  reviewing,
  trailing,
}: {
  contextName?: string | null
  threadName?: string | null
  executor?: ProviderBrand
  flow: FactoryProjection
  reviewing?: boolean
  trailing?: ReactNode
}) {
  const { t } = useTranslation(['factory', 'shell'])
  const title = threadName?.trim() || t('Thread')
  const context = contextName?.trim()
  return (
    <header
      data-slot="thread-header"
      data-outcome={flow.outcome}
      data-stage={flow.stage ?? undefined}
      data-source={flow.source}
      className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-4"
    >
      <nav
        aria-label={t('Threads', { ns: 'shell' })}
        className="flex min-w-0 flex-1 items-center gap-1.5 text-sm"
      >
        {context && (
          <>
            <span
              className="hidden max-w-1/3 truncate text-muted-foreground sm:inline"
              title={context}
              dir="auto"
            >
              {context}
            </span>
            <span aria-hidden="true" className="hidden shrink-0 text-muted-foreground sm:inline-flex">
              <ChevronRight />
            </span>
          </>
        )}
        <span className="shrink-0 text-muted-foreground">{t('Threads', { ns: 'shell' })}</span>
        <span aria-hidden="true" className="inline-flex shrink-0 text-muted-foreground">
          <ChevronRight />
        </span>
        {executor && executor !== 'neutral' && (
          <span className="inline-flex shrink-0" title={agentLabel(executor)}>
            <AgentBrandMark brand={executor} />
          </span>
        )}
        <span className="min-w-0 truncate font-medium text-foreground" dir="auto" title={title}>
          {title}
        </span>
      </nav>
      <div className="flex shrink-0 items-center gap-1.5">
        {flow.pullUrl && !reviewing && (
          <a
            href={flow.pullUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-variant="outline"
            className="btn thread-header-pr shrink-0 text-xs"
          >
            <AgentBrandMark brand="github" />
            <span>{t('Review PR')}</span>
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        {trailing}
      </div>
    </header>
  )
}
