import { useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@mikka/ui'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  CHART_BOTTOM,
  CHART_HEIGHT,
  CHART_LEFT,
  CHART_RIGHT,
  CHART_TOP,
  CHART_WIDTH,
  formatUsdCents,
  pad2,
  roundCoord,
  type BreakdownKind,
  type SpendCurveModel,
  type SpendCurvePoint,
  type UsageBreakdownModel,
} from './billingMath'
import { StatusPill, type SettingsT } from './shared'

function BillingSpendSvg({
  model,
  activePoint,
  onHover,
  t,
}: {
  model: SpendCurveModel
  activePoint: SpendCurvePoint | undefined
  onHover: (day: number | null) => void
  t: SettingsT
}) {
  const bandWidth = model.daysInMonth > 0 ? roundCoord(CHART_WIDTH / model.daysInMonth) : CHART_WIDTH
  return (
    <svg
      role="img"
      aria-label={t(
        'Cumulative monthly spend curve showing {{spent}} spent so far and {{projected}} projected by month end',
        {
          spent: formatUsdCents(model.spentPoints),
          projected: formatUsdCents(model.projectedMonthEndPoints),
        },
      )}
      viewBox="0 0 640 120"
      className="h-32 w-full overflow-visible"
      onMouseLeave={() => onHover(null)}
    >
      <line
        x1={CHART_LEFT}
        y1={CHART_BOTTOM}
        x2={CHART_RIGHT}
        y2={CHART_BOTTOM}
        className="billing-curve-grid"
      />
      <line
        x1={CHART_LEFT}
        y1={roundCoord(CHART_TOP + CHART_HEIGHT / 2)}
        x2={CHART_RIGHT}
        y2={roundCoord(CHART_TOP + CHART_HEIGHT / 2)}
        className="billing-curve-grid"
      />
      {model.capLineY !== null && (
        <line
          x1={CHART_LEFT}
          y1={model.capLineY}
          x2={CHART_RIGHT}
          y2={model.capLineY}
          className="billing-curve-cap"
        />
      )}
      {model.actualAreaPath && <path d={model.actualAreaPath} className="billing-curve-area" />}
      {model.projectedPath && <path d={model.projectedPath} className="billing-curve-projected" />}
      {model.actualPath && <path d={model.actualPath} className="billing-curve-actual" />}
      {activePoint && (
        <>
          <line
            x1={activePoint.x}
            y1={CHART_TOP}
            x2={activePoint.x}
            y2={CHART_BOTTOM}
            className="billing-curve-cursor"
          />
          <circle cx={activePoint.x} cy={activePoint.y} r={4} className="billing-curve-dot" />
        </>
      )}
      {model.points.map((pt) => (
        <rect
          key={pt.day}
          x={roundCoord(Math.max(CHART_LEFT, pt.x - bandWidth / 2))}
          y={CHART_TOP}
          width={bandWidth}
          height={CHART_HEIGHT}
          className="billing-curve-hit"
          onMouseEnter={() => onHover(pt.day)}
        />
      ))}
    </svg>
  )
}

export function BillingSpendCurve({ model, t }: { model: SpendCurveModel; t: SettingsT }) {
  const defaultDay = model.todayDay > 0 ? model.todayDay : model.daysInMonth
  const [selection, setSelection] = useState<{ month: string; day: number } | null>(null)
  const [hoveredDay, setHoveredDay] = useState<number | null>(null)
  const prevRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const selectedDay = selection?.month === model.month ? selection.day : null
  const activeDay = hoveredDay ?? selectedDay ?? defaultDay
  const activePoint = model.points[Math.min(Math.max(activeDay - 1, 0), model.points.length - 1)]

  const selectDay = (day: number) => {
    const next = Math.min(Math.max(day, 1), model.daysInMonth)
    setHoveredDay(null)
    setSelection({ month: model.month, day: next })
    if (model.daysInMonth > 1) {
      if (next <= 1 && document.activeElement === prevRef.current) nextRef.current?.focus()
      else if (next >= model.daysInMonth && document.activeElement === nextRef.current)
        prevRef.current?.focus()
    }
  }
  const stepDay = (delta: number) => selectDay(activeDay + delta)
  const onStepKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      stepDay(-1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      stepDay(1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      selectDay(1)
    } else if (event.key === 'End') {
      event.preventDefault()
      selectDay(model.daysInMonth)
    }
  }
  const readoutText = activePoint
    ? t(activePoint.projected ? 'Projected day {{day}} · {{amount}}' : 'Day {{day}} · {{amount}}', {
        day: activePoint.day,
        amount: formatUsdCents(activePoint.points),
      })
    : ''

  return (
    <figure
      data-slot="billing-spend-curve"
      data-tone={model.tone}
      className="billing-curve flex flex-col gap-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{t('Cumulative spend')}</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            aria-live={hoveredDay === null ? 'polite' : 'off'}
            className="font-medium tabular-nums text-foreground"
          >
            {readoutText}
          </span>
          <Button
            ref={prevRef}
            variant="icon"
            aria-label={t('Previous day')}
            disabled={activeDay <= 1}
            onKeyDown={onStepKeyDown}
            onClick={() => stepDay(-1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            ref={nextRef}
            variant="icon"
            aria-label={t('Next day')}
            disabled={activeDay >= model.daysInMonth}
            onKeyDown={onStepKeyDown}
            onClick={() => stepDay(1)}
          >
            <ChevronRight />
          </Button>
          {model.todayDay > 0 && model.todayDay < model.daysInMonth && (
            <Button
              variant="outline"
              onClick={() => selectDay(activeDay === model.daysInMonth ? model.todayDay : model.daysInMonth)}
            >
              {activeDay === model.daysInMonth ? t('Today') : t('Month end')}
            </Button>
          )}
        </div>
      </div>

      <BillingSpendSvg model={model} activePoint={activePoint} onHover={setHoveredDay} t={t} />

      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" data-tone={model.tone} className="settings-dot" />
            {t('Actual spend')}
          </span>
          {model.projectedPath && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="settings-dot" />
              {t('Projected')}
            </span>
          )}
          {model.effectiveCapPoints !== null && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" data-tone="attention" className="settings-dot" />
              {t('Monthly cap')} · {formatUsdCents(model.effectiveCapPoints)}
            </span>
          )}
        </div>
        <span className="tabular-nums">
          {model.month}-01 – {model.month}-{pad2(model.daysInMonth)}
        </span>
      </figcaption>
    </figure>
  )
}

function breakdownLabel(kind: BreakdownKind, t: SettingsT) {
  if (kind === 'model') return t('Model usage')
  if (kind === 'machine') return t('E2B cloud sandbox')
  return t('Connected subscriptions ($0 model)')
}

function breakdownTone(kind: BreakdownKind) {
  if (kind === 'model') return 'working' as const
  if (kind === 'machine') return 'attention' as const
  return 'success' as const
}

const formatDuration = (sec: number, t: SettingsT) =>
  sec < 60
    ? t('{{count, number}}s', { count: sec })
    : t('{{count, number}} min', { count: Math.round(sec / 60) })

export function UsageBreakdownBar({ breakdown, t }: { breakdown: UsageBreakdownModel; t: SettingsT }) {
  if (breakdown.basis === 'empty') {
    return (
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <span className="text-xs font-medium text-foreground">{t('Usage breakdown by source')}</span>
        <p className="text-xs text-muted-foreground">{t('No usage recorded for this month')}</p>
      </div>
    )
  }

  return (
    <div data-slot="usage-breakdown" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{t('Usage breakdown by source')}</span>
        <span className="text-xs text-muted-foreground">{t('Billed at provider list price')}</span>
      </div>
      <svg
        aria-hidden="true"
        viewBox="0 0 100 8"
        preserveAspectRatio="none"
        className="h-2 w-full overflow-hidden rounded-full"
      >
        <rect x={0} y={0} width={100} height={8} rx={4} className="billing-stack-track" />
        {breakdown.segments.map((seg) =>
          seg.width > 0 ? (
            <rect
              key={seg.kind}
              x={seg.x}
              y={0}
              width={seg.width}
              height={8}
              data-kind={seg.kind}
              className="billing-stack-seg"
            />
          ) : null,
        )}
      </svg>
      <div className="flex flex-col gap-2">
        {breakdown.segments.map((seg) => (
          <div key={seg.kind} className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span aria-hidden="true" data-tone={breakdownTone(seg.kind)} className="settings-dot" />
              <span className="font-medium text-foreground">{breakdownLabel(seg.kind, t)}</span>
              {seg.zeroModelCharge && (
                <StatusPill tone="success">{t('$0 model · machine billed')}</StatusPill>
              )}
            </div>
            <div className="flex items-center gap-3 tabular-nums text-muted-foreground">
              {seg.costPoints !== null && !seg.zeroModelCharge && (
                <span>{formatUsdCents(seg.costPoints)}</span>
              )}
              {(seg.runs > 0 || seg.seconds > 0) && (
                <span>
                  {t('{{count, number}} executions', { count: seg.runs })} · {formatDuration(seg.seconds, t)}
                </span>
              )}
              <span className="font-medium text-foreground">{seg.percent}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
