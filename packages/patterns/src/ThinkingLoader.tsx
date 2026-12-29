import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, CheckCircle2, FileText, Globe, Link2 } from 'lucide-react'
import { Button, Disclosure } from '@mikka/ui'

export type ThinkingPhase = 'thinking' | 'inspecting' | 'checking' | 'planning' | 'writing'

export type ThinkingStepKind = 'reasoning' | 'search' | 'file' | 'check'

export type ThinkingSource = {
  label: string
  href?: string
  domain?: string
}

export type ThinkingStep = {
  id: string
  label: string
  detail?: string
  kind?: ThinkingStepKind
  status?: 'working' | 'done'
  sources?: readonly ThinkingSource[]
}

const MAX_VISIBLE_SOURCES = 5

const PHASE_KEYS = {
  thinking: 'Thinking…',
  inspecting: 'Inspecting files…',
  checking: 'Running checks…',
  planning: 'Planning…',
  writing: 'Writing response…',
} as const satisfies Record<ThinkingPhase, string>

export function resolveThinkingPhaseKey(phase: ThinkingPhase = 'thinking') {
  return PHASE_KEYS[phase]
}

export function toEpochMs(value: number | string | undefined): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

export function formatThinkingDuration(ms: number): string {
  const safe = Math.max(0, ms)
  const totalSeconds = Math.max(1, Math.round(safe / 1000))
  if (totalSeconds < 60) return `${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

function isSafeSourceHref(href: string | undefined): href is string {
  return Boolean(href && /^https?:\/\//i.test(href.trim()))
}

function useLiveElapsedMs(
  active: boolean,
  startedAt?: number | string,
  durationMs?: number,
): number | undefined {
  const startMs = toEpochMs(startedAt)
  const sawActive = useRef(active)
  const settledMs = useRef<number | undefined>(undefined)
  if (active) sawActive.current = true
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active || startMs === undefined || durationMs !== undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [active, startMs, durationMs])

  if (durationMs !== undefined && Number.isFinite(durationMs)) return Math.max(0, durationMs)
  if (startMs === undefined) return undefined
  if (active) {
    const elapsed = Math.max(0, now - startMs)
    settledMs.current = elapsed
    return elapsed
  }
  if (!sawActive.current) return undefined
  return settledMs.current
}

function ThinkingPixelMark() {
  return (
    <span data-slot="thinking-spinner" aria-hidden="true" className="thinking-mark">
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
      <span className="thinking-pixel" />
    </span>
  )
}

function ThinkingDoneMark() {
  return (
    <span
      data-slot="thinking-check"
      aria-hidden="true"
      className="inline-flex size-4 shrink-0 items-center justify-center text-status-success"
    >
      <Check aria-hidden="true" />
    </span>
  )
}

export type ThinkingLoaderProps = {
  phase?: ThinkingPhase
  label?: string
  done?: boolean
  doneLabel?: string
  startedAt?: number | string
  durationMs?: number
}

export function ThinkingLoader({
  phase = 'thinking',
  label,
  done = false,
  doneLabel,
  startedAt,
  durationMs,
}: ThinkingLoaderProps) {
  const { t } = useTranslation('threads')
  const elapsed = useLiveElapsedMs(!done, startedAt, durationMs)
  const formatted = elapsed !== undefined ? formatThinkingDuration(elapsed) : undefined
  const activeText = label ?? t(resolveThinkingPhaseKey(phase))
  const settledText =
    doneLabel ?? (formatted ? t('Worked for {{duration}}', { duration: formatted }) : t('Done'))
  const displayText = done ? settledText : activeText

  return (
    <div
      data-slot="thinking-loader"
      data-state={done ? 'done' : 'working'}
      className="thinking-head inline-flex w-fit max-w-full items-center gap-2.5 text-muted-foreground"
    >
      {done ? <ThinkingDoneMark /> : <ThinkingPixelMark />}
      <span
        role="status"
        aria-live="polite"
        data-slot="thinking-label"
        data-shimmer={!done ? '' : undefined}
        data-text={!done ? displayText : undefined}
        className="thinking-label truncate font-medium"
      >
        {displayText}
      </span>
      {!done && formatted && (
        <span
          aria-hidden="true"
          data-slot="thinking-elapsed"
          className="thinking-time shrink-0 tabular-nums text-muted-foreground"
        >
          {formatted}
        </span>
      )}
    </div>
  )
}

function StepNode({ kind, working }: { kind?: ThinkingStepKind; working: boolean }) {
  if (kind === 'search') {
    return (
      <span aria-hidden="true" className="thinking-node text-muted-foreground">
        <Globe aria-hidden="true" />
      </span>
    )
  }
  if (kind === 'file') {
    return (
      <span aria-hidden="true" className="thinking-node text-muted-foreground">
        <FileText aria-hidden="true" />
      </span>
    )
  }
  if (kind === 'check' && !working) {
    return (
      <span aria-hidden="true" className="thinking-node text-status-success">
        <CheckCircle2 aria-hidden="true" />
      </span>
    )
  }
  return (
    <span aria-hidden="true" className="thinking-node">
      <span data-working={working ? '' : undefined} className="thinking-node-dot" />
    </span>
  )
}

function StepSources({ sources }: { sources: readonly ThinkingSource[] }) {
  const { t } = useTranslation('threads')
  const [expanded, setExpanded] = useState(false)
  if (sources.length === 0) return null
  const overflow = Math.max(0, sources.length - MAX_VISIBLE_SOURCES)
  const visible = expanded || overflow === 0 ? sources : sources.slice(0, MAX_VISIBLE_SOURCES)

  return (
    <div data-slot="thinking-sources" className="thinking-sources flex flex-wrap items-center gap-1.5 pt-2">
      {visible.map((source, idx) => {
        const safeHref = isSafeSourceHref(source.href) ? source.href.trim() : undefined
        const chipTitle = source.domain ?? (safeHref ? safeHref.replace(/^https?:\/\//i, '') : source.label)
        if (safeHref) {
          return (
            <a
              key={`${source.label}-${idx}`}
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              title={chipTitle}
              data-slot="thinking-source"
              className="thinking-source inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/75 bg-card px-2 text-xs text-foreground shadow-2xs transition-colors hover:bg-muted"
            >
              <Link2 aria-hidden="true" />
              <span className="truncate">{source.label}</span>
            </a>
          )
        }
        return (
          <span
            key={`${source.label}-${idx}`}
            title={chipTitle}
            data-slot="thinking-source"
            className="thinking-source inline-flex max-w-full items-center gap-1.5 rounded-md border border-border/75 bg-card px-2 text-xs text-muted-foreground"
          >
            <span className="truncate">{source.label}</span>
          </span>
        )
      })}
      {overflow > 0 && (
        <span className="thinking-source-more">
          <Button variant="ghost" aria-pressed={expanded} onClick={() => setExpanded((prev) => !prev)}>
            {expanded ? t('Show less') : t('+{{count, number}} more', { count: overflow })}
          </Button>
        </span>
      )}
    </div>
  )
}

function ThinkingStepList({
  steps,
  reasoning,
  working,
  label,
}: {
  steps: readonly ThinkingStep[]
  reasoning?: string
  working: boolean
  label: string
}) {
  const { t } = useTranslation('threads')
  const showDoneRow = !working && steps.length > 0
  return (
    <div data-slot="thinking-body" aria-label={label} className="thinking-body flex flex-col gap-2">
      {steps.length > 0 && (
        <ol data-slot="thinking-steps" className="thinking-timeline flex flex-col">
          {steps.map((step) => {
            const stepWorking = step.status === 'working'
            return (
              <li
                key={step.id}
                data-slot="thinking-step"
                data-kind={step.kind ?? 'reasoning'}
                data-status={stepWorking ? 'working' : 'done'}
                className="thinking-step"
              >
                <StepNode kind={step.kind} working={stepWorking} />
                <div className="min-w-0 flex flex-col">
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <span
                      data-shimmer={stepWorking ? '' : undefined}
                      data-text={stepWorking ? step.label : undefined}
                      className="thinking-step-label wrap-anywhere"
                    >
                      {step.label}
                    </span>
                    {step.detail && (
                      <span className="text-xs text-muted-foreground wrap-anywhere">{step.detail}</span>
                    )}
                  </div>
                  {step.sources && step.sources.length > 0 && <StepSources sources={step.sources} />}
                </div>
              </li>
            )
          })}
          {showDoneRow && (
            <li data-slot="thinking-done-step" className="thinking-step thinking-step-done">
              <span aria-hidden="true" className="thinking-node text-status-success">
                <CheckCircle2 aria-hidden="true" />
              </span>
              <span className="thinking-step-label font-medium text-foreground">
                {t('Finished thinking')}
              </span>
            </li>
          )}
        </ol>
      )}
      {reasoning?.trim() && (
        <p
          data-slot="thinking-reasoning"
          className="thinking-reasoning whitespace-pre-wrap wrap-anywhere text-xs leading-5 text-muted-foreground"
        >
          {reasoning.trim()}
        </p>
      )}
    </div>
  )
}

export type ThinkingStateProps = {
  working?: boolean
  phase?: ThinkingPhase
  label?: string
  startedAt?: number | string
  durationMs?: number
  steps?: readonly ThinkingStep[]
  reasoning?: string
  defaultOpen?: boolean
}

export function ThinkingState({
  working = false,
  phase = 'thinking',
  label,
  startedAt,
  durationMs,
  steps = [],
  reasoning,
  defaultOpen,
}: ThinkingStateProps) {
  const { t } = useTranslation('threads')
  const [open, setOpen] = useState(defaultOpen ?? working)
  const userToggled = useRef(false)
  const wasWorking = useRef(working)
  const elapsed = useLiveElapsedMs(working, startedAt, durationMs)
  const formatted = elapsed !== undefined ? formatThinkingDuration(elapsed) : undefined

  useEffect(() => {
    if (wasWorking.current && !working && !userToggled.current) setOpen(false)
    wasWorking.current = working
  }, [working])

  const hasContent = steps.length > 0 || Boolean(reasoning?.trim())
  if (!working && !hasContent && formatted === undefined) return null

  const activeText = label ?? t(resolveThinkingPhaseKey(phase))
  const summaryText = working
    ? activeText
    : formatted
      ? t('Worked for {{duration}}', { duration: formatted })
      : t('Worked')

  if (!hasContent) {
    return (
      <div
        data-slot="thinking-state"
        data-state={working ? 'working' : 'done'}
        className="thinking-state my-1.5"
      >
        <ThinkingLoader
          phase={phase}
          label={label}
          done={!working}
          startedAt={startedAt}
          durationMs={durationMs}
        />
      </div>
    )
  }

  return (
    <div
      data-slot="thinking-state"
      data-state={working ? 'working' : 'done'}
      className="thinking-state my-1.5"
    >
      <Disclosure
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true
          setOpen(next)
        }}
        trigger={
          <span className="thinking-head-row inline-flex min-w-0 items-center gap-2.5">
            {working ? <ThinkingPixelMark /> : <ThinkingDoneMark />}
            <span
              data-slot="thinking-summary"
              data-shimmer={working ? '' : undefined}
              data-text={working ? summaryText : undefined}
              className="thinking-label truncate font-medium"
            >
              {summaryText}
            </span>
            {working && formatted && (
              <span
                aria-hidden="true"
                data-slot="thinking-elapsed"
                className="thinking-time shrink-0 tabular-nums text-muted-foreground"
              >
                {formatted}
              </span>
            )}
          </span>
        }
      >
        <ThinkingStepList
          steps={steps}
          reasoning={reasoning}
          working={working}
          label={t('Reasoning steps')}
        />
      </Disclosure>
    </div>
  )
}
