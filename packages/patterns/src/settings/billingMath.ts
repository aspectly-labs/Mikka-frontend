import type { BillingUsageSummary, BillingView, WorkspaceUsage } from '@mikka/client'

export type SpendTone = 'calm' | 'attention' | 'over'

export type SpendCurvePoint = {
  day: number
  date: string
  points: number
  x: number
  y: number
  projected: boolean
}

export type SpendCurveModel = {
  month: string
  daysInMonth: number
  todayDay: number
  spentPoints: number
  planLimitPoints: number
  overageCapPoints: number
  effectiveCapPoints: number | null
  projectedMonthEndPoints: number
  tone: SpendTone
  yMaxPoints: number
  capLineY: number | null
  actualPath: string
  actualAreaPath: string
  projectedPath: string | null
  points: SpendCurvePoint[]
  todayPoint: SpendCurvePoint | null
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
export const CHART_TOP = 14
export const CHART_BOTTOM = 108
export const CHART_WIDTH = CHART_RIGHT - CHART_LEFT
export const CHART_HEIGHT = CHART_BOTTOM - CHART_TOP

export const formatUsdCents = (points: number) => '$' + (Math.max(0, points) / 100).toFixed(2)
export const pad2 = (value: number) => String(value).padStart(2, '0')
export const roundCoord = (value: number) => Math.round(value * 10) / 10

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

function buildDailyCumulative(
  month: string,
  todayDay: number,
  spentPoints: number,
  billingUsage: BillingUsageSummary | undefined,
): number[] {
  if (todayDay <= 0) return []
  const dailyRows = billingUsage?.daily
  if (dailyRows && dailyRows.length > 0 && billingUsage.month === month) {
    const byDate = new Map(dailyRows.map((row) => [row.date, Math.max(0, row.costMicroUsd)]))
    const cumulative: number[] = []
    let runningMicro = 0
    for (let day = 1; day <= todayDay; day++) {
      runningMicro += byDate.get(month + '-' + pad2(day)) ?? 0
      cumulative.push(Math.round(runningMicro / 10_000))
    }
    return cumulative
  }
  const cumulative: number[] = []
  for (let day = 1; day <= todayDay; day++) {
    cumulative.push(todayDay === 1 ? spentPoints : Math.round((spentPoints * day) / todayDay))
  }
  return cumulative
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
  const dailyActual = buildDailyCumulative(
    month,
    todayDay,
    meteredFromSummary ?? includedUsed + overageSpent,
    input.billingUsage,
  )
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
  const yMaxPoints = Math.max(spentPoints, projectedMonthEndPoints, effectiveCapPoints ?? 0, 100)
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
    points.push({ day, date: month + '-' + pad2(day), points: pts, x: xFor(day), y: yFor(pts), projected })
  }

  const actualPts = points.filter((p) => !p.projected)
  const actualPath = actualPts.map((p, idx) => (idx === 0 ? 'M ' : 'L ') + p.x + ' ' + p.y).join(' ')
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

  return {
    month,
    daysInMonth,
    todayDay,
    spentPoints,
    planLimitPoints,
    overageCapPoints,
    effectiveCapPoints,
    projectedMonthEndPoints,
    tone,
    yMaxPoints,
    capLineY: effectiveCapPoints !== null ? yFor(effectiveCapPoints) : null,
    actualPath,
    actualAreaPath,
    projectedPath,
    points,
    todayPoint,
  }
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
  const cats = input.billingUsage?.categories?.byCategory
  const modelCost = cats ? Math.round(Math.max(0, cats.model.costMicroUsd) / 10_000) : null
  const machineCost = cats ? Math.round(Math.max(0, cats.machine.costMicroUsd) / 10_000) : null
  const modelRuns = cats ? Math.max(tally.modelRuns, cats.model.receipts) : tally.modelRuns
  const machineRuns = cats ? Math.max(tally.machineRuns, cats.machine.receipts) : tally.machineRuns
  const machineSec = cats
    ? Math.max(tally.machineSec, Math.round(cats.machine.activeSeconds ?? 0))
    : tally.machineSec

  const hasCostWeights = modelCost !== null && machineCost !== null && modelCost + machineCost > 0
  const useRuntime = !hasCostWeights || tally.subSec > 0
  const rawEntries: {
    kind: BreakdownKind
    weight: number
    runs: number
    seconds: number
    costPoints: number | null
    zeroModelCharge: boolean
  }[] = [
    {
      kind: 'model',
      weight: useRuntime ? tally.modelSec || modelRuns || (modelCost ?? 0) : (modelCost ?? 0),
      runs: modelRuns,
      seconds: tally.modelSec,
      costPoints: modelCost,
      zeroModelCharge: false,
    },
    {
      kind: 'machine',
      weight: useRuntime ? machineSec || machineRuns || (machineCost ?? 0) : (machineCost ?? 0),
      runs: machineRuns,
      seconds: machineSec,
      costPoints: machineCost,
      zeroModelCharge: false,
    },
    {
      kind: 'subscription',
      weight: tally.subSec || tally.subRuns,
      runs: tally.subRuns,
      seconds: tally.subSec,
      costPoints: 0,
      zeroModelCharge: true,
    },
  ]

  const totalWeight = rawEntries.reduce((sum, item) => sum + item.weight, 0)
  if (totalWeight <= 0) {
    return {
      basis: 'empty',
      segments: rawEntries.map((item) => ({
        kind: item.kind,
        percent: 0,
        x: 0,
        width: 0,
        runs: item.runs,
        seconds: item.seconds,
        costPoints: item.costPoints,
        zeroModelCharge: item.zeroModelCharge,
      })),
      totalRuns: 0,
      totalSeconds: tally.totalSeconds,
    }
  }

  const percents = allocatePercents(rawEntries.map((item) => item.weight))
  let cursor = 0
  const segments = rawEntries.map((item, idx) => {
    const pct = percents[idx]
    const seg: UsageBreakdownSegment = {
      kind: item.kind,
      percent: pct,
      x: cursor,
      width: pct,
      runs: item.runs,
      seconds: item.seconds,
      costPoints: item.costPoints,
      zeroModelCharge: item.zeroModelCharge,
    }
    cursor += pct
    return seg
  })
  return {
    basis: hasCostWeights && !tally.subSec ? 'cost' : 'runtime',
    segments,
    totalRuns: modelRuns + machineRuns + tally.subRuns,
    totalSeconds: tally.totalSeconds,
  }
}
