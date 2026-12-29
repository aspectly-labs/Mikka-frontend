import { Suspense, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Detail } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { ArrowLeft, CircleAlert, CircleCheck, ExternalLink, FileText, Wrench, X } from 'lucide-react'
import { Notice } from './controls'
import { useFactoryActivity, useThreadFactory } from './FactoryFlow'
import { WorkerRoleBadge } from './WorkerTimeline'
import {
  formatInboxTime,
  formatRelativeInboxTime,
  formatWorkerDuration,
  projectWorkerStepDetail,
  reviewVerdictLabels,
  workerStatusLabel,
  workerTraceLabel,
  type WorkerRunTone,
  type WorkerStepDetail,
} from './FactoryProjection'
import { SafeMarkdown, summarizeToolTrace } from './MessageRenderer'
import { ArtifactDetailDrawer } from './WorkspaceLink'
import { AgentBrandMark, harnessBrand } from './ProviderMark'

function EventToneDot({ tone }: { tone: WorkerRunTone }) {
  if (tone === 'destructive')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
  if (tone === 'attention')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
  if (tone === 'success')
    return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
  return <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
}

function documentKey(document: WorkerStepDetail['documents'][number]) {
  return JSON.stringify([document.id, document.artifactId, document.version])
}

function StepArtifactsChips({
  step,
  onOpenArtifact,
}: {
  step: WorkerStepDetail
  onOpenArtifact: (id: string) => void
}) {
  if (step.documents.length === 0 && step.pullRequests.length === 0) return null
  return (
    <div className="flex flex-col gap-2">
      {step.documents.length > 0 && (
        <div data-slot="worker-step-artifacts" className="flex flex-wrap items-center gap-1.5">
          {step.documents.map((art) =>
            art.artifactId ? (
              <Button
                key={documentKey(art)}
                variant="outline"
                onClick={() => onOpenArtifact(documentKey(art))}
              >
                <FileText aria-hidden="true" />
                <span className="truncate">{art.title}</span>
                <span className="text-xs text-muted-foreground">v{art.version}</span>
              </Button>
            ) : (
              <a
                key={art.id}
                href={art.url}
                target="_blank"
                rel="noopener noreferrer"
                data-variant="outline"
                className="btn border text-xs"
              >
                <ExternalLink aria-hidden="true" />
                <span className="truncate">{art.title}</span>
              </a>
            ),
          )}
        </div>
      )}
      {step.pullRequests.length > 0 && (
        <div data-slot="worker-step-pulls" className="flex flex-wrap items-center gap-1.5">
          {step.pullRequests.map((pr) => (
            <a
              key={pr.id}
              href={pr.url}
              target="_blank"
              rel="noopener noreferrer"
              data-variant="outline"
              className="btn border text-xs"
            >
              <AgentBrandMark brand="github" />
              <span className="truncate">{pr.title}</span>
              <ExternalLink aria-hidden="true" />
            </a>
          ))}
        </div>
      )}
    </div>
  )
}

function WorkerStepFooter({ step }: { step: WorkerStepDetail }) {
  const { t } = useTranslation(['factory', 'threads'])
  if (step.tone === 'success') {
    return (
      <footer
        data-slot="worker-step-footer"
        className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
      >
        <span aria-hidden="true" className="inline-flex text-status-success">
          <CircleCheck />
        </span>
        <span>{t('Worker task completed')}</span>
      </footer>
    )
  }
  if (step.tone === 'working') {
    return (
      <footer
        data-slot="worker-step-footer"
        role="status"
        className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
      >
        <span>{t('Working…', { ns: 'threads' })}</span>
      </footer>
    )
  }
  if (step.tone === 'destructive') {
    return (
      <footer
        data-slot="worker-step-footer"
        role="alert"
        className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-destructive"
      >
        <CircleAlert aria-hidden="true" />
        <span>{t('Worker task failed')}</span>
      </footer>
    )
  }
  return (
    <footer
      data-slot="worker-step-footer"
      className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
    >
      <CircleAlert aria-hidden="true" />
      <span>{workerStatusLabel(step.status)}</span>
    </footer>
  )
}

function StepTraceSection({
  step,
  language,
  toolTrace,
  triggerLabel,
}: {
  step: WorkerStepDetail
  language: string
  toolTrace: ReturnType<typeof summarizeToolTrace>
  triggerLabel: string
}) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="worker-step-tools" className="w-fit max-w-full flex flex-col gap-1">
      <Disclosure trigger={<span className="truncate tabular-nums">{triggerLabel}</span>}>
        <div className="ml-2 mt-1.5 flex flex-col gap-3 border-l pl-3 text-xs">
          {toolTrace && (
            <ol className="flex flex-col gap-1 text-muted-foreground">
              {toolTrace.groups.map((group, idx) => (
                <li key={idx} className="flex items-center gap-2 py-0.5">
                  <Wrench aria-hidden="true" />
                  <span className="font-mono break-all text-foreground">{group.label}</span>
                </li>
              ))}
            </ol>
          )}
          {step.waits.length > 0 && (
            <section data-slot="worker-step-waits" className="flex flex-col gap-1">
              <h3 className="font-medium text-muted-foreground">{t('Waiting history')}</h3>
              <ol className="flex flex-col gap-1">
                {step.waits.map((wait) => {
                  const waitDuration = formatWorkerDuration(wait.durationMs)
                  return (
                    <li key={wait.id} className="flex items-center justify-between gap-2">
                      <span className="text-foreground">{wait.label}</span>
                      {waitDuration && (
                        <span className="shrink-0 tabular-nums text-muted-foreground">{waitDuration}</span>
                      )}
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
          {step.events.length > 0 && (
            <section data-slot="worker-step-events" className="flex flex-col gap-1">
              <h3 className="font-medium text-muted-foreground">{t('Stage events')}</h3>
              <ol className="flex flex-col gap-1.5">
                {step.events.map((event) => (
                  <li key={event.id} className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <EventToneDot tone={event.tone} />
                      <span className="min-w-0 flex-1 truncate text-foreground">{event.title}</span>
                    </div>
                    {event.at && (
                      <time dateTime={event.at} className="shrink-0 tabular-nums text-muted-foreground">
                        {formatInboxTime(event.at, language)}
                      </time>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </Disclosure>
    </div>
  )
}

function StepTranscriptBody({
  step,
  language,
  onOpenArtifact,
}: {
  step: WorkerStepDetail
  language: string
  onOpenArtifact: (id: string) => void
}) {
  const { t } = useTranslation(['factory', 'threads'])
  const toolTrace = useMemo(() => summarizeToolTrace(step.toolNames), [step.toolNames])
  const duration = formatWorkerDuration(step.durationMs)
  const runtime = [step.agentName, step.harness, step.model, step.machineName].filter(Boolean).join(' · ')
  const promptText = step.title === step.stageLabel ? step.title : step.stageLabel + ' — ' + step.title
  const hasTraceSection = Boolean(toolTrace || step.events.length > 0 || step.waits.length > 0)
  const traceTriggerLabel = !duration && toolTrace ? toolTrace.label : workerTraceLabel(step)
  const hasSummaryBody = Boolean(
    step.summaryText ||
    step.reviewVerdict ||
    step.failureReason ||
    step.documents.length > 0 ||
    step.pullRequests.length > 0,
  )

  return (
    <div className="flex flex-col gap-4">
      <div data-slot="worker-step-prompt" className="flex flex-col gap-1">
        <div className="rounded-xl bg-muted px-3 py-2.5 text-sm text-foreground wrap-anywhere">
          {promptText}
        </div>
        {(runtime || step.startedAt) && (
          <div className="flex items-center justify-between gap-2 px-1.5 text-xs text-muted-foreground">
            {runtime && (
              <span data-slot="worker-step-runtime" className="flex min-w-0 items-center gap-1.5">
                {step.harnessId && <AgentBrandMark brand={harnessBrand(step.harnessId)} />}
                <span className="truncate">{runtime}</span>
              </span>
            )}
            {step.startedAt && (
              <time
                dateTime={step.startedAt}
                title={formatInboxTime(step.startedAt, language)}
                className="ml-auto shrink-0 tabular-nums"
              >
                {'· ' + formatRelativeInboxTime(step.startedAt, language)}
              </time>
            )}
          </div>
        )}
      </div>

      {hasTraceSection ? (
        <StepTraceSection
          step={step}
          language={language}
          toolTrace={toolTrace}
          triggerLabel={traceTriggerLabel}
        />
      ) : (
        duration && (
          <p className="px-1.5 text-xs tabular-nums text-muted-foreground">
            {t('Worked for {{duration}}', { duration })}
          </p>
        )
      )}

      {step.summaryText && (
        <div data-slot="worker-step-summary" className="message min-w-0 text-sm leading-6 text-foreground">
          <SafeMarkdown>{step.summaryText}</SafeMarkdown>
        </div>
      )}
      {step.reviewVerdict && (
        <p data-slot="worker-step-verdict" className="text-sm text-foreground">
          {t(reviewVerdictLabels[step.reviewVerdict])}
        </p>
      )}
      {step.failureReason && (
        <div
          data-slot="worker-step-failure"
          className="flex flex-col gap-1 rounded-lg border border-destructive bg-card p-3 text-xs"
        >
          <h3 className="font-medium text-destructive">{t('Failure reason')}</h3>
          <p className="text-muted-foreground wrap-anywhere">{step.failureReason}</p>
        </div>
      )}
      <StepArtifactsChips step={step} onOpenArtifact={onOpenArtifact} />
      {!hasSummaryBody && !hasTraceSection && (
        <p className="text-xs text-muted-foreground">{t('No details recorded yet')}</p>
      )}
    </div>
  )
}

export function WorkerStepPane({
  scope,
  history,
  stepId,
  headerAction = 'close',
  onBack,
}: {
  scope: string
  history: Detail
  stepId: string
  headerAction?: 'close' | 'back' | 'none'
  onBack: () => void
}) {
  const { t, i18n } = useTranslation(['factory', 'shell'])
  const [selectedArtifactKey, setSelectedArtifactKey] = useState<string | null>(null)
  const { serverFlow, flowError, refetchFlow } = useThreadFactory(scope, history.thread, 'inspector')
  const activityQuery = useFactoryActivity(scope, serverFlow)
  const language = i18n.language
  const step = useMemo(() => {
    void language
    return projectWorkerStepDetail(activityQuery.data, stepId, history)
  }, [activityQuery.data, stepId, history, language])
  const selected = step?.documents.find((doc) => documentKey(doc) === selectedArtifactKey)

  return (
    <section
      data-slot="worker-step-pane"
      aria-label={t('Step details')}
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {headerAction === 'back' && (
            <Button
              variant="icon"
              aria-label={t('Back to thread inspector', { ns: 'inspector' })}
              title={t('Back to thread inspector', { ns: 'inspector' })}
              onClick={onBack}
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
          )}
          <WorkerRoleBadge step={step} />
          <h2 className="truncate text-sm font-semibold text-foreground">
            {step ? step.workerTitle : t('Step details')}
          </h2>
        </div>
        {headerAction === 'close' && (
          <Button
            variant="icon"
            aria-label={t('Close', { ns: 'shell' })}
            title={t('Close', { ns: 'shell' })}
            onClick={onBack}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </header>

      <div className="capy-scroll flex-1 min-h-0 p-4">
        {flowError ? (
          <Notice error={flowError} retry={refetchFlow} />
        ) : activityQuery.error ? (
          <Notice error={activityQuery.error} retry={activityQuery.refetch} />
        ) : activityQuery.isLoading ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading activity…')}
          </p>
        ) : !step ? (
          <p className="text-xs text-muted-foreground">{t('Step unavailable')}</p>
        ) : (
          <StepTranscriptBody step={step} language={language} onOpenArtifact={setSelectedArtifactKey} />
        )}
      </div>

      {step && <WorkerStepFooter step={step} />}

      {selected?.artifactId && (
        <Suspense fallback={null}>
          <ArtifactDetailDrawer
            key={selected.artifactId + ':v' + selected.version}
            scope={scope}
            artifactId={selected.artifactId}
            recorded={{ version: selected.version, title: selected.title }}
            close={() => setSelectedArtifactKey(null)}
          />
        </Suspense>
      )}
    </section>
  )
}
