import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  type ArtifactListItem,
  type Detail,
  type FactoryFlowData,
  type FactoryPendingQuestion,
  type FactoryPublicStage,
  type InboxItem,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { Check, ExternalLink, ListChecks } from 'lucide-react'
import { Notice } from './controls'
import {
  factoryCompletionLabel,
  factoryStageLabel,
  formatLongRelativeInboxTime,
  formatShortInboxDate,
  middleTruncate,
  projectWarpFactory,
  resolveStageState,
} from './FactoryProjection'
import { ArtifactFileIcon, InlineArtifactViewer, ThreadPanelTabBar } from './InboxArtifactViewer'

type ThreadStep = {
  stage: FactoryPublicStage
  label: string
  state: 'done' | 'active' | 'attention' | 'later' | 'cancelled'
}

const DELIVERY_PIPELINE_STAGES: readonly FactoryPublicStage[] = ['triage', 'spec', 'implement', 'review']

export function ProgressRing({ value }: { value: number }) {
  const clamped = Math.min(1, Math.max(0, value))
  const r = 2
  const circumference = 2 * Math.PI * r
  return (
    <svg className="inbox-ring" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
      <circle cx="7" cy="7" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={r * 2}
        strokeDasharray={circumference * clamped + ' ' + circumference}
        transform="rotate(-90 7 7)"
      />
    </svg>
  )
}

export function buildThreadSteps(
  item: InboxItem,
  tab: 'open' | 'done',
  flowData: FactoryFlowData | null | undefined,
): ThreadStep[] {
  if (flowData && flowData.stages.length > 0) {
    const flow = projectWarpFactory(flowData)
    const terminal = flow.stage === 'completed' || flow.stage === 'cancelled'
    const activeIndex = flow.stage ? flow.stages.indexOf(flow.stage) : -1
    const steps: ThreadStep[] = flow.stages.map((stage, index) => ({
      stage,
      label: factoryStageLabel(stage),
      state:
        !terminal && activeIndex >= 0 && index > activeIndex && stage !== 'cancelled'
          ? 'later'
          : resolveStageState(stage, flow),
    }))
    if (!terminal && flow.outcome === 'delivery' && flow.stage) {
      const pipelineIndex = DELIVERY_PIPELINE_STAGES.indexOf(flow.stage)
      if (pipelineIndex >= 0) {
        const seen = new Set(flow.stages)
        for (const nextStage of DELIVERY_PIPELINE_STAGES.slice(pipelineIndex + 1)) {
          if (!seen.has(nextStage)) {
            steps.push({ stage: nextStage, label: factoryStageLabel(nextStage), state: 'later' })
          }
        }
      }
    }
    return steps
  }
  if (item.factoryStage) {
    return [
      {
        stage: item.factoryStage,
        label: factoryStageLabel(item.factoryStage),
        state: tab === 'done' ? 'done' : 'attention',
      },
    ]
  }
  return []
}

function ThreadProperties({
  item,
  isDone,
  statusLabel,
  doneSteps,
  totalSteps,
  startedAt,
}: {
  item: InboxItem
  isDone: boolean
  statusLabel: string
  doneSteps: number
  totalSteps: number
  startedAt?: string
}) {
  const { t, i18n } = useTranslation('factory')
  return (
    <dl className="inbox-task-props">
      <div>
        <dt>{t('Status')}</dt>
        <dd>
          {isDone ? (
            <Check aria-hidden="true" />
          ) : (
            <ProgressRing value={totalSteps ? doneSteps / totalSteps : 0} />
          )}
          <span className="truncate">{statusLabel}</span>
          {totalSteps > 0 && (
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {doneSteps}/{totalSteps}
            </span>
          )}
        </dd>
      </div>
      {item.source && (
        <div>
          <dt>{t('Factory')}</dt>
          <dd>
            <span className="truncate" dir="auto" title={item.source}>
              {item.source}
            </span>
          </dd>
        </div>
      )}
      {startedAt && (
        <div>
          <dt>{t('Started')}</dt>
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
            <span className="inbox-step-label" dir="auto" title={step.label}>
              {step.label}
            </span>
            {step.state === 'attention' && <span className="inbox-step-note">{t('Needs you')}</span>}
          </li>
        ))}
      </ol>
    </section>
  )
}

function ThreadArtifactsSection({
  artifacts,
  error,
  onRetry,
  onOpenArtifact,
}: {
  artifacts: ArtifactListItem[]
  error: unknown
  onRetry: () => void
  onOpenArtifact: (art: ArtifactListItem) => void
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

function ThreadDecidedSection({ questions }: { questions: FactoryPendingQuestion[] }) {
  const { t, i18n } = useTranslation('factory')
  if (!questions.length) return null
  return (
    <section className="inbox-task-section" aria-label={t('Decided')}>
      <h3 className="inbox-task-label">{t('Decided')}</h3>
      <ul data-slot="inbox-decided-list" className="inbox-decided-card">
        {questions.slice(0, 3).map((q) => (
          <li key={q.questionId} className="inbox-decided-item">
            <Check aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
              <span
                className="block truncate text-xs font-medium text-foreground"
                dir="auto"
                title={q.question}
              >
                {q.question}
              </span>
              <span className="block truncate text-xs text-muted-foreground" dir="auto">
                {(q.recordedAnswer?.trim() || t('Answered')) +
                  (q.createdAt ? ' · ' + formatLongRelativeInboxTime(q.createdAt, i18n.language) : '')}
              </span>
            </div>
          </li>
        ))}
      </ul>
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
  artifacts: ArtifactListItem[]
  artifactsError: unknown
  retryArtifacts: () => void
  decidedQuestions: FactoryPendingQuestion[]
  onOpenArtifact: (art: ArtifactListItem) => void
  onOpenThread: (item: InboxItem) => void
}) {
  const { t } = useTranslation('factory')
  const flow = projectWarpFactory(p.flowData ?? null)
  const steps = buildThreadSteps(p.item, p.tab, p.flowData)
  const doneSteps = steps.filter((step) => step.state === 'done').length
  const isDone = p.tab === 'done' || flow.stage === 'completed'
  const statusLabel = isDone
    ? flow.completion
      ? factoryCompletionLabel(flow.completion)
      : t('Done')
    : flow.needsYou || p.item.reason
      ? t('Waiting on you')
      : t('Running')
  const startedAt =
    p.threadData?.messages[0]?.at ?? p.threadData?.chunks[0]?.at ?? p.item.occurredAt ?? p.item.completion?.at
  const goal = p.threadData?.thread.prompt?.trim() || null

  return (
    <div data-slot="inbox-thread-summary" className="inbox-task-body">
      <Notice error={p.threadError} retry={p.retryThread} />
      {goal && (
        <p className="inbox-task-goal" dir="auto">
          {goal}
        </p>
      )}
      <ThreadProperties
        item={p.item}
        isDone={isDone}
        statusLabel={statusLabel}
        doneSteps={doneSteps}
        totalSteps={steps.length}
        startedAt={startedAt}
      />
      <ThreadStepsSection steps={steps} />
      <ThreadArtifactsSection
        artifacts={p.artifacts}
        error={p.artifactsError}
        onRetry={p.retryArtifacts}
        onOpenArtifact={p.onOpenArtifact}
      />
      <ThreadDecidedSection questions={p.decidedQuestions} />
      {(p.item.threadId || p.item.runId) && (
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
  tab: 'open' | 'done'
  threadData: Detail | null | undefined
  threadError: unknown
  retryThread: () => void
  flowData: FactoryFlowData | null | undefined
  decidedQuestions: FactoryPendingQuestion[]
  inline?: boolean
  onClosePanel?: () => void
  onOpenThread: (item: InboxItem) => void
}) {
  const { t } = useTranslation('factory')
  const [openTabs, setOpenTabs] = useState<ArtifactListItem[]>([])
  const [activeTabId, setActiveTabId] = useState<string>('thread')

  const runId = p.item?.runId ?? p.threadData?.thread.latestRunId ?? null
  const artifactsQuery = useQuery({
    queryKey: [p.scope, 'runArtifacts', runId],
    queryFn: ({ signal }) => api.listRunArtifacts(runId!, signal),
    enabled: Boolean(runId),
    retry: false,
  })
  const activeArtifact = openTabs.find((art) => art.id === activeTabId) ?? null
  const body = (
    <>
      <ThreadPanelTabBar
        threadTitle={p.item?.title || t('Thread')}
        openTabs={openTabs}
        activeTabId={activeTabId}
        onSelectTab={setActiveTabId}
        onCloseTab={(artifactId) => {
          setOpenTabs((prev) => prev.filter((entry) => entry.id !== artifactId))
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
          <InlineArtifactViewer scope={p.scope} artifact={activeArtifact} />
        ) : (
          <ThreadSummaryTab
            item={p.item}
            tab={p.tab}
            threadData={p.threadData}
            threadError={p.threadError}
            retryThread={p.retryThread}
            flowData={p.flowData}
            artifacts={artifactsQuery.data ?? []}
            artifactsError={artifactsQuery.error}
            retryArtifacts={() => void artifactsQuery.refetch()}
            decidedQuestions={p.decidedQuestions}
            onOpenArtifact={(art) => {
              setOpenTabs((prev) => (prev.some((entry) => entry.id === art.id) ? prev : [...prev, art]))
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
