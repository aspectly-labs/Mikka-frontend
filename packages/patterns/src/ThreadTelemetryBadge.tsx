import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation, type UseTranslationResponse } from 'react-i18next'
import { loadThreadTelemetry, type ContextSegmentKey, type Detail, type ThreadSummary } from '@mikka/client'
import { Popover } from '@mikka/ui'
import { Cpu } from 'lucide-react'
import { Notice } from './controls'
import { agentLabel, harnessBrand } from './ProviderMark'
import {
  buildThreadTelemetry,
  formatCompactTokens,
  formatMicroUsd,
  formatTelemetryDuration,
  type ContextMeterTone,
  type TelemetryCostLane,
  type ThreadTelemetryModel,
} from './threadTelemetryModel'

type InspectorTranslate = UseTranslationResponse<'inspector', undefined>['t']

const RING_RADIUS = 5.5
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

function ContextRing({
  used,
  max,
  tone,
  label,
}: {
  used: number
  max: number
  tone: ContextMeterTone
  label?: string
}) {
  const safeMax = Math.max(1, max)
  const clamped = Math.min(safeMax, Math.max(0, used))
  const offset = (RING_CIRCUMFERENCE * (1 - clamped / safeMax)).toFixed(2)
  const svg = (
    <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" className="shrink-0">
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.2"
        strokeWidth="2.2"
      />
      {clamped > 0 && (
        <circle
          cx="8"
          cy="8"
          r={RING_RADIUS}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={RING_CIRCUMFERENCE.toFixed(2)}
          strokeDashoffset={offset}
          transform="rotate(-90 8 8)"
        />
      )}
    </svg>
  )
  const inner = label ? (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={clamped}
      data-slot="telemetry-ring"
      data-tone={tone}
      className="inline-flex shrink-0 items-center"
    >
      {svg}
    </span>
  ) : (
    <span
      aria-hidden="true"
      data-slot="telemetry-ring"
      data-tone={tone}
      className="inline-flex shrink-0 items-center"
    >
      {svg}
    </span>
  )
  if (tone === 'destructive') return <span className="inline-flex shrink-0 text-destructive">{inner}</span>
  if (tone === 'attention') return <span className="inline-flex shrink-0 text-status-attention">{inner}</span>
  return <span className="inline-flex shrink-0 text-status-working">{inner}</span>
}

function segmentLabel(key: ContextSegmentKey, t: InspectorTranslate): string {
  if (key === 'system') return t('System', { ns: 'common' })
  if (key === 'environment') return t('Environment', { ns: 'shell' })
  if (key === 'tools') return t('Tools', { ns: 'settings' })
  if (key === 'skills') return t('Skills', { ns: 'settings' })
  const labels = { rules: 'Rules', mcp: 'MCP', conversation: 'Messages' } as const
  return t(labels[key])
}

function laneLabel(id: TelemetryCostLane['id'], t: InspectorTranslate): string {
  if (id === 'subscription') return t('Connected subscription', { ns: 'settings' })
  if (id === 'api_key') return t('API key', { ns: 'settings' })
  const labels = {
    credits: 'Mikka credits',
    covered: 'Platform covered',
    pending: 'Pending pricing',
  } as const
  return t(labels[id])
}

export type ThreadTelemetryBadgeProps = {
  scope: string
  threadId: string
  latestRunId: string | null
  owned: boolean
  detail: Detail
  summary?: ThreadSummary | null
  summaryError?: unknown
  refetchSummary?: () => void
}

export function formatTelemetryPillText(
  model: ThreadTelemetryModel,
  t: InspectorTranslate,
): { primary: string; secondary: string | null } {
  let primary: string
  if (model.context?.percent !== null && model.context?.percent !== undefined) {
    primary = '~' + t('{{percent, number}}% ctx', { percent: model.context.percent })
  } else if (model.tokens && model.tokens.total > 0) {
    primary = formatCompactTokens(model.tokens.total) + ' ' + t('Tokens')
  } else if (model.modelLabel) {
    primary = model.modelLabel
  } else {
    primary = t('Thread usage')
  }
  let secondary: string | null = null
  if (model.pillCostText) {
    secondary = model.pillCostText
  } else if (
    model.context?.percent !== null &&
    model.context?.percent !== undefined &&
    model.tokens &&
    model.tokens.total > 0
  ) {
    secondary = formatCompactTokens(model.tokens.total)
  }
  return { primary, secondary }
}

function ContextSection({ context }: { context: NonNullable<ThreadTelemetryModel['context']> }) {
  const { t } = useTranslation('inspector')
  const usedLabel = '~' + formatCompactTokens(context.used)
  const valueText =
    context.windowTokens !== null
      ? `${usedLabel} / ${formatCompactTokens(context.windowTokens)} (${context.percent ?? 0}%)`
      : `${usedLabel} · ${t('Estimated')}`
  return (
    <section data-slot="telemetry-context" className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          {context.windowTokens !== null && (
            <ContextRing
              used={context.used}
              max={context.windowTokens}
              label={t('Context window')}
              tone={context.tone}
            />
          )}
          <span className="font-medium text-foreground">{t('Context window')}</span>
        </div>
        <span className="tabular-nums text-muted-foreground">{valueText}</span>
      </div>
      {context.segments.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {context.segments.map((segment) => (
            <span
              key={segment.key}
              className="rounded-md bg-muted px-1.5 py-0.5 tabular-nums text-xs text-muted-foreground"
            >
              {segmentLabel(segment.key, t)} {'~' + formatCompactTokens(segment.tokens)}
            </span>
          ))}
        </div>
      )}
    </section>
  )
}

function TokensSection({ tokens }: { tokens: NonNullable<ThreadTelemetryModel['tokens']> }) {
  const { t, i18n } = useTranslation('inspector')
  return (
    <section data-slot="telemetry-tokens" className="flex flex-col gap-1.5 border-t pt-2.5">
      <h4 className="font-medium text-foreground">{t('Tokens')}</h4>
      <dl className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Input')}</dt>
          <dd className="tabular-nums text-foreground" title={tokens.input.toLocaleString(i18n.language)}>
            {formatCompactTokens(tokens.input)}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Output', { ns: 'threads' })}</dt>
          <dd className="tabular-nums text-foreground" title={tokens.output.toLocaleString(i18n.language)}>
            {formatCompactTokens(tokens.output)}
          </dd>
        </div>
        {tokens.cacheRead > 0 && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Cache read')}</dt>
            <dd
              className="tabular-nums text-foreground"
              title={tokens.cacheRead.toLocaleString(i18n.language)}
            >
              {formatCompactTokens(tokens.cacheRead)}
            </dd>
          </div>
        )}
        {tokens.cacheWrite > 0 && (
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{t('Cache write')}</dt>
            <dd
              className="tabular-nums text-foreground"
              title={tokens.cacheWrite.toLocaleString(i18n.language)}
            >
              {formatCompactTokens(tokens.cacheWrite)}
            </dd>
          </div>
        )}
      </dl>
    </section>
  )
}

function CostSection({
  lanes,
  models,
  loading,
}: {
  lanes: ThreadTelemetryModel['costLanes']
  models: ThreadTelemetryModel['models']
  loading: boolean
}) {
  const { t } = useTranslation('inspector')
  if (!lanes.length && !models.length && !loading) return null
  return (
    <section data-slot="telemetry-cost" className="flex flex-col gap-2 border-t pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="font-medium text-foreground">{t('Cost')}</h4>
        {loading && (
          <span role="status" className="text-muted-foreground">
            {t('Loading…')}
          </span>
        )}
      </div>
      {lanes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {lanes.map((lane) => (
            <li key={lane.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-muted-foreground">{laneLabel(lane.id, t)}</span>
              {lane.zeroCharge ? (
                <span className="shrink-0 font-medium tabular-nums text-status-success">$0</span>
              ) : lane.id === 'pending' ? (
                <span className="shrink-0 text-muted-foreground">—</span>
              ) : (
                <span className="shrink-0 font-medium tabular-nums text-foreground">
                  {formatMicroUsd(lane.microUsd)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {models.length > 0 && (
        <div data-slot="telemetry-models" className="flex flex-col gap-1 border-t pt-2">
          <span className="text-muted-foreground">{t('Models')}</span>
          <ul className="flex flex-col gap-1">
            {models.map((row) => (
              <li key={row.model} className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-foreground" title={row.model}>
                  {row.model}
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {t('{{count, number}} calls', { count: row.calls })}
                </span>
                <span className="shrink-0 tabular-nums text-foreground">
                  {row.creditsMicroUsd > 0
                    ? formatMicroUsd(row.creditsMicroUsd)
                    : row.includedZeroCharge
                      ? '$0'
                      : formatCompactTokens(row.inputTokens + row.outputTokens)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function RuntimeSection({
  modelLabel,
  harness,
  durationMs,
}: {
  modelLabel: string | null
  harness: string | null
  durationMs: number | null
}) {
  const { t } = useTranslation('inspector')
  const durationLabel = durationMs !== null ? formatTelemetryDuration(durationMs) : null
  const brand = harness ? harnessBrand(harness) : 'neutral'
  const harnessText = harness ? (brand === 'neutral' ? harness : agentLabel(brand)) : null
  if (!modelLabel && !harnessText && !durationLabel) return null
  return (
    <dl data-slot="telemetry-runtime" className="grid grid-cols-2 gap-2 border-t pt-2.5">
      {modelLabel && (
        <div className="col-span-2 flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Model', { ns: 'settings' })}</dt>
          <dd className="truncate font-mono text-foreground" title={modelLabel}>
            {modelLabel}
          </dd>
        </div>
      )}
      {harnessText && (
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Harness')}</dt>
          <dd className="truncate text-foreground">{harnessText}</dd>
        </div>
      )}
      {durationLabel && (
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Duration')}</dt>
          <dd className="tabular-nums text-foreground">{durationLabel}</dd>
        </div>
      )}
    </dl>
  )
}

export function ThreadTelemetryBadge({
  scope,
  latestRunId,
  owned,
  detail,
  summary,
  summaryError,
  refetchSummary,
}: ThreadTelemetryBadgeProps) {
  const { t } = useTranslation('inspector')
  const [open, setOpen] = useState(false)
  const costQuery = useQuery({
    queryKey: [scope, 'threadCost', latestRunId],
    queryFn: async ({ signal }) =>
      (await loadThreadTelemetry()).threadTelemetryApi.threadCostByModel(latestRunId!, signal),
    enabled: open && owned && Boolean(latestRunId),
    retry: false,
  })
  const model = useMemo(
    () =>
      buildThreadTelemetry({
        detail,
        summary,
        modelCost: !costQuery.error ? costQuery.data : null,
      }),
    [detail, summary, costQuery.error, costQuery.data],
  )

  if (!model && !summaryError) return null
  if (!model && summaryError) return <Notice error={summaryError} retry={refetchSummary} />

  const pill = formatTelemetryPillText(model!, t)
  return (
    <div data-slot="thread-telemetry-badge" className="inline-flex min-w-0 items-center">
      <Popover
        open={open}
        onOpenChange={setOpen}
        triggerVariant="outline"
        triggerLabel={t('Thread usage')}
        title={t('Thread usage')}
        side="bottom"
        align="start"
        trigger={
          <span className="inline-flex min-w-0 items-center gap-1.5 text-xs tabular-nums">
            {model!.context?.windowTokens !== null && model!.context ? (
              <ContextRing
                used={model!.context.used}
                max={model!.context.windowTokens}
                tone={model!.context.tone}
              />
            ) : (
              <Cpu aria-hidden="true" />
            )}
            <span className="truncate">{pill.primary}</span>
            {pill.secondary && (
              <span className="shrink-0 text-muted-foreground">{'· ' + pill.secondary}</span>
            )}
          </span>
        }
      >
        <div data-slot="thread-telemetry-popover" className="flex w-72 max-w-full flex-col gap-3 text-xs">
          <Notice error={summaryError} retry={refetchSummary} />
          <Notice error={costQuery.error} retry={costQuery.refetch} />
          {model!.context && <ContextSection context={model!.context} />}
          {model!.tokens && <TokensSection tokens={model!.tokens} />}
          <CostSection
            lanes={model!.costLanes}
            models={model!.models}
            loading={costQuery.isFetching && !costQuery.data}
          />
          <RuntimeSection
            modelLabel={model!.modelLabel}
            harness={model!.harness}
            durationMs={model!.durationMs}
          />
        </div>
      </Popover>
    </div>
  )
}
