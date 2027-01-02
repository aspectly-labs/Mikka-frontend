export type ProgressRingTone = 'working' | 'attention' | 'success' | 'blocked' | 'muted'
export type ProgressRingMode = 'pie' | 'dashed' | 'spinning' | 'waiting'

export type ProgressRingProps = {
  value?: number
  tone?: ProgressRingTone
  mode?: ProgressRingMode
}

const PIE_RADIUS = 2
const PIE_CIRCUMFERENCE = 2 * Math.PI * PIE_RADIUS

export function clampProgressFraction(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0
  return Math.max(0, Math.min(1, value))
}

export function stepProgressFraction(completed?: number, total?: number): number | undefined {
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return undefined
  const done =
    typeof completed === 'number' && Number.isFinite(completed) ? Math.max(0, Math.min(completed, total)) : 0
  return done / total
}

export function formatStepProgress(completed?: number, total?: number): string | undefined {
  if (typeof total !== 'number' || !Number.isFinite(total) || total <= 0) return undefined
  const done =
    typeof completed === 'number' && Number.isFinite(completed) ? Math.max(0, Math.min(completed, total)) : 0
  return done + '/' + total
}

export function ProgressRing({ value = 0, tone = 'working', mode = 'pie' }: ProgressRingProps) {
  const fraction = clampProgressFraction(value)
  const dash = `${(PIE_CIRCUMFERENCE * fraction).toFixed(2)} ${PIE_CIRCUMFERENCE.toFixed(2)}`
  const body =
    mode === 'spinning' ? (
      <>
        <circle
          cx="7"
          cy="7"
          r="5.5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="1.6"
        />
        <path
          d="M7 1.5a5.5 5.5 0 0 1 5.5 5.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </>
    ) : mode === 'waiting' ? (
      <>
        <circle cx="7" cy="7" r="5.75" fill="currentColor" fillOpacity="0.16" />
        <circle cx="7" cy="7" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="7" cy="7" r="2" fill="currentColor" />
      </>
    ) : mode === 'dashed' ? (
      <circle
        cx="7"
        cy="7"
        r="5.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray="2 1.8"
        strokeOpacity="0.65"
      />
    ) : (
      <>
        <circle cx="7" cy="7" r="5.75" fill="none" stroke="currentColor" strokeWidth="1.35" />
        {fraction > 0 && (
          <circle
            cx="7"
            cy="7"
            r={PIE_RADIUS}
            fill="none"
            stroke="currentColor"
            strokeWidth={PIE_RADIUS * 2}
            strokeDasharray={dash}
            transform="rotate(-90 7 7)"
          />
        )}
      </>
    )

  return (
    <svg
      data-slot="progress-ring"
      data-mode={mode}
      data-tone={tone}
      data-progress={mode === 'pie' ? fraction.toFixed(2) : undefined}
      className="mikka-progress-ring tone-text shrink-0 text-muted-foreground"
      viewBox="0 0 14 14"
      width="14"
      height="14"
      aria-hidden="true"
    >
      {body}
    </svg>
  )
}
