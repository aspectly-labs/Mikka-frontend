import { useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Detail } from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { ArrowLeft, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, X } from 'lucide-react'
import { Notice } from './controls'
import { useFactoryActivity, useThreadFactory } from './FactoryFlow'
import { EventToneDot, useLiveDurationMs, WorkerRoleBadge } from './WorkerTimeline'
import {
  formatInboxTime,
  formatWorkerDuration,
  projectWorkerRuns,
  projectWorkerStepDetail,
  reviewVerdictLabels,
  workerStatusLabel,
  type WorkerStepDetail,
} from './FactoryProjection'
import { renderMessageParts } from './MessageRenderer'
import { WorkerArtifactChips } from './WorkerArtifactChips'
import { AgentBrandMark, harnessBrand } from './ProviderMark'

function WorkerStepFooter({ step }: { step: WorkerStepDetail }) {
  const { t } = useTranslation(['factory', 'threads'])
  const liveDurationMs = useLiveDurationMs(
    step.tone === 'working' && !step.endedAt,
    step.startedAt,
    step.durationMs,
    step.id,
  )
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
    const workingLabel = t('Working…', { ns: 'threads' })
    const liveDuration = formatWorkerDuration(liveDurationMs)
    return (
      <footer
        data-slot="worker-step-footer"
        className="flex shrink-0 items-center gap-2 border-t px-4 py-3 text-xs text-muted-foreground"
      >
        <span role="status" className="sr-only">
          {workingLabel}
        </span>
        <span aria-hidden="true" data-slot="worker-step-elapsed" className="tabular-nums">
          {liveDuration ? workingLabel + ' · ' + liveDuration : workingLabel}
        </span>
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

function StepTraceSection({ step, language }: { step: WorkerStepDetail; language: string }) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="worker-step-tools" className="w-fit max-w-full flex flex-col gap-1">
      <Disclosure
        trigger={
          <span className="truncate">{t(step.events.length ? 'Stage events' : 'Waiting history')}</span>
        }
      >
        <div className="ml-2 mt-1.5 flex flex-col gap-3 border-l pl-3 text-xs">
          {step.waits.length > 0 && (
            <section data-slot="worker-step-waits" className="flex flex-col gap-1">
              {step.events.length > 0 && (
                <h3 className="font-medium text-muted-foreground">{t('Waiting history')}</h3>
              )}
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
  scope,
}: {
  step: WorkerStepDetail
  language: string
  scope: string
}) {
  const { t } = useTranslation('factory')
  const runtime = [step.role && step.agentName, step.harness, step.model, step.machineName].filter(Boolean)
  const hasTraceSection = step.events.length > 0 || step.waits.length > 0
  const hasSummaryBody = Boolean(
    step.parts.length > 0 ||
    step.reviewVerdict ||
    step.failureReason ||
    step.documents.length > 0 ||
    step.pullRequests.length > 0,
  )

  return (
    <div className="flex flex-col gap-4">
      <div data-slot="worker-step-prompt" className="flex flex-col gap-1 empty:hidden">
        {step.title && step.title !== step.summaryText && (
          <p className="text-sm font-medium text-foreground wrap-anywhere">{step.title}</p>
        )}
        {(runtime.length > 0 || step.startedAt) && (
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {runtime.length > 0 && (
              <span data-slot="worker-step-runtime" className="flex min-w-0 items-start gap-1.5">
                {step.harnessId && <AgentBrandMark brand={harnessBrand(step.harnessId)} />}
                <span className="min-w-0 wrap-anywhere">
                  {runtime.map((part, i) => (
                    <span key={i} className="inline-block max-w-full">
                      {i > 0 ? ' · ' : ''}
                      {part}
                    </span>
                  ))}
                </span>
              </span>
            )}
            {step.startedAt && (
              <time dateTime={step.startedAt} className="ml-auto tabular-nums">
                {t('Started')} {formatInboxTime(step.startedAt, language)}
              </time>
            )}
          </div>
        )}
      </div>

      {hasTraceSection && <StepTraceSection step={step} language={language} />}

      {step.parts.length > 0 && (
        <div
          data-slot="worker-step-summary"
          className="message flex min-w-0 flex-col gap-3 text-sm leading-6 text-foreground"
        >
          {renderMessageParts(step.parts, step.id)}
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
      <WorkerArtifactChips scope={scope} items={step.documents} slot="worker-step-artifacts" />
      <WorkerArtifactChips scope={scope} items={step.pullRequests} slot="worker-step-pulls" />
      {!hasSummaryBody && !hasTraceSection && (
        <p className="text-xs text-muted-foreground">{t('No details recorded yet')}</p>
      )}
    </div>
  )
}

function WorkerStepHeader({
  step,
  runs,
  stepIndex,
  headerAction,
  onBack,
  onSelectStep,
}: {
  step: WorkerStepDetail | null
  runs: ReturnType<typeof projectWorkerRuns>
  stepIndex: number
  headerAction: 'close' | 'back' | 'none'
  onBack: () => void
  onSelectStep?: (stepId: string) => void
}) {
  const { t } = useTranslation(['factory', 'shell'])
  return (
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
          {step && step.workerTitle !== step.stageLabel && (
            <span className="font-normal text-muted-foreground">{' · ' + step.stageLabel}</span>
          )}
        </h2>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onSelectStep && runs.length > 1 && stepIndex >= 0 && (
          <div data-slot="worker-step-nav" className="inline-flex items-center gap-1">
            <Button
              variant="icon"
              aria-label={t('Previous step')}
              title={t('Previous step')}
              disabled={stepIndex <= 0}
              onClick={() => onSelectStep(runs[stepIndex - 1].id)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              {stepIndex + 1}/{runs.length}
            </span>
            <Button
              variant="icon"
              aria-label={t('Next step')}
              title={t('Next step')}
              disabled={stepIndex >= runs.length - 1}
              onClick={() => onSelectStep(runs[stepIndex + 1].id)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        )}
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
      </div>
    </header>
  )
}

export function WorkerStepPane({
  scope,
  history,
  stepId,
  headerAction = 'close',
  onBack,
  onSelectStep,
}: {
  scope: string
  history: Detail
  stepId: string
  headerAction?: 'close' | 'back' | 'none'
  onBack: () => void
  onSelectStep?: (stepId: string) => void
}) {
  const { t, i18n } = useTranslation(['factory', 'shell'])
  const { serverFlow, flowError, refetchFlow } = useThreadFactory(scope, history.thread, 'inspector')
  const activityQuery = useFactoryActivity(scope, serverFlow)
  const language = i18n.language
  const runs = useMemo(() => {
    void language
    return projectWorkerRuns(activityQuery.data)
  }, [activityQuery.data, language])
  const stepIndex = runs.findIndex((run) => run.id === stepId)
  const step = useMemo(() => {
    void language
    return projectWorkerStepDetail(activityQuery.data, stepId, history)
  }, [activityQuery.data, stepId, history, language])
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const pinnedRef = useRef(true)
  const workingRef = useRef(false)
  workingRef.current = step?.tone === 'working'

  useEffect(() => {
    pinnedRef.current = true
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = 0
    const onScroll = () => {
      pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 32
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [stepId])

  useEffect(() => {
    if (step?.tone === 'working' && pinnedRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [step?.tone, stepId])

  const hasStep = Boolean(step)
  useEffect(() => {
    const content = contentRef.current
    if (!content || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (workingRef.current && pinnedRef.current && scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight
      }
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [stepId, hasStep])

  return (
    <section
      data-slot="worker-step-pane"
      aria-label={t('Step details')}
      className="flex h-full min-h-0 flex-col bg-background"
    >
      <WorkerStepHeader
        step={step}
        runs={runs}
        stepIndex={stepIndex}
        headerAction={headerAction}
        onBack={onBack}
        onSelectStep={onSelectStep}
      />

      <div ref={scrollRef} className="capy-scroll flex-1 min-h-0 p-4">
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
          <div ref={contentRef}>
            <StepTranscriptBody key={stepId} step={step} language={language} scope={scope} />
          </div>
        )}
      </div>

      {step && <WorkerStepFooter step={step} />}
    </section>
  )
}
