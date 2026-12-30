import { i18n } from '@mikka/i18n'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadRow } from '@mikka/client'
import { Button, Disclosure, DropdownMenu } from '@mikka/ui'

const recordedStateSetters: ReturnType<typeof vi.fn>[] = []
let stateOverrides: unknown[] = []

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
    i18n,
  }),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useEffect: vi.fn(),
    useState: <T>(initial: T | (() => T)) => {
      const value =
        stateOverrides.length > 0
          ? (stateOverrides.shift() as T)
          : typeof initial === 'function'
            ? (initial as () => T)()
            : initial
      const setter = vi.fn()
      recordedStateSetters.push(setter)
      return [value, setter] as const
    },
  }
})

import {
  buildRunningNowMenuItems,
  formatDurationMs,
  formatElapsedDuration,
  projectRunningThreads,
  RunningNowPill,
  type RunningThreadItem,
} from './RunningNowPill'
import {
  AgentLanesTrail,
  agentRoleLabel,
  agentStatusLabel,
  groupAgentLaneWaves,
  projectFactoryAgentsToLanes,
  summarizeAgentLanes,
  type AgentLaneWorker,
  type FactoryActivityAgent,
} from './AgentLanesTrail'
import {
  AwaySummaryCard,
  countAwaySummaryBuckets,
  projectAwaySummary,
  type AwaySummaryItem,
} from './AwaySummaryCard'
import { clampProgressFraction, formatStepProgress, ProgressRing, stepProgressFraction } from './ProgressRing'

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

const OPAQUE_UI_COMPONENTS = new Set<unknown>([Button, Disclosure, DropdownMenu])

function walkElements(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visit)
    return
  }
  const el = node as ElementNode
  visit(el)
  if (typeof el.type === 'function' && !OPAQUE_UI_COMPONENTS.has(el.type)) {
    walkElements((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (el.props?.trigger !== undefined) walkElements(el.props.trigger, visit)
  if (el.props?.trailing !== undefined) walkElements(el.props.trailing, visit)
  if (el.props?.children !== undefined) walkElements(el.props.children, visit)
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (typeof el.type === 'function' && !OPAQUE_UI_COMPONENTS.has(el.type)) {
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  const parts: string[] = []
  if (el.props?.trigger !== undefined) parts.push(collectText(el.props.trigger))
  if (el.props?.trailing !== undefined) parts.push(collectText(el.props.trailing))
  if (el.props?.children !== undefined) parts.push(collectText(el.props.children))
  return parts.join('')
}

function findElements(root: unknown, predicate: (el: ElementNode) => boolean): ElementNode[] {
  const matches: ElementNode[] = []
  walkElements(root, (el) => {
    if (predicate(el)) matches.push(el)
  })
  return matches
}

function clickButton(el: ElementNode | undefined) {
  const handler = el?.props?.onClick
  expect(typeof handler).toBe('function')
  if (typeof handler === 'function') (handler as () => void)()
}

function makeThreadRow(overrides: Partial<ThreadRow> = {}): ThreadRow {
  const id = crypto.randomUUID()
  return {
    directoryId: id,
    threadId: id,
    workStatus: 'done',
    title: 'Fix payment retry',
    botId: 'bot-1',
    state: 'idle',
    at: '2026-12-29T04:00:00Z',
    taskTitle: null,
    unread: false,
    pinned: false,
    issueId: null,
    identifier: null,
    ...overrides,
  }
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  recordedStateSetters.length = 0
  stateOverrides = []
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('RunningNowPill', () => {
  const NOW = Date.parse('2026-12-29T04:10:00Z')

  it('returns null when there are no active or needs-you threads', () => {
    const result = RunningNowPill({ items: [], onOpenThread: vi.fn(), now: NOW })
    expect(result).toBeNull()
  })

  it('prefers canonical working and needs-you states over conflicting conversation flags', () => {
    const rows: ThreadRow[] = [
      makeThreadRow({ threadId: 't-idle', title: 'Done work', state: 'idle', at: '2026-12-29T04:09:00Z' }),
      makeThreadRow({
        threadId: 't-fail',
        title: 'Failed work',
        state: 'idle',
        workStatus: 'blocked',
        at: '2026-12-29T04:08:00Z',
      }),
      makeThreadRow({
        threadId: 't-wait',
        title: 'Approve schema',
        factoryStage: 'spec',
        needsYouKind: 'spec_review',
        state: 'idle',
        workStatus: 'needs_you',
        at: '2026-12-29T04:07:00Z',
      }),
      makeThreadRow({
        threadId: 't-work-1',
        title: 'Older worker',
        state: 'idle',
        workStatus: 'working',
        at: '2026-12-29T04:05:00Z',
      }),
      makeThreadRow({
        threadId: 't-work-2',
        title: 'Newer worker',
        state: 'idle',
        workStatus: 'working',
        at: '2026-12-29T04:09:30Z',
      }),
    ]
    rows.push(
      makeThreadRow({ state: 'working', workStatus: 'archived' }),
      makeThreadRow({ state: 'waiting', workStatus: 'waiting' }),
    )
    const projected = projectRunningThreads(rows)
    expect(projected[2]).toMatchObject({ stage: 'spec', needsYouLabel: 'Review plan' })
    expect(projected[0].startedAt).toBeUndefined()
    expect(projected.map((item) => [item.threadId, item.status])).toEqual([
      ['t-work-2', 'working'],
      ['t-work-1', 'working'],
      ['t-wait', 'needs_you'],
    ])
  })

  it('formats elapsed durations cleanly across seconds, minutes, hours and invalid timestamps', () => {
    expect(formatDurationMs(45_000, 'en')).toBe('45s')
    expect(formatDurationMs(135_000, 'en')).toBe('2m 15s')
    expect(formatDurationMs(4_320_000, 'en')).toBe('1h 12m')
    expect(formatDurationMs(-5, 'en')).toBeUndefined()
    expect(formatElapsedDuration('2026-12-29T04:07:45Z', undefined, NOW, 'en')).toBe('2m 15s')
    expect(formatElapsedDuration('not-a-date', undefined, NOW, 'en')).toBeUndefined()
  })

  it('identifies incomplete counts and lets the reader explicitly retrieve the next page', () => {
    const onLoadMore = vi.fn()
    const tree = RunningNowPill({
      items: [
        { threadId: 'first', title: 'Design', status: 'working' },
        { threadId: 'second', title: 'QA', status: 'needs_you' },
      ],
      onOpenThread: vi.fn(),
      now: NOW,
      onLoadMore,
    })
    const menu = findElements(tree, (el) => el.type === DropdownMenu)[0]
    expect(menu.props?.label).toBe('Working · 1+ · 1+ need you')
    const entries = menu.props?.items as ReturnType<typeof buildRunningNowMenuItems>
    expect(entries.at(-1)).toMatchObject({ action: onLoadMore, label: 'Load more threads' })
    expect(onLoadMore).not.toHaveBeenCalled()
  })

  it('renders pulsing Working · 2 pill and popover items with stage, worker, steps, elapsed time and click navigation', () => {
    const onOpenThread = vi.fn()
    const onOpenInbox = vi.fn()
    const items: RunningThreadItem[] = [
      {
        threadId: 'thread-alpha',
        title: 'Refactor auth middleware',
        status: 'working',
        stage: 'implement',
        workerName: 'Implementer',
        completedSteps: 2,
        totalSteps: 4,
        startedAt: '2026-12-29T04:07:45Z',
      },
      {
        threadId: 'thread-beta',
        title: 'Audit Stripe headers',
        status: 'working',
        stage: 'review',
        workerName: 'Reviewer',
        completedSteps: 3,
        totalSteps: 4,
        startedAt: '2026-12-29T04:09:15Z',
      },
      {
        threadId: 'thread-gamma',
        title: 'Confirm rollout plan',
        status: 'needs_you',
        stage: 'spec',
        needsYouLabel: 'Review plan',
        startedAt: '2026-12-29T04:05:00Z',
      },
    ]

    const tree = RunningNowPill({
      items,
      activeThreadId: 'thread-alpha',
      onOpenThread,
      onOpenInbox,
      now: NOW,
    })
    expect(tree).not.toBeNull()
    expect(collectText(tree)).toContain('Working · 2')

    const dot = findElements(tree, (el) => el.props?.['data-slot'] === 'running-now-dot')
    expect(dot).toHaveLength(1)
    expect(dot[0].props?.['data-state']).toBe('working')

    const secondary = findElements(tree, (el) => el.props?.['data-slot'] === 'running-now-secondary')
    expect(secondary).toHaveLength(1)
    expect(collectText(secondary[0])).toContain('1 needs you')

    const menu = findElements(tree, (el) => el.type === DropdownMenu)[0]
    expect(menu).toBeDefined()
    expect(menu.props?.label).toBe('Working · 2 · 1 needs you')
    expect(menu.props?.title).toBe('Active threads')
    const menuItems = menu.props?.items as ReturnType<typeof buildRunningNowMenuItems>
    expect(menuItems.map((entry) => entry.kind ?? 'item')).toEqual([
      'group',
      'separator',
      'group',
      'separator',
      'item',
    ])

    const workingGroup = menuItems[0]
    expect(workingGroup.kind).toBe('group')
    if (workingGroup.kind !== 'group') throw new Error('Expected working group')
    expect(workingGroup.label).toBe('Working (2)')
    expect(workingGroup.items).toHaveLength(2)

    const firstRow = workingGroup.items[0]
    expect(firstRow.kind).toBeUndefined()
    if (firstRow.kind !== undefined) throw new Error('Expected thread item')
    const firstText = collectText(firstRow.label)
    expect(firstText).toContain('Refactor auth middleware')
    expect(firstText).toContain('Implement · Implementer · 2/4 · 2m 15s')
    expect(firstText).toContain('Open thread')
    expect(firstText).not.toMatch(/\bRuns?\b/)
    firstRow.action()
    expect(onOpenThread).toHaveBeenCalledWith('thread-alpha')

    const needsYouGroup = menuItems[2]
    expect(needsYouGroup.kind).toBe('group')
    if (needsYouGroup.kind !== 'group') throw new Error('Expected needs-you group')
    const respondRow = needsYouGroup.items[0]
    if (respondRow.kind !== undefined) throw new Error('Expected respond item')
    expect(collectText(respondRow.label)).toContain('Respond')
    expect(collectText(respondRow.label)).toContain('Review plan')
    respondRow.action()
    expect(onOpenThread).toHaveBeenCalledWith('thread-gamma')

    const inboxJump = menuItems[4]
    if (inboxJump.kind !== undefined) throw new Error('Expected inbox item')
    expect(inboxJump.label).toBe('Open Inbox')
    inboxJump.action()
    expect(onOpenInbox).toHaveBeenCalledTimes(1)
  })

  it('renders localized combined working and needs-you labels in zh-CN', async () => {
    await i18n.changeLanguage('zh-CN')
    const tree = RunningNowPill({
      items: [
        { threadId: 't-w1', title: '执行中线程', status: 'working', startedAt: '2026-12-29T04:08:00Z' },
        { threadId: 't-n1', title: '待确认 1', status: 'needs_you', startedAt: '2026-12-29T04:07:00Z' },
        { threadId: 't-n2', title: '待确认 2', status: 'needs_you', startedAt: '2026-12-29T04:06:00Z' },
      ],
      onOpenThread: vi.fn(),
      onOpenInbox: vi.fn(),
      now: NOW,
    })

    const secondary = findElements(tree, (el) => el.props?.['data-slot'] === 'running-now-secondary')
    expect(secondary).toHaveLength(1)
    expect(collectText(secondary[0])).toContain('2 个需要你')
    const menu = findElements(tree, (el) => el.type === DropdownMenu)[0]
    expect(menu.props?.label).toBe('执行中 · 1 · 2 个需要你')
  })

  it('renders quiet Needs you indicator in zh-CN when no thread is actively working', async () => {
    await i18n.changeLanguage('zh-CN')
    const onOpenThread = vi.fn()
    const tree = RunningNowPill({
      items: [
        {
          threadId: 'thread-wait-1',
          title: '确认发布方案',
          status: 'needs_you',
          stage: 'handoff',
          startedAt: '2026-12-29T04:08:00Z',
        },
      ],
      onOpenThread,
      onOpenInbox: vi.fn(),
      now: NOW,
    })

    expect(collectText(tree)).toContain('需要你 · 1')
    const pill = findElements(tree, (el) => el.props?.['data-slot'] === 'running-now-pill')[0]
    expect(pill.props?.['data-state']).toBe('needs_you')
  })
})

describe('AgentLanesTrail', () => {
  const NOW = Date.parse('2026-12-29T04:15:00Z')

  it('returns null when fewer than minWorkers sub-workers exist', () => {
    const single: AgentLaneWorker[] = [{ id: 'w-1', name: 'Triager', role: 'triage', status: 'completed' }]
    expect(AgentLanesTrail({ workers: [], now: NOW })).toBeNull()
    expect(AgentLanesTrail({ workers: single, now: NOW })).toBeNull()
    expect(AgentLanesTrail({ workers: single, minWorkers: 1, now: NOW })).not.toBeNull()
  })

  it('groups parallel and sequential workers into topological waves and guards against dependency cycles', () => {
    const workers: AgentLaneWorker[] = [
      { id: 'triage', name: 'Triager', role: 'triage', status: 'completed' },
      { id: 'plan', name: 'Planner', role: 'plan', status: 'completed', dependsOn: ['triage'] },
      { id: 'impl-ui', name: 'UI Worker', role: 'implement', status: 'working', dependsOn: ['plan'] },
      { id: 'impl-api', name: 'API Worker', role: 'implement', status: 'working', dependsOn: ['plan'] },
      {
        id: 'review',
        name: 'Reviewer',
        role: 'review',
        status: 'queued',
        dependsOn: ['impl-ui', 'impl-api'],
      },
    ]
    const waves = groupAgentLaneWaves(workers)
    expect(
      waves.map((w) => ({ wave: w.wave, parallel: w.parallel, ids: w.workers.map((x) => x.id) })),
    ).toEqual([
      { wave: 0, parallel: false, ids: ['triage'] },
      { wave: 1, parallel: false, ids: ['plan'] },
      { wave: 2, parallel: true, ids: ['impl-ui', 'impl-api'] },
      { wave: 3, parallel: false, ids: ['review'] },
    ])

    const cyclic: AgentLaneWorker[] = [
      { id: 'a', name: 'A', role: 'worker', status: 'working', dependsOn: ['b'] },
      { id: 'b', name: 'B', role: 'worker', status: 'working', dependsOn: ['a'] },
    ]
    const cyclicWaves = groupAgentLaneWaves(cyclic)
    expect(cyclicWaves.flatMap((w) => w.workers.map((x) => x.id))).toEqual(['a', 'b'])
  })

  it('renders summary, parallel lanes, handoff arrows, role badges, durations and invokes onSelectWorker', () => {
    const onSelectWorker = vi.fn()
    const workers: AgentLaneWorker[] = [
      {
        id: 'w-plan',
        name: 'Planner',
        role: 'plan',
        status: 'completed',
        summary: 'Drafted rollout spec',
        durationMs: 42_000,
      },
      {
        id: 'w-ui',
        name: 'Frontend Worker',
        role: 'implement',
        status: 'working',
        summary: 'Editing RunningNowPill.tsx',
        startedAt: '2026-12-29T04:13:00Z',
        dependsOn: ['w-plan'],
      },
      {
        id: 'w-test',
        name: 'Verifier',
        role: 'review',
        status: 'needs_you',
        summary: 'Waiting on visual check',
        durationMs: 75_000,
        dependsOn: ['w-plan'],
      },
      {
        id: 'w-fix',
        name: 'Hotfix Worker',
        role: 'fix',
        status: 'blocked',
        summary: 'Lint gate blocked',
        dependsOn: ['w-ui'],
      },
    ]

    expect(summarizeAgentLanes(workers)).toEqual({
      total: 4,
      active: 1,
      completed: 1,
      needsYou: 1,
      blocked: 1,
      queued: 0,
      cancelled: 0,
    })

    const tree = AgentLanesTrail({
      workers,
      selectedWorkerId: 'w-ui',
      onSelectWorker,
      defaultOpen: true,
      now: NOW,
    })
    expect(tree).not.toBeNull()
    const fullText = collectText(tree)
    expect(fullText).toContain('4 workers')
    expect(fullText).toContain('1 active')
    expect(fullText).toContain('1 needs you')
    expect(fullText).toContain('1 blocked')
    expect(fullText).toContain('Parallel')
    expect(fullText).toContain('Drafted rollout spec')
    expect(fullText).toContain('42s')
    expect(fullText).toContain('2m')
    expect(fullText).toContain('1m 15s')

    const parallelLists = findElements(tree, (el) => el.props?.['data-parallel'] === 'true')
    expect(parallelLists).toHaveLength(1)

    const handoffBadges = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lane-handoff')
    expect(handoffBadges).toHaveLength(3)

    const waveHandoffs = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lane-wave-handoff')
    expect(waveHandoffs).toHaveLength(2)

    const roleBadges = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-role-badge')
    expect(roleBadges.map((el) => el.props?.['data-role'])).toEqual(['plan', 'implement', 'review', 'fix'])

    const laneButtons = findElements(tree, (el) => el.type === Button)
    expect(laneButtons).toHaveLength(4)
    expect(laneButtons[1].props?.['aria-pressed']).toBe(true)
    expect(laneButtons[0].props?.['aria-pressed']).toBe(false)
    expect(laneButtons[0].props?.['aria-label']).toBeUndefined()
    const statusIcons = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lane-status')
    expect(statusIcons.map((el) => collectText(el))).toEqual([
      'Completed',
      'In progress',
      'Needs you',
      'Blocked',
    ])
    clickButton(laneButtons[2])
    expect(onSelectWorker).toHaveBeenCalledWith('w-test')
  })

  it('projects real FactoryActivityAgent records, formats harnesses, and localizes roles/statuses in zh-CN', async () => {
    await i18n.changeLanguage('zh-CN')
    const agents: FactoryActivityAgent[] = [
      {
        attemptId: 'att-1',
        runId: 'exec-1',
        candidateId: null,
        stage: 'spec',
        role: 'plan',
        title: null,
        revisionOf: null,
        artifactIds: [],
        plan: null,
        status: 'passed',
        createdAt: '2026-12-29T04:00:00Z',
        startedAt: '2026-12-29T04:00:00Z',
        endedAt: '2026-12-29T04:01:00Z',
        agentId: 'ag-1',
        name: '   ',
        harness: 'claude_code',
        model: null,
        machine: null,
      },
      {
        attemptId: 'att-2',
        runId: 'exec-2',
        candidateId: null,
        stage: 'implement',
        role: 'implement',
        title: null,
        revisionOf: 'att-1',
        artifactIds: [],
        plan: null,
        status: 'running',
        createdAt: '2026-12-29T04:01:00Z',
        startedAt: '2026-12-29T04:01:00Z',
        endedAt: null,
        agentId: 'ag-2',
        name: ' 代码实现员 ',
        harness: 'codex',
        model: null,
        machine: null,
      },
    ]

    const intervals = projectFactoryAgentsToLanes([
      { ...agents[0], status: 'succeeded' },
      { ...agents[1], revisionOf: null },
      { ...agents[1], revisionOf: null, attemptId: 'overlap', startedAt: '2026-12-29T04:02:00Z' },
      { ...agents[1], revisionOf: null, attemptId: 'unknown', startedAt: null, status: 'queued' },
      { ...agents[1], revisionOf: null, attemptId: 'cancelled', status: 'cancelled' },
    ])
    expect(intervals[0].status).toBe('completed')
    expect(intervals[3].startedAt).toBeNull()
    expect(intervals[4].status).toBe('cancelled')
    expect(groupAgentLaneWaves(intervals).map((w) => [w.parallel, w.workers.map((i) => i.id)])).toEqual([
      [false, ['att-1']],
      [true, ['att-2', 'overlap']],
      [false, ['unknown']],
      [false, ['cancelled']],
    ])
    const projected = projectFactoryAgentsToLanes(agents)
    expect(projected).toMatchObject([
      { id: 'att-1', name: '规划员', role: 'plan', status: 'completed', summary: 'Claude Code' },
      {
        id: 'att-2',
        name: '代码实现员',
        role: 'implement',
        status: 'working',
        summary: 'Codex',
        dependsOn: ['att-1'],
      },
    ])
    expect(agentRoleLabel('review', 'zh-CN')).toBe('审阅员')
    expect(agentStatusLabel('needs_you', 'zh-CN')).toBe('需要你')

    const tree = AgentLanesTrail({ workers: projected, now: NOW })
    expect(collectText(tree)).toContain('2 个协作者')
    expect(collectText(tree)).toContain('1 个执行中')
  })
})

describe('AwaySummaryCard', () => {
  it('returns null when empty or dismissed', () => {
    expect(AwaySummaryCard({ items: [], onOpenThread: vi.fn() })).toBeNull()
    expect(
      AwaySummaryCard({
        items: [{ id: '1', threadId: 't1', title: 'Shipped PR', bucket: 'completed' }],
        dismissed: true,
        onOpenThread: vi.fn(),
      }),
    ).toBeNull()
  })

  it('projects unread completed, needs_you and blocked threads with bot scoping and priority ordering', () => {
    const rows: ThreadRow[] = [
      makeThreadRow({
        threadId: 't-read',
        title: 'Already read',
        state: 'idle',
        unread: false,
        botId: 'bot-1',
      }),
      makeThreadRow({
        threadId: 't-working',
        title: 'Still active',
        state: 'idle',
        workStatus: 'working',
        unread: true,
        botId: 'bot-1',
      }),
      makeThreadRow({
        threadId: 't-done',
        title: 'Docs updated',
        state: 'idle',
        unread: true,
        botId: 'bot-1',
        at: '2026-12-29T04:04:00Z',
        identifier: 'MIK-12',
      }),
      makeThreadRow({
        threadId: 't-blocked',
        title: 'Migration failed',
        state: 'idle',
        workStatus: 'blocked',
        unread: true,
        botId: 'bot-2',
        at: '2026-12-29T04:05:00Z',
      }),
      makeThreadRow({
        threadId: 't-need',
        title: 'Approve PR #68',
        state: 'idle',
        workStatus: 'needs_you',
        unread: true,
        botId: 'bot-1',
        at: '2026-12-29T04:03:00Z',
      }),
    ]

    rows.push(
      makeThreadRow({ unread: true, workStatus: 'waiting' }),
      makeThreadRow({ unread: true, workStatus: 'archived' }),
      makeThreadRow({ unread: true, workStatus: 'done', factoryStage: 'cancelled' }),
    )
    const workspaceAll = projectAwaySummary(rows, { botId: null, language: 'en' })
    expect(workspaceAll.counts).toEqual({ completed: 1, needs_you: 1, blocked: 1 })
    expect(workspaceAll.items.map((item) => [item.threadId, item.bucket])).toEqual([
      ['t-need', 'needs_you'],
      ['t-blocked', 'blocked'],
      ['t-done', 'completed'],
    ])
    expect(workspaceAll.signature).toContain('t-need:needs_you')

    const bot1Only = projectAwaySummary(rows, { botId: 'bot-1', language: 'en' })
    expect(bot1Only.counts).toEqual({ completed: 1, needs_you: 1, blocked: 0 })
    expect(bot1Only.items.map((item) => item.threadId)).toEqual(['t-need', 't-done'])
  })

  it('puts Dismiss in Disclosure header trailing slot (full-width panel) and deduplicates Inbox CTA when >1 needs_you items exist', () => {
    const onOpenThread = vi.fn()
    const onOpenInbox = vi.fn()
    const onDismiss = vi.fn()
    const items: AwaySummaryItem[] = [
      {
        id: 'a1',
        threadId: 't-inbox',
        title: 'Confirm release window',
        bucket: 'needs_you',
        actionKind: 'inbox',
      },
      { id: 'a2', threadId: 't-wait', title: 'Review API contract', bucket: 'needs_you', detail: 'PR #71' },
      {
        id: 'a3',
        threadId: 't-block',
        title: 'E2E migration check',
        bucket: 'blocked',
        detail: 'Execution failed',
      },
      { id: 'a4', threadId: 't-done', title: 'Cleanup stale tokens', bucket: 'completed', detail: 'Merged' },
    ]

    expect(countAwaySummaryBuckets(items)).toEqual({ completed: 1, needs_you: 2, blocked: 1 })

    const tree = AwaySummaryCard({
      items,
      onOpenThread,
      onOpenInbox,
      onDismiss,
      maxVisible: 3,
    })
    expect(tree).not.toBeNull()
    const text = collectText(tree)
    expect(text).toContain('While you were away')
    expect(text).toContain('Completed · 1')
    expect(text).toContain('Needs you · 2')
    expect(text).toContain('Blocked · 1')
    expect(text).toContain('1 more')
    expect(text).toContain('Review in Inbox')
    expect(text).toContain('Dismiss')

    // Disclosure is the direct child of section (no outer right-gutter flex wrapper) and keeps Dismiss strictly as a sibling via trailing
    const section = tree as ElementNode
    const disclosure = section.props?.children as ElementNode
    expect(disclosure.type).toBe(Disclosure)
    expect(findElements(disclosure.props?.trigger, (el) => el.type === Button)).toHaveLength(0)
    const trailingDismiss = findElements(
      disclosure.props?.trailing,
      (el) => el.type === Button && el.props?.['aria-label'] === 'Dismiss',
    )
    expect(trailingDismiss).toHaveLength(1)

    // Verify Disclosure itself renders collapsible-header (trigger + sibling trailing) above full-width collapsible-panel
    const renderedDisclosure = Disclosure(
      disclosure.props as Parameters<typeof Disclosure>[0],
    ) as unknown as ElementNode
    const collapsibleChildren = renderedDisclosure.props?.children as ElementNode[]
    expect(collapsibleChildren).toHaveLength(2)
    expect(collapsibleChildren[0].props?.['data-slot']).toBe('collapsible-header')
    expect(collapsibleChildren[1].props?.['data-slot']).toBe('collapsible-panel')
    const headerChildren = collapsibleChildren[0].props?.children as ElementNode[]
    expect(headerChildren).toHaveLength(2)
    const headerTrigger = headerChildren[0].props?.children as ElementNode
    expect(headerTrigger.props?.['data-slot']).toBe('collapsible-trigger')
    expect(findElements(headerTrigger.props?.children, (el) => el.type === Button)).toHaveLength(0)
    const headerTrailing = headerChildren[1]
    expect(headerTrailing.props?.['data-slot']).toBe('collapsible-trailing')
    expect(findElements(headerTrailing, (el) => el.type === Button)).toHaveLength(1)

    const rows = findElements(tree, (el) => el.props?.['data-slot'] === 'away-summary-row')
    expect(rows).toHaveLength(3)

    const inboxRowButtons = findElements(rows[0], (el) => el.type === Button)
    expect(inboxRowButtons).toHaveLength(1)
    expect(inboxRowButtons[0].props?.['aria-label']).toBeUndefined()
    expect(collectText(inboxRowButtons[0])).toContain('Needs you')
    expect(collectText(inboxRowButtons[0])).toContain('Confirm release window')
    expect(collectText(inboxRowButtons[0])).toContain('Respond')
    clickButton(inboxRowButtons[0])
    expect(onOpenInbox).toHaveBeenCalledTimes(1)

    // When >1 needs_you items exist, per-row Inbox buttons are omitted in favor of inline Respond + single footer Review in Inbox
    const waitRowButtons = findElements(rows[1], (el) => el.type === Button)
    expect(waitRowButtons).toHaveLength(1)
    expect(collectText(waitRowButtons[0])).toContain('Respond')
    clickButton(waitRowButtons[0])
    expect(onOpenThread).toHaveBeenCalledWith('t-wait')

    const footer = findElements(tree, (el) => el.props?.['data-slot'] === 'away-summary-footer')[0]
    expect(footer).toBeDefined()
    const footerInboxBtn = findElements(footer, (el) => el.type === Button)[0]
    expect(collectText(footerInboxBtn)).toContain('Review in Inbox')
    clickButton(footerInboxBtn)
    expect(onOpenInbox).toHaveBeenCalledTimes(2)

    clickButton(trailingDismiss[0])
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(recordedStateSetters[0]).toHaveBeenCalledWith(true)
  })

  it('keeps concise per-row Inbox CTA and drops redundant footer Review in Inbox when 1 needs_you row is visible', () => {
    const onOpenThread = vi.fn()
    const onOpenInbox = vi.fn()
    const items: AwaySummaryItem[] = [
      {
        id: 'n1',
        threadId: 't-wait',
        title: 'Approve rollout checklist',
        bucket: 'needs_you',
        detail: 'PR #68',
      },
      {
        id: 'b1',
        threadId: 't-block',
        title: 'Migration check',
        bucket: 'blocked',
        detail: 'Execution failed',
      },
      { id: 'c1', threadId: 't-done', title: 'Docs updated', bucket: 'completed', detail: 'Merged' },
    ]

    const tree = AwaySummaryCard({
      items,
      onOpenThread,
      onOpenInbox,
    })
    expect(tree).not.toBeNull()
    expect(collectText(tree)).not.toContain('Review in Inbox')
    expect(findElements(tree, (el) => el.props?.['data-slot'] === 'away-summary-footer')).toHaveLength(0)

    const rows = findElements(tree, (el) => el.props?.['data-slot'] === 'away-summary-row')
    const waitRowButtons = findElements(rows[0], (el) => el.type === Button)
    expect(waitRowButtons).toHaveLength(2)
    clickButton(waitRowButtons[0])
    expect(onOpenThread).toHaveBeenCalledWith('t-wait')
    expect(waitRowButtons[1].props?.['aria-label']).toBe('Open Inbox')
    expect(collectText(waitRowButtons[1])).toBe('Inbox')
    clickButton(waitRowButtons[1])
    expect(onOpenInbox).toHaveBeenCalledTimes(1)
  })

  it('localizes AwaySummaryCard cleanly in zh-CN and omits zero-count buckets', async () => {
    await i18n.changeLanguage('zh-CN')
    const tree = AwaySummaryCard({
      items: [{ id: 'done-1', threadId: 't-done', title: '已完成重构', bucket: 'completed' }],
      onOpenThread: vi.fn(),
    })
    const text = collectText(tree)
    expect(text).toContain('离开期间动态')
    expect(text).toContain('已完成 · 1')
    expect(text).toContain('忽略')
    expect(findElements(tree, (el) => el.props?.['data-slot'] === 'away-count-needs-you')).toHaveLength(0)
    expect(findElements(tree, (el) => el.props?.['data-slot'] === 'away-count-blocked')).toHaveLength(0)
  })

  it('renders clean icon-only Dismiss, hairline body, filled blue pie ring for completed, and amber waiting ring for needs_you', () => {
    const tree = AwaySummaryCard({
      items: [
        { id: 'n1', threadId: 't-need', title: 'Review schema diff', bucket: 'needs_you', detail: 'PR #74' },
        { id: 'c1', threadId: 't-done', title: 'Merged metrics fix', bucket: 'completed', detail: 'Merged' },
      ],
      onOpenThread: vi.fn(),
      onOpenInbox: vi.fn(),
      onDismiss: vi.fn(),
    })
    expect(tree).not.toBeNull()
    const section = tree as ElementNode
    expect(String(section.props?.className)).toContain('shadow-xs')

    const disclosure = section.props?.children as ElementNode
    const dismissButtons = findElements(
      disclosure.props?.trailing,
      (el) => el.type === Button && el.props?.['aria-label'] === 'Dismiss',
    )
    expect(dismissButtons).toHaveLength(1)
    expect(dismissButtons[0].props?.variant).toBe('icon')

    const rings = findElements(tree, (el) => el.props?.['data-slot'] === 'progress-ring')
    expect(rings.map((ring) => [ring.props?.['data-mode'], ring.props?.['data-tone']])).toEqual([
      ['waiting', 'attention'],
      ['pie', 'working'],
    ])
    expect(rings[1].props?.['data-progress']).toBe('1.00')
  })
})

describe('ProgressRing and craft visual hierarchy', () => {
  const NOW = Date.parse('2026-12-29T04:15:00Z')

  it('clamps step fractions and renders pie, spinning, waiting, and dashed 14px SVG rings', () => {
    expect(clampProgressFraction(-0.5)).toBe(0)
    expect(clampProgressFraction(1.4)).toBe(1)
    expect(clampProgressFraction(Number.NaN)).toBe(0)
    expect(stepProgressFraction(2, 4)).toBe(0.5)
    expect(stepProgressFraction(6, 4)).toBe(1)
    expect(stepProgressFraction(1, 0)).toBeUndefined()
    expect(formatStepProgress(2, 4)).toBe('2/4')

    const pieHalf = ProgressRing({ value: 0.5, tone: 'working' }) as unknown as ElementNode
    expect(pieHalf.props?.['data-mode']).toBe('pie')
    expect(pieHalf.props?.['data-tone']).toBe('working')
    expect(pieHalf.props?.['data-progress']).toBe('0.50')
    expect(findElements(pieHalf, (el) => el.type === 'circle')).toHaveLength(2)

    const pieZero = ProgressRing({ value: 0, tone: 'working' }) as unknown as ElementNode
    expect(findElements(pieZero, (el) => el.type === 'circle')).toHaveLength(1)

    const spinning = ProgressRing({ mode: 'spinning', tone: 'working' }) as unknown as ElementNode
    expect(spinning.props?.['data-mode']).toBe('spinning')
    expect(findElements(spinning, (el) => el.type === 'path')).toHaveLength(1)

    const waiting = ProgressRing({ mode: 'waiting', tone: 'attention' }) as unknown as ElementNode
    expect(waiting.props?.['data-mode']).toBe('waiting')
    expect(findElements(waiting, (el) => el.type === 'circle')).toHaveLength(3)

    const dashed = ProgressRing({ mode: 'dashed', tone: 'muted' }) as unknown as ElementNode
    expect(dashed.props?.['data-mode']).toBe('dashed')
  })

  it('renders pie ProgressRing in RunningNowPill popover rows with step counts and spinning/waiting fallbacks without step counts', () => {
    const items = buildRunningNowMenuItems(
      [
        {
          threadId: 't-steps',
          title: 'Build step ring',
          status: 'working',
          completedSteps: 2,
          totalSteps: 4,
          startedAt: '2026-12-29T04:12:00Z',
        },
        {
          threadId: 't-spin',
          title: 'Run live check',
          status: 'working',
          startedAt: '2026-12-29T04:13:00Z',
        },
        {
          threadId: 't-wait',
          title: 'Confirm merge',
          status: 'needs_you',
          startedAt: '2026-12-29T04:10:00Z',
        },
      ],
      { onOpenThread: vi.fn(), now: NOW, language: 'en' },
    )
    const workingGroup = items[0]
    const needsGroup = items[2]
    if (workingGroup.kind !== 'group' || needsGroup.kind !== 'group') throw new Error('Expected groups')
    const stepRow = workingGroup.items[0]
    const spinRow = workingGroup.items[1]
    const waitRow = needsGroup.items[0]
    if (stepRow.kind !== undefined || spinRow.kind !== undefined || waitRow.kind !== undefined)
      throw new Error('Expected items')

    const stepRing = findElements(stepRow.icon, (el) => el.props?.['data-slot'] === 'progress-ring')[0]
    expect(stepRing.props?.['data-mode']).toBe('pie')
    expect(stepRing.props?.['data-progress']).toBe('0.50')

    const spinRing = findElements(spinRow.icon, (el) => el.props?.['data-slot'] === 'progress-ring')[0]
    expect(spinRing.props?.['data-mode']).toBe('spinning')

    const waitRing = findElements(waitRow.icon, (el) => el.props?.['data-slot'] === 'progress-ring')[0]
    expect(waitRing.props?.['data-mode']).toBe('waiting')
    expect(waitRing.props?.['data-tone']).toBe('attention')
  })

  it('renders AgentLanesTrail header pie ring, filled blue check circle, per-worker pie steps, and soft amber Needs you pill', () => {
    const tree = AgentLanesTrail({
      workers: [
        { id: 'w1', name: 'Spec writer', role: 'plan', status: 'completed', durationMs: 30_000 },
        {
          id: 'w2',
          name: 'UI author',
          role: 'implement',
          status: 'working',
          completedSteps: 2,
          totalSteps: 4,
          dependsOn: ['w1'],
        },
        {
          id: 'w3',
          name: 'Verifier',
          role: 'review',
          status: 'needs_you',
          dependsOn: ['w1'],
        },
      ],
      defaultOpen: true,
      now: NOW,
    })
    expect(tree).not.toBeNull()

    const headerProgress = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lanes-progress')
    expect(headerProgress).toHaveLength(1)
    expect(collectText(headerProgress[0])).toBe('1/3')

    const checkCircles = findElements(tree, (el) => el.props?.className === 'agent-lane-check-circle')
    expect(checkCircles).toHaveLength(1)

    const workerSteps = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lane-steps')
    expect(workerSteps).toHaveLength(1)
    expect(collectText(workerSteps[0])).toBe('2/4')

    const needsPills = findElements(tree, (el) => el.props?.['data-slot'] === 'agent-lane-needs-pill')
    expect(needsPills).toHaveLength(1)
    expect(collectText(needsPills[0])).toBe('Needs you')

    const rings = findElements(tree, (el) => el.props?.['data-slot'] === 'progress-ring')
    expect(rings.map((ring) => [ring.props?.['data-mode'], ring.props?.['data-tone']])).toEqual([
      ['pie', 'attention'],
      ['pie', 'working'],
      ['waiting', 'attention'],
    ])
  })
})
