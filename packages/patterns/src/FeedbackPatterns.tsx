import { useEffect, useState, type ReactNode } from 'react'

const RING_RADIUS = 5.5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

export type FeedbackTone = 'default' | 'working' | 'attention' | 'success' | 'destructive'

export function computeProgressFraction(step: number, total: number): number {
  if (!Number.isFinite(step) || !Number.isFinite(total) || total <= 0) return 0
  return Math.min(1, Math.max(0, step / total))
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  framed = false,
  bare = false,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  framed?: boolean
  bare?: boolean
}) {
  return (
    <section
      data-slot="empty-state"
      data-framed={framed ? 'true' : undefined}
      data-bare={bare ? 'true' : undefined}
      className="empty-state flex min-w-0 flex-col items-center gap-4 text-center"
    >
      {icon && (
        <span
          aria-hidden="true"
          data-slot="empty-state-icon"
          className="empty-state-icon inline-flex shrink-0 items-center justify-center rounded-xl bg-surface-wash text-muted-foreground"
        >
          {icon}
        </span>
      )}
      <div className="flex max-w-md flex-col items-center gap-1">
        <h3
          data-slot="empty-state-title"
          className="text-sm leading-5 font-medium text-foreground wrap-anywhere"
        >
          {title}
        </h3>
        {description && (
          <p
            data-slot="empty-state-description"
            className="text-xs leading-5 text-muted-foreground text-balance wrap-anywhere"
          >
            {description}
          </p>
        )}
      </div>
      {action && (
        <div
          data-slot="empty-state-action"
          className="flex flex-wrap items-center justify-center gap-2 pt-0.5"
        >
          {action}
        </div>
      )}
    </section>
  )
}

export function Skeleton({
  variant = 'line',
  width = 'full',
  line = false,
}: {
  variant?: 'line' | 'title' | 'circle' | 'card'
  width?: 'sm' | 'md' | 'lg' | 'full'
  line?: boolean
}) {
  const bar = (
    <span
      aria-hidden="true"
      data-slot="skeleton"
      data-variant={variant}
      data-width={variant === 'circle' ? undefined : width}
      className="skeleton-bar block shrink-0"
    />
  )
  if (!line) return bar
  return (
    <span aria-hidden="true" data-slot="skeleton-line" className="skeleton-line">
      {bar}
    </span>
  )
}

export function DelayedLoading({
  loading,
  delayMs = 150,
  label,
  fallback,
  children,
}: {
  loading: boolean
  delayMs?: number
  label?: string
  fallback: ReactNode
  children?: ReactNode
}) {
  const [elapsed, setElapsed] = useState(false)

  useEffect(() => {
    if (!loading || delayMs <= 0) {
      setElapsed(false)
      return
    }
    const timer = setTimeout(() => setElapsed(true), delayMs)
    return () => {
      clearTimeout(timer)
      setElapsed(false)
    }
  }, [loading, delayMs])

  if (!loading) return <>{children ?? null}</>
  if (delayMs > 0 && !elapsed) return null

  return (
    <div
      data-slot="delayed-loading"
      role="status"
      aria-busy="true"
      aria-live="polite"
      aria-label={label}
      className="delayed-loading flex min-w-0 flex-col gap-2"
    >
      {fallback}
    </div>
  )
}

export function Spinner({
  size = 'sm',
  label,
  tone,
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg'
  label?: string
  tone?: FeedbackTone
}) {
  const graphic = (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="spinner-svg shrink-0">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="1.8" />
      <path
        d="M8 2a6 6 0 0 1 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  )

  if (!label) {
    return (
      <span
        aria-hidden="true"
        data-slot="spinner"
        data-size={size}
        data-tone={tone}
        className="inline-flex shrink-0 items-center justify-center align-middle"
      >
        {graphic}
      </span>
    )
  }

  return (
    <span
      role="status"
      aria-label={label}
      data-slot="spinner"
      data-size={size}
      data-tone={tone}
      className="inline-flex shrink-0 items-center justify-center align-middle"
    >
      {graphic}
    </span>
  )
}

export function ProgressRing({
  step,
  total,
  label,
  tone,
  size = 'sm',
}: {
  step: number
  total: number
  label?: string
  tone?: FeedbackTone
  size?: 'sm' | 'md'
}) {
  const safeTotal = Number.isFinite(total) && total > 0 ? total : 0
  const safeStep = Number.isFinite(step) ? Math.min(safeTotal, Math.max(0, step)) : 0
  const fraction = computeProgressFraction(step, total)
  const complete = safeTotal > 0 && fraction >= 1
  const resolvedTone: FeedbackTone = tone ?? (complete ? 'success' : 'working')
  const dashOffset = RING_CIRCUMFERENCE * (1 - fraction)

  const graphic = (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="shrink-0">
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="2.2"
      />
      {fraction > 0 && (
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE.toFixed(2)}
          strokeDashoffset={dashOffset.toFixed(2)}
          transform="rotate(-90 8 8)"
          className="progress-ring-arc"
        />
      )}
    </svg>
  )

  if (!label) {
    return (
      <span
        aria-hidden="true"
        data-slot="progress-ring"
        data-tone={resolvedTone}
        data-size={size}
        data-complete={complete ? 'true' : undefined}
        className="inline-flex shrink-0 items-center justify-center"
      >
        {graphic}
      </span>
    )
  }

  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeTotal}
      aria-valuenow={safeStep}
      data-slot="progress-ring"
      data-tone={resolvedTone}
      data-size={size}
      data-complete={complete ? 'true' : undefined}
      className="inline-flex shrink-0 items-center justify-center"
    >
      {graphic}
    </span>
  )
}
