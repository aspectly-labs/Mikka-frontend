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

  it('projects only working and waiting threads from directory rows with working first', () => {
    const rows: ThreadRow[] = [
      makeThreadRow({ threadId: 't-idle', title: 'Done work', state: 'idle', at: '2026-12-29T04:09:00Z' }),
      makeThreadRow({
        threadId: 't-fail',
        title: 'Failed work',
        state: 'failed',
        at: '2026-12-29T04:08:00Z',
      }),
      makeThreadRow({
        threadId: 't-wait',
        title: 'Approve schema',
        state: 'waiting',
        at: '2026-12-29T04:07:00Z',
      }),
      makeThreadRow({
        threadId: 't-work-1',
        title: 'Older worker',
        state: 'working',
        at: '2026-12-29T04:05:00Z',
      }),
      makeThreadRow({
        threadId: 't-work-2',
        title: 'Newer worker',
        state: 'working',
        at: '2026-12-29T04:09:30Z',
      }),
    ]
    const projected = projectRunningThreads(rows)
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
    expect(collectText(secondary[0])).toContain('1')

    const menu = findElements(tree, (el) => el.type === DropdownMenu)[0]
    expect(menu).toBeDefined()
    expect(menu.props?.label).toBe('Working · 2 · Needs you · 1')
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
        state: 'working',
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
        state: 'failed',
        unread: true,
        botId: 'bot-2',
        at: '2026-12-29T04:05:00Z',
      }),
      makeThreadRow({
        threadId: 't-need',
        title: 'Approve PR #68',
        state: 'waiting',
        unread: true,
        botId: 'bot-1',
        at: '2026-12-29T04:03:00Z',
      }),
    ]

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

  it('renders bucket counts, jump actions for thread and Inbox, overflow count, and Dismiss handler', () => {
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

    const rows = findElements(tree, (el) => el.props?.['data-slot'] === 'away-summary-row')
    expect(rows).toHaveLength(3)

    const inboxRowBtn = findElements(rows[0], (el) => el.type === Button)[0]
    expect(inboxRowBtn.props?.['aria-label']).toBeUndefined()
    expect(collectText(inboxRowBtn)).toContain('Needs you')
    expect(collectText(inboxRowBtn)).toContain('Confirm release window')
    clickButton(inboxRowBtn)
    expect(onOpenInbox).toHaveBeenCalledTimes(1)

    const waitRowButtons = findElements(rows[1], (el) => el.type === Button)
    expect(waitRowButtons).toHaveLength(2)
    clickButton(waitRowButtons[0])
    expect(onOpenThread).toHaveBeenCalledWith('t-wait')
    clickButton(waitRowButtons[1])
    expect(onOpenInbox).toHaveBeenCalledTimes(2)

    const dismissButton = findElements(
      tree,
      (el) => el.type === Button && el.props?.['aria-label'] === 'Dismiss',
    )[0]
    expect(dismissButton).toBeDefined()
    clickButton(dismissButton)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(recordedStateSetters[0]).toHaveBeenCalledWith(true)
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
})
