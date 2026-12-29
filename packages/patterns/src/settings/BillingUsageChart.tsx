import { useId } from 'react'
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
  type BotUsageRow,
  type BreakdownKind,
  type SpendCurveModel,
  type SpendCurvePoint,
  type UsageBreakdownModel,
} from './billingMath'
import { CardList, StatusPill, type SettingsT } from './shared'

function SpendHoverTooltip({
  point,
  month,
  locale,
  t,
}: {
  point: SpendCurvePoint
  month: string
  locale: string
  t: SettingsT
}) {
  const tipW = 148
  const tipH = 38
  const flip = point.x > CHART_RIGHT - (tipW + 16)
  const tipX = roundCoord(flip ? point.x - tipW - 10 : point.x + 10)
  const tipY = roundCoord(Math.min(Math.max(point.y - tipH / 2, CHART_TOP), CHART_BOTTOM - tipH - 4))
  const dateLabel = formatShortMonthDay(month, point.day, locale)
  const valueLabel = point.projected
    ? t('Projected · {{amount}}', { amount: formatUsdCents(point.points) })
    : formatUsdCents(point.dailyPoints) + ' · ' + formatUsdCents(point.points)

  return (
    <g>
      <line x1={point.x} y1={CHART_TOP - 4} x2={point.x} y2={CHART_BOTTOM} className="billing-curve-cursor" />
      <circle cx={point.x} cy={point.y} r={3.5} className="billing-curve-hover-dot" />
      <rect x={tipX} y={tipY} width={tipW} height={tipH} rx={7} className="billing-curve-tip-box" />
      <text x={tipX + 9} y={tipY + 15} className="billing-curve-tip-title">
        {dateLabel}
      </text>
      <text x={tipX + 9} y={tipY + 30} className="billing-curve-tip-sub">
        {valueLabel}
      </text>
    </g>
  )
}

export function BillingSpendCurve({
  model,
  t,
  locale,
  hoveredDay,
  onHoverDay,
}: {
  model: SpendCurveModel
  t: SettingsT
  locale: string
  hoveredDay: number | null
  onHoverDay: (day: number | null) => void
}) {
  const gradId = 'spend-fill-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const bandWidth = model.daysInMonth > 0 ? roundCoord(CHART_WIDTH / model.daysInMonth) : CHART_WIDTH
  const hoverPoint =
    hoveredDay !== null ? model.points[Math.min(Math.max(hoveredDay - 1, 0), model.points.length - 1)] : null

  return (
    <div data-slot="billing-spend-curve" data-tone={model.tone}>
      <svg
        role="img"
        aria-label={t(
          'Cumulative monthly spend curve showing {{spent}} spent so far and {{projected}} projected by month end',
          {
            spent: formatUsdCents(model.spentPoints),
            projected: formatUsdCents(model.projectedMonthEndPoints),
          },
        )}
        viewBox="0 0 640 168"
        className="billing-curve-svg"
        onMouseLeave={() => onHoverDay(null)}
      >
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
          className="billing-curve-grid"
        />
        {model.capLineY !== null && model.effectiveCapPoints !== null && (
          <g>
            <line
              x1={CHART_LEFT}
              y1={model.capLineY}
              x2={CHART_RIGHT}
              y2={model.capLineY}
              className="billing-curve-cap"
            />
            <text
              x={CHART_RIGHT - 2}
              y={Math.max(12, roundCoord(model.capLineY - 6))}
              textAnchor="end"
              className="billing-curve-label"
            >
              {t('Monthly cap')} {formatUsdCents(model.effectiveCapPoints)}
            </text>
          </g>
        )}
        {model.actualAreaPath && <path d={model.actualAreaPath} fill={'url(#' + gradId + ')'} />}
        {model.projectedPath && <path d={model.projectedPath} className="billing-curve-projected" />}
        {model.actualPath && <path d={model.actualPath} className="billing-curve-actual" />}
        {model.todayPoint && (
          <>
            <circle cx={model.todayPoint.x} cy={model.todayPoint.y} r={4} className="billing-curve-pulse" />
            <circle cx={model.todayPoint.x} cy={model.todayPoint.y} r={3.5} className="billing-curve-today" />
          </>
        )}
        {model.tickDays.map((day, idx) => {
          const pt = model.points[day - 1]
          if (!pt) return null
          const anchor = idx === 0 ? 'start' : idx === model.tickDays.length - 1 ? 'end' : 'middle'
          return (
            <text key={day} x={pt.x} y={162} textAnchor={anchor} className="billing-curve-tick">
              {formatShortMonthDay(model.month, day, locale)}
            </text>
          )
        })}
        {hoverPoint && <SpendHoverTooltip point={hoverPoint} month={model.month} locale={locale} t={t} />}
        {model.points.map((pt) => (
          <rect
            key={pt.day}
            x={roundCoord(Math.max(CHART_LEFT, pt.x - bandWidth / 2))}
            y={CHART_TOP}
            width={bandWidth}
            height={CHART_HEIGHT}
            className="billing-curve-hit"
            onMouseEnter={() => onHoverDay(pt.day)}
          />
        ))}
      </svg>
    </div>
  )
}

export function BillingDailyBars({
  model,
  t,
  locale,
  hoveredDay,
  onHoverDay,
}: {
  model: SpendCurveModel
  t: SettingsT
  locale: string
  hoveredDay: number | null
  onHoverDay: (day: number | null) => void
}) {
  const count = Math.max(1, model.points.length)
  const slotW = CHART_WIDTH / count
  const gap = 3
  const barW = Math.max(4, roundCoord(slotW - gap))
  const hoverPoint =
    hoveredDay !== null ? model.points[Math.min(Math.max(hoveredDay - 1, 0), model.points.length - 1)] : null
  const readout = hoverPoint
    ? hoverPoint.projected
      ? formatShortMonthDay(model.month, hoverPoint.day, locale) +
        ' · ' +
        t('Projected · {{amount}}', { amount: formatUsdCents(hoverPoint.points) })
      : t('{{date}} · {{amount}}', {
          date: formatShortMonthDay(model.month, hoverPoint.day, locale),
          amount: formatUsdCents(hoverPoint.dailyPoints),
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
      data-slot="billing-daily-bars"
      data-tone={model.tone}
      className="flex flex-col gap-1.5 border-t pt-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">{t('Day by day')}</span>
        <span className="tabular-nums text-muted-foreground">{readout}</span>
      </div>
      <svg
        role="img"
        aria-label={t('Daily spend waveform for {{month}}', { month: model.month })}
        viewBox="0 0 640 56"
        className="billing-daily-svg"
        onMouseLeave={() => onHoverDay(null)}
      >
        {model.points.map((pt, idx) => {
          const barX = roundCoord(CHART_LEFT + idx * slotW + gap / 2)
          const isZero = !pt.projected && pt.dailyPoints <= 0
          const barH = pt.projected
            ? 3
            : isZero
              ? 3
              : Math.max(6, roundCoord((pt.dailyPoints / Math.max(model.maxDailyPoints, 1)) * 52))
          const barY = roundCoord(54 - barH)
          return (
            <g key={pt.day}>
              <rect
                x={barX}
                y={barY}
                width={barW}
                height={barH}
                rx={2}
                data-future={pt.projected ? 'true' : undefined}
                data-zero={isZero ? 'true' : undefined}
                data-active={hoveredDay === pt.day ? 'true' : undefined}
                data-today={hoveredDay === null && pt.day === model.todayDay ? 'true' : undefined}
                className="billing-daily-bar"
              />
              <rect
                x={roundCoord(CHART_LEFT + idx * slotW)}
                y={0}
                width={roundCoord(slotW)}
                height={56}
                className="billing-curve-hit"
                onMouseEnter={() => onHoverDay(pt.day)}
              />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

function breakdownLabel(kind: BreakdownKind, t: SettingsT) {
  if (kind === 'model') return t('Model usage')
  if (kind === 'machine') return t('E2B cloud sandbox')
  return t('Connected subscriptions')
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
      <div className="flex flex-col divide-y">
        {breakdown.segments.map((seg) => (
          <div
            key={seg.kind}
            className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
          >
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span aria-hidden="true" data-tone={breakdownTone(seg.kind)} className="billing-swatch" />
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
              <span className="billing-bot-share text-right font-medium text-foreground">{seg.percent}%</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export function BotUsageList({ rows, t }: { rows: readonly BotUsageRow[]; t: SettingsT }) {
  return (
    <CardList>
      {rows.map((r) => (
        <div key={r.id} data-slot="bot-usage-row" className="flex min-h-11 items-center gap-3 px-4 py-2.5">
          <span aria-hidden="true" data-tone={r.tone} className="billing-swatch" />
          <span className="billing-bot-name truncate text-sm font-medium text-foreground" title={r.name}>
            {r.name}
          </span>
          <div className="hidden min-w-12 flex-1 sm:block">
            <svg
              aria-hidden="true"
              viewBox="0 0 300 6"
              preserveAspectRatio="none"
              className="h-1.5 w-full overflow-hidden rounded-full"
            >
              <rect x={0} y={0} width={300} height={6} rx={3} className="billing-stack-track" />
              {r.barWidth > 0 && (
                <rect
                  x={0}
                  y={0}
                  width={r.barWidth * 3}
                  height={6}
                  rx={3}
                  data-tone={r.tone}
                  className="billing-bot-fill"
                />
              )}
            </svg>
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {t('{{count, number}} threads', { count: r.threads })} · {formatDuration(r.seconds, t)}
          </span>
          <span className="billing-bot-share shrink-0 text-right text-xs font-medium tabular-nums text-foreground">
            {r.percent}%
          </span>
        </div>
      ))}
    </CardList>
  )
}
