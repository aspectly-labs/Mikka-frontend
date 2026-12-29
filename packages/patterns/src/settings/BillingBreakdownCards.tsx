import { formatUsdCents, type BotUsageRow, type BreakdownKind, type UsageBreakdownModel } from './billingMath'
import { CardList, StatusPill, type SettingsT } from './shared'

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
                  {seg.runs > 0 && seg.seconds > 0
                    ? t('{{count, number}} executions', { count: seg.runs }) +
                      ' · ' +
                      formatDuration(seg.seconds, t)
                    : seg.runs > 0
                      ? t('{{count, number}} executions', { count: seg.runs })
                      : formatDuration(seg.seconds, t)}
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
