import { i18n } from '@mikka/i18n'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { IssueThread, Schedule, TaskPresentationView } from '@mikka/client'

// These tests invoke badge components directly outside a React renderer.
vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(null, ns ?? null),
    i18n,
  }),
}))
import { Button, DropdownMenu, Switch } from '@mikka/ui'
import { AutomationsTable, formatAutomationTrigger, formatRelativeTimestamp } from './AutomationsTable'
import { automationTarget } from './AutomationTriggerModel'
import {
  AutomationStatusBadge,
  OccurrenceStatusBadge,
  TaskFactoryStageBadge,
  TaskPriorityBadge,
  canSaveTaskTitle,
  describeTaskFactoryStage,
  filterAutomations,
  filterTasks,
  isTaskTitleDirty,
  normalizeTaskPriority,
  occurrenceStatusMeta,
  priorityFilterLabel,
  resolveTaskState,
  summarizeIssueThread,
  taskPriorityLabel,
  type StateOption,
  type TaskListRow,
} from './Planning'
import {
  buildAutomationUpdateDefinition,
  canEditAutomationPrompt,
  occurrenceReceipt,
  formatAutomationTiming,
  formatOccurrenceDuration,
  formatShortTimestamp,
  getAutomationPrompt,
} from './schedule'

describe('automation target', () => {
  const main = { id: 'main', name: 'Checkout', repositoryKeys: [] }
  const review = { ...main, id: 'review' }
  const coordinator = { id: 'coordinator', name: 'Agent' }
  const factory = { id: 'qa', name: 'Agent', environmentId: review.id }
  const envs = [main, review]

  it('keeps both ids pinned when names match or positions change', () => {
    for (const bots of [
      [factory, coordinator],
      [coordinator, factory],
    ]) {
      expect(automationTarget(bots, envs, factory, main.id)).toEqual({
        bot: factory,
        environmentId: review.id,
        available: true,
      })
      expect(automationTarget(bots, envs).bot).toBeUndefined()
    }
  })

  it('blocks removed or rebound targets without picking a replacement', () => {
    expect(automationTarget([coordinator], envs, factory).bot).toBeUndefined()
    expect(automationTarget([{ ...factory, environmentId: main.id }], envs, factory).bot).toBeUndefined()
    expect(automationTarget([factory], [main], factory).available).toBe(false)
  })

  it('keeps an explicit environment for an unbound Bot and checks its availability', () => {
    const bots = [{ ...coordinator, environmentId: null }]
    expect(automationTarget(bots, envs, coordinator)).toEqual({
      bot: bots[0],
      environmentId: undefined,
      available: true,
    })
    expect(automationTarget(bots, envs, coordinator, main.id)).toEqual({
      bot: bots[0],
      environmentId: main.id,
      available: true,
    })
    expect(automationTarget(bots, [review], coordinator, main.id).available).toBe(false)
  })
})

type ElementNode = {
  type: unknown
  props?: Record<string, unknown>
}

const OPAQUE_COMPONENTS = new Set<unknown>([Button, DropdownMenu, Switch])

function walkTree(node: unknown, visit: (el: ElementNode) => void) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkTree(child, visit)
    return
  }
  const el = node as ElementNode
  if (OPAQUE_COMPONENTS.has(el.type)) {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
    return
  }
  if (typeof el.type === 'function') {
    walkTree((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}), visit)
    return
  }
  if (typeof el.type === 'string') {
    visit(el)
    if (el.props?.children !== undefined) walkTree(el.props.children, visit)
  }
}

function collectText(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (!node || typeof node !== 'object') return ''
  if (Array.isArray(node)) return node.map(collectText).join('')
  const el = node as ElementNode
  if (OPAQUE_COMPONENTS.has(el.type)) return collectText(el.props?.children)
  if (typeof el.type === 'function') {
    return collectText((el.type as (props: Record<string, unknown>) => unknown)(el.props ?? {}))
  }
  return collectText(el.props?.children)
}

function makeTask(overrides: Partial<TaskListRow> = {}): TaskListRow {
  return {
    id: crypto.randomUUID(),
    title: '实现任务筛选',
    status: 'todo',
    stateId: null,
    issuedIdentifier: 'DEV-101',
    priority: 'normal',
    revision: 1,
    canSteer: true,
    ...overrides,
  }
}

function makeSchedule(overrides: Partial<Schedule> = {}): Schedule {
  return {
    id: crypto.randomUUID(),
    version: 1,
    owner_id: 'user-1',
    status: 'active',
    next_at: null,
    definition: {
      title: '每日发布巡检',
      timezone: 'Asia/Shanghai',
      timing: { kind: 'manual' },
      task: {
        kind: 'dispatch_task',
        botId: null,
        prompt: '检查最近 24 小时的构建失败并汇总',
      },
      eachRun: 'new_task',
      misfire: 'skip',
      maxLatenessMinutes: 60,
    },
    ...overrides,
  }
}

function makeThread(overrides: Partial<IssueThread> = {}): IssueThread {
  const id = crypto.randomUUID()
  return {
    id,
    threadId: crypto.randomUUID(),
    latestRunId: id,
    status: 'running',
    stopping: false,
    createdAt: '2026-12-25T10:00:00Z',
    ownedByCurrentUser: true,
    ownerName: 'Alex',
    detail: {
      name: '修复移动端抽屉溢出',
      agentName: 'Codex',
      harness: 'codex',
      summary: null,
      botId: null,
    },
    question: null,
    continuation: null,
    ...overrides,
  }
}

beforeAll(async () => {
  await i18n.changeLanguage('zh-CN')
})
describe('Tasks L2 filtering & state resolution', () => {
  it('filters tasks by search query (title & identifier), status category, and priority', () => {
    const tasks = [
      makeTask({ issuedIdentifier: 'DEV-1', title: '修复登录跳转', status: 'doing', priority: 'urgent' }),
      makeTask({ issuedIdentifier: 'DEV-2', title: '升级自动化历史', status: 'review', priority: 'high' }),
      makeTask({ issuedIdentifier: 'OPS-9', title: '清理过期镜像', status: 'done', priority: undefined }),
      makeTask({ issuedIdentifier: 'DEV-3', title: '补充文档', status: 'backlog', priority: 'low' }),
    ]

    expect(filterTasks(tasks, { search: '', status: 'all', priority: 'all' })).toHaveLength(4)
    expect(
      filterTasks(tasks, { search: 'dev-2', status: 'all', priority: 'all' }).map((t) => t.title),
    ).toEqual(['升级自动化历史'])
    expect(filterTasks(tasks, { search: '  登录 ', status: 'doing', priority: 'urgent' })).toHaveLength(1)
    expect(
      filterTasks(tasks, { search: '', status: 'all', priority: 'normal' }).map((t) => t.issuedIdentifier),
    ).toEqual(['OPS-9'])
    expect(filterTasks(tasks, { search: '', status: 'review', priority: 'urgent' })).toHaveLength(0)
  })

  it('normalizes missing priorities to normal and returns accurate labels', () => {
    expect(normalizeTaskPriority(undefined)).toBe('normal')
    expect(normalizeTaskPriority(null)).toBe('normal')
    expect(normalizeTaskPriority('urgent')).toBe('urgent')
    expect(taskPriorityLabel('urgent')).toBe('紧急')
    expect(taskPriorityLabel('high')).toBe('高')
    expect(taskPriorityLabel(undefined)).toBe('中')
    expect(taskPriorityLabel('low')).toBe('低')
    expect(priorityFilterLabel('all')).toBe('全部优先级')
    expect(priorityFilterLabel('high')).toBe('高')
  })

  it('resolves explicit stateId first and falls back to category default state', () => {
    const options: StateOption[] = [
      { id: 'st-todo', label: '待办', status: 'todo', default: true },
      { id: 'st-doing-default', label: '进行中', status: 'doing', default: true },
      { id: 'st-doing-custom', label: '联调中', status: 'doing', default: false },
    ]
    expect(resolveTaskState(options, 'st-doing-custom', 'doing')?.label).toBe('联调中')
    expect(resolveTaskState(options, null, 'doing')?.label).toBe('进行中')
    expect(resolveTaskState(options, null, 'done')).toBeUndefined()
  })
})

describe('TaskDetail L3 honest title edit, Warp Factory badge & linked threads', () => {
  it('computes dirty and savable title-only draft states accurately', () => {
    expect(isTaskTitleDirty('原始标题', ' 原始标题 ')).toBe(false)
    expect(canSaveTaskTitle('原始标题', '原始标题')).toBe(false)
    expect(canSaveTaskTitle('原始标题', '   ')).toBe(false)
    expect(canSaveTaskTitle('原始标题', '新标题')).toBe(true)
    expect(canSaveTaskTitle('原始标题', '  新标题  ')).toBe(true)
  })

  it('describes live Warp Factory stage badges with honest unlinked/error fallbacks', () => {
    expect(describeTaskFactoryStage(undefined, true, false)).toEqual({
      label: '工厂状态加载中…',
      tone: 'muted',
      linked: false,
    })
    expect(describeTaskFactoryStage(undefined, false, true)).toEqual({
      label: '暂未获取工厂状态',
      tone: 'muted',
      linked: false,
    })
    expect(describeTaskFactoryStage(null, false, false)).toEqual({
      label: '未关联工厂',
      tone: 'muted',
      linked: false,
    })

    const activeView: TaskPresentationView = {
      version: 1,
      state: 'running',
      group: 'running',
      factoryStage: 'implement',
      workStatus: 'working',
    }
    expect(describeTaskFactoryStage(activeView, false, false)).toEqual({
      label: '实现中',
      tone: 'working',
      linked: true,
    })

    const specReviewView: TaskPresentationView = {
      version: 1,
      state: 'waiting',
      group: 'pending',
      factoryStage: 'spec',
      needsAction: 'spec_review',
    }
    expect(describeTaskFactoryStage(specReviewView, false, false)).toEqual({
      label: '方案 · 方案待审',
      tone: 'attention',
      linked: true,
    })

    const failedView: TaskPresentationView = {
      version: 1,
      state: 'failed',
      group: 'pending',
      factoryStage: 'review',
      needsAction: 'failed',
    }
    expect(describeTaskFactoryStage(failedView, false, false)).toEqual({
      label: '审阅 · 执行失败',
      tone: 'destructive',
      linked: true,
    })

    const completedView: TaskPresentationView = {
      version: 1,
      state: 'done',
      group: 'done',
      factoryStage: 'completed',
      completion: 'merged',
    }
    expect(describeTaskFactoryStage(completedView, false, false)).toEqual({
      label: '完成 · 已合并',
      tone: 'success',
      linked: true,
    })
  })

  it('summarizes owned and teammate linked WorkThreads while honoring R-62 privacy', () => {
    const owned = makeThread({
      status: 'running',
      continuation: { id: crypto.randomUUID(), status: 'succeeded', stopping: false },
    })
    const ownedSummary = summarizeIssueThread(owned)
    expect(ownedSummary.title).toBe('修复移动端抽屉溢出')
    expect(ownedSummary.statusLabel).toBe('已完成')
    expect(ownedSummary.tone).toBe('success')
    expect(ownedSummary.view).toBe('thread:' + owned.threadId)
    expect(ownedSummary.view).not.toBe('thread:' + owned.id)

    const waiting = makeThread({ threadId: null, status: 'paused', question: 'waiting' })
    const waitingSummary = summarizeIssueThread(waiting)
    expect(waitingSummary.statusLabel).toBe('等待回应')
    expect(waitingSummary.tone).toBe('attention')
    expect(waitingSummary.view).toBeNull()

    const teammate = makeThread({
      ownedByCurrentUser: false,
      ownerName: '林青',
      detail: null,
      status: 'running',
    })
    const teammateSummary = summarizeIssueThread(teammate)
    expect(teammateSummary.title).toBe('林青 的线程')
    expect(teammateSummary.view).toBeNull()
  })
})

describe('Automations L2/L3 filtering, lossless definition updates & history helpers', () => {
  it('filters automations by status/search, hides deleted rows, and sorts pinned first', () => {
    const a = makeSchedule({
      status: 'active',
      pinned: false,
      definition: { ...makeSchedule().definition, title: '周报汇总' },
    })
    const b = makeSchedule({
      status: 'paused',
      pinned: true,
      definition: { ...makeSchedule().definition, title: '安全扫描', description: '每周检查依赖' },
    })
    const c = makeSchedule({
      status: 'active',
      pinned: true,
      definition: {
        ...makeSchedule().definition,
        title: '夜间回归',
        task: { kind: 'dispatch_task', botId: null, prompt: '运行 Playwright 测试' },
      },
    })
    const deleted = makeSchedule({ status: 'active', deleted: true })

    const all = filterAutomations([a, b, c, deleted], { search: '', status: 'all' })
    expect(all.map((s) => s.definition.title)).toEqual(['安全扫描', '夜间回归', '周报汇总'])
    expect(
      filterAutomations([a, b, c], { search: '', status: 'active' }).map((s) => s.definition.title),
    ).toEqual(['夜间回归', '周报汇总'])
    expect(
      filterAutomations([a, b, c], { search: 'playwright', status: 'all' }).map((s) => s.definition.title),
    ).toEqual(['夜间回归'])
    expect(
      filterAutomations([a, b, c], { search: '依赖', status: 'paused' }).map((s) => s.definition.title),
    ).toEqual(['安全扫描'])
  })

  it('formats manual/daily/cron/interval timings and compact zh-CN timestamps without AM/PM', () => {
    const manual = makeSchedule({ status: 'active', next_at: null })
    expect(formatAutomationTiming(manual.definition)).toBe('手动运行')

    const formatted = formatShortTimestamp('2026-12-26T09:00:00Z')
    expect(formatted).not.toMatch(/AM|PM/i)
    expect(formatted).toMatch(/\d{2}\/\d{2}\s+\d{2}:\d{2}/)

    const daily = makeSchedule({
      status: 'paused',
      definition: {
        ...makeSchedule().definition,
        timing: { kind: 'daily', time: '09:30', fold: 'earlier', gap: 'skip' },
      },
    })
    expect(formatAutomationTiming(daily.definition)).toBe('每天 09:30')
    expect(
      formatAutomationTiming({
        ...daily.definition,
        timing: { kind: 'cron', expression: '0 9 * * 1-5' },
      }),
    ).toBe('Cron · 0 9 * * 1-5')
    expect(
      formatAutomationTiming({
        ...daily.definition,
        timing: { kind: 'interval', start: '2026-12-25T00:00:00Z', minutes: 30 },
      }),
    ).toBe('每 30 分钟')
  })

  it('renames an interval automation without touching the runner’s instructions, trigger, or existing thread', () => {
    const item = makeSchedule({
      run_as_user_id: 'user-2',
      definition: {
        ...makeSchedule().definition,
        timing: { kind: 'interval', start: '2024-01-01T00:00:00Z', minutes: 30 },
        task: { kind: 'dispatch_task', botId: crypto.randomUUID(), prompt: 'Review PRs' },
        eachRun: 'existing_thread',
        singleThreadId: crypto.randomUUID(),
      },
    })
    const renamed = buildAutomationUpdateDefinition(item, { title: '  Renamed  ', prompt: 'Review PRs' })
    expect(renamed).toEqual({ ...item.definition, title: 'Renamed' })
    expect(renamed.task).toBe(item.definition.task)
  })

  it('does not invent a dispatch task for non-editable definitions', () => {
    const item = makeSchedule({ definition: { ...makeSchedule().definition, task: { kind: 'unsupported' } } })
    expect(canEditAutomationPrompt(item.definition)).toBe(false)
    expect(buildAutomationUpdateDefinition(item, { title: 'Renamed', prompt: 'Changed' }).task).toEqual({
      kind: 'unsupported',
    })
  })

  it('preserves event, webhook, delivery and worker settings when editing an event automation', () => {
    const envId = crypto.randomUUID()
    const botId = crypto.randomUUID()
    const richSchedule = makeSchedule({
      definition: {
        title: '旧标题',
        description: '保留说明',
        timezone: 'Asia/Shanghai',
        timing: { kind: 'daily', time: '08:00', fold: 'later', gap: 'skip', customTimingMeta: 'keep-me' },
        task: {
          kind: 'dispatch_task',
          botId,
          prompt: '旧指令',
          agent: 'claude_code',
          title: '模板任务标题',
          destination: { kind: 'cloud' },
          profileId: 'default',
          outcome: 'deliverable',
          customTaskMeta: 42,
        },
        environmentId: envId,
        eachRun: 'new_task',
        model: { id: 'claude-sonnet-4-6', effort: 'high' },
        machineSize: 'large',
        runs: { pin: true },
        misfire: 'catch_up_once',
        maxLatenessMinutes: 120,
        maxConcurrent: 2,
        maxRunsPerDay: 10,
        events: [
          { source: 'github', event: 'pull_request_opened', repositories: ['v2/github.com/org/repo'] },
        ],
        webhook: { batchMinutes: 5 },
        notify: { slack: { channel: 'C01234567', locale: 'zh-CN', quiet: true } },
        futureBackendFlag: 'preserve-unknown',
      },
    })

    const updated = buildAutomationUpdateDefinition(richSchedule, {
      title: '  新标题  ',
      prompt: '  第一行\n第二行  ',
    })

    expect(updated).toEqual({
      ...richSchedule.definition,
      title: '新标题',
      task: { ...richSchedule.definition.task, prompt: '第一行\n第二行' },
    })
  })

  it('patches reminder, agent_read, and issue_snapshot tasks without dropping task fields', () => {
    const reminder = makeSchedule({
      definition: {
        title: '提醒',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: { kind: 'reminder', text: '旧提醒' },
      },
    })
    expect(getAutomationPrompt(reminder.definition)).toBe('旧提醒')
    expect(canEditAutomationPrompt(reminder.definition)).toBe(true)
    expect(
      buildAutomationUpdateDefinition(reminder, { title: '周会提醒', prompt: '准备演示稿' }).task,
    ).toEqual({ kind: 'reminder', text: '准备演示稿' })

    const issueId = crypto.randomUUID()
    const snapshot = makeSchedule({
      definition: {
        title: '任务快照',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: { kind: 'issue_snapshot', issueId },
      },
    })
    expect(canEditAutomationPrompt(snapshot.definition)).toBe(false)
    expect(buildAutomationUpdateDefinition(snapshot, { title: '新快照', prompt: '' }).task).toEqual({
      kind: 'issue_snapshot',
      issueId,
    })
  })

  it('links only a recipient’s private thread and keeps event tasks separate from thread ids', () => {
    const threadId = crypto.randomUUID()
    const thread = { threadId, title: 'Weekly report', requestedBy: 'runner', continued: true as const }
    expect(occurrenceReceipt(thread, 'runner')).toEqual({ title: thread.title, view: { threadId } })
    expect(occurrenceReceipt(thread, 'creator')).toBeNull()
    expect(occurrenceReceipt(null, 'runner')).toBeNull()
    const event = {
      id: crypto.randomUUID(),
      title: '巡检报告',
      identifier: 'DEV-44',
      requestedBy: 'runner',
      eventId: crypto.randomUUID(),
      status: 'todo',
    }
    expect(occurrenceReceipt(event, 'runner')).toEqual({ title: 'DEV-44 · 巡检报告', view: null })
    expect(occurrenceStatusMeta('succeeded', thread)).toEqual({ label: '已交给工厂', tone: 'neutral' })
    expect(occurrenceStatusMeta('succeeded', event)).toEqual({ label: '已派发', tone: 'neutral' })
    expect(occurrenceStatusMeta('succeeded', { text: 'Reminder' })).toEqual({
      label: '已完成',
      tone: 'success',
    })
  })

  it('formats durations and maps scheduling status without claiming the task succeeded', () => {
    expect(formatOccurrenceDuration('2026-12-25T10:00:00Z', '2026-12-25T10:00:42Z')).toBe('42 秒')
    expect(formatOccurrenceDuration('2026-12-25T10:00:00Z', '2026-12-25T10:02:00Z')).toBe('2 分钟')
    expect(formatOccurrenceDuration('2026-12-25T10:00:00Z', '2026-12-25T10:02:15Z')).toBe('2 分 15 秒')
    expect(formatOccurrenceDuration('2026-12-25T10:05:00Z', '2026-12-25T10:00:00Z')).toBeNull()
    expect(formatOccurrenceDuration(null, '2026-12-25T10:00:00Z')).toBeNull()

    expect(occurrenceStatusMeta('running')).toEqual({ label: '运行中', tone: 'working' })
    expect(occurrenceStatusMeta('succeeded')).toEqual({ label: '调度完成', tone: 'neutral' })
    expect(occurrenceStatusMeta('failed')).toEqual({ label: '失败', tone: 'destructive' })
    expect(occurrenceStatusMeta('skipped')).toEqual({ label: '已跳过', tone: 'muted' })
  })
})

describe('Planning pure badge rendering', () => {
  it('renders TaskPriorityBadge with semantic tokens and data-priority', () => {
    const urgent = TaskPriorityBadge({ priority: 'urgent' })
    const nodes: ElementNode[] = []
    walkTree(urgent, (el) => nodes.push(el))
    expect(collectText(urgent)).toBe('紧急')
    const root = nodes.find((el) => el.props?.['data-slot'] === 'task-priority-badge')
    expect(root?.props?.['data-priority']).toBe('urgent')
    expect(String(root?.props?.className)).toContain('text-destructive')

    const fallback = TaskPriorityBadge({ priority: undefined })
    expect(collectText(fallback)).toBe('中')
  })

  it('renders TaskFactoryStageBadge, AutomationStatusBadge, and OccurrenceStatusBadge cleanly', () => {
    const stageTree = TaskFactoryStageBadge({
      presentation: {
        version: 1,
        state: 'waiting',
        group: 'pending',
        factoryStage: 'handoff',
        needsAction: 'pr_review',
      },
      loading: false,
      failed: false,
    })
    expect(collectText(stageTree)).toBe('交给你 · PR 待审')
    const stageNodes: ElementNode[] = []
    walkTree(stageTree, (el) => stageNodes.push(el))
    expect(stageNodes[0]?.props?.['data-slot']).toBe('task-factory-stage')
    expect(String(stageNodes[0]?.props?.className)).toContain('text-status-attention')

    const activeBadge = AutomationStatusBadge({ status: 'active' })
    expect(collectText(activeBadge)).toBe('已启用')

    const failedOcc = OccurrenceStatusBadge({ status: 'failed' })
    expect(collectText(failedOcc)).toBe('失败')
  })

  it('renders planning labels, timings, durations, and badges cleanly in English', async () => {
    await i18n.changeLanguage('en')
    try {
      expect(taskPriorityLabel('urgent')).toBe('Urgent')
      expect(priorityFilterLabel('all')).toBe('All priorities')
      expect(collectText(TaskPriorityBadge({ priority: 'high' }))).toBe('High')
      expect(collectText(AutomationStatusBadge({ status: 'paused' }))).toBe('Paused')
      expect(collectText(OccurrenceStatusBadge({ status: 'running' }))).toBe('Running')
      expect(i18n.t('{{count, number}} attempts', { ns: 'planning', count: 2 })).toBe('2 attempts')
      expect(formatAutomationTiming(makeSchedule({ status: 'active', next_at: null }).definition)).toBe(
        'Manual',
      )
      expect(formatOccurrenceDuration('2026-12-25T10:00:00Z', '2026-12-25T10:02:15Z')).toBe('2m 15s')
      expect(
        summarizeIssueThread(makeThread({ ownedByCurrentUser: false, ownerName: 'Alex', detail: null }))
          .title,
      ).toBe("Alex's thread")
    } finally {
      await i18n.changeLanguage('zh-CN')
    }
  })
})

describe('Warp Automations 4-column table, switch toggle & drawer selection', () => {
  it('formats schedule, event, and webhook triggers plus relative trigger timestamps', async () => {
    const now = Date.parse('2026-12-28T12:00:00Z')
    expect(
      formatAutomationTrigger({
        ...makeSchedule().definition,
        timing: { kind: 'manual' },
        events: [
          { source: 'github', event: 'pull_request_opened', repositories: ['v2/github.com/org/repo'] },
          { source: 'slack', event: 'mention', channels: ['C123'] },
        ],
      }),
    ).toBe('GitHub: Pull request opened +1')
    expect(
      formatAutomationTrigger({
        ...makeSchedule().definition,
        timing: { kind: 'manual' },
        events: [{ source: 'linear', event: 'issue_label_added', teams: ['t1'] }],
      }),
    ).toBe('Linear: Issue label added')
    expect(
      formatAutomationTrigger({
        ...makeSchedule().definition,
        timing: { kind: 'manual' },
        webhook: { batchMinutes: 5 },
      }),
    ).toBe('Webhook')
    expect(
      formatAutomationTrigger({
        ...makeSchedule().definition,
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
      }),
    ).toBe('每天 09:00')

    expect(formatRelativeTimestamp(undefined, now)).toBe('—')
    expect(formatRelativeTimestamp(null, now)).toBe('从未')
    expect(formatRelativeTimestamp('2026-12-28T11:59:40Z', now)).toBe('刚刚')
    expect(formatRelativeTimestamp('2026-12-28T11:35:00Z', now)).toBe('25分钟前')
    expect(formatRelativeTimestamp('2026-12-28T11:00:20Z', now)).toBe('1小时前')
    expect(formatRelativeTimestamp('2026-12-28T11:00:00Z', now)).toBe('1小时前')
    expect(formatRelativeTimestamp('2026-12-27T12:20:00Z', now)).toBe('昨天')
    expect(formatRelativeTimestamp('2026-12-23T12:00:00Z', now)).toBe('5天前')

    await i18n.changeLanguage('en')
    try {
      expect(formatRelativeTimestamp(undefined, now)).toBe('—')
      expect(formatRelativeTimestamp(null, now)).toBe('Never')
      expect(formatRelativeTimestamp('2026-12-28T11:35:00Z', now)).toBe('25 minutes ago')
      expect(formatRelativeTimestamp('2026-12-28T11:00:20Z', now)).toBe('1 hour ago')
      expect(formatRelativeTimestamp('2026-12-27T12:20:00Z', now)).toBe('yesterday')
      expect(formatRelativeTimestamp('2026-12-23T12:00:00Z', now)).toBe('5 days ago')
    } finally {
      await i18n.changeLanguage('zh-CN')
    }
  })

  it('renders semantic 4-column table with trigger timestamps, accessible role="switch" toggles, and row actions', async () => {
    const ownedActive = makeSchedule({
      owner_id: 'user-1',
      status: 'active',
      pinned: true,
      last_run_at: '2026-12-28T11:00:00Z',
      definition: {
        ...makeSchedule().definition,
        title: 'Slack intake',
        timing: { kind: 'manual' },
        events: [{ source: 'slack', event: 'mention', channels: ['C123'] }],
      },
    })
    const ownedPaused = makeSchedule({
      owner_id: 'user-1',
      status: 'paused',
      last_run_at: null,
      definition: {
        ...makeSchedule().definition,
        title: 'Weekly engineering recap',
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
      },
    })
    const teammateActive = makeSchedule({
      owner_id: 'user-2',
      status: 'active',
      definition: { ...makeSchedule().definition, title: 'Teammate job', timing: { kind: 'manual' } },
    })

    const onSelect = vi.fn()
    const onToggle = vi.fn()
    const onRun = vi.fn()
    const onPin = vi.fn()

    await i18n.changeLanguage('en')
    try {
      const tree = AutomationsTable({
        rows: [ownedActive, ownedPaused, teammateActive],
        currentAccountId: 'user-1',
        pending: false,
        pinPending: false,
        onSelect,
        onToggle,
        onRun,
        onPin,
      })

      const nodes: ElementNode[] = []
      walkTree(tree, (el) => nodes.push(el))

      const marks = nodes.filter((el) => el.props?.['data-slot'] === 'provider-mark')
      expect(marks.map((mark) => mark.props?.['data-provider'])).toEqual(['slack'])
      const headers = nodes
        .filter((el) => el.type === 'th' && el.props?.scope === 'col')
        .map((el) => collectText(el))
      expect(headers).toEqual(['Automation', 'Trigger', 'Last triggered', 'Enabled', 'Row actions'])
      expect(collectText(tree)).not.toContain('Last run')

      const rows = nodes.filter((el) => el.type === 'tr' && el.props?.['data-slot'] === 'automation-row')
      expect(rows).toHaveLength(3)
      expect(collectText(rows[0])).toContain('Slack intake')
      expect(collectText(rows[0])).toContain('Slack: Mention')
      expect(collectText(rows[1])).toContain('Daily 09:00')
      expect(collectText(rows[1])).toContain('Never')
      expect(collectText(rows[2])).toContain('—')
      expect(collectText(rows[2])).not.toContain('Never')

      const switches = nodes.filter((el) => el.type === Switch)
      expect(switches).toHaveLength(3)
      expect(switches[0]?.props?.checked).toBe(true)
      expect(switches[0]?.props?.disabled).toBe(false)
      expect(switches[0]?.props?.['aria-label']).toBe('Enable Slack intake')
      expect(switches[1]?.props?.checked).toBe(false)
      expect(switches[1]?.props?.disabled).toBe(false)
      expect(switches[2]?.props?.checked).toBe(true)
      expect(switches[2]?.props?.disabled).toBe(true)
      const invokeClick = (el: ElementNode | undefined) => {
        const fn = el?.type === Switch ? el.props?.onCheckedChange : el?.props?.onClick
        expect(typeof fn).toBe('function')
        ;(fn as () => void)()
      }
      invokeClick(switches[0])
      invokeClick(switches[1])
      expect(onToggle).toHaveBeenNthCalledWith(1, ownedActive)
      expect(onToggle).toHaveBeenNthCalledWith(2, ownedPaused)

      const rowButtons = nodes.filter((el) => el.type === Button && el.props?.variant === 'row')
      expect(rowButtons).toHaveLength(3)
      invokeClick(rowButtons[0])
      expect(onSelect).toHaveBeenCalledWith(ownedActive.id)

      const menus = nodes.filter((el) => el.type === DropdownMenu)
      expect(menus).toHaveLength(3)
      const firstItems = menus[0]?.props?.items as { id: string; label: string; action: () => void }[]
      expect(firstItems.map((item) => item.id)).toEqual(['run', 'pin', 'details'])
      expect(firstItems.map((item) => item.label)).toEqual(['Run now', 'Unpin', 'View details'])
      firstItems[0]?.action()
      firstItems[1]?.action()
      firstItems[2]?.action()
      expect(onRun).toHaveBeenCalledWith(ownedActive)
      expect(onPin).toHaveBeenCalledWith(ownedActive)
      expect(onSelect).toHaveBeenLastCalledWith(ownedActive.id)

      const pausedItems = menus[1]?.props?.items as { id: string; label: string }[]
      expect(pausedItems.map((item) => item.id)).toEqual(['pin', 'details'])
      const teammateItems = menus[2]?.props?.items as { id: string }[]
      expect(teammateItems.map((item) => item.id)).toEqual(['pin', 'details'])
    } finally {
      await i18n.changeLanguage('zh-CN')
    }
  })
})
