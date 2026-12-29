import type { BillingUsageSummary, BillingView, WorkspaceUsage } from '@mikka/client'

export type SpendTone = 'calm' | 'attention' | 'over'

export type SpendCurvePoint = {
  day: number
  date: string
  points: number
  dailyPoints: number
  x: number
  y: number
  projected: boolean
}

export type SpendCurveModel = {
  month: string
  daysInMonth: number
  todayDay: number
  hasDailySeries: boolean
  spentPoints: number
  planLimitPoints: number
  overageCapPoints: number
  effectiveCapPoints: number | null
  projectedMonthEndPoints: number
  tone: SpendTone
  yMaxPoints: number
  maxDailyPoints: number
  capLineY: number | null
  tickDays: number[]
  actualPath: string
  actualAreaPath: string
  projectedPath: string | null
  points: SpendCurvePoint[]
  todayPoint: SpendCurvePoint | null
}

export type BotUsageTone = 'working' | 'attention' | 'success' | 'neutral'

export type BotUsageRow = {
  id: string
  name: string
  threads: number
  seconds: number
  percent: number
  barWidth: number
  tone: BotUsageTone
}

export type BreakdownKind = 'model' | 'machine' | 'subscription'

export type UsageBreakdownSegment = {
  kind: BreakdownKind
  percent: number
  x: number
  width: number
  runs: number
  seconds: number
  costPoints: number | null
  zeroModelCharge: boolean
}

export type UsageBreakdownModel = {
  basis: 'cost' | 'runtime' | 'empty'
  segments: UsageBreakdownSegment[]
  totalRuns: number
  totalSeconds: number
}

export const CHART_LEFT = 8
export const CHART_RIGHT = 632
export const CHART_TOP = 22
export const CHART_BOTTOM = 142
export const CHART_WIDTH = CHART_RIGHT - CHART_LEFT
export const CHART_HEIGHT = CHART_BOTTOM - CHART_TOP

const BOT_TONES: readonly BotUsageTone[] = ['working', 'attention', 'success', 'neutral']

export const formatUsdCents = (points: number) => '$' + (Math.max(0, points) / 100).toFixed(2)
export const pad2 = (value: number) => String(value).padStart(2, '0')
export const roundCoord = (value: number) => Math.round(value * 10) / 10

export function formatShortMonthDay(month: string, day: number, locale: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month)
  if (!match) return month + '-' + pad2(day)
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, day))
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date)
}

function parseMonth(raw: string | undefined, now: Date) {
  const match = raw ? /^(\d{4})-(\d{2})$/.exec(raw) : null
  const year = match ? Number(match[1]) : now.getUTCFullYear()
  const monthIdx = match ? Math.min(Math.max(Number(match[2]) - 1, 0), 11) : now.getUTCMonth()
  const month = String(year) + '-' + pad2(monthIdx + 1)
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate()
  const currentYm = now.getUTCFullYear() * 12 + now.getUTCMonth()
  const targetYm = year * 12 + monthIdx
  const todayDay =
    targetYm < currentYm ? daysInMonth : targetYm > currentYm ? 0 : Math.min(now.getUTCDate(), daysInMonth)
  return { month, daysInMonth, todayDay }
}

function buildDailySeries(
  month: string,
  todayDay: number,
  spentPoints: number,
  billingUsage: BillingUsageSummary | undefined,
): { cumulative: number[]; daily: number[]; hasDailySeries: boolean } {
  const dailyRows = billingUsage?.daily
  const hasDailySeries = Boolean(dailyRows && dailyRows.length > 0 && billingUsage?.month === month)
  if (todayDay <= 0) return { cumulative: [], daily: [], hasDailySeries }
  if (hasDailySeries && dailyRows) {
    const byDate = new Map(dailyRows.map((row) => [row.date, Math.max(0, row.costMicroUsd)]))
    const cumulative: number[] = []
    const daily: number[] = []
    let runningMicro = 0
    for (let day = 1; day <= todayDay; day++) {
      runningMicro += byDate.get(month + '-' + pad2(day)) ?? 0
      const prev = cumulative.at(-1) ?? 0
      const next = Math.round(runningMicro / 10_000)
      cumulative.push(next)
      daily.push(Math.max(0, next - prev))
    }
    return { cumulative, daily, hasDailySeries: true }
  }
  const cumulative = Array.from({ length: todayDay }, (_, i) =>
    todayDay === 1 ? spentPoints : Math.round((spentPoints * (i + 1)) / todayDay),
  )
  return { cumulative, daily: [], hasDailySeries: false }
}

function buildSmoothPath(pts: readonly SpendCurvePoint[]): string {
  const n = pts.length
  if (n === 0) return ''
  if (n === 1) return 'M ' + pts[0].x + ' ' + pts[0].y
  if (n === 2) return 'M ' + pts[0].x + ' ' + pts[0].y + ' L ' + pts[1].x + ' ' + pts[1].y

  const slopes: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x
    slopes.push(dx > 0 ? (pts[i + 1].y - pts[i].y) / dx : 0)
  }
  const tangents = Array.from({ length: n }, () => 0)
  tangents[0] = slopes[0]
  tangents[n - 1] = slopes[n - 2]
  for (let i = 1; i < n - 1; i++) {
    tangents[i] = slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2
  }
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      tangents[i] = 0
      tangents[i + 1] = 0
      continue
    }
    const a = tangents[i] / slopes[i]
    const b = tangents[i + 1] / slopes[i]
    const mag = a * a + b * b
    if (mag > 9) {
      const scale = 3 / Math.sqrt(mag)
      tangents[i] = scale * a * slopes[i]
      tangents[i + 1] = scale * b * slopes[i]
    }
  }
  const parts = ['M ' + pts[0].x + ' ' + pts[0].y]
  for (let i = 0; i < n - 1; i++) {
    const dx = (pts[i + 1].x - pts[i].x) / 3
    const c1x = roundCoord(pts[i].x + dx)
    const c1y = roundCoord(Math.min(CHART_BOTTOM, Math.max(CHART_TOP, pts[i].y + tangents[i] * dx)))
    const c2x = roundCoord(pts[i + 1].x - dx)
    const c2y = roundCoord(Math.min(CHART_BOTTOM, Math.max(CHART_TOP, pts[i + 1].y - tangents[i + 1] * dx)))
    parts.push('C ' + c1x + ' ' + c1y + ' ' + c2x + ' ' + c2y + ' ' + pts[i + 1].x + ' ' + pts[i + 1].y)
  }
  return parts.join(' ')
}

function buildTickDays(daysInMonth: number): number[] {
  if (daysInMonth <= 1) return [1]
  const raw = [
    1,
    Math.round(daysInMonth / 4),
    Math.round(daysInMonth / 2),
    Math.round((daysInMonth * 3) / 4),
    daysInMonth,
  ]
  return [...new Set(raw)].sort((a, b) => a - b)
}

function resolveSpendTone(spentPoints: number, projectedPoints: number, capPoints: number | null): SpendTone {
  if (capPoints === null || capPoints <= 0) return 'calm'
  if (spentPoints >= capPoints) return 'over'
  if (projectedPoints > capPoints || spentPoints / capPoints >= 0.8) return 'attention'
  return 'calm'
}

export function buildSpendCurveModel(input: {
  billing: BillingView
  billingUsage?: BillingUsageSummary
  month?: string
  now?: Date
}): SpendCurveModel {
  const now = input.now ?? new Date()
  const { month, daysInMonth, todayDay } = parseMonth(input.month ?? input.billingUsage?.month, now)
  const planLimitPoints = Math.max(0, input.billing.planPointsLimit ?? 0)
  const planRemaining = Math.max(0, input.billing.planPoints ?? 0)
  const includedUsed = planLimitPoints > 0 ? Math.max(0, planLimitPoints - planRemaining) : 0
  const overageSpent = Math.max(0, input.billing.overage?.spentOveragePoints ?? 0)
  const meteredFromSummary =
    input.billingUsage && input.billingUsage.month === month
      ? Math.round(Math.max(0, input.billingUsage.costMicroUsd) / 10_000)
      : null
  const {
    cumulative: dailyActual,
    daily: dailyDeltas,
    hasDailySeries,
  } = buildDailySeries(month, todayDay, meteredFromSummary ?? includedUsed + overageSpent, input.billingUsage)
  const spentPoints = dailyActual.at(-1) ?? meteredFromSummary ?? includedUsed + overageSpent
  const overageCapPoints =
    input.billing.overage?.enabled && input.billing.overage.monthlyCapPoints
      ? Math.max(0, input.billing.overage.monthlyCapPoints)
      : 0
  const effectiveCapPoints =
    planLimitPoints > 0 || overageCapPoints > 0 ? planLimitPoints + overageCapPoints : null
  const projectedMonthEndPoints =
    todayDay > 0 && todayDay < daysInMonth ? Math.round((spentPoints / todayDay) * daysInMonth) : spentPoints
  const tone = resolveSpendTone(spentPoints, projectedMonthEndPoints, effectiveCapPoints)
  const yMaxPoints = Math.round(
    Math.max(spentPoints, projectedMonthEndPoints, effectiveCapPoints ?? 0, 100) * 1.08,
  )
  const xFor = (day: number) =>
    daysInMonth <= 1 ? CHART_LEFT : roundCoord(CHART_LEFT + ((day - 1) / (daysInMonth - 1)) * CHART_WIDTH)
  const yFor = (pts: number) =>
    roundCoord(CHART_BOTTOM - (Math.min(Math.max(pts, 0), yMaxPoints) / yMaxPoints) * CHART_HEIGHT)

  const points: SpendCurvePoint[] = []
  for (let day = 1; day <= daysInMonth; day++) {
    const projected = day > todayDay
    const pts = !projected
      ? (dailyActual[day - 1] ?? 0)
      : todayDay > 0
        ? Math.round((spentPoints / todayDay) * day)
        : 0
    const dailyPoints = !projected && hasDailySeries ? (dailyDeltas[day - 1] ?? 0) : 0
    points.push({
      day,
      date: month + '-' + pad2(day),
      points: pts,
      dailyPoints,
      x: xFor(day),
      y: yFor(pts),
      projected,
    })
  }

  const actualPts = points.filter((p) => !p.projected)
  const actualPath = buildSmoothPath(actualPts)
  const actualAreaPath =
    actualPts.length > 0
      ? actualPath +
        ' L ' +
        actualPts.at(-1)!.x +
        ' ' +
        CHART_BOTTOM +
        ' L ' +
        actualPts[0].x +
        ' ' +
        CHART_BOTTOM +
        ' Z'
      : ''
  const todayPoint = todayDay > 0 ? (points[todayDay - 1] ?? null) : null
  const lastPoint = points.at(-1) ?? null
  const projectedPath =
    todayPoint && lastPoint && todayDay < daysInMonth
      ? 'M ' + todayPoint.x + ' ' + todayPoint.y + ' L ' + lastPoint.x + ' ' + lastPoint.y
      : null
  const maxDailyPoints = hasDailySeries ? dailyDeltas.reduce((max, val) => Math.max(max, val), 0) : 0

  return {
    month,
    daysInMonth,
    todayDay,
    hasDailySeries,
    spentPoints,
    planLimitPoints,
    overageCapPoints,
    effectiveCapPoints,
    projectedMonthEndPoints,
    tone,
    yMaxPoints,
    maxDailyPoints,
    capLineY: effectiveCapPoints !== null ? yFor(effectiveCapPoints) : null,
    tickDays: buildTickDays(daysInMonth),
    actualPath,
    actualAreaPath,
    projectedPath,
    points,
    todayPoint,
  }
}

export function buildBotUsageRows(bots: readonly WorkspaceUsage['bots'][number][]): BotUsageRow[] {
  if (bots.length === 0) return []
  const useSeconds = bots.some((b) => b.seconds > 0)
  const sorted = [...bots].sort((a, b) =>
    useSeconds ? b.seconds - a.seconds || b.threads - a.threads : b.threads - a.threads,
  )
  const weights = sorted.map((b) => Math.max(0, useSeconds ? b.seconds : b.threads))
  const topWeight = Math.max(...weights, 0)
  const percents = allocatePercents(weights)
  return sorted.map((bot, idx) => ({
    id: bot.id,
    name: bot.name,
    threads: bot.threads,
    seconds: bot.seconds,
    percent: percents[idx] ?? 0,
    barWidth:
      topWeight > 0 && weights[idx] > 0 ? Math.max(4, Math.round((weights[idx] / topWeight) * 100)) : 0,
    tone: BOT_TONES[idx % BOT_TONES.length],
  }))
}

function allocatePercents(weights: number[]): number[] {
  const total = weights.reduce((sum, w) => sum + w, 0)
  if (total <= 0) return weights.map(() => 0)
  const raw = weights.map((w) => (w / total) * 100)
  const floored = raw.map((v) => Math.floor(v))
  const remainder = 100 - floored.reduce((sum, v) => sum + v, 0)
  const order = raw.map((v, idx) => ({ idx, frac: v - floored[idx] })).sort((a, b) => b.frac - a.frac)
  for (let i = 0; i < remainder && i < order.length; i++) floored[order[i].idx] += 1
  return floored
}

function tallyAccounts(workspaceUsage: WorkspaceUsage | undefined) {
  let subRuns = 0
  let subSec = 0
  let machineRuns = 0
  let machineSec = 0
  let modelRuns = 0
  let modelSec = 0
  const accounts = workspaceUsage?.executionAccounts ?? []
  for (const acc of accounts) {
    if (acc.kind === 'subscription') {
      subRuns += acc.runs
      subSec += acc.seconds
    } else if (acc.kind === 'e2b' || acc.kind === 'cloudflare_sponsored' || acc.lane === 'runtime') {
      machineRuns += acc.runs
      machineSec += acc.seconds
    } else {
      modelRuns += acc.runs
      modelSec += acc.seconds
    }
  }
  const totalSeconds = Math.max(workspaceUsage?.totals.seconds ?? 0, subSec + machineSec + modelSec)
  if (accounts.length === 0 && totalSeconds > 0) modelSec = totalSeconds
  return { subRuns, subSec, machineRuns, machineSec, modelRuns, modelSec, totalSeconds }
}

export function buildUsageBreakdown(input: {
  billingUsage?: BillingUsageSummary
  workspaceUsage?: WorkspaceUsage
}): UsageBreakdownModel {
  const tally = tallyAccounts(input.workspaceUsage)
  const cats =
    input.billingUsage && (!input.workspaceUsage || input.billingUsage.month === input.workspaceUsage.month)
      ? input.billingUsage.categories?.byCategory
      : undefined
  const modelCost = cats ? Math.round(Math.max(0, cats.model.costMicroUsd) / 10_000) : null
  const machineCost = cats ? Math.round(Math.max(0, cats.machine.costMicroUsd) / 10_000) : null
  const modelRuns = cats ? Math.max(tally.modelRuns, cats.model.receipts) : tally.modelRuns
  const machineRuns = cats ? Math.max(tally.machineRuns, cats.machine.receipts) : tally.machineRuns
  const machineSec = Math.max(tally.machineSec, Math.round(Math.max(0, cats?.machine.activeSeconds ?? 0)))
  const catModelSec = Math.round(Math.max(0, cats?.model.activeSeconds ?? 0))
  const residualModelSec =
    tally.modelSec === 0 && (modelRuns > 0 || (modelCost ?? 0) > 0)
      ? Math.max(0, (input.workspaceUsage?.totals.seconds ?? 0) - tally.subSec - machineSec)
      : 0
  const modelSec = Math.max(tally.modelSec, catModelSec, residualModelSec)

  const hasCostWeights = modelCost !== null && machineCost !== null && modelCost + machineCost > 0
  let basis: UsageBreakdownModel['basis'] = 'empty'
  let weights: [number, number, number] = [0, 0, 0]
  if (hasCostWeights && tally.subSec === 0 && tally.subRuns === 0) {
    basis = 'cost'
    weights = [modelCost, machineCost, 0]
  } else if (modelSec + machineSec + tally.subSec > 0) {
    basis = 'runtime'
    weights = [modelSec, machineSec, tally.subSec]
  } else if (modelRuns + machineRuns + tally.subRuns > 0) {
    basis = 'runtime'
    weights = [modelRuns, machineRuns, tally.subRuns]
  } else if (hasCostWeights) {
    basis = 'cost'
    weights = [modelCost, machineCost, 0]
  }

  const rawEntries: Omit<UsageBreakdownSegment, 'percent' | 'x' | 'width'>[] = [
    { kind: 'model', runs: modelRuns, seconds: modelSec, costPoints: modelCost, zeroModelCharge: false },
    {
      kind: 'machine',
      runs: machineRuns,
      seconds: machineSec,
      costPoints: machineCost,
      zeroModelCharge: false,
    },
    {
      kind: 'subscription',
      runs: tally.subRuns,
      seconds: tally.subSec,
      costPoints: 0,
      zeroModelCharge: true,
    },
  ]

  if (basis === 'empty') {
    return {
      basis: 'empty',
      segments: rawEntries.map((item) => ({ ...item, percent: 0, x: 0, width: 0 })),
      totalRuns: 0,
      totalSeconds: tally.totalSeconds,
    }
  }

  const percents = allocatePercents(weights)
  let cursor = 0
  const segments = rawEntries.map((item, idx) => {
    const pct = percents[idx]
    const seg: UsageBreakdownSegment = { ...item, percent: pct, x: cursor, width: pct }
    cursor += pct
    return seg
  })
  return {
    basis,
    segments,
    totalRuns: modelRuns + machineRuns + tally.subRuns,
    totalSeconds: Math.max(tally.totalSeconds, modelSec + machineSec + tally.subSec),
  }
}
