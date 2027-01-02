import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@mikka/ui'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import {
  CHART_BOTTOM,
  CHART_HEIGHT,
  CHART_LEFT,
  CHART_RIGHT,
  CHART_TOP,
  CHART_WIDTH,
  formatShortMonthDay,
  formatUsdCents,
  roundCoord,
  spendDayX,
  type SpendCurveModel,
  type SpendCurvePoint,
} from './billingMath'
import type { SettingsT } from './shared'

// The cumulative curve rises left to right. Put the label above earlier
// points or below later points and clear the span it actually covers.
export function spendTipBounds(point: SpendCurvePoint, points: SpendCurvePoint[]) {
  const width = 148
  const height = 38
  const gap = 12
  const above = point.y > CHART_TOP + CHART_HEIGHT / 2
  const left = point.x + width + gap > CHART_RIGHT || (above && point.x - gap - width >= CHART_LEFT)
  const x = roundCoord(left ? point.x - gap - width : point.x + gap)
  const covered = points.filter((p) => p.x >= x && p.x <= x + width).map((p) => p.y)
  const y = above ? Math.min(point.y, ...covered) - height - gap : Math.max(point.y, ...covered) + gap
  return { x, y: roundCoord(Math.max(CHART_TOP, Math.min(CHART_BOTTOM - height, y))), width, height }
}

function SpendHoverTooltip(p: {
  points: SpendCurvePoint[]
  point: SpendCurvePoint
  month: string
  hasDailySeries: boolean
  locale: string
  t: SettingsT
}) {
  const { x: tipX, y: tipY, width: tipW, height: tipH } = spendTipBounds(p.point, p.points)
  const dateLabel = formatShortMonthDay(p.month, p.point.day, p.locale)
  const valueLabel = p.point.projected
    ? p.t('Projected · {{amount}}', { amount: formatUsdCents(p.point.points) })
    : p.hasDailySeries
      ? formatUsdCents(p.point.dailyPoints) + ' · ' + formatUsdCents(p.point.points)
      : formatUsdCents(p.point.points)

  return (
    <g>
      <line
        x1={p.point.x}
        y1={CHART_TOP - 4}
        x2={p.point.x}
        y2={CHART_BOTTOM}
        strokeWidth={1}
        opacity={0.55}
        className="stroke-muted-foreground"
      />
      <circle cx={p.point.x} cy={p.point.y} r={3.5} strokeWidth={2} className="fill-card stroke-current" />
      <rect
        x={tipX}
        y={tipY}
        width={tipW}
        height={tipH}
        rx={7}
        strokeWidth={1}
        className="fill-card stroke-border"
      />
      <text x={tipX + 9} y={tipY + 15} fontSize={11} className="fill-foreground font-medium">
        {p.point.projected || p.hasDailySeries ? dateLabel : p.t('Through {{date}}', { date: dateLabel })}
      </text>
      <text x={tipX + 9} y={tipY + 30} fontSize={10.5} className="fill-muted-foreground tabular-nums">
        {valueLabel}
      </text>
    </g>
  )
}

function renderSpendCurveGrid(model: SpendCurveModel, t: SettingsT, locale: string, gradId: string) {
  return (
    <>
      <defs>
        <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <line
        x1={CHART_LEFT}
        y1={CHART_BOTTOM}
        x2={CHART_RIGHT}
        y2={CHART_BOTTOM}
        strokeWidth={1}
        className="stroke-border"
      />
      {model.capLineY !== null && model.effectiveCapPoints !== null && (
        <g>
          <line
            x1={CHART_LEFT}
            y1={model.capLineY}
            x2={CHART_RIGHT}
            y2={model.capLineY}
            strokeWidth={1}
            strokeDasharray="3 4"
            opacity={0.65}
            className="stroke-muted-foreground"
          />
          <text
            x={CHART_RIGHT - 2}
            y={Math.max(12, roundCoord(model.capLineY - 6))}
            textAnchor="end"
            fontSize={11}
            className="fill-muted-foreground tabular-nums"
          >
            {t('Monthly cap')} {formatUsdCents(model.effectiveCapPoints)}
          </text>
        </g>
      )}
      {model.actualAreaPath && <path d={model.actualAreaPath} fill={'url(#' + gradId + ')'} />}
      {model.projectedPath && (
        <path
          d={model.projectedPath}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeDasharray="4 4"
          opacity={0.42}
          className="fill-none stroke-current"
        />
      )}
      {model.actualPath && (
        <path
          d={model.actualPath}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="fill-none stroke-current"
        />
      )}
      {model.todayPoint && (
        <>
          <circle
            cx={model.todayPoint.x}
            cy={model.todayPoint.y}
            r={4}
            className="billing-curve-pulse fill-current"
          />
          <circle
            cx={model.todayPoint.x}
            cy={model.todayPoint.y}
            r={3.5}
            strokeWidth={2}
            className="fill-current stroke-card"
          />
        </>
      )}
      {model.tickDays.map((day, idx) => (
        <text
          key={day}
          x={spendDayX(day, model.daysInMonth)}
          y={162}
          textAnchor={idx === 0 ? 'start' : idx === model.tickDays.length - 1 ? 'end' : 'middle'}
          fontSize={11}
          className="fill-muted-foreground tabular-nums"
        >
          {formatShortMonthDay(model.month, day, locale)}
        </text>
      ))}
    </>
  )
}

export function BillingSpendCurve(p: {
  model: SpendCurveModel
  t: SettingsT
  locale: string
  activeDay: number | null
  onHoverDay: (day: number | null) => void
}) {
  const { model, t, locale, activeDay, onHoverDay } = p
  const gradId = 'spend-fill-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const bandWidth = CHART_WIDTH / (model.daysInMonth - 1)
  const activePoint = model.points.find((pt) => pt.day === activeDay)
  const svgLabel = t(
    'Cumulative monthly spend curve showing {{spent}} spent so far and {{projected}} projected by month end',
    {
      spent: formatUsdCents(model.spentPoints),
      projected: formatUsdCents(model.projectedMonthEndPoints),
    },
  )

  return (
    <div data-slot="billing-spend-curve" data-tone={model.tone}>
      <svg
        role="img"
        aria-label={svgLabel}
        viewBox="0 0 640 168"
        data-tone={model.tone}
        className="tone-text block h-42 w-full overflow-visible text-status-working"
      >
        {renderSpendCurveGrid(model, t, locale, gradId)}
        {activePoint && (
          <SpendHoverTooltip
            points={model.points}
            point={activePoint}
            month={model.month}
            hasDailySeries={model.hasDailySeries}
            locale={locale}
            t={t}
          />
        )}
        {model.points.map((pt) => (
          <rect
            key={pt.day}
            x={roundCoord(Math.max(CHART_LEFT, pt.x - bandWidth / 2))}
            y={CHART_TOP}
            width={roundCoord(pt.day === 1 || pt.day === model.daysInMonth ? bandWidth / 2 : bandWidth)}
            height={CHART_HEIGHT}
            className="fill-transparent"
            onMouseEnter={() => onHoverDay(pt.day)}
            onMouseLeave={() => onHoverDay(null)}
          />
        ))}
      </svg>
    </div>
  )
}

export function BillingDayControls(p: {
  model: SpendCurveModel
  t: SettingsT
  locale: string
  hoveredDay: number | null
  selectedDay: number | null
  onSelectDay: (day: number | null) => void
}) {
  const { model, t, locale, hoveredDay, selectedDay, onSelectDay } = p
  const prevRef = useRef<HTMLButtonElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const firstDay = model.points[0].day
  const defaultDay = model.todayDay > 0 ? model.todayDay : model.daysInMonth
  const activeDay = hoveredDay ?? selectedDay
  const activePoint = model.points.find((pt) => pt.day === activeDay)
  const stepperDay = activePoint?.day ?? defaultDay

  const selectDay = (day: number) => {
    const next = Math.min(Math.max(day, firstDay), model.daysInMonth)
    onSelectDay(next)
    if (model.points.length > 1) {
      if (next <= firstDay && document.activeElement === prevRef.current) nextRef.current?.focus()
      else if (next >= model.daysInMonth && document.activeElement === nextRef.current)
        prevRef.current?.focus()
    }
  }
  const onStepKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      selectDay(stepperDay - 1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      selectDay(stepperDay + 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      selectDay(firstDay)
    } else if (event.key === 'End') {
      event.preventDefault()
      selectDay(model.daysInMonth)
    } else if (event.key === 'Escape' && selectedDay !== null) {
      event.preventDefault()
      onSelectDay(null)
    }
  }
  const readout =
    activePoint && (activePoint.projected || model.hasDailySeries)
      ? activePoint.projected
        ? formatShortMonthDay(model.month, activePoint.day, locale) +
          ' · ' +
          t('Projected · {{amount}}', { amount: formatUsdCents(activePoint.points) })
        : t('{{date}} · {{amount}}', {
            date: formatShortMonthDay(model.month, activePoint.day, locale),
            amount: formatUsdCents(activePoint.dailyPoints),
          })
      : model.todayDay > 0
        ? t('{{start}} – {{end}} · {{total}}', {
            start: formatShortMonthDay(model.month, 1, locale),
            end: formatShortMonthDay(model.month, model.todayDay, locale),
            total: formatUsdCents(model.spentPoints),
          })
        : formatUsdCents(0)

  return (
    <div
      data-slot="billing-day-controls"
      className="flex flex-wrap items-center justify-between gap-2 text-xs"
    >
      <span className="font-medium text-muted-foreground">
        {model.hasDailySeries ? t('Day by day') : t('Cumulative spend')}
      </span>
      <div className="flex items-center gap-1.5">
        <span
          aria-live={hoveredDay === null ? 'polite' : 'off'}
          className="tabular-nums text-muted-foreground"
        >
          {readout}
        </span>
        <span className="billing-day-nav flex items-center gap-0.5">
          <Button
            ref={prevRef}
            variant="icon"
            aria-label={t('Previous day')}
            disabled={stepperDay <= firstDay}
            onKeyDown={onStepKeyDown}
            onClick={() => selectDay(stepperDay - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            ref={nextRef}
            variant="icon"
            aria-label={t('Next day')}
            disabled={stepperDay >= model.daysInMonth}
            onKeyDown={onStepKeyDown}
            onClick={() => selectDay(stepperDay + 1)}
          >
            <ChevronRight />
          </Button>
        </span>
      </div>
    </div>
  )
}

export function BillingDailyBars(p: {
  model: SpendCurveModel
  t: SettingsT
  activeDay: number | null
  onHoverDay: (day: number | null) => void
}) {
  const { model, t, activeDay, onHoverDay } = p
  if (!model.hasDailySeries) return null
  const count = Math.max(1, model.points.length)
  const slotW = CHART_WIDTH / count
  const gap = 3
  const barW = Math.max(4, roundCoord(slotW - gap))

  return (
    <div data-slot="billing-daily-bars" data-tone={model.tone}>
      <svg
        role="img"
        aria-label={t('Daily spend waveform for {{month}}', { month: model.month })}
        viewBox="0 0 640 56"
        data-tone={model.tone}
        onMouseLeave={() => onHoverDay(null)}
        className="tone-text block h-14 w-full overflow-visible text-status-working"
      >
        {model.points.map((pt, idx) => {
          const barX = roundCoord(CHART_LEFT + idx * slotW + gap / 2)
          const isZero = !pt.projected && pt.dailyPoints <= 0
          const isActive = activeDay === pt.day
          const isToday = activeDay === null && pt.day === model.todayDay
          const barH =
            pt.projected || isZero
              ? 3
              : Math.max(6, roundCoord((pt.dailyPoints / Math.max(model.maxDailyPoints, 1)) * 52))
          const barY = roundCoord(54 - barH)
          const opacity = pt.projected || isActive || isToday ? 1 : isZero ? 0.22 : 0.72
          return (
            <g key={pt.day}>
              {pt.projected ? (
                <rect
                  x={barX}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx={2}
                  opacity={opacity}
                  data-future="true"
                  className="fill-muted transition-opacity"
                />
              ) : (
                <rect
                  x={barX}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx={2}
                  opacity={opacity}
                  data-zero={isZero ? 'true' : undefined}
                  data-active={isActive ? 'true' : undefined}
                  data-today={isToday ? 'true' : undefined}
                  className="fill-current transition-opacity"
                />
              )}
              <rect
                x={roundCoord(CHART_LEFT + idx * slotW)}
                y={0}
                width={roundCoord(slotW)}
                height={56}
                className="fill-transparent"
                onMouseEnter={() => onHoverDay(pt.day)}
              />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function BillingSpendExplorer(p: { model: SpendCurveModel; t: SettingsT; locale: string }) {
  const [hoveredDay, setHoveredDay] = useState<number | null>(null)
  const [selection, setSelection] = useState<{ month: string; day: number } | null>(null)
  const selectedDay = selection?.month === p.model.month ? selection.day : null
  const activeDay = hoveredDay ?? selectedDay

  return (
    <>
      <BillingSpendCurve
        model={p.model}
        t={p.t}
        locale={p.locale}
        activeDay={activeDay}
        onHoverDay={setHoveredDay}
      />
      <div className="flex flex-col gap-1.5 border-t pt-3">
        <BillingDayControls
          model={p.model}
          t={p.t}
          locale={p.locale}
          hoveredDay={hoveredDay}
          selectedDay={selectedDay}
          onSelectDay={(day) => {
            setHoveredDay(null)
            setSelection(day === null ? null : { month: p.model.month, day })
          }}
        />
        <BillingDailyBars model={p.model} t={p.t} activeDay={activeDay} onHoverDay={setHoveredDay} />
      </div>
    </>
  )
}
