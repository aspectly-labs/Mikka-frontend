import type {
  ContextSegmentKey,
  Detail,
  ThreadCostByModel,
  ThreadCostTotals,
  ThreadStreamUsage,
  ThreadSummary,
} from '@mikka/client'

function nonNegInt(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

export function extractThreadStreamUsage(chunks: Detail['chunks']): ThreadStreamUsage | null {
  let inputTokens = 0
  let outputTokens = 0
  let cacheReadTokens = 0
  let cacheWriteTokens = 0
  let costUsdSum = 0
  let hasCostUsd = false
  let model: string | null = null
  let turns = 0
  const cumulativeByRun = new Map<string, { input: number; output: number }>()

  for (const event of chunks) {
    if (event.copied || event.chunk.type !== 'data-usage') continue
    const raw = event.chunk.data
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const d = raw as Record<string, unknown>
    const tu =
      d.turnUsage && typeof d.turnUsage === 'object' ? (d.turnUsage as Record<string, unknown>) : null
    const tuIn = tu ? nonNegInt(tu.inputTokens) : undefined
    const tuOut = tu ? nonNegInt(tu.outputTokens) : undefined
    const dIn = nonNegInt(d.inputTokens)
    const dOut = nonNegInt(d.outputTokens)
    const isCodex = typeof d.source === 'string' && d.source.toLowerCase().startsWith('codex')
    if (tuIn !== undefined && tuOut !== undefined) {
      inputTokens += tuIn
      outputTokens += tuOut
    } else if (isCodex && dIn !== undefined && dOut !== undefined) {
      const colon = event.chunk.id?.indexOf(':') ?? -1
      const key = colon > 0 && event.chunk.id ? event.chunk.id.slice(0, colon) : 'default'
      const prev = cumulativeByRun.get(key)
      cumulativeByRun.set(key, {
        input: Math.max(prev?.input ?? 0, dIn),
        output: Math.max(prev?.output ?? 0, dOut),
      })
    } else if (dIn !== undefined || dOut !== undefined) {
      inputTokens += dIn ?? 0
      outputTokens += dOut ?? 0
    } else {
      continue
    }
    cacheReadTokens += nonNegInt(d.cacheReadTokens) ?? 0
    cacheWriteTokens += nonNegInt(d.cacheWriteTokens) ?? 0
    if (typeof d.costUsd === 'number' && Number.isFinite(d.costUsd) && d.costUsd >= 0) {
      costUsdSum += d.costUsd
      hasCostUsd = true
    }
    if (typeof d.model === 'string' && d.model.trim()) model = d.model.trim()
    turns += 1
  }
  for (const totals of cumulativeByRun.values()) {
    inputTokens += totals.input
    outputTokens += totals.output
  }
  if (turns === 0) return null
  return {
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    costUsd: hasCostUsd ? costUsdSum : null,
    model,
    turns,
  }
}

export type ContextMeterTone = 'default' | 'attention' | 'destructive'

export type TelemetryCostLane = {
  id: 'credits' | 'subscription' | 'api_key' | 'covered' | 'pending'
  microUsd: number
  unpricedReceipts: number
  zeroCharge: boolean
}

export type TelemetryModelRow = {
  model: string
  calls: number
  inputTokens: number
  outputTokens: number
  creditsMicroUsd: number
  includedZeroCharge: boolean
}

export type ThreadTelemetryModel = {
  context: {
    used: number
    windowTokens: number | null
    percent: number | null
    tone: ContextMeterTone
    estimated: true
    segments: { key: ContextSegmentKey; tokens: number }[]
  } | null
  tokens: {
    input: number
    output: number
    cacheRead: number
    cacheWrite: number
    total: number
  } | null
  costLanes: TelemetryCostLane[]
  pillCostText: string | null
  models: TelemetryModelRow[]
  modelLabel: string | null
  harness: string | null
  durationMs: number | null
}

export function formatCompactTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return '0'
  const rounded = Math.round(tokens)
  if (rounded < 1000) return String(rounded)
  if (rounded < 1_000_000) {
    const k = rounded / 1000
    return (k >= 100 ? Math.round(k).toString() : k.toFixed(1).replace(/\.0$/, '')) + 'k'
  }
  const m = rounded / 1_000_000
  return (m >= 10 ? m.toFixed(1) : m.toFixed(2)).replace(/\.?0+$/, '') + 'M'
}

export function formatMicroUsd(microUsd: number): string {
  if (!Number.isFinite(microUsd) || microUsd <= 0) return '$0'
  if (microUsd < 10_000) return '<$0.01'
  return '$' + (microUsd / 1_000_000).toFixed(2)
}

export function formatTelemetryDuration(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null
  if (ms < 1000) return Math.round(ms) + 'ms'
  const totalSeconds = Math.round(ms / 1000)
  if (totalSeconds < 60) return (ms / 1000).toFixed(1).replace(/\.0$/, '') + 's'
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

function resolveContextTone(percent: number | null): ContextMeterTone {
  if (percent === null) return 'default'
  if (percent >= 90) return 'destructive'
  if (percent >= 75) return 'attention'
  return 'default'
}

function buildCostLanes(
  totals: ThreadCostTotals | null,
  streamCostUsd: number | null,
): { lanes: TelemetryCostLane[]; pillCostText: string | null } {
  if (!totals) {
    if (streamCostUsd !== null && streamCostUsd > 0) {
      const microUsd = Math.round(streamCostUsd * 1_000_000)
      return {
        lanes: [{ id: 'credits', microUsd, unpricedReceipts: 0, zeroCharge: false }],
        pillCostText: formatMicroUsd(microUsd),
      }
    }
    return { lanes: [], pillCostText: null }
  }
  const lanes: TelemetryCostLane[] = []
  if (totals.credits.microUsd > 0) {
    lanes.push({
      id: 'credits',
      microUsd: totals.credits.microUsd,
      unpricedReceipts: totals.credits.unpricedReceipts,
      zeroCharge: false,
    })
  }
  const sub = totals.included.bySource.subscription
  if (sub.microUsd > 0 || sub.unpricedReceipts > 0) {
    lanes.push({
      id: 'subscription',
      microUsd: sub.microUsd,
      unpricedReceipts: sub.unpricedReceipts,
      zeroCharge: true,
    })
  }
  const apiKey = totals.included.bySource.api_key
  if (apiKey.microUsd > 0 || apiKey.unpricedReceipts > 0) {
    lanes.push({
      id: 'api_key',
      microUsd: apiKey.microUsd,
      unpricedReceipts: apiKey.unpricedReceipts,
      zeroCharge: true,
    })
  }
  if (totals.covered.receipts > 0 || totals.covered.microUsd > 0) {
    lanes.push({
      id: 'covered',
      microUsd: totals.covered.microUsd,
      unpricedReceipts: 0,
      zeroCharge: true,
    })
  }
  if (totals.credits.microUsd === 0 && totals.credits.unpricedReceipts > 0) {
    lanes.push({
      id: 'pending',
      microUsd: 0,
      unpricedReceipts: totals.credits.unpricedReceipts,
      zeroCharge: false,
    })
  }
  let pillCostText: string | null = null
  if (totals.credits.microUsd > 0) {
    pillCostText = formatMicroUsd(totals.credits.microUsd)
  } else if (totals.credits.unpricedReceipts === 0 && lanes.some((lane) => lane.zeroCharge)) {
    pillCostText = '$0'
  }
  return { lanes, pillCostText }
}

function computeObservedDurationMs(chunks: Detail['chunks']): number | null {
  let minMs = Infinity
  let maxMs = -Infinity
  let toolDurationSum = 0
  let hasToolDuration = false
  for (const event of chunks) {
    if (event.copied) continue
    const ts = Date.parse(event.at)
    if (Number.isFinite(ts)) {
      if (ts < minMs) minMs = ts
      if (ts > maxMs) maxMs = ts
    }
    const dur = event.chunk.toolDurationMs
    if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
      toolDurationSum += dur
      hasToolDuration = true
    }
  }
  if (Number.isFinite(minMs) && Number.isFinite(maxMs) && maxMs > minMs) return maxMs - minMs
  return hasToolDuration ? toolDurationSum : null
}

function resolveModelRows(modelCost: ThreadCostByModel | null | undefined): TelemetryModelRow[] {
  if (!modelCost?.models.length) return []
  return modelCost.models.map((row) => ({
    model: row.model,
    calls: row.calls,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    creditsMicroUsd: row.bySource.credits.microUsd,
    includedZeroCharge:
      row.bySource.credits.microUsd === 0 &&
      row.bySource.credits.unpricedReceipts === 0 &&
      (row.bySource.subscription.microUsd > 0 ||
        row.bySource.subscription.unpricedReceipts > 0 ||
        row.bySource.api_key.microUsd > 0 ||
        row.bySource.api_key.unpricedReceipts > 0 ||
        row.covered.receipts > 0),
  }))
}

export function buildThreadTelemetry({
  detail,
  summary,
  modelCost,
}: {
  detail: Detail
  summary?: ThreadSummary | null
  modelCost?: ThreadCostByModel | null
}): ThreadTelemetryModel | null {
  const streamUsage = extractThreadStreamUsage(detail.chunks)
  const rawContext = summary?.context
  const context =
    rawContext && (rawContext.used > 0 || rawContext.windowTokens !== null)
      ? (() => {
          const percent =
            rawContext.windowTokens && rawContext.windowTokens > 0
              ? Math.min(100, Math.round((rawContext.used / rawContext.windowTokens) * 100))
              : null
          return {
            used: rawContext.used,
            windowTokens: rawContext.windowTokens,
            percent,
            tone: resolveContextTone(percent),
            estimated: true as const,
            segments: rawContext.segments,
          }
        })()
      : null

  const settledInput = modelCost?.models.reduce((sum, row) => sum + row.inputTokens, 0) ?? 0
  const settledOutput = modelCost?.models.reduce((sum, row) => sum + row.outputTokens, 0) ?? 0
  const hasSettledTokens = settledInput > 0 || settledOutput > 0
  const inputTokens = hasSettledTokens ? settledInput : (streamUsage?.inputTokens ?? 0)
  const outputTokens = hasSettledTokens ? settledOutput : (streamUsage?.outputTokens ?? 0)
  const cacheRead = streamUsage?.cacheReadTokens ?? 0
  const cacheWrite = streamUsage?.cacheWriteTokens ?? 0
  const totalTokens = inputTokens + outputTokens
  const tokens =
    totalTokens > 0 || cacheRead > 0 || cacheWrite > 0
      ? { input: inputTokens, output: outputTokens, cacheRead, cacheWrite, total: totalTokens }
      : null

  const totals = modelCost?.totals ?? summary?.cost ?? null
  const { lanes: costLanes, pillCostText } = buildCostLanes(totals, streamUsage?.costUsd ?? null)
  const models = resolveModelRows(modelCost)
  const latestAttemptModel = detail.thread.attempts?.at(-1)?.modelLabel?.trim() || null
  const modelLabel =
    summary?.context.composerModel?.served?.trim() ||
    summary?.context.composerModel?.selected?.trim() ||
    summary?.context.model?.trim() ||
    streamUsage?.model ||
    latestAttemptModel ||
    models[0]?.model ||
    null
  const harness = detail.thread.detail.harness?.trim() || null
  const durationMs = computeObservedDurationMs(detail.chunks)

  if (!context && !tokens && !costLanes.length && !modelLabel && !durationMs) return null
  return {
    context,
    tokens,
    costLanes,
    pillCostText,
    models,
    modelLabel,
    harness,
    durationMs,
  }
}
