import { i18n, loadI18nNamespace } from '@mikka/i18n'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  BillingUsageSummary,
  BillingView,
  CreditBilling,
  InstalledSkill,
  McpServer,
  SkillSearchResult,
  SubscriptionConnection,
  WorkspaceMcpServerFull,
  WorkspaceUsage,
} from '@mikka/client'

beforeAll(async () => {
  await loadI18nNamespace('settings')
  await loadI18nNamespace('settings-plugins')
})

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))

vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useId: () => 'billing-test',
  useRef: <T>(current: T) => ({ current }),
}))

import { parseUsdCapPoints, CreditLedgerTable, overageUpdate } from './BillingOverageSection'
import {
  buildBotUsageRows,
  buildSpendCurveModel,
  buildUsageBreakdown,
  CHART_BOTTOM,
  CHART_LEFT,
  CHART_RIGHT,
  CHART_TOP,
  formatUsdCents,
} from './billingMath'
import { Button, DropdownMenu } from '@mikka/ui'
import { BotUsageList, UsageBreakdownBar } from './BillingBreakdownCards'
import { BillingDailyBars, BillingDayControls, BillingSpendCurve, spendTipBounds } from './BillingUsageChart'
import { formatAttributionTitle, formatSpendStatusText } from './BillingUsagePanel'
import { IntegrationCard, renderGitHubCard, renderLinearCard, renderSlackCard } from './IntegrationCards'
import { filterIntegrations, linearHandoffEnded, type IntegrationDirectoryItem } from './IntegrationsPanel'
import {
  filterModels,
  groupModelsByProvider,
  renderCredentialBoundaries,
  renderModelRouting,
  type ModelOrderData,
} from './ModelRoutingSection'
import { renderProviderCards } from './ModelSubscriptionSections'
import { renderInstalledSkills, renderMcpServers, renderSkillsCatalog } from './SkillsMcpSections'
import { SettingsSkeleton } from './shared'

const claudeRoute = {
  harness: 'claude_code',
  provider: 'claude',
  source: { kind: 'subscription', connectionId: '00000000-0000-4000-8000-000000000001' } as const,
}
const codexRoute = {
  harness: 'codex',
  provider: 'codex',
  source: { kind: 'subscription', connectionId: '00000000-0000-4000-8000-000000000002' } as const,
}

const HAN_RE = /[\u4e00-\u9fff]/

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

function walkElements(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visit)
    return
  }
  const el = node as ElementNode
  visit(el)
  if (el.props?.children !== undefined) walkElements(el.props.children, visit)
}

function collectStrings(node: unknown, out: string[] = []): string[] {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  if (!node || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, out)
    return out
  }
  const el = node as ElementNode
  if (el.props) {
    for (const attr of ['aria-label', 'placeholder', 'title', 'label']) {
      const val = el.props[attr]
      if (typeof val === 'string') out.push(val)
    }
    for (const nested of ['children', 'sub', 'meta', 'value', 'action']) {
      if (el.props[nested] !== undefined) collectStrings(el.props[nested], out)
    }
  }
  return out
}

const BASE_BILLING: BillingView = {
  configured: true,
  resourceCheckoutAvailable: true,
  billingModel: 'resource_v1',
  entitlementPlan: 'pro',
  entitlementExpiresAt: '2027-01-25T00:00:00.000Z',
  plan: 'Pro',
  status: 'active',
  live: true,
  seats: 2,
  members: 2,
  currentPeriodEnd: '2027-01-25T00:00:00.000Z',
  hasCustomer: true,
  planPoints: 1500,
  planPointsLimit: 2000,
  purchasedPoints: 1000,
}

const SAMPLE_USAGE = {
  month: '2026-12',
  scope: 'workspace',
  totals: { threads: 18, seconds: 2460 },
  bots: [{ id: 'bot-1', name: 'Coordinator', threads: 18, seconds: 2460 }],
  executionAccounts: [
    {
      id: 'ea-sub',
      kind: 'subscription',
      ownerName: 'Alex',
      lane: 'model',
      runs: 14,
      seconds: 1200,
      chargedByMikka: false,
    },
    {
      id: 'ea-e2b',
      kind: 'e2b',
      ownerName: 'Alex',
      lane: 'runtime',
      runs: 6,
      seconds: 800,
      chargedByMikka: false,
    },
    {
      id: 'ea-api',
      kind: 'api_key',
      ownerName: 'Alex',
      lane: 'model',
      runs: 4,
      seconds: 460,
      chargedByMikka: false,
    },
  ],
} satisfies WorkspaceUsage

beforeEach(async () => {
  await i18n.changeLanguage('en')
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('Billing spend curve & projection math', () => {
  it('keeps the current balance and projection without inventing a historical spend curve', () => {
    const model = buildSpendCurveModel({
      billing: BASE_BILLING,
      month: '2026-12',
      now: new Date('2026-12-15T12:00:00Z'),
    })
    expect(model.daysInMonth).toBe(31)
    expect(model.todayDay).toBe(15)
    expect(model.spentPoints).toBe(500)
    expect(model.planLimitPoints).toBe(2000)
    expect(model.effectiveCapPoints).toBe(2000)
    expect(model.projectedMonthEndPoints).toBe(Math.round((500 / 15) * 31))
    expect(model.tone).toBe('calm')
    expect(model.actualPath).toBe('')
    expect(model.actualAreaPath).toBe('')
    expect(model.todayPoint).toMatchObject({ day: 15, points: 500, projected: false })
    expect(model.points.filter((pt) => !pt.projected)).toEqual([model.todayPoint])
    expect(model.projectedPath).toMatch(/^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/)
    expect(model.capLineY).not.toBeNull()
    expect(model.tickDays[0]).toBe(1)
    expect(model.tickDays.at(-1)).toBe(31)
    expect(model.points).toHaveLength(17)
    expect(model.points[1]).toMatchObject({ day: 16, points: 533, projected: true })
    expect(model.points.at(-1)).toMatchObject({ day: 31, points: 1033, projected: true })
    expect(model.hasDailySeries).toBe(false)
    expect(model.maxDailyPoints).toBe(0)
    expect(model.points.every((pt) => pt.dailyPoints === 0)).toBe(true)
    const t = i18n.getFixedT('en', 'settings')
    expect(BillingDailyBars({ model, t, activeDay: null, onHoverDay: vi.fn() })).toBeNull()
    expect(formatSpendStatusText(model, t)).toBe('On track for $10.33 by month end')
  })

  it('limits hover and keyboard readouts to the month-to-date total and forecast when daily rows are empty', () => {
    const model = buildSpendCurveModel({
      billing: BASE_BILLING,
      billingUsage: {
        month: '2026-12',
        costMicroUsd: 6_000_000,
        reservedMicroUsd: 0,
        unknownCalls: 0,
        daily: [],
      },
      now: new Date('2026-12-15T12:00:00Z'),
    })
    const t = i18n.getFixedT('en', 'settings')
    const common = { model, t, locale: 'en' }
    const onHoverDay = vi.fn()
    const chart = BillingSpendCurve({ ...common, activeDay: 14, onHoverDay })
    expect(collectStrings(chart)).toEqual(expect.arrayContaining(['Dec 1', 'Dec 31']))
    walkElements(chart, ({ props }) => {
      expect(props?.point).toBeUndefined()
      if (typeof props?.onMouseEnter === 'function') props.onMouseEnter()
    })
    expect(onHoverDay.mock.calls.flat()).toEqual(Array.from({ length: 17 }, (_, i) => 15 + i))
    const onSelectDay = vi.fn()
    const controls = (selectedDay: number | null) =>
      BillingDayControls({ ...common, hoveredDay: null, selectedDay, onSelectDay })
    for (const day of [null, 14, 15]) {
      const tree = controls(day)
      expect(collectStrings(tree)).toContain('Dec 1 – Dec 15 · $6.00')
      const disabled: unknown[] = []
      walkElements(tree, ({ type, props }) => {
        if (type === Button) disabled.push(props?.disabled)
      })
      expect(disabled).toEqual([true, false])
    }
    expect(collectStrings(controls(16))).toContain('Dec 16 · Projected · $6.40')
    expect(collectStrings(controls(31))).toContain('Dec 31 · Projected · $12.40')
    vi.stubGlobal('document', { activeElement: null })
    try {
      walkElements(controls(15), ({ props }) => {
        if (props?.['aria-label'] !== 'Next day' || typeof props.onKeyDown !== 'function') return
        for (const key of ['ArrowLeft', 'Home', 'ArrowRight', 'End', 'Escape']) {
          props.onKeyDown({ key, preventDefault: vi.fn() })
        }
      })
      expect(onSelectDay.mock.calls.flat()).toEqual([15, 15, 16, 31, null])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('preserves curve and tooltip bounds across the full month for real daily data', () => {
    const model = buildSpendCurveModel({
      billing: BASE_BILLING,
      billingUsage: {
        month: '2026-12',
        costMicroUsd: 5_000_000,
        reservedMicroUsd: 0,
        unknownCalls: 0,
        daily: [{ date: '2026-12-05', costMicroUsd: 5_000_000, reservedMicroUsd: 0, unknownCalls: 0 }],
      },
      now: new Date('2026-12-15T12:00:00Z'),
    })
    expect(model.actualPath.startsWith('M ')).toBe(true)
    expect(model.actualPath).toContain(' C ')
    expect(model.actualAreaPath.endsWith(' Z')).toBe(true)
    expect(model.points).toHaveLength(31)
    for (const pt of model.points) {
      expect(pt.x).toBeGreaterThanOrEqual(CHART_LEFT)
      expect(pt.x).toBeLessThanOrEqual(CHART_RIGHT)
      expect(pt.y).toBeGreaterThanOrEqual(CHART_TOP)
      expect(pt.y).toBeLessThanOrEqual(CHART_BOTTOM)
      const tip = spendTipBounds(pt, model.points)
      expect(tip.x).toBeGreaterThanOrEqual(CHART_LEFT)
      expect(tip.x + tip.width).toBeLessThanOrEqual(CHART_RIGHT)
      expect(tip.y).toBeGreaterThanOrEqual(CHART_TOP)
      expect(tip.y + tip.height).toBeLessThanOrEqual(CHART_BOTTOM)
      for (const p of model.points.filter((p) => p.x >= tip.x && p.x <= tip.x + tip.width)) {
        expect(p.y < tip.y || p.y > tip.y + tip.height).toBe(true)
      }
    }
  })

  it('accumulates real backend daily microUSD rows accurately and rejects mismatched-month daily rows', () => {
    const billingUsage: BillingUsageSummary = {
      month: '2026-12',
      costMicroUsd: 9_000_000,
      reservedMicroUsd: 0,
      unknownCalls: 0,
      daily: [
        { date: '2026-12-01', costMicroUsd: 2_000_000, reservedMicroUsd: 0, unknownCalls: 0 },
        { date: '2026-12-03', costMicroUsd: 3_000_000, reservedMicroUsd: 0, unknownCalls: 0 },
        { date: '2026-12-10', costMicroUsd: 4_000_000, reservedMicroUsd: 0, unknownCalls: 0 },
      ],
    }
    const t = i18n.getFixedT('en', 'settings')
    const model = buildSpendCurveModel({
      billing: BASE_BILLING,
      billingUsage,
      month: '2026-12',
      now: new Date('2026-12-10T18:00:00Z'),
    })
    expect(model.hasDailySeries).toBe(true)
    expect(model.points[0].points).toBe(200)
    expect(model.points[0].dailyPoints).toBe(200)
    expect(model.points[1].points).toBe(200)
    expect(model.points[1].dailyPoints).toBe(0)
    expect(model.points[2].points).toBe(500)
    expect(model.points[2].dailyPoints).toBe(300)
    expect(model.points[9].points).toBe(900)
    expect(model.points[9].dailyPoints).toBe(400)
    expect(model.maxDailyPoints).toBe(400)
    expect(model.spentPoints).toBe(900)
    expect(model.projectedMonthEndPoints).toBe(Math.round((900 / 10) * 31))
    expect(model.tone).toBe('attention')
    expect(BillingDailyBars({ model, t, activeDay: 3, onHoverDay: vi.fn() })).not.toBeNull()
    const controls = BillingDayControls({
      model,
      t,
      locale: 'en',
      hoveredDay: 3,
      selectedDay: null,
      onSelectDay: vi.fn(),
    })
    expect(collectStrings(controls)).toContain('Dec 3 · $3.00')

    const mismatched = buildSpendCurveModel({
      billing: BASE_BILLING,
      billingUsage: { ...billingUsage, month: '2026-11' },
      month: '2026-12',
      now: new Date('2026-12-10T18:00:00Z'),
    })
    expect(mismatched.hasDailySeries).toBe(false)
    expect(mismatched.points[0]).toMatchObject({ day: 10, points: 500 })
    expect(mismatched.maxDailyPoints).toBe(0)
    expect(mismatched.points.every((pt) => pt.dailyPoints === 0)).toBe(true)
    expect(BillingDailyBars({ model: mismatched, t, activeDay: null, onHoverDay: vi.fn() })).toBeNull()
  })

  it('computes proportional By-Bot share rows sorted descending to 100%', () => {
    const rows = buildBotUsageRows([
      { id: 'bot-b', name: 'Cloud Platform', threads: 42, seconds: 340 * 60 },
      { id: 'bot-a', name: 'Acme Engineering', threads: 106, seconds: 864 * 60 },
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({ id: 'bot-a', barWidth: 100, tone: 'working' })
    expect(rows[1]).toMatchObject({ id: 'bot-b', tone: 'attention' })
    expect(rows[1].barWidth).toBeGreaterThanOrEqual(4)
    expect(rows[1].barWidth).toBeLessThan(100)
    expect(rows[0].percent + rows[1].percent).toBe(100)
  })

  it('handles zero-usage, completed past months, and free plan with no cap', () => {
    const zeroModel = buildSpendCurveModel({
      billing: { ...BASE_BILLING, planPoints: 2000, planPointsLimit: 2000 },
      month: '2026-12',
      now: new Date('2026-12-10T00:00:00Z'),
    })
    expect(zeroModel.spentPoints).toBe(0)
    expect(zeroModel.projectedMonthEndPoints).toBe(0)
    expect(zeroModel.tone).toBe('calm')
    expect(formatSpendStatusText(zeroModel, i18n.getFixedT('en', 'settings'))).toBe(
      'No credit spend recorded yet this month',
    )
    expect(formatSpendStatusText(zeroModel, i18n.getFixedT('zh-CN', 'settings'))).toBe('本月暂无额度消耗')

    const pastModel = buildSpendCurveModel({
      billing: BASE_BILLING,
      month: '2026-11',
      now: new Date('2026-12-15T00:00:00Z'),
    })
    expect(pastModel.daysInMonth).toBe(30)
    expect(pastModel.todayDay).toBe(30)
    expect(pastModel.projectedPath).toBeNull()
    expect(pastModel.points).toEqual([pastModel.todayPoint])

    const freeModel = buildSpendCurveModel({
      billing: { ...BASE_BILLING, entitlementPlan: 'free', planPoints: 0, planPointsLimit: null },
      month: '2026-12',
      now: new Date('2026-12-15T00:00:00Z'),
    })
    expect(freeModel.effectiveCapPoints).toBeNull()
    expect(freeModel.capLineY).toBeNull()
    expect(freeModel.tone).toBe('calm')
  })

  it('computes approaching-cap warning and overage-cap exceeded states cleanly', () => {
    const approaching = buildSpendCurveModel({
      billing: {
        ...BASE_BILLING,
        planPoints: 300,
        planPointsLimit: 2000,
        overage: {
          enabled: false,
          monthlyCapPoints: null,
          spentOveragePoints: 0,
          remainingOveragePoints: null,
          revision: 0,
        },
      },
      month: '2026-12',
      now: new Date('2026-12-28T00:00:00Z'),
    })
    expect(approaching.spentPoints).toBe(1700)
    expect(approaching.tone).toBe('attention')
    expect(formatSpendStatusText(approaching, i18n.getFixedT('en', 'settings'))).toContain(
      'approaching $20.00 cap',
    )

    const withOverageUnder = buildSpendCurveModel({
      billing: {
        ...BASE_BILLING,
        planPoints: 0,
        planPointsLimit: 2000,
        overage: {
          enabled: true,
          monthlyCapPoints: 1500,
          spentOveragePoints: 400,
          remainingOveragePoints: 1100,
          revision: 2,
        },
      },
      month: '2026-12',
      now: new Date('2026-12-28T00:00:00Z'),
    })
    expect(withOverageUnder.effectiveCapPoints).toBe(3500)
    expect(withOverageUnder.spentPoints).toBe(2400)
    expect(withOverageUnder.tone).toBe('calm')

    const overCap = buildSpendCurveModel({
      billing: {
        ...BASE_BILLING,
        planPoints: 0,
        planPointsLimit: 2000,
        overage: {
          enabled: true,
          monthlyCapPoints: 1000,
          spentOveragePoints: 1000,
          remainingOveragePoints: 0,
          revision: 3,
        },
      },
      month: '2026-12',
      now: new Date('2026-12-20T00:00:00Z'),
    })
    expect(overCap.effectiveCapPoints).toBe(3000)
    expect(overCap.spentPoints).toBe(3000)
    expect(overCap.tone).toBe('over')
    expect(formatSpendStatusText(overCap, i18n.getFixedT('en', 'settings'))).toBe(
      'Monthly cap $30.00 reached',
    )
  })

  it('keeps cap edits independent from consent to overage charges', () => {
    const off = { enabled: false, revision: 7, monthlyCapPoints: null }
    const on = { ...off, enabled: true, monthlyCapPoints: 3100 }
    expect(overageUpdate(off, '12.50', 'save')).toEqual({
      enabled: false,
      monthlyCapPoints: 1250,
      expectedRevision: 7,
    })
    expect(overageUpdate(off, '12.50', 'enable')).toEqual({
      enabled: true,
      monthlyCapPoints: 1250,
      expectedRevision: 7,
    })
    expect(overageUpdate(on, '24', 'save')).toEqual({
      enabled: true,
      monthlyCapPoints: 2400,
      expectedRevision: 7,
    })
    expect(overageUpdate(on, '', 'disable')).toEqual({
      enabled: false,
      monthlyCapPoints: 3100,
      expectedRevision: 7,
    })
    expect(overageUpdate(off, '0', 'enable')).toBeNull()
  })

  it('validates overage cap USD input strictly', () => {
    expect(parseUsdCapPoints('25')).toBe(2500)
    expect(parseUsdCapPoints('$12.50')).toBe(1250)
    expect(parseUsdCapPoints('0')).toBeNull()
    expect(parseUsdCapPoints('-10')).toBeNull()
    expect(parseUsdCapPoints('abc')).toBeNull()
    expect(parseUsdCapPoints('10.125')).toBeNull()
    expect(formatUsdCents(-50)).toBe('$0.00')
  })
})

describe('Stacked usage breakdown math', () => {
  it.each(['local_device', 'cloudflare_sponsored', 'e2b'] as const)(
    'labels %s as runtime and does not infer provider or charges from the runtime lane',
    (kind) => {
      const account = {
        id: 'runtime',
        lane: 'runtime' as const,
        kind,
        ownerName: 'Alex',
        runs: 3,
        seconds: 120,
        chargedByMikka: false as const,
      }
      const breakdown = buildUsageBreakdown({
        workspaceUsage: {
          ...SAMPLE_USAGE,
          totals: { threads: 3, seconds: 120 },
          executionAccounts: [account],
        },
      })
      expect(breakdown.segments.find((s) => s.kind === 'machine')).toMatchObject({
        percent: 100,
        costPoints: null,
      })
      const labels = (locale: string) =>
        collectStrings(UsageBreakdownBar({ breakdown, t: i18n.getFixedT(locale, 'settings') }))
      expect(labels('en')).toContain('Runtime')
      expect(labels('en').join(' ')).not.toMatch(/E2B|list price|machine billed|\$0/)
      expect(labels('zh-CN')).toContain('运行时')
      expect(labels('zh-CN').join(' ')).not.toMatch(/E2B|官方原价|仅计云端机器|\$0/)
    },
  )

  it('returns empty basis when no usage exists', () => {
    const empty = buildUsageBreakdown({
      workspaceUsage: { month: '2026-12', scope: 'workspace', totals: { threads: 0, seconds: 0 }, bots: [] },
    })
    expect(empty.basis).toBe('empty')
    expect(empty.segments.every((s) => s.percent === 0 && s.width === 0)).toBe(true)
  })

  it('tiles model, E2B machine, and $0 connected subscription segments to 100%', () => {
    const breakdown = buildUsageBreakdown({ workspaceUsage: SAMPLE_USAGE })
    expect(breakdown.basis).toBe('runtime')
    const sum = breakdown.segments.reduce((acc, s) => acc + (s.percent ?? 0), 0)
    expect(sum).toBe(100)
    let cursor = 0
    for (const seg of breakdown.segments) {
      expect(seg.x).toBe(cursor)
      cursor += seg.width
    }
    expect(cursor).toBe(100)
    const sub = breakdown.segments.find((s) => s.kind === 'subscription')
    expect(sub?.zeroModelCharge).toBe(true)
    expect(sub?.costPoints).toBe(0)
    expect(sub?.runs).toBe(14)
  })

  it.each([
    undefined,
    { month: '2026-12', scope: 'workspace' as const, totals: { threads: 3, seconds: 900 }, bots: [] },
  ])('uses backend category costs without assigning Bot durations to them (%#)', (workspaceUsage) => {
    const billingUsage: BillingUsageSummary = {
      month: '2026-12',
      costMicroUsd: 10_000_000,
      reservedMicroUsd: 0,
      unknownCalls: 0,
      categories: {
        byCategory: {
          model: { receipts: 12, costMicroUsd: 7_500_000 },
          machine: { receipts: 4, costMicroUsd: 2_500_000, activeSeconds: 600 },
        },
      },
    }
    const breakdown = buildUsageBreakdown({ billingUsage, workspaceUsage })
    expect(breakdown.basis).toBe('cost')
    expect(breakdown.totalSeconds).toBe(workspaceUsage?.totals.seconds ?? 0)
    expect(breakdown.segments.find((s) => s.kind === 'model')?.seconds).toBe(0)
    expect(breakdown.segments.find((s) => s.kind === 'model')?.percent).toBe(75)
    expect(breakdown.segments.find((s) => s.kind === 'machine')?.percent).toBe(25)
    expect(breakdown.segments.find((s) => s.kind === 'subscription')?.percent).toBe(0)
    const rendered = collectStrings(UsageBreakdownBar({ breakdown, t: i18n.getFixedT('en', 'settings') }))
    expect(rendered).toContain('Share of recorded costs')
    expect(rendered).toContain('$7.50')
    expect(rendered).toContain('$2.50')
    expect(rendered.join(' ')).not.toContain('15 min')
  })

  it('ignores billingUsage categories when billing month differs from selected workspaceUsage month', () => {
    const billingUsage: BillingUsageSummary = {
      month: '2026-12',
      costMicroUsd: 10_000_000,
      reservedMicroUsd: 0,
      unknownCalls: 0,
      categories: {
        byCategory: {
          model: { receipts: 20, costMicroUsd: 8_000_000 },
          machine: { receipts: 5, costMicroUsd: 2_000_000, activeSeconds: 600 },
        },
      },
    }
    const priorMonthUsage: WorkspaceUsage = {
      month: '2026-11',
      scope: 'workspace',
      totals: { threads: 3, seconds: 300 },
      bots: [{ id: 'bot-1', name: 'Coordinator', threads: 3, seconds: 300 }],
      executionAccounts: [
        {
          id: 'ea-sub',
          kind: 'subscription',
          ownerName: 'Alex',
          lane: 'model',
          runs: 3,
          seconds: 300,
          chargedByMikka: false,
        },
      ],
    }
    const breakdown = buildUsageBreakdown({ billingUsage, workspaceUsage: priorMonthUsage })
    expect(breakdown.basis).toBe('runtime')
    expect(breakdown.segments.find((s) => s.kind === 'model')).toMatchObject({ percent: 0, costPoints: null })
    expect(breakdown.segments.find((s) => s.kind === 'machine')).toMatchObject({
      percent: 0,
      costPoints: null,
    })
    expect(breakdown.segments.find((s) => s.kind === 'subscription')?.percent).toBe(100)
  })

  it('keeps stacked breakdown weights in one coherent runs unit when subSec > 0, modelSec === 0, and modelRuns > 0', () => {
    const billingUsage: BillingUsageSummary = {
      month: '2026-12',
      costMicroUsd: 5_000_000,
      reservedMicroUsd: 0,
      unknownCalls: 0,
      categories: {
        byCategory: {
          model: { receipts: 10, costMicroUsd: 5_000_000 },
          machine: { receipts: 2, costMicroUsd: 1_000_000, activeSeconds: 200 },
        },
      },
    }
    const workspaceUsage: WorkspaceUsage = {
      month: '2026-12',
      scope: 'workspace',
      totals: { threads: 8, seconds: 800 },
      bots: [{ id: 'bot-1', name: 'Coordinator', threads: 8, seconds: 800 }],
      executionAccounts: [
        {
          id: 'ea-sub',
          kind: 'subscription',
          ownerName: 'Alex',
          lane: 'model',
          runs: 6,
          seconds: 600,
          chargedByMikka: false,
        },
        {
          id: 'ea-e2b',
          kind: 'e2b',
          ownerName: 'Alex',
          lane: 'runtime',
          runs: 2,
          seconds: 200,
          chargedByMikka: false,
        },
      ],
    }
    const breakdown = buildUsageBreakdown({ billingUsage, workspaceUsage })
    expect(breakdown.basis).toBe('executions')
    // Coherent runs: model=10 (56%), machine=2 (11%), subscription=6 (33%) — never mixes cents or fabricates seconds!
    expect(breakdown.segments.find((s) => s.kind === 'model')).toMatchObject({
      runs: 10,
      seconds: 0,
      percent: 56,
      costPoints: 500,
    })
    expect(breakdown.segments.find((s) => s.kind === 'machine')).toMatchObject({
      runs: 2,
      seconds: 200,
      percent: 11,
      costPoints: 100,
    })
    expect(breakdown.segments.find((s) => s.kind === 'subscription')).toMatchObject({
      runs: 6,
      seconds: 600,
      percent: 33,
      costPoints: 0,
    })
  })

  it('uses coherent runs share without fabricating seconds or printing 0s on real Mikka backend payloads (cats.model.activeSeconds: 0)', () => {
    const tEn = i18n.getFixedT('en', 'settings')
    const billingUsage: BillingUsageSummary = {
      month: '2026-12',
      costMicroUsd: 12_840_000,
      reservedMicroUsd: 0,
      unknownCalls: 0,
      categories: {
        byCategory: {
          model: { receipts: 184, costMicroUsd: 7_120_000, activeSeconds: 0 },
          machine: { receipts: 96, costMicroUsd: 5_720_000, activeSeconds: 26_000 },
        },
      },
    }
    const workspaceUsage: WorkspaceUsage = {
      month: '2026-12',
      scope: 'workspace',
      totals: { threads: 46, seconds: 25_620 },
      bots: [{ id: 'bot-1', name: 'Acme Engineering', threads: 46, seconds: 25_620 }],
      executionAccounts: [
        {
          id: 'ea-sub',
          kind: 'subscription',
          ownerName: 'Alex · Claude Max',
          lane: 'model',
          runs: 53,
          seconds: 11_340,
          chargedByMikka: false,
        },
      ],
    }
    const breakdown = buildUsageBreakdown({ billingUsage, workspaceUsage })
    expect(breakdown.basis).toBe('executions')
    const model = breakdown.segments.find((s) => s.kind === 'model')
    const machine = breakdown.segments.find((s) => s.kind === 'machine')
    const sub = breakdown.segments.find((s) => s.kind === 'subscription')
    // Single-unit runs share: 184 / 96 / 53 (total 333) -> 55% / 29% / 16%; zero fabricated model seconds!
    expect(model).toMatchObject({ runs: 184, seconds: 0, costPoints: 712, percent: 55, width: 55 })
    expect(machine).toMatchObject({ runs: 96, seconds: 26_000, costPoints: 572, percent: 29, width: 29 })
    expect(sub).toMatchObject({
      runs: 53,
      seconds: 11_340,
      costPoints: 0,
      zeroModelCharge: true,
      percent: 16,
      width: 16,
    })
    expect(breakdown.totalSeconds).toBe(25_620)

    const rendered = collectStrings(UsageBreakdownBar({ breakdown, t: tEn })).join(' | ')
    expect(rendered).toContain('Share of recorded executions')
    expect(rendered).toContain('184 executions')
    expect(rendered).not.toContain('0s')
    expect(rendered).toContain('96 executions · 433 min')
    expect(rendered).toContain('53 executions · 189 min')
  })

  const durationOnly: WorkspaceUsage = {
    month: '2026-12',
    scope: 'workspace',
    totals: { threads: 2, seconds: 300 },
    bots: [{ id: 'bot-1', name: 'Acme Engineering', threads: 2, seconds: 300 }],
  }

  it.each([durationOnly, { ...durationOnly, executionAccounts: [] }])(
    'keeps total runtime separate when no source is recorded (%#)',
    (workspaceUsage) => {
      const breakdown = buildUsageBreakdown({ workspaceUsage })
      expect(breakdown).toMatchObject({ basis: 'partial', totalSeconds: 300 })
      expect(
        breakdown.segments.every(
          (s) => s.seconds === 0 && s.percent === null && s.width === 0 && s.costPoints === null,
        ),
      ).toBe(true)
      const labels = (locale: string) =>
        collectStrings(UsageBreakdownBar({ breakdown, t: i18n.getFixedT(locale, 'settings') })).join(' ')
      expect(labels('en')).toContain('5 min')
      expect(labels('en')).toContain('Source details are unavailable')
      expect(labels('en')).not.toMatch(/No usage|Model usage|Connected subscriptions|0 executions|%|\$/)
      expect(labels('zh-CN')).toContain('5 分钟')
      expect(labels('zh-CN')).toContain('暂无来源信息')
    },
  )

  it('shows only the observed duration for a partially attributed month without estimating a share', () => {
    const runtime = { ...SAMPLE_USAGE.executionAccounts[1], seconds: 120, runs: 1 }
    const breakdown = buildUsageBreakdown({
      workspaceUsage: { ...durationOnly, executionAccounts: [runtime] },
    })
    expect(breakdown).toMatchObject({ basis: 'partial', totalSeconds: 300 })
    expect(breakdown.segments.find((s) => s.kind === 'machine')).toMatchObject({
      seconds: 120,
      costPoints: null,
      percent: null,
      width: 0,
    })
    const rendered = collectStrings(
      UsageBreakdownBar({ breakdown, t: i18n.getFixedT('en', 'settings') }),
    ).join(' ')
    expect(rendered).toContain('5 min')
    expect(rendered).toContain('Showing recorded sources only')
    expect(rendered).toContain('Runtime')
    expect(rendered).toContain('2 min')
    expect(rendered).not.toMatch(/No usage|Model usage|Connected subscriptions|3 min|%|\$/)
  })

  it('keeps overlapping model and runtime durations out of the Bot total', () => {
    const accounts = SAMPLE_USAGE.executionAccounts.slice(0, 2).map((account) => ({
      ...account,
      seconds: 300,
      runs: 2,
    }))
    const breakdown = buildUsageBreakdown({
      workspaceUsage: { ...durationOnly, executionAccounts: accounts },
    })
    expect(breakdown.totalSeconds).toBe(300)
    expect(breakdown.segments.every((s) => s.percent === null)).toBe(true)
    expect(breakdown.segments.filter((s) => s.seconds === 300)).toHaveLength(2)
  })

  it('does not assign a full share to one source when the other has only a duration', () => {
    const breakdown = buildUsageBreakdown({
      workspaceUsage: {
        ...durationOnly,
        executionAccounts: [
          { ...SAMPLE_USAGE.executionAccounts[0], runs: 2, seconds: 0 },
          { ...SAMPLE_USAGE.executionAccounts[1], runs: 0, seconds: 300 },
        ],
      },
    })
    const rendered = collectStrings(
      UsageBreakdownBar({ breakdown, t: i18n.getFixedT('en', 'settings') }),
    ).join(' ')
    expect(rendered).toContain('2 executions')
    expect(rendered).toContain('5 min')
    expect(rendered).not.toMatch(/0 executions|0s|%/)
  })

  it('formats attribution titles without repeating Model across middot for subscriptions', () => {
    const tEn = i18n.getFixedT('en', 'settings')
    const tZh = i18n.getFixedT('zh-CN', 'settings')
    expect(formatAttributionTitle({ lane: 'model', kind: 'subscription' }, tEn)).toBe(
      'Connected subscription',
    )
    expect(formatAttributionTitle({ lane: 'model', kind: 'subscription' }, tZh)).toBe('已连接订阅')
    expect(formatAttributionTitle({ lane: 'model', kind: 'api_key' }, tEn)).toBe('Model · API key')
    expect(formatAttributionTitle({ lane: 'runtime', kind: 'e2b' }, tEn)).toBe('Runtime · E2B cloud sandbox')
  })
})

describe('Linear authorization', () => {
  const before = {
    enabled: true,
    state: 'connected',
    authAttemptId: 'earlier_attempt_01',
    pendingReauth: false,
  }
  const attempt = { url: 'https://linear.app/oauth/authorize', authAttemptId: 'current_attempt_02', before }

  it('keeps the link during exchange until the receipt changes', () => {
    expect(linearHandoffEnded(attempt, before)).toBe(false)
    expect(
      linearHandoffEnded(attempt, { ...before, authAttemptId: 'other_attempt_03', pendingReauth: true }),
    ).toBe(false)
    expect(
      linearHandoffEnded(attempt, { ...before, authAttemptId: attempt.authAttemptId, pendingReauth: true }),
    ).toBe(true)
  })

  it('retires links superseded by another tab or revoked by Linear', () => {
    expect(linearHandoffEnded(attempt, { ...before, authAttemptId: 'other_attempt_03' })).toBe(true)
    expect(linearHandoffEnded(attempt, { ...before, state: 'revoked', authAttemptId: null })).toBe(true)
    expect(linearHandoffEnded(attempt, { enabled: false, state: 'disabled' })).toBe(true)
  })
})

describe('Integrations directory filtering & provider model grouping', () => {
  const items: IntegrationDirectoryItem[] = [
    {
      id: 'github',
      name: 'GitHub',
      category: 'code_issues',
      description: 'Sync repositories, branches, and pull requests',
      connected: true,
      keywords: 'aspectly-dev git',
    },
    {
      id: 'slack',
      name: 'Slack',
      category: 'messaging',
      description: 'Receive alerts and start threads from channels',
      connected: false,
      keywords: 'channels chat',
    },
    {
      id: 'linear',
      name: 'Linear',
      category: 'code_issues',
      description: 'Sync issues and status updates via OAuth',
      connected: false,
      keywords: 'issues oauth',
    },
  ]

  it('filters by category, connected status, and search query', () => {
    expect(filterIntegrations(items, 'all', '').map((i) => i.id)).toEqual(['github', 'slack', 'linear'])
    expect(filterIntegrations(items, 'code_issues', '').map((i) => i.id)).toEqual(['github', 'linear'])
    expect(filterIntegrations(items, 'messaging', '').map((i) => i.id)).toEqual(['slack'])
    expect(filterIntegrations(items, 'connected', '').map((i) => i.id)).toEqual(['github'])
    expect(filterIntegrations(items, 'all', 'aspectly-dev').map((i) => i.id)).toEqual(['github'])
    expect(filterIntegrations(items, 'code_issues', 'oauth').map((i) => i.id)).toEqual(['linear'])
    expect(filterIntegrations(items, 'all', 'nonexistent')).toEqual([])
  })

  it('groups routing entries and candidates by provider with active subscription status', () => {
    const order: ModelOrderData = {
      location: 'cloud',
      preferredHarness: 'claude_code',
      defaultEffort: 'medium',
      cloudReady: true,
      entries: [
        { id: 'e1', model: 'claude-sonnet-4', ...claudeRoute, block: null },
        { id: 'e2', model: 'gpt-5-codex', ...codexRoute, block: { reason: 'quota' } },
      ],
      candidates: [
        { model: 'claude-sonnet-4', name: 'Claude Sonnet 4', ...claudeRoute },
        { model: 'gpt-5-codex', name: 'GPT-5 Codex', ...codexRoute },
      ],
      cloudModels: { e1: 'ready', e2: 'ready' },
    }
    const connections: SubscriptionConnection[] = [
      {
        id: '00000000-0000-4000-8000-000000000001',
        provider: 'claude',
        state: 'connected',
        revision: 1,
        account: 'alex@example.test',
        paused: false,
        lastErrorCode: null,
        activeAttempt: null,
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        provider: 'codex',
        state: 'connected',
        revision: 1,
        account: 'paused@example.test',
        paused: true,
        lastErrorCode: null,
        activeAttempt: null,
      },
    ]
    const groups = groupModelsByProvider(order, connections)
    expect(groups).toHaveLength(2)
    expect(groups[0]).toMatchObject({ harness: 'claude_code', subscriptionConnected: true })
    expect(groups[1]).toMatchObject({ harness: 'codex', subscriptionConnected: false })
    const otherKey = {
      ...order.entries[0],
      provider: 'deepseek',
      source: { kind: 'api_key' as const, keyId: crypto.randomUUID() },
    }
    const unrelated = {
      ...order.entries[0],
      source: { ...claudeRoute.source, connectionId: crypto.randomUUID() },
    }
    const keyRoute = {
      ...order.entries[0],
      id: 'e3',
      source: { kind: 'api_key' as const, keyId: claudeRoute.source.connectionId },
    }
    const scoped = groupModelsByProvider({
      ...order,
      entries: [order.entries[0], keyRoute],
      candidates: [
        ...order.candidates,
        { ...keyRoute, name: 'Personal', accountLabel: 'Studio' },
        { ...keyRoute, harness: 'codex', name: 'Team', accountLabel: 'Other' },
      ],
    })
    expect(scoped[0].entries).toMatchObject([
      { name: 'Claude Sonnet 4', source: claudeRoute.source },
      { name: 'Personal', source: keyRoute.source, accountLabel: 'Studio' },
    ])
    const mismatched = { ...order.entries[0], provider: 'codex' }
    expect(
      groupModelsByProvider({ ...order, entries: [otherKey, unrelated, mismatched] }, connections)[0],
    ).toMatchObject({ subscriptionConnected: false })
  })
})

describe('EN/ZH i18n zero-CJK leak & zero inline style checks', () => {
  it('renders Billing, Skills/MCP, Models, and Skeletons in English with zero CJK leaks and zero inline styles', () => {
    const t = i18n.getFixedT('en', 'settings')
    const breakdown = buildUsageBreakdown({ workspaceUsage: SAMPLE_USAGE })
    const transactions: CreditBilling['transactions'] = [
      {
        id: 'tx-1',
        date: '2026-12-01T00:00:00Z',
        type: 'subscription',
        points: 2000,
        amountCents: 2000,
        currency: 'usd',
        status: 'succeeded',
      },
    ]
    const skill: InstalledSkill = {
      id: '00000000-0000-4000-8000-000000000010',
      name: 'Security Audit',
      source: 'aspectly/skills',
      slug: 'security-audit',
      sourceKind: 'skills.sh',
      enabled: true,
      createdAt: '2026-12-01T00:00:00Z',
    }
    const catalogItem: SkillSearchResult = {
      id: 'cat-1',
      name: 'React Perf',
      slug: 'react-perf',
      source: 'vercel/skills',
      installs: 3200,
      url: 'https://skills.sh/vercel/skills/react-perf',
    }
    const personalMcp: McpServer = {
      id: '00000000-0000-4000-8000-000000000011',
      name: 'Context7',
      url: 'https://mcp.context7.com/mcp',
      transport: 'http',
      enabled: true,
      revision: 1,
      authKind: 'none',
      createdAt: '2026-12-01T00:00:00Z',
    }
    const wsMcp: WorkspaceMcpServerFull = {
      id: '00000000-0000-4000-8000-000000000012',
      workspaceId: '00000000-0000-4000-8000-000000000001',
      serverKey: 'sentry',
      name: 'Sentry',
      url: 'https://mcp.sentry.io/sse',
      transport: 'sse',
      connectionMode: 'shared',
      authKind: 'oauth',
      enabled: true,
      revision: 1,
      group: 'organization',
      connected: true,
      toolCount: 8,
      shadowedByPersonal: false,
    }
    const noopMut = { isPending: false, error: null, mutate: vi.fn() }
    const curveModel = buildSpendCurveModel({
      billing: BASE_BILLING,
      billingUsage: {
        month: '2026-12',
        costMicroUsd: 5_000_000,
        reservedMicroUsd: 0,
        unknownCalls: 0,
        daily: [{ date: '2026-12-05', costMicroUsd: 5_000_000, reservedMicroUsd: 0, unknownCalls: 0 }],
      },
      month: '2026-12',
      now: new Date('2026-12-15T12:00:00Z'),
    })
    const breakdownTree = UsageBreakdownBar({ breakdown, t })
    const breakdownStrings = collectStrings(breakdownTree)
    expect(breakdownStrings).toContain('Connected subscriptions')
    expect(breakdownStrings).toContain('$0 model charge on Mikka')
    expect(breakdownStrings).not.toContain('$0 model · machine billed')
    expect(breakdownStrings).not.toContain('Connected subscriptions ($0 model)')

    const trees = [
      breakdownTree,
      BillingDailyBars({ model: curveModel, t, activeDay: 5, onHoverDay: vi.fn() }),
      BotUsageList({ rows: buildBotUsageRows(SAMPLE_USAGE.bots), t }),
      CreditLedgerTable({ t, transactions }),
      SettingsSkeleton({ label: t('Loading billing overview'), variant: 'hero' }),
      renderInstalledSkills(t, [skill], false, false, vi.fn(), vi.fn(), noopMut, noopMut),
      renderSkillsCatalog(
        t,
        '',
        vi.fn(),
        { data: { data: [catalogItem] }, error: null, isLoading: false, refetch: vi.fn() },
        new Set(),
        noopMut,
      ),
      renderMcpServers(
        t,
        false,
        [personalMcp],
        [wsMcp],
        false,
        vi.fn(),
        noopMut,
        noopMut,
        false,
        vi.fn(),
        vi.fn(),
        vi.fn(),
      ),
      renderCredentialBoundaries(t),
      renderProviderCards(
        t,
        [
          { provider: 'claude', available: true },
          { provider: 'codex', available: true },
        ],
        [],
        'ws-1',
        noopMut,
      ),
      renderModelRouting(t, {
        data: {
          location: 'cloud',
          preferredHarness: 'claude_code',
          defaultEffort: 'medium',
          cloudReady: true,
          entries: [{ id: 'e1', model: 'claude-sonnet-4', ...claudeRoute, block: null }],
          candidates: [{ model: 'claude-sonnet-4', name: 'Claude Sonnet 4', ...claudeRoute }],
          cloudModels: { e1: 'ready' },
        },
        error: null,
        isPending: false,
        refetch: vi.fn(),
      }),
      IntegrationCard(
        renderSlackCard(
          t,
          {
            isPending: false,
            data: {
              configured: true,
              viewerId: 'u-1',
              workspaceId: '00000000-0000-4000-8000-000000000001',
              installation: {
                teamName: 'Aspectly Labs',
                connected: true,
                enabled: true,
                watched: ['C01ENG'],
                canUninstall: true,
              },
              channels: [],
            },
          },
          noopMut,
          vi.fn(),
          undefined,
          undefined,
        ).props,
      ),
      IntegrationCard(
        renderLinearCard(t, { isPending: false, data: { enabled: true, state: 'enabled' } }, noopMut, noopMut)
          .props,
      ),
      IntegrationCard(
        renderLinearCard(
          t,
          { isPending: false, data: { enabled: true, state: 'connected' } },
          noopMut,
          noopMut,
        ).props,
      ),
    ]

    for (const tree of trees) {
      const strings = collectStrings(tree)
      for (const text of strings) {
        expect(text).not.toMatch(HAN_RE)
      }
      walkElements(tree, (el) => {
        expect(el.props?.style).toBeUndefined()
      })
    }
  })

  it('keeps connected GitHub, Slack, and Linear consistent with ⋯ DropdownMenu + non-destructive badge and no double checkmark', () => {
    const tEn = i18n.getFixedT('en', 'settings')
    const tZh = i18n.getFixedT('zh-CN', 'settings')
    const collectButtons = (tree: unknown) => {
      const buttons: {
        label: string
        ariaLabel?: string
        title?: string
        disabled?: boolean
        onClick?: () => void
      }[] = []
      walkElements(tree, (el) => {
        if (el.type === Button) {
          buttons.push({
            label: collectStrings(el.props?.children).join(''),
            ariaLabel: typeof el.props?.['aria-label'] === 'string' ? el.props['aria-label'] : undefined,
            title: typeof el.props?.title === 'string' ? el.props.title : undefined,
            disabled: Boolean(el.props?.disabled),
            onClick: typeof el.props?.onClick === 'function' ? (el.props.onClick as () => void) : undefined,
          })
        }
      })
      return buttons
    }
    const collectMenuItems = (tree: unknown) => {
      const items: { id: string; label: unknown; action?: () => void; destructive?: boolean }[] = []
      walkElements(tree, (el) => {
        if (el.type === DropdownMenu && Array.isArray(el.props?.items)) {
          for (const item of el.props.items as {
            id: string
            label: unknown
            action?: () => void
            destructive?: boolean
          }[]) {
            items.push(item)
          }
        }
      })
      return items
    }
    const hasClass = (tree: unknown, cls: string) => {
      let found = false
      walkElements(tree, (el) => {
        if (typeof el.props?.className === 'string' && el.props.className.split(' ').includes(cls)) {
          found = true
        }
      })
      return found
    }

    const connectMut = { isPending: false, mutate: vi.fn() }
    const disconnectMut = { isPending: false, mutate: vi.fn() }

    // 1. Disabled Linear -> capability copy as subtitle, disabled Connect Linear button with disabled tooltip
    const disabledCard = renderLinearCard(
      tEn,
      { isPending: false, data: { enabled: false, state: 'disabled' } },
      connectMut,
      disconnectMut,
    )
    expect(disabledCard.props.statusLabel).toBe('Disabled')
    expect(disabledCard.props.statusTone).toBe('neutral')
    expect(disabledCard.props.meta).toBeNull()
    expect(collectStrings(IntegrationCard(disabledCard.props))).toContain(
      'Sync issues and status updates via OAuth',
    )
    expect(collectButtons(disabledCard.props.actions)).toMatchObject([
      { ariaLabel: 'Connect Linear', title: 'Linear sync is disabled', disabled: true },
    ])

    // 2. Enabled (not yet connected) Linear -> Connect Linear ONLY (never Disconnect alongside Connect)
    const enabledCard = renderLinearCard(
      tEn,
      { isPending: false, data: { enabled: true, state: 'enabled' } },
      connectMut,
      disconnectMut,
    )
    expect(enabledCard.props.statusLabel).toBe('Enabled')
    expect(enabledCard.props.statusTone).toBe('working')
    expect(enabledCard.props.meta).toBeNull()
    const enabledButtons = collectButtons(enabledCard.props.actions)
    expect(enabledButtons).toHaveLength(1)
    expect(enabledButtons[0]).toMatchObject({ ariaLabel: 'Connect Linear', disabled: false })
    expect(collectMenuItems(enabledCard.props.actions)).toHaveLength(0)
    enabledButtons[0].onClick?.()
    expect(connectMut.mutate).toHaveBeenCalledTimes(1)
    expect(disconnectMut.mutate).not.toHaveBeenCalled()

    // 3. Connected Linear -> DropdownMenu (Reconnect + Disconnect Linear) + non-destructive connected badge, no inline badge
    const connectedCard = renderLinearCard(
      tEn,
      { isPending: false, data: { enabled: true, state: 'connected' } },
      connectMut,
      disconnectMut,
    )
    expect(connectedCard.props.statusLabel).toBe('Connected')
    expect(connectedCard.props.statusTone).toBe('success')
    expect(connectedCard.props.tileTone).toBe('success')
    const renderedLinear = IntegrationCard(connectedCard.props)
    expect(hasClass(renderedLinear, 'integration-badge')).toBe(false)
    expect(hasClass(renderedLinear, 'integration-connected')).toBe(true)
    expect(collectButtons(connectedCard.props.actions)).toHaveLength(0)
    const connectedMenu = collectMenuItems(connectedCard.props.actions)
    expect(connectedMenu).toMatchObject([
      { id: 'reconnect', label: 'Reconnect' },
      { id: 'disconnect', label: 'Disconnect Linear', destructive: true },
    ])
    connectedMenu[0].action?.()
    connectedMenu[1].action?.()
    expect(connectMut.mutate).toHaveBeenCalledTimes(2)
    expect(disconnectMut.mutate).toHaveBeenCalledTimes(1)

    // 4. Connected Linear in zh-CN translates menu items cleanly
    const connectedZh = renderLinearCard(
      tZh,
      { isPending: false, data: { enabled: true, state: 'connected' } },
      connectMut,
      disconnectMut,
    )
    expect(collectMenuItems(connectedZh.props.actions)).toMatchObject([
      { id: 'reconnect', label: '重新连接' },
      { id: 'disconnect', label: '断开 Linear', destructive: true },
    ])
    expect(collectButtons(connectedZh.props.actions)).toHaveLength(0)

    // 5. Connected GitHub -> DropdownMenu (Disconnect GitHub) + non-destructive connected badge, no double checkmark
    const disconnectGh = { isPending: false, error: null, mutate: vi.fn(), reset: vi.fn() }
    const ghCard = renderGitHubCard(
      tEn,
      'ws-1',
      {
        isPending: false,
        error: null,
        refetch: vi.fn(),
        data: {
          viewerId: 'u-1',
          configured: true,
          connected: true,
          githubAccountId: 'gh-42',
          login: 'aspectly-dev',
          installed: true,
          repositories: [],
        },
      },
      { isPending: false, error: null, mutate: vi.fn(), reset: vi.fn() },
      disconnectGh,
      undefined,
    )
    const renderedGh = IntegrationCard(ghCard.props)
    expect(hasClass(renderedGh, 'integration-badge')).toBe(false)
    expect(hasClass(renderedGh, 'integration-connected')).toBe(true)
    expect(collectButtons(ghCard.props.actions)).toHaveLength(0)
    const ghMenu = collectMenuItems(ghCard.props.actions)
    expect(ghMenu).toMatchObject([{ id: 'disconnect', label: 'Disconnect GitHub', destructive: true }])
    ghMenu[0].action?.()
    expect(disconnectGh.mutate).toHaveBeenCalledWith({ viewerId: 'u-1', accountId: 'gh-42' })

    // 6. Connected Slack with canUninstall -> DropdownMenu (Unlink + Uninstall) + non-destructive badge
    const slackMut = { isPending: false, mutate: vi.fn() }
    const setConfirm = vi.fn()
    const slackCard = renderSlackCard(
      tEn,
      {
        isPending: false,
        data: {
          configured: true,
          viewerId: 'u-1',
          workspaceId: '00000000-0000-4000-8000-000000000001',
          installation: {
            teamName: 'Aspectly Labs',
            connected: true,
            enabled: true,
            watched: ['C01ENG', 'C02REL'],
            canUninstall: true,
          },
          channels: [],
        },
      },
      slackMut,
      setConfirm,
      undefined,
      undefined,
    )
    expect(hasClass(IntegrationCard(slackCard.props), 'integration-badge')).toBe(false)
    expect(hasClass(IntegrationCard(slackCard.props), 'integration-connected')).toBe(true)
    expect(collectButtons(slackCard.props.actions)).toHaveLength(0)
    const slackMenu = collectMenuItems(slackCard.props.actions)
    expect(slackMenu).toMatchObject([
      { id: 'unlink', label: 'Unlink account', destructive: false },
      { id: 'uninstall', label: 'Uninstall', destructive: true },
    ])
    slackMenu[0].action?.()
    expect(slackMut.mutate).toHaveBeenCalledWith('unlink')
    slackMenu[1].action?.()
    expect(setConfirm).toHaveBeenCalledWith(true)

    // 7. Connected Slack without canUninstall -> DropdownMenu (Unlink account) + non-destructive badge
    const memberSlack = renderSlackCard(
      tEn,
      {
        isPending: false,
        data: {
          configured: true,
          viewerId: 'u-2',
          workspaceId: '00000000-0000-4000-8000-000000000001',
          installation: {
            teamName: 'Aspectly Labs',
            connected: true,
            enabled: true,
            watched: ['C01ENG'],
            canUninstall: false,
          },
          channels: [],
        },
      },
      slackMut,
      setConfirm,
      undefined,
      undefined,
    )
    expect(collectButtons(memberSlack.props.actions)).toHaveLength(0)
    expect(hasClass(IntegrationCard(memberSlack.props), 'integration-connected')).toBe(true)
    expect(collectMenuItems(memberSlack.props.actions)).toMatchObject([
      { id: 'unlink', label: 'Unlink account', destructive: true },
    ])
  })

  it('renames nested Defaults row to Default agent and omits duplicate Available models when all candidates are grouped', () => {
    const tEn = i18n.getFixedT('en', 'settings')
    const baseOrder: ModelOrderData = {
      location: 'cloud',
      preferredHarness: 'claude_code',
      defaultEffort: 'high',
      cloudReady: true,
      entries: [
        { id: 'e1', model: 'claude-opus-4-5', ...claudeRoute, block: null },
        { id: 'e2', model: 'gpt-5-codex', ...codexRoute, block: null },
      ],
      candidates: [
        { model: 'claude-opus-4-5', name: 'Claude Opus 4.5', ...claudeRoute },
        { model: 'gpt-5-codex', name: 'GPT-5 Codex', ...codexRoute },
      ],
      cloudModels: { e1: 'ready', e2: 'ready' },
    }
    const groupedTree = renderModelRouting(tEn, {
      data: baseOrder,
      error: null,
      isPending: false,
      refetch: vi.fn(),
    })
    const groupedStrings = collectStrings(groupedTree)
    expect(groupedStrings.filter((s) => s === 'Defaults')).toHaveLength(1)
    expect(groupedStrings).toContain('Default agent')
    const extras = (order: ModelOrderData) =>
      groupModelsByProvider(order).flatMap((group) => filterModels(group, '', tEn).candidates)
    expect(extras(baseOrder)).toEqual([])
    const local = { model: 'local-only-model', name: 'Local Only', ...codexRoute }
    expect(extras({ ...baseOrder, candidates: [...baseOrder.candidates, local] })).toMatchObject([local])
  })

  it('keeps each identically labelled key and only attributes the matching model and account to a saved route', () => {
    const route = { harness: 'codex', provider: 'openai', model: 'gpt-5' }
    const candidate = (digit: string) => ({
      ...route,
      name: 'GPT-5',
      accountLabel: 'Studio · …4500',
      source: { kind: 'api_key' as const, keyId: '00000000-0000-4000-8000-000' + digit + '12345678' },
    })
    const selected = candidate('1')
    const extra = candidate('2')
    const third = { ...candidate('3'), name: 'Research GPT', accountLabel: 'Lab' }
    const revoked = candidate('4')
    const data: ModelOrderData = {
      location: 'local',
      preferredHarness: 'codex',
      defaultEffort: 'medium',
      cloudReady: false,
      cloudModels: {},
      entries: [
        { id: 'e1', ...route, source: selected.source, block: null },
        { id: 'e2', ...route, source: revoked.source, block: { reason: 'removed' } },
      ],
      candidates: [extra, selected, third],
    }
    const visible = (needle = '') =>
      filterModels(groupModelsByProvider(data)[0], needle, i18n.getFixedT('en', 'settings'))
    const { entries, candidates } = visible()
    expect(entries).toMatchObject([
      { name: 'GPT-5', accountLabel: expect.stringContaining('Studio · …4500 …112345678') },
      { name: 'gpt-5', block: { reason: 'removed' }, source: revoked.source },
    ])
    expect(entries[1].accountLabel).not.toContain('Studio')
    expect(candidates).toMatchObject([
      { name: 'GPT-5', accountLabel: expect.stringContaining('Studio · …4500 …212345678') },
      { name: 'Research GPT', accountLabel: expect.stringContaining('Lab') },
    ])
    expect(visible('212345678')).toMatchObject({ entries: [], candidates: [candidates[0]] })
    data.candidates.reverse()
    expect(visible().entries).toEqual(entries)
  })

  it('translates upgraded Billing, Integrations, Skills/MCP, and Models labels cleanly into zh-CN', () => {
    const tZh = i18n.getFixedT('zh-CN', 'settings')
    expect(tZh('Spent this month')).toBe('本月已消耗')
    expect(tZh('Plan left')).toBe('套餐余量')
    expect(tZh('Top-up credits')).toBe('充值余额')
    expect(tZh('Active members')).toBe('活跃成员')
    expect(tZh('Day by day')).toBe('每日消耗')
    expect(tZh('Usage breakdown by source')).toBe('按来源用量分布')
    expect(tZh('Connected subscription')).toBe('已连接订阅')
    expect(tZh('Overage protection')).toBe('超额用量保护')
    expect(tZh('Code & Issues')).toBe('代码与议题')
    expect(tZh('Uninstall')).toBe('卸载')
    expect(tZh('GitHub actions')).toBe('GitHub 操作')
    expect(tZh('Slack actions')).toBe('Slack 操作')
    expect(tZh('Linear actions')).toBe('Linear 操作')
    expect(tZh('Personal only')).toBe('仅个人可用')
    expect(tZh('Credential boundaries')).toBe('密钥与订阅归属边界')
    expect(tZh('Default agent')).toBe('默认 Agent')
    expect(tZh('Search models…')).toBe('搜索模型…')
  })

  it('omits duplicate Add MCP buttons in empty MCP states and shows Clear search only when filtered', () => {
    const t = i18n.getFixedT('en', 'settings')
    const noopMut = { isPending: false, mutate: vi.fn() }
    const clear = vi.fn()
    const emptyUnfiltered = renderMcpServers(
      t,
      false,
      [],
      [],
      false,
      clear,
      noopMut,
      noopMut,
      false,
      vi.fn(),
      vi.fn(),
      vi.fn(),
    )
    expect(collectStrings(emptyUnfiltered)).toContain('No MCP servers')
    expect(collectStrings(emptyUnfiltered)).not.toContain('Add MCP')
    expect(collectStrings(emptyUnfiltered)).not.toContain('Clear search')

    const emptyFiltered = renderMcpServers(
      t,
      false,
      [],
      [],
      true,
      clear,
      noopMut,
      noopMut,
      false,
      vi.fn(),
      vi.fn(),
      vi.fn(),
    )
    const filteredStrings = collectStrings(emptyFiltered)
    expect(filteredStrings).toContain('Clear search')
    expect(filteredStrings).not.toContain('Add MCP')
    const action = (emptyFiltered as ElementNode).props?.action as ElementNode | undefined
    ;(action?.props?.onClick as (() => void) | undefined)?.()
    expect(clear).toHaveBeenCalledTimes(1)
  })
})
