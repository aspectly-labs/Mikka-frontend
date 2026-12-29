import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, CheckCircle2, FileText, LoaderCircle, Search, Sparkles } from 'lucide-react'
import { Disclosure } from '@mikka/ui'

export type ThinkingPhase = 'thinking' | 'inspecting' | 'checking' | 'planning' | 'writing'

export type ThinkingStepKind = 'reasoning' | 'search' | 'file' | 'check'

export type ThinkingStep = {
  id: string
  label: string
  detail?: string
  kind?: ThinkingStepKind
  status?: 'working' | 'done'
}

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

  return (
    <div
      data-slot="thinking-loader"
      data-state={done ? 'done' : 'working'}
      className="thinking-pill inline-flex w-fit max-w-full items-center gap-2 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground"
    >
      {done ? (
        <span data-slot="thinking-check" className="inline-flex shrink-0 items-center text-status-success">
          <Check aria-hidden="true" />
        </span>
      ) : (
        <span
          data-slot="thinking-spinner"
          className="thinking-spinner inline-flex shrink-0 items-center text-status-working"
        >
          <LoaderCircle aria-hidden="true" />
        </span>
      )}
      <span
        role="status"
        aria-live="polite"
        data-slot="thinking-label"
        data-shimmer={!done ? '' : undefined}
        className="thinking-label truncate font-medium text-foreground"
      >
        {done ? settledText : activeText}
      </span>
      {!done && formatted && (
        <span
          aria-hidden="true"
          data-slot="thinking-elapsed"
          className="shrink-0 tabular-nums text-muted-foreground"
        >
          {formatted}
        </span>
      )}
    </div>
  )
}

function StepIcon({ kind, working }: { kind?: ThinkingStepKind; working: boolean }) {
  if (working) {
    return (
      <span className="thinking-spinner inline-flex shrink-0 items-center text-status-working">
        <LoaderCircle aria-hidden="true" />
      </span>
    )
  }
  if (kind === 'search') return <Search aria-hidden="true" />
  if (kind === 'file') return <FileText aria-hidden="true" />
  if (kind === 'check') {
    return (
      <span className="inline-flex shrink-0 items-center text-status-success">
        <CheckCircle2 aria-hidden="true" />
      </span>
    )
  }
  return <Sparkles aria-hidden="true" />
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

function ThinkingStepList({
  steps,
  reasoning,
  label,
}: {
  steps: readonly ThinkingStep[]
  reasoning?: string
  label: string
}) {
  return (
    <div
      data-slot="thinking-body"
      aria-label={label}
      className="mt-1.5 ml-2 flex flex-col gap-2 border-l pl-3 text-xs text-muted-foreground"
    >
      {steps.length > 0 && (
        <ol data-slot="thinking-steps" className="flex flex-col gap-1.5">
          {steps.map((step) => {
            const stepWorking = step.status === 'working'
            return (
              <li
                key={step.id}
                data-slot="thinking-step"
                data-status={stepWorking ? 'working' : 'done'}
                className="thinking-step flex items-start gap-2"
              >
                <StepIcon kind={step.kind} working={stepWorking} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-foreground">{step.label}</span>
                  {step.detail && <span className="ml-1.5 text-muted-foreground">{step.detail}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      )}
      {reasoning?.trim() && (
        <p
          data-slot="thinking-reasoning"
          className="whitespace-pre-wrap wrap-anywhere text-xs leading-5 text-muted-foreground"
        >
          {reasoning.trim()}
        </p>
      )}
    </div>
  )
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
        className="thinking-state my-2"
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
    <div data-slot="thinking-state" data-state={working ? 'working' : 'done'} className="thinking-state my-2">
      <Disclosure
        open={open}
        onOpenChange={(next) => {
          userToggled.current = true
          setOpen(next)
        }}
        trigger={
          <span className="inline-flex min-w-0 items-center gap-2">
            {working ? (
              <span className="thinking-spinner inline-flex shrink-0 items-center text-status-working">
                <LoaderCircle aria-hidden="true" />
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center text-status-success">
                <Check aria-hidden="true" />
              </span>
            )}
            <span
              data-slot="thinking-summary"
              data-shimmer={working ? '' : undefined}
              className="thinking-label truncate"
            >
              {summaryText}
            </span>
            {working && formatted && (
              <span aria-hidden="true" className="shrink-0 tabular-nums text-muted-foreground">
                {formatted}
              </span>
            )}
          </span>
        }
      >
        <ThinkingStepList steps={steps} reasoning={reasoning} label={t('Reasoning steps')} />
      </Disclosure>
    </div>
  )
}
