import { formatUsdCents, type BotUsageRow, type BreakdownKind, type UsageBreakdownModel } from './billingMath'
import { CardList, StatusDot, StatusPill, type SettingsT } from './shared'

function breakdownLabel(kind: BreakdownKind, t: SettingsT) {
  if (kind === 'model') return t('Model usage')
  if (kind === 'machine') return t('Runtime')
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

function BreakdownSegmentRect({ x, width, kind }: { x: number; width: number; kind: BreakdownKind }) {
  if (kind === 'model')
    return <rect x={x} y={0} width={width} height={8} data-kind={kind} className="fill-status-working" />
  if (kind === 'machine')
    return <rect x={x} y={0} width={width} height={8} data-kind={kind} className="fill-status-attention" />
  return <rect x={x} y={0} width={width} height={8} data-kind={kind} className="fill-status-success" />
}

export function UsageBreakdownBar({ breakdown, t }: { breakdown: UsageBreakdownModel; t: SettingsT }) {
  if (breakdown.basis === 'empty') {
    return (
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <span className="text-xs font-medium text-foreground">{t('Usage breakdown by source')}</span>
        <p className="text-xs text-muted-foreground">{t('No usage recorded for this month')}</p>
      </div>
    )
  }

  const sources = breakdown.segments.filter(
    (seg) => seg.runs > 0 || seg.seconds > 0 || (seg.costPoints !== null && seg.costPoints > 0),
  )
  return (
    <div data-slot="usage-breakdown" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap justify-between gap-2 text-xs">
        <span className="font-medium text-foreground">{t('Usage breakdown by source')}</span>
        <span className="text-muted-foreground">
          {breakdown.basis === 'cost' && t('Share of recorded costs')}
          {breakdown.basis === 'executions' && t('Share of recorded executions')}
          {breakdown.basis === 'runtime' && t('Share of recorded time')}
          {breakdown.basis === 'partial' && (
            <>
              {breakdown.totalSeconds > 0 && (
                <>
                  {t('Total runtime')} {formatDuration(breakdown.totalSeconds, t)} ·{' '}
                </>
              )}
              {sources.length ? t('Showing recorded sources only') : t('Source details are unavailable')}
            </>
          )}
        </span>
      </div>
      {breakdown.basis !== 'partial' && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 8"
          preserveAspectRatio="none"
          className="h-2 w-full overflow-hidden rounded-full"
        >
          <rect x={0} y={0} width={100} height={8} rx={4} className="fill-muted" />
          {sources.map((seg) =>
            seg.width > 0 ? (
              <BreakdownSegmentRect key={seg.kind} x={seg.x} width={seg.width} kind={seg.kind} />
            ) : null,
          )}
        </svg>
      )}
      {sources.length > 0 && (
        <div className="flex flex-col divide-y">
          {sources.map((seg) => (
            <div
              key={seg.kind}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <StatusDot tone={breakdownTone(seg.kind)} square />
                <span className="font-medium text-foreground">{breakdownLabel(seg.kind, t)}</span>
                {seg.zeroModelCharge && (
                  <StatusPill tone="success">{t('$0 model charge on Mikka')}</StatusPill>
                )}
              </div>
              <div className="flex items-center gap-3 tabular-nums text-muted-foreground">
                {seg.costPoints !== null && !seg.zeroModelCharge && (
                  <span>{formatUsdCents(seg.costPoints)}</span>
                )}
                {(seg.runs > 0 || seg.seconds > 0) && (
                  <span>
                    {seg.runs > 0 && seg.seconds > 0
                      ? t('{{count, number}} executions', { count: seg.runs }) +
                        ' · ' +
                        formatDuration(seg.seconds, t)
                      : seg.runs > 0
                        ? t('{{count, number}} executions', { count: seg.runs })
                        : formatDuration(seg.seconds, t)}
                  </span>
                )}
                {seg.percent !== null && (
                  <span className="min-w-9 text-right font-medium tabular-nums text-foreground">
                    {seg.percent}%
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function BotUsageBarRect({ width, tone }: { width: number; tone: BotUsageRow['tone'] }) {
  if (tone === 'working')
    return (
      <rect x={0} y={0} width={width} height={6} rx={3} data-tone={tone} className="fill-status-working" />
    )
  if (tone === 'attention')
    return (
      <rect x={0} y={0} width={width} height={6} rx={3} data-tone={tone} className="fill-status-attention" />
    )
  if (tone === 'success')
    return (
      <rect x={0} y={0} width={width} height={6} rx={3} data-tone={tone} className="fill-status-success" />
    )
  return (
    <rect x={0} y={0} width={width} height={6} rx={3} data-tone={tone} className="fill-muted-foreground" />
  )
}

export function BotUsageList({ rows, t }: { rows: readonly BotUsageRow[]; t: SettingsT }) {
  return (
    <CardList>
      {rows.map((r) => (
        <div key={r.id} data-slot="bot-usage-row" className="flex min-h-11 items-center gap-3 px-4 py-2.5">
          <StatusDot tone={r.tone} square />
          <span
            className="min-w-0 flex-1 truncate text-sm font-medium text-foreground sm:w-40 sm:flex-none"
            title={r.name}
          >
            {r.name}
          </span>
          <div className="hidden min-w-12 flex-1 sm:block">
            <svg
              aria-hidden="true"
              viewBox="0 0 300 6"
              preserveAspectRatio="none"
              className="h-1.5 w-full overflow-hidden rounded-full"
            >
              <rect x={0} y={0} width={300} height={6} rx={3} className="fill-muted" />
              {r.barWidth > 0 && <BotUsageBarRect width={r.barWidth * 3} tone={r.tone} />}
            </svg>
          </div>
          <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {t('{{count, number}} threads', { count: r.threads })} · {formatDuration(r.seconds, t)}
          </span>
          <span className="min-w-9 shrink-0 text-right text-xs font-medium tabular-nums text-foreground">
            {r.percent}%
          </span>
        </div>
      ))}
    </CardList>
  )
}
