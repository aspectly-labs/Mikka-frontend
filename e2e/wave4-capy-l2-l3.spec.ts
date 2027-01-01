import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { claudeRoute, createWave2FixtureState, deepSeekModel } from './fixtures'

const WEB_URL = process.env.E2E_WEB_URL ?? 'http://127.0.0.1:4182'
test.use({ baseURL: WEB_URL })

const USER_ID = '00000000-0000-4000-8000-000000000001'
const WORKSPACE = { id: '00000000-0000-4000-8000-000000000002', name: '测试工作区', kind: 'personal' }
const TEAM_WORKSPACE = { id: '00000000-0000-4000-8000-000000000006', name: '研发工作区', kind: 'team' }
const BOT = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Coordinator',
  factoryName: null,
  coordinator: true as const,
}
const THREAD_ID = '00000000-0000-4000-8000-000000000004'
const RUN_ID = '00000000-0000-4000-8000-000000000005'
const DIR_2_ID = '00000000-0000-4000-8000-000000000014'
const THREAD_2_ID = '00000000-0000-4000-8000-000000000015'
const DIR_3_ID = '00000000-0000-4000-8000-000000000016'
const THREAD_3_ID = '00000000-0000-4000-8000-000000000017'
const TEAMMATE_THREAD_ID = '00000000-0000-4000-8000-000000000018'
const TEAMMATE_RUN_ID = '00000000-0000-4000-8000-000000000019'

const STATE_TODO_ID = '00000000-0000-4000-8000-000000000031'
const STATE_DOING_ID = '00000000-0000-4000-8000-000000000032'
const STATE_REVIEW_ID = '00000000-0000-4000-8000-000000000033'
const STATE_DONE_ID = '00000000-0000-4000-8000-000000000034'

const TASK_1_ID = '00000000-0000-4000-8000-000000000041'
const TASK_2_ID = '00000000-0000-4000-8000-000000000042'
const TASK_3_ID = '00000000-0000-4000-8000-000000000043'
const TASK_4_ID = '00000000-0000-4000-8000-000000000044'

const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000051'
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000052'
const CANDIDATE_ID = '00000000-0000-4000-8000-000000000053'
const EVENT_ID = '00000000-0000-4000-8000-000000000054'

const AUTO_1_ID = '00000000-0000-4000-8000-000000000061'
const AUTO_2_ID = '00000000-0000-4000-8000-000000000062'
const OCC_1_ID = '00000000-0000-4000-8000-000000000063'
const OCC_2_ID = '00000000-0000-4000-8000-000000000064'

const ENV_1_ID = '00000000-0000-4000-8000-000000000090'
const SNAP_CLAUDE_ID = '97a4f2c1-0000-4000-8000-000000000097'
const SNAP_CODEX_ID = '82b1d3e4-0000-4000-8000-000000000098'

const ISO = '2026-12-25T15:00:00.000Z'
const SHA = 'a'.repeat(40)
const BASE_SHA = 'c'.repeat(40)
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

type ConsoleTracker = {
  consoleErrors: string[]
  pageErrors: string[]
  assertClean: () => void
}

function attachErrorTracking(page: Page, opts?: { allowHttpStatuses?: number[] }): ConsoleTracker {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const allowed = opts?.allowHttpStatuses ?? []
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    if (allowed.some((code) => text.includes(`status of ${code}`))) return
    consoleErrors.push(text)
  })
  page.on('pageerror', (err) => {
    pageErrors.push(err.message)
  })
  return {
    consoleErrors,
    pageErrors,
    assertClean() {
      expect(consoleErrors, 'Expected zero console errors').toEqual([])
      expect(pageErrors, 'Expected zero uncaught page errors').toEqual([])
    },
  }
}

async function assertAccessibleAndNoOverflow(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(
    violations.map((v) => [v.id, v.impact, v.nodes.map((n) => [n.html, n.failureSummary])]),
    'Expected zero WCAG 2.2 AA violations',
  ).toEqual([])
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(metrics.scrollWidth, 'Expected zero horizontal overflow').toBeLessThanOrEqual(metrics.clientWidth)
}

type CapturedMutation = {
  kind: 'rpc' | 'rest'
  method: string
  path: string
  action?: string
  apiVersion?: string
  idempotencyKey?: string
  payload: unknown
}

const CHECKPOINT_READY_CHANGES = {
  state: 'ready' as const,
  changes: {
    additions: 9,
    deletions: 2,
    files: [
      {
        path: 'packages/client/src/workspace.ts',
        previousPath: null,
        status: 'added' as const,
        binary: false,
        additions: 4,
        deletions: 0,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48/files#diff-1',
        blocks: [
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 1,
              text: "import { object as o } from 'zod/mini'",
            },
          },
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 2,
              text: 'export const threadChangesResult = o({})',
            },
          },
          {
            kind: 'line' as const,
            line: { kind: 'added' as const, old: null, new: 3, text: 'export const threadGitStatus = o({})' },
          },
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 4,
              text: 'export const environmentSnapshot = o({})',
            },
          },
        ],
      },
      {
        path: 'packages/patterns/src/ContextPanel.tsx',
        previousPath: null,
        status: 'modified' as const,
        binary: false,
        additions: 3,
        deletions: 2,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48/files#diff-2',
        blocks: [
          {
            kind: 'line' as const,
            line: { kind: 'context' as const, old: 10, new: 10, text: 'function InspectorDiff() {' },
          },
          {
            kind: 'line' as const,
            line: { kind: 'removed' as const, old: 11, new: null, text: '  const source = proseDiff' },
          },
          {
            kind: 'line' as const,
            line: { kind: 'removed' as const, old: 12, new: null, text: '  return renderProse(source)' },
          },
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 11,
              text: '  const changes = useThreadChanges()',
            },
          },
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 12,
              text: '  return renderCheckpoint(changes)',
            },
          },
          { kind: 'unchanged' as const, count: 18 },
          {
            kind: 'line' as const,
            line: {
              kind: 'context' as const,
              old: 31,
              new: 31,
              text: '  const ready = changes.state === "ready"',
            },
          },
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 32,
              text: '  return ready ? changes.changes : null',
            },
          },
        ],
      },
      {
        path: 'packages/patterns/src/checkpoint-diff.ts',
        previousPath: 'packages/patterns/src/legacy-diff.ts',
        status: 'renamed' as const,
        binary: false,
        additions: 2,
        deletions: 0,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48/files#diff-3',
        blocks: [
          {
            kind: 'line' as const,
            line: {
              kind: 'added' as const,
              old: null,
              new: 1,
              text: 'export function formatFold(n: number) {',
            },
          },
          {
            kind: 'line' as const,
            line: { kind: 'added' as const, old: null, new: 2, text: '  return `${n} 行未修改`' },
          },
        ],
      },
      {
        path: 'apps/web/public/preview.png',
        previousPath: null,
        status: 'added' as const,
        binary: true,
        additions: 0,
        deletions: 0,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48/files#diff-4',
        blocks: [],
      },
    ],
  },
}

const PRESERVED_SCHEDULE_FIELDS = {
  events: [
    {
      source: 'github',
      event: 'pull_request_opened',
      repositories: ['v2/github.com/aspectly-labs/mikka-frontend'],
    },
  ],
  webhook: { batchMinutes: 5 },
  notify: { slack: { channel: 'C01ENG', locale: 'zh-CN', postAsRunner: true } },
  model: { id: 'codex-1', effort: 'high' },
  machineSize: 'medium',
  runs: { pin: true },
  maxConcurrent: 2,
  maxRunsPerDay: 5,
  eachRun: 'new_task',
} as const

async function mockWave4Workspace(
  page: Page,
  options?: {
    changesMode?: 'ready' | 'tooLarge' | 'none'
    initialMachineState?: 'running' | 'paused'
    initialKeepAwake?: boolean
  },
) {
  let current = WORKSPACE
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    environment: {
      id: ENV_1_ID,
      name: '生产构建环境',
      repositoryKeys: ['v2/github/aspectly-labs/Mikka-frontend', 'v2/github/aspectly-labs/Mikka'],
    },
    getCurrentWorkspace: () => current,
  })

  const mutations: CapturedMutation[] = []
  const machineRpcRunIds: { action: string; runId: unknown }[] = []
  const snapshotQueries: { templateKind: string }[] = []
  let changesMode = options?.changesMode ?? 'ready'
  let machineState: 'running' | 'paused' = options?.initialMachineState ?? 'running'
  let keepAwake = options?.initialKeepAwake ?? false

  // Tasks L2/L3 mutable state (DEV-43 intentionally has canSteer: false to test fail-closed read-only drawer)
  const workflowStates = [
    { id: STATE_TODO_ID, name: '待办', category: 'todo', isDefault: true },
    { id: STATE_DOING_ID, name: '进行中', category: 'doing', isDefault: false },
    { id: STATE_REVIEW_ID, name: '待审查', category: 'review', isDefault: false },
    { id: STATE_DONE_ID, name: '已完成', category: 'done', isDefault: false },
  ]
  const tasks = [
    {
      id: TASK_1_ID,
      title: '接入真实 Git Checkpoint Diff',
      status: 'doing',
      stateId: STATE_DOING_ID,
      issuedIdentifier: 'DEV-41',
      priority: 'urgent',
      revision: 2,
      canSteer: true,
      content: '在右侧检查器接入真实 Git 变更、折叠未修改行与沙箱生命周期控制。',
      metadata: { assignee: BOT, delegate: null },
    },
    {
      id: TASK_2_ID,
      title: '优化环境快照预热策略',
      status: 'todo',
      stateId: STATE_TODO_ID,
      issuedIdentifier: 'DEV-42',
      priority: 'high',
      revision: 1,
      canSteer: true,
      content: '支持环境快照版本追踪与手动重建。',
      metadata: { assignee: null, delegate: null },
    },
    {
      id: TASK_3_ID,
      title: '整理自动化执行历史文案',
      status: 'done',
      stateId: STATE_DONE_ID,
      issuedIdentifier: 'DEV-43',
      priority: 'low',
      revision: 3,
      canSteer: false,
      content: '统一运行历史状态徽章与时长格式。',
      metadata: { assignee: BOT, delegate: null },
    },
    {
      id: TASK_4_ID,
      title: '每日回归巡检报告',
      status: 'todo',
      stateId: STATE_TODO_ID,
      issuedIdentifier: 'DEV-44',
      priority: 'high',
      revision: 1,
      canSteer: true,
      content: '运行全量前端验证并汇总结果',
      metadata: { assignee: BOT, delegate: null },
    },
  ]

  // Automations L2/L3 mutable state (includes real backend fields to verify zero data loss on updateAutomation)
  const schedules: {
    id: string
    version: number
    owner_id: string
    owner_name: string
    status: string
    pinned: boolean
    deleted: boolean
    disabled_reason?: string
    next_at: string | null
    last_run_at?: string | null
    definition: Record<string, unknown>
  }[] = [
    {
      id: AUTO_1_ID,
      version: 2,
      owner_id: USER_ID,
      owner_name: 'Alex',
      status: 'active',
      pinned: false,
      deleted: false,
      next_at: '2026-12-26T09:00:00.000Z',
      last_run_at: '2026-12-25T09:00:02.000Z',
      definition: {
        title: '每日回归检查',
        timezone: 'UTC',
        timing: { kind: 'daily', time: '09:00', fold: 'earlier', gap: 'skip' },
        task: {
          kind: 'dispatch_task',
          botId: BOT.id,
          prompt: '运行全量前端验证并汇总结果',
          agent: 'codex',
          destination: { kind: 'cloud' },
          profileId: 'default',
          outcome: 'pull_request',
        },
        environmentId: ENV_1_ID,
        ...PRESERVED_SCHEDULE_FIELDS,
        misfire: 'skip',
        maxLatenessMinutes: 60,
      },
    },
    {
      id: AUTO_2_ID,
      version: 1,
      owner_id: USER_ID,
      owner_name: 'Alex',
      status: 'paused',
      pinned: true,
      deleted: false,
      disabled_reason: '等待发版窗口结束',
      next_at: null,
      last_run_at: null,
      definition: {
        title: '每周依赖巡检',
        timezone: 'UTC',
        timing: { kind: 'manual' },
        task: {
          kind: 'dispatch_task',
          botId: BOT.id,
          prompt: '检查过期依赖并列出安全风险',
        },
        eachRun: 'new_task',
        misfire: 'skip',
        maxLatenessMinutes: 60,
      },
    },
  ]

  const occurrencesBySchedule: Record<string, unknown[]> = {
    [AUTO_1_ID]: [
      {
        id: OCC_1_ID,
        due_at: '2026-12-25T09:00:00.000Z',
        started_at: '2026-12-25T09:00:02.000Z',
        finished_at: '2026-12-25T09:02:17.000Z',
        status: 'succeeded',
        attempts: 1,
        error: null,
        result: {
          id: TASK_4_ID,
          title: '每日回归巡检报告',
          identifier: 'DEV-44',
          status: 'todo',
          requestedBy: USER_ID,
          eventId: crypto.randomUUID(),
        },
      },
      {
        id: OCC_2_ID,
        due_at: '2026-12-24T09:00:00.000Z',
        started_at: '2026-12-24T09:00:04.000Z',
        finished_at: '2026-12-24T09:00:46.000Z',
        status: 'failed',
        attempts: 2,
        error: '沙箱构建超时，请检查依赖缓存',
        result: null,
      },
    ],
    [AUTO_2_ID]: [],
  }

  // Environments L3 mutable state per templateKind ('claude' | 'codex')
  const snapshots: Record<
    'claude' | 'codex',
    {
      id: string
      revision: number
      templateKind: 'claude' | 'codex'
      state: 'ready' | 'building' | 'outdated' | 'failed'
      logTail: string
      expiresAt: string
    }
  > = {
    claude: {
      id: SNAP_CLAUDE_ID,
      revision: 4,
      templateKind: 'claude',
      state: 'ready',
      logTail: 'claude template: pnpm install --frozen-lockfile completed in 4.2s',
      expiresAt: '2026-12-27T15:00:00.000Z',
    },
    codex: {
      id: SNAP_CODEX_ID,
      revision: 2,
      templateKind: 'codex',
      state: 'outdated',
      logTail: 'codex template: lockfile hash changed since v2',
      expiresAt: '2026-12-26T18:00:00.000Z',
    },
  }
  let envInstructions = '优先运行 pnpm verify 与 Playwright 回归，禁止绕过语义 token。'
  let envInstructionsRev = 2

  // Directory conversations mutable state
  const conversations = [
    {
      kind: 'run',
      title: '实现 Checkpoint Diff 与沙箱控制',
      threadId: THREAD_ID,
      id: RUN_ID,
      botId: null,
      state: 'waiting',
      unread: true,
      pinned: false,
      archived: false,
      pulls: [
        {
          repo: 'aspectly-labs/Mikka-frontend',
          number: 48,
          title: 'feat: Wave 4 Capy L2/L3 & Real Checkpoints',
          url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48',
          state: 'open',
        },
      ],
    },
    {
      kind: 'run',
      title: '排查环境快照构建日志',
      threadId: THREAD_2_ID,
      id: DIR_2_ID,
      botId: null,
      state: 'working',
      unread: false,
      pinned: false,
      archived: false,
      pulls: [
        {
          repo: 'aspectly-labs/Mikka-frontend',
          number: 47,
          title: 'chore: snapshot telemetry cleanup',
          url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/47',
          state: 'merged',
        },
      ],
    },
    {
      kind: 'run',
      title: '整理移动端导航与抽屉间距',
      threadId: THREAD_3_ID,
      id: DIR_3_ID,
      botId: null,
      state: 'idle',
      unread: false,
      pinned: true,
      archived: false,
      pulls: [],
    },
  ]

  const flowState = {
    version: 2,
    id: FACTORY_TASK_ID,
    issueId: TASK_1_ID,
    botId: BOT.id,
    revision: 4,
    stage: 'handoff',
    stages: ['triage', 'spec', 'implement', 'review', 'handoff'],
    needsYou: { kind: 'pr_review', since: ISO },
    approvalTarget: { candidateId: CANDIDATE_ID, attemptId: ATTEMPT_ID },
    workStatus: 'needs_you',
    review: {
      verdict: 'passed',
      candidateId: CANDIDATE_ID,
      currentCandidateReviewed: true,
      summary: {
        branch: 'feat/wave4-capy-l2-l3-and-real-checkpoints',
        additions: 9,
        deletions: 2,
        changedFiles: 4,
        headSha: SHA,
        checks: { passed: 6, failed: 0, pending: 0, skipped: 0 },
        checksUpdatedAt: ISO,
      },
    },
    acceptance: null,
    pullRequest: { url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48', state: 'open' },
  }

  const context = page.context()
  const gateway = WEB_URL.replace(/^http/, 'ws') + '/mikka/v1/live/test/socket'
  await context.routeWebSocket(gateway + '**', () => {})

  await context.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()

    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: USER_ID,
          workspace: current,
          accounts: [{ id: USER_ID, email: 'test@example.test', choices: [WORKSPACE, TEAM_WORKSPACE] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }

    // Environment instructions REST (`GET`/`PATCH /mikka/api/workspaces/:wsId/environments/:envId/instructions`)
    const instMatch = /\/workspaces\/([^/]+)\/environments\/([^/]+)\/instructions$/.exec(path)
    if (instMatch) {
      const wsId = decodeURIComponent(instMatch[1])
      const envId = decodeURIComponent(instMatch[2])
      if (method === 'GET') {
        return route.fulfill({
          json: {
            workspaceId: wsId,
            environmentId: envId,
            name: envId === ENV_1_ID ? '生产构建环境' : '预发构建环境',
            instructions: envInstructions,
            charCount: [...envInstructions].length,
            maxChars: 2000,
            revision: envInstructionsRev,
            archived: false,
            canEdit: true,
            source: envInstructions ? 'environment' : 'default',
          },
        })
      }
      if (method === 'PATCH') {
        const body = request.postDataJSON() as { instructions: string; revision?: number }
        mutations.push({
          kind: 'rest',
          method,
          path,
          apiVersion: request.headers()['x-mikka-api-version'],
          idempotencyKey: request.headers()['idempotency-key'],
          payload: body,
        })
        envInstructions = body.instructions
        envInstructionsRev += 1
        return route.fulfill({
          headers: { 'X-Request-Id': 'req_env_inst_patch' },
          json: {
            workspaceId: wsId,
            environmentId: envId,
            name: envId === ENV_1_ID ? '生产构建环境' : '预发构建环境',
            instructions: envInstructions,
            charCount: [...envInstructions].length,
            maxChars: 2000,
            revision: envInstructionsRev,
            archived: false,
            canEdit: true,
            source: envInstructions ? 'environment' : 'default',
          },
        })
      }
    }

    // Live Warp Factory Flow & Activity
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/flow') && method === 'GET') {
      return route.fulfill({ json: flowState })
    }
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/approval') && method === 'GET') {
      return route.fulfill({
        json: {
          binding: {
            taskId: FACTORY_TASK_ID,
            issueId: TASK_1_ID,
            attemptId: ATTEMPT_ID,
            revision: flowState.revision,
            candidateId: CANDIDATE_ID,
          },
          evidenceDigest: 'd'.repeat(64),
          mergeTarget: { url: flowState.pullRequest.url, sha: SHA, status: 'ready' },
          manifest: {
            candidateId: CANDIDATE_ID,
            candidate: {
              sha: SHA,
              repository: 'aspectly-labs/Mikka-frontend',
              environment: 'cloud',
              scope: 'workspace',
              kind: 'repository',
            },
            artifacts: [],
            reviewHistory: [],
          },
          evidence: [],
        },
      })
    }
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/activity') && method === 'GET') {
      return route.fulfill({
        json: {
          version: 1,
          observedAt: ISO,
          liveWorkspaceId: WORKSPACE.id,
          task: {
            ...flowState,
            status: 'waiting',
            createdAt: ISO,
            startedAt: ISO,
            endedAt: null,
            endedAtSource: null,
          },
          timeline: {
            attempts: [
              {
                id: ATTEMPT_ID,
                runId: RUN_ID,
                candidateId: CANDIDATE_ID,
                position: 1,
                stage: 'implement',
                role: 'implement',
                title: '实现 Git Checkpoint Diff 与沙箱控制',
                revisionOf: null,
                status: 'passed',
                artifactIds: [],
                plan: null,
                createdAt: ISO,
                startedAt: ISO,
                endedAt: ISO,
              },
            ],
            computers: [],
            waits: [],
          },
          agents: [],
          artifacts: [],
          events: [
            {
              kind: 'factory_gate',
              id: 'gate:1',
              at: ISO,
              factoryTaskId: FACTORY_TASK_ID,
              sourceId: EVENT_ID,
              revision: 1,
              stage: 'triage',
              status: 'passed',
              attemptId: ATTEMPT_ID,
              runId: RUN_ID,
              candidateId: null,
            },
          ],
        },
      })
    }

    // Thread Files & Machine REST
    if (path.endsWith('/threads/' + RUN_ID + '/files') && method === 'GET') {
      return route.fulfill({
        json: {
          files: [
            { path: 'packages/client/src/workspace.ts', status: 'added', committed: true },
            { path: 'packages/patterns/src/ContextPanel.tsx', status: 'modified', committed: false },
          ],
          source: 'live',
        },
      })
    }
    if (path.endsWith('/threads/' + RUN_ID + '/machine') && method === 'GET') {
      return route.fulfill({
        json: {
          runId: RUN_ID,
          kind: 'cloud',
          state: machineState,
          sandboxId: 'sbx-wave4-9042',
          templateKind: 'node-24',
          createdAt: ISO,
          lastActiveAt: ISO,
          sandbox: {
            state: machineState,
            startedAt: ISO,
            endAt: null,
            cpuCount: 4,
            memoryMB: 8192,
            templateId: 'tpl-mikka-node',
          },
          metrics: {
            timestamp: ISO,
            cpuUsedPct: 16.5,
            cpuCount: 4,
            memUsed: 2048,
            memTotal: 8192,
            diskUsed: 1280,
            diskTotal: 20480,
          },
          uptimeSeconds: 720,
          runningSince: ISO,
          snapshot: { filesystemSnapshotId: 'snap-w4', snapshotTakenAt: ISO, state: 'ready' },
          setup: { command: 'pnpm install --frozen-lockfile', copyFiles: [], approved: true },
          environment: { id: ENV_1_ID, name: 'Mikka Cloud · Node 24' },
        },
      })
    }

    if (await wave2.handleRest(route, path)) return

    if (method !== 'POST' || !path.endsWith('/rpc'))
      throw new Error('Unexpected request ' + method + ' ' + path)
    const { action, args } = request.postDataJSON() as { action: string; args: unknown[] }
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) {
      return route.fulfill({
        headers: { 'X-Request-Id': 'req_rpc_w4' },
        json: { version: 1, ok: true, result: rpcHandled.result },
      })
    }

    const recordRpc = () => {
      mutations.push({
        kind: 'rpc',
        method,
        path,
        action,
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        payload: args,
      })
    }

    // 1. Checkpoint Diff & Sandbox Detail / Lifecycle / Keep-Awake / Git Status RPCs
    if (action === 'agents.getThreadChanges') {
      const result =
        changesMode === 'ready'
          ? CHECKPOINT_READY_CHANGES
          : changesMode === 'tooLarge'
            ? { state: 'tooLarge' }
            : { state: 'none' }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    }
    if (action === 'agents.getThreadMachineDetail') {
      machineRpcRunIds.push({ action, runId: args[1] })
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            state: machineState,
            spec: {
              sandboxId: 'sbx-wave4-9042',
              snapshotId: SNAP_CLAUDE_ID,
              filesystemSnapshotId: 'fs-snap-w4',
              deviceId: null,
              repoId: null,
              targetId: null,
            },
            metrics: {
              epoch: 1,
              lastActiveAt: ISO,
              createdAt: ISO,
              endedAt: null,
              workerLeaseUntil: null,
            },
            keepAwake,
            repo: {
              name: 'aspectly-labs/Mikka-frontend',
              baseBranch: 'main',
              remoteUrl: 'https://github.com/aspectly-labs/Mikka-frontend',
            },
            worktreePath: '/workspace',
          },
        },
      })
    }
    if (action === 'agents.pauseOrResumeThreadMachine') {
      recordRpc()
      machineRpcRunIds.push({ action, runId: args[1] })
      const [, , lifecycleAction] = args as [null, string, 'pause' | 'resume']
      machineState = lifecycleAction === 'pause' ? 'paused' : 'running'
      return route.fulfill({
        json: { version: 1, ok: true, result: { runId: RUN_ID, state: machineState } },
      })
    }
    if (action === 'agents.setThreadMachineKeepAwake') {
      recordRpc()
      machineRpcRunIds.push({ action, runId: args[1] })
      const [, , nextAwake] = args as [null, string, boolean]
      keepAwake = Boolean(nextAwake)
      return route.fulfill({ json: { version: 1, ok: true, result: true } })
    }
    if (action === 'agents.getThreadGitStatus') {
      machineRpcRunIds.push({ action, runId: args[1] })
      if (machineState === 'paused') {
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              ok: true,
              kind: 'git_status',
              observedAt: ISO,
              availability: 'offline',
              frozen: true,
              reason: 'machine_unavailable',
              source: 'checkpoint',
              branch: 'feat/wave4-capy-l2-l3',
              commitSha: SHA,
              baseSha: BASE_SHA,
              pullRequest: null,
            },
          },
        })
      }
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            ok: true,
            kind: 'git_status',
            observedAt: ISO,
            availability: 'online',
            commitSha: SHA,
            branch: {
              headSha: SHA,
              baseSha: BASE_SHA,
              branch: 'feat/wave4-capy-l2-l3',
              detached: false,
              upstream: {
                remote: 'origin',
                branch: 'feat/wave4-capy-l2-l3',
                ahead: 2,
                behind: 1,
              },
            },
            entries: [
              {
                path: 'packages/patterns/src/ContextPanel.tsx',
                previousPath: null,
                index: 'modified',
                worktree: null,
                conflicted: false,
                untracked: false,
                binary: false,
              },
              {
                path: 'packages/client/src/workspace.ts',
                previousPath: null,
                index: null,
                worktree: 'untracked',
                conflicted: false,
                untracked: true,
                binary: false,
              },
            ],
            truncated: false,
          },
        },
      })
    }

    // 2. Tasks L2/L3 RPCs (mirrors real Mikka/app/actions/issues.ts:411 — saveIssue does NOT overwrite content on update, and getIssue omits canSteer)
    if (action === 'issue-states.getIssueStates') {
      return route.fulfill({ json: { version: 1, ok: true, result: { states: workflowStates } } })
    }
    if (action === 'issues.listWorkspaceTaskPage') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            workspaceId: current.id,
            reset: false,
            next: null,
            items: tasks.map(
              ({ id, title, status, stateId, issuedIdentifier, priority, revision, canSteer }) => ({
                id,
                title,
                status,
                stateId,
                issuedIdentifier,
                priority,
                revision,
                canSteer,
              }),
            ),
          },
        },
      })
    }
    if (action === 'issues.getIssue') {
      const requestedId = args[0] as string
      const found = tasks.find((t) => t.id === requestedId) ?? tasks[0]
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            issue: {
              id: found.id,
              botIds: [BOT.id],
              title: found.title,
              issuedIdentifier: found.issuedIdentifier,
              status: found.status,
              stateId: found.stateId,
              priority: found.priority,
              revision: found.revision,
              metadata: found.metadata,
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: found.content }] }],
              },
            },
          },
        },
      })
    }
    if (action === 'issues.saveIssue') {
      recordRpc()
      const [input] = args as [
        {
          id?: string
          revision?: number
          title: string
          status: string
          stateId?: string | null
          priority: string
        },
      ]
      const target = tasks.find((t) => t.id === input.id)
      if (!target) {
        return route.fulfill({ status: 404, json: { error: 'issueNotFound' } })
      }
      // Real Mikka backend keeps latest.content on update (Yjs owns task body)
      target.title = input.title
      target.status = input.status
      target.stateId = input.stateId ?? target.stateId
      target.priority = input.priority
      target.revision += 1
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            issue: {
              id: target.id,
              title: target.title,
              issuedIdentifier: target.issuedIdentifier,
              status: target.status,
              stateId: target.stateId,
              priority: target.priority,
              revision: target.revision,
              content: {
                type: 'doc',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: target.content }] }],
              },
              metadata: target.metadata,
            },
          },
        },
      })
    }
    if (action === 'issues.changeIssuePriority') {
      recordRpc()
      const [{ id: issueId, priority }] = args as [{ id: string; priority: string; revision: number }]
      const target = tasks.find((t) => t.id === issueId)
      if (!target) {
        return route.fulfill({ status: 404, json: { error: 'issueNotFound' } })
      }
      target.priority = priority
      target.revision += 1
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            issue: { id: target.id, priority: target.priority, revision: target.revision },
          },
        },
      })
    }
    if (action === 'task-domain.getTaskPresentations') {
      const [{ issueIds }] = args as [{ workspaceId: string; issueIds: string[] }]
      const items: Record<string, unknown> = {}
      if (issueIds.includes(TASK_1_ID)) {
        items[TASK_1_ID] = {
          version: 1,
          state: 'waiting',
          reason: 'approval',
          blockedBy: null,
          group: 'pending',
          primaryStatus: 'doing',
          factoryTaskId: FACTORY_TASK_ID,
          factoryStage: 'handoff',
          runStatus: 'succeeded',
          workStatus: 'needs_you',
          needsAction: 'pr_review',
          blockedReason: null,
          completion: null,
        }
      }
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: { version: 1, workspaceId: current.id, items },
        },
      })
    }
    if (action === 'agents.pollIssueThreads') {
      const requestedIssueId = args[0] as string
      const threads =
        requestedIssueId === TASK_1_ID
          ? [
              {
                id: RUN_ID,
                threadId: THREAD_ID,
                latestRunId: RUN_ID,
                status: 'succeeded',
                outcome: 'completed',
                stopping: false,
                createdAt: ISO,
                startedAt: ISO,
                finishedAt: ISO,
                ownedByCurrentUser: true,
                ownerName: 'Alex',
                detail: {
                  name: '实现 Checkpoint Diff 与沙箱控制',
                  agentName: 'Codex',
                  harness: 'codex',
                  summary: '已完成 4 个文件变更',
                  botId: BOT.id,
                },
                question: null,
                continuation: null,
              },
              {
                id: TEAMMATE_RUN_ID,
                threadId: TEAMMATE_THREAD_ID,
                latestRunId: TEAMMATE_RUN_ID,
                status: 'running',
                outcome: null,
                stopping: false,
                createdAt: ISO,
                startedAt: ISO,
                finishedAt: null,
                ownedByCurrentUser: false,
                ownerName: 'Lin',
                detail: null,
                question: null,
                continuation: null,
              },
            ]
          : []
      return route.fulfill({
        json: { version: 1, ok: true, result: { threads, live: { workspaceId: current.id } } },
      })
    }

    // 3. Automations L2/L3 RPCs (replaces full definition JSONB like real Postgres UPDATE!)
    if (action === 'automations.listAutomations') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: { schedules: schedules.filter((s) => !s.deleted), nextCursor: null },
        },
      })
    }
    if (action === 'automations.getAutomation') {
      const [scheduleId] = args as [string, string]
      const found = schedules.find((s) => s.id === scheduleId && !s.deleted) ?? null
      return route.fulfill({ json: { version: 1, ok: true, result: { automation: found } } })
    }
    if (action === 'automations.automationHistory') {
      const [scheduleId] = args as [string, string]
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: { occurrences: occurrencesBySchedule[scheduleId] ?? [] },
        },
      })
    }
    if (action === 'automations.automationBatches') {
      return route.fulfill({
        json: { version: 1, ok: true, result: { batches: [], nextCursor: null } },
      })
    }
    if (action === 'automations.pinAutomation') {
      recordRpc()
      const [{ scheduleId, pinned }] = args as [{ scheduleId: string; pinned: boolean }, string]
      const target = schedules.find((s) => s.id === scheduleId)
      if (target) target.pinned = pinned
      return route.fulfill({ json: { version: 1, ok: true, result: { pinned } } })
    }
    if (action === 'automations.pauseAutomation' || action === 'automations.resumeAutomation') {
      recordRpc()
      const [{ scheduleId }] = args as [{ scheduleId: string; version: number }, string]
      const target = schedules.find((s) => s.id === scheduleId)
      if (!target) return route.fulfill({ status: 404, json: { error: 'scheduleNotFound' } })
      target.status = action === 'automations.pauseAutomation' ? 'paused' : 'active'
      target.version += 1
      return route.fulfill({ json: { version: 1, ok: true, result: { schedule: target } } })
    }
    if (action === 'automations.updateAutomation') {
      recordRpc()
      const [input] = args as [{ scheduleId: string; version: number; definition: Record<string, unknown> }]
      const target = schedules.find((s) => s.id === input.scheduleId)
      if (!target) return route.fulfill({ status: 404, json: { error: 'scheduleNotFound' } })
      target.version += 1
      // Full JSONB replacement mirroring Mikka/lib/schedules/store.ts:438
      target.definition = input.definition
      return route.fulfill({ json: { version: 1, ok: true, result: { schedule: target } } })
    }
    if (action === 'automations.deleteAutomation') {
      recordRpc()
      const [{ scheduleId }] = args as [{ scheduleId: string; version: number }, string]
      const target = schedules.find((s) => s.id === scheduleId)
      if (!target) return route.fulfill({ status: 404, json: { error: 'scheduleNotFound' } })
      target.deleted = true
      target.status = 'cancelled'
      target.version += 1
      return route.fulfill({ json: { version: 1, ok: true, result: { schedule: target } } })
    }

    // 4. Environments Snapshot RPCs (keyed by templateKind 'claude' | 'codex')
    if (action === 'environments.getSnapshot') {
      const [input] = args as [{ templateKind?: 'claude' | 'codex' }]
      const kind = input.templateKind === 'codex' ? 'codex' : 'claude'
      snapshotQueries.push({ templateKind: kind })
      return route.fulfill({
        json: { version: 1, ok: true, result: { enabled: true, snapshot: snapshots[kind] } },
      })
    }
    if (action === 'environments.buildSnapshot') {
      recordRpc()
      const [input] = args as [{ templateKind?: 'claude' | 'codex' }]
      const kind = input.templateKind === 'codex' ? 'codex' : 'claude'
      snapshots[kind].revision += 1
      snapshots[kind].state = 'building'
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: { id: snapshots[kind].id, revision: snapshots[kind].revision },
        },
      })
    }

    // 5. Directory & Thread Organization RPCs
    if (action === 'task-runs.listConversations') {
      const [filter] = args as [{ search?: string; state?: string; pullState?: string } | undefined]
      let visible = conversations.filter((c) => !c.archived)
      if (filter?.search) {
        const q = filter.search.toLowerCase()
        visible = visible.filter((c) => c.title.toLowerCase().includes(q))
      }
      if (filter?.state && filter.state !== 'all') {
        visible = visible.filter((c) => c.state === filter.state)
      }
      if (filter?.pullState && filter.pullState !== 'all') {
        visible = visible.filter((c) =>
          filter.pullState === 'linked'
            ? c.pulls.length > 0
            : c.pulls.some((p) => p.state === filter.pullState),
        )
      }
      return route.fulfill({
        json: { version: 1, ok: true, result: { items: visible, cursor: null } },
      })
    }
    if (action === 'task-runs.setConversationOrganization') {
      recordRpc()
      const [{ id: targetDirId }, { field, value }] = args as [
        { kind: 'run'; id: string },
        { field: 'pinned' | 'archived'; value: boolean },
      ]
      const target = conversations.find((c) => c.id === targetDirId)
      if (target) {
        if (field === 'pinned') target.pinned = value
        if (field === 'archived') target.archived = value
      }
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: { archived: Boolean(target?.archived), pinned: Boolean(target?.pinned) },
        },
      })
    }

    if (action === 'agents.getIssueThread') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            thread: {
              id: RUN_ID,
              threadId: THREAD_ID,
              latestRunId: RUN_ID,
              issueId: TASK_1_ID,
              factoryTaskId: FACTORY_TASK_ID,
              continuation: null,
              detail: { name: '实现 Checkpoint Diff 与沙箱控制', agentName: 'Codex' },
              ownedByCurrentUser: true,
              status: 'succeeded',
              stopping: false,
              replyAvailable: true,
              prompt: '接入真实 Git Checkpoint Diff、沙箱生命周期与 Git 分支状态',
            },
            chunks: [
              {
                at: { $mikka: 'date', value: ISO },
                chunk: {
                  type: 'text',
                  text: '已接入真实 `agents.getThreadChanges` 检查点变更、沙箱暂停/恢复与保持唤醒控制。',
                },
              },
            ],
            chunksAppend: false,
            chunkCursor: null,
            messages: [],
            historyPage: { count: 1, latest: null, before: null, append: false, chain: THREAD_ID },
          },
        },
      })
    }
    if (action === 'agents.listThreadPulls') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: [
            {
              runId: RUN_ID,
              repo: 'aspectly-labs/Mikka-frontend',
              number: 48,
              title: 'feat: Wave 4 Capy L2/L3 & Real Checkpoints',
              url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/48',
              state: 'open',
              headSha: SHA,
              autoMerge: false,
              mergeIntentState: null,
            },
          ],
        },
      })
    }

    const responses: Record<string, unknown> = {
      'agents.getThreadModelMenu': null,
      'agents.listDevices': [
        { id: RUN_ID, name: '开发机', enabled: true, harnesses: [{ harness: 'codex', installed: true }] },
      ],
      'model-order.getModelOrder': {
        preferredHarness: 'codex',
        defaultEffort: 'medium',
        location: 'cloud',
        cloudReady: true,
        threadDevices: [{ id: RUN_ID, name: '开发机', harnesses: ['codex'] }],
        entries: [{ id: 'cloud', model: 'cloud-model', ...claudeRoute, block: null }],
        cloudModels: { cloud: 'ready' },
        candidates: [{ model: 'cloud-model', name: '云端模型', ...claudeRoute }],
      },
      'agents.listAgents': [{ id: BOT.id, name: '设备 Codex', deviceId: RUN_ID, harness: 'codex' }],
      'preferences.reportTimeZone': ZONE,
      'preferences.getTimeZoneSetting': ZONE,
      'preferences.setTimeZone': { ...ZONE, source: 'manual', timeZone: args[0] },
      'coordinator.syncCoordinatorChat': {
        chat: {
          botId: BOT.id,
          items: [],
          expectedQuestionId: null,
          working: false,
          enabled: true,
          error: null,
          sources: {},
          artifacts: {},
        },
      },
      'coordinator.getBotCommands': {
        commands: [{ name: 'help', description: '帮助', _meta: { source: 'test' } }],
      },
      'execution-settings.getBotModelMenu': {
        current: deepSeekModel,
        groups: [],
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })

  return {
    mutations,
    machineRpcRunIds,
    snapshotQueries,
    setChangesMode: (mode: 'ready' | 'tooLarge' | 'none') => {
      changesMode = mode
    },
  }
}

test('Wave 4 Test 1: Real Git Checkpoint Diff + Sandbox latestRunId (pause/resume/persisted keepAwake) + Git branch status', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const session = await mockWave4Workspace(page, { changesMode: 'ready', initialKeepAwake: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  const tablist = panel.getByRole('tablist', { name: '线程检查器' })
  const diffTab = tablist.getByRole('tab', { name: /变更/ })
  const sandboxTab = tablist.getByRole('tab', { name: /沙箱/ })

  // 1A. Inspector 变更 tab -> real checkpoint diff (added/modified/renamed/binary, 18 行未修改, GitHub links, no duplicate non-renamed path row)
  await diffTab.click()
  const diffViewer = panel.locator('[data-slot="inspector-diff"] [data-slot="diff-viewer"]')
  await expect(diffViewer).toHaveAttribute('data-diff-source', 'checkpoint')
  await expect(diffTab).toContainText('4')

  const diffFiles = diffViewer.locator('[data-slot="diff-file"]')
  await expect(diffFiles).toHaveCount(4)
  await expect(diffFiles.nth(0)).toHaveAttribute('data-diff-file-status', 'added')
  await expect(diffFiles.nth(1)).toHaveAttribute('data-diff-file-status', 'modified')
  await expect(diffFiles.nth(2)).toHaveAttribute('data-diff-file-status', 'renamed')
  await expect(diffFiles.nth(3)).toHaveAttribute('data-diff-file-status', 'added')
  await expect(diffFiles.nth(0).locator('[data-slot="diff-file-meta"]')).not.toContainText(
    'packages/client/src/workspace.ts',
  )

  const foldRow = diffViewer.locator('[data-slot="diff-unchanged-divider"]')
  await expect(foldRow).toHaveAttribute('data-unchanged-count', '18')
  await expect(foldRow).toContainText('18 行未修改')
  await expect(diffViewer.locator('[data-slot="diff-file-rename"]')).toContainText(
    'packages/patterns/src/legacy-diff.ts',
  )
  await expect(diffViewer.locator('[data-slot="diff-file-binary"]')).toHaveText('二进制文件')
  await expect(diffViewer.locator('[data-slot="diff-binary-notice"]')).toContainText(
    '二进制文件暂不支持行级对比',
  )
  const ghLinks = diffViewer.locator('[data-slot="diff-file-github-link"]')
  await expect(ghLinks).toHaveCount(4)
  await expect(ghLinks.first()).toHaveAttribute(
    'href',
    'https://github.com/aspectly-labs/Mikka-frontend/pull/48/files#diff-1',
  )

  await panel.locator('[data-slot="inspector-diff"]').getByText('分栏对比', { exact: true }).click()
  await expect(diffViewer).toHaveAttribute('data-diff-layout', 'split')
  await expect(diffViewer.locator('[data-slot="diff-unchanged-divider"]')).toContainText('18 行未修改')
  await assertAccessibleAndNoOverflow(page)

  // 1B. Sandbox tab: persisted keepAwake=true loads as aria-pressed="true" from agents.getThreadMachineDetail(latestRunId)
  await sandboxTab.click()
  const machineCard = panel.locator('[data-slot="thread-machine-card"]')
  await expect(machineCard).toBeVisible()

  const gitStatus = panel.locator('[data-slot="thread-git-status"]')
  await expect(gitStatus).toHaveAttribute('data-git-availability', 'online')
  await expect(gitStatus.locator('[data-slot="thread-git-branch"]')).toHaveText('feat/wave4-capy-l2-l3')
  await expect(gitStatus.locator('[data-slot="thread-git-dirty-badge"]')).toContainText('2 个未提交变更')
  await expect(gitStatus.locator('[data-slot="thread-git-sync"]')).toHaveText('领先 2 · 落后 1')
  await expect(gitStatus.locator('[data-slot="thread-git-counts"]')).toContainText('已暂存 1 · 未跟踪 1')

  // Persisted keepAwake initializes as true from server truth, then toggles off -> false
  const keepAwakeBtn = machineCard.getByRole('button', { name: '保持唤醒', exact: true })
  await expect(keepAwakeBtn).toHaveAttribute('aria-pressed', 'true')
  await expect(machineCard.locator('[data-slot="thread-machine-controls"]')).toHaveAttribute(
    'data-keep-awake',
    'true',
  )
  await keepAwakeBtn.click()
  await expect(keepAwakeBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(machineCard.getByRole('status')).toHaveText('已关闭保持唤醒')

  // Pause sandbox -> switches button to 恢复沙箱 & Git status switches to 离线快照
  await machineCard.getByRole('button', { name: '暂停沙箱', exact: true }).click()
  await expect(machineCard.getByRole('status')).toHaveText('沙箱已暂停')
  await expect(machineCard.getByRole('button', { name: '恢复沙箱', exact: true })).toBeVisible()
  await expect(gitStatus).toHaveAttribute('data-git-availability', 'offline')
  await expect(gitStatus.locator('[data-slot="thread-git-offline-badge"]')).toHaveText('离线快照')

  // Resume sandbox -> returns to running + online Git status
  await machineCard.getByRole('button', { name: '恢复沙箱', exact: true }).click()
  await expect(machineCard.getByRole('status')).toHaveText('沙箱已恢复')
  await expect(machineCard.getByRole('button', { name: '暂停沙箱', exact: true })).toBeVisible()
  await expect(gitStatus).toHaveAttribute('data-git-availability', 'online')

  // Strictly assert ALL 4 sandbox/git RPCs targeted latestRunId (RUN_ID), NEVER THREAD_ID!
  const calledActions = new Set(session.machineRpcRunIds.map((entry) => entry.action))
  expect(calledActions).toEqual(
    new Set([
      'agents.getThreadMachineDetail',
      'agents.setThreadMachineKeepAwake',
      'agents.pauseOrResumeThreadMachine',
      'agents.getThreadGitStatus',
    ]),
  )
  for (const entry of session.machineRpcRunIds) {
    expect(entry.runId, `${entry.action} must target latestRunId (RUN_ID), not THREAD_ID`).toBe(RUN_ID)
  }

  const sandboxMutations = session.mutations.filter(
    (m) =>
      m.action === 'agents.setThreadMachineKeepAwake' || m.action === 'agents.pauseOrResumeThreadMachine',
  )
  expect(sandboxMutations.map((m) => m.action)).toEqual([
    'agents.setThreadMachineKeepAwake',
    'agents.pauseOrResumeThreadMachine',
    'agents.pauseOrResumeThreadMachine',
  ])
  for (const m of sandboxMutations) {
    expect(m.apiVersion).toBe('1')
    expect(m.idempotencyKey).toBeTruthy()
  }
  await assertAccessibleAndNoOverflow(page)

  // 1C. state: 'tooLarge' renders honest info notice
  session.setChangesMode('tooLarge')
  await page.reload()
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /变更/ }).click()
  const tooLarge = panel.locator('[data-slot="diff-too-large"]')
  await expect(tooLarge).toBeVisible()
  await expect(tooLarge).toContainText('这次改动过大，无法预览。')
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 4 Test 2: Tasks L2 search/filters + TaskDetail L3 drawer (Warp Factory badge, honest title-only saveIssue, read-only description, fail-closed canSteer, priority change, linked WorkThreads jump)', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const session = await mockWave4Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=tasks')

  const tasksPage = page.locator('[data-slot="tasks-page"]')
  await expect(tasksPage.locator('[data-slot="task-row"]')).toHaveCount(4)

  // Search filter + filtered empty + 清除筛选
  const searchInput = tasksPage.getByRole('searchbox', { name: '搜索任务' })
  await searchInput.fill('快照预热')
  await expect(tasksPage.locator('[data-slot="task-row"]')).toHaveCount(1)
  await expect(tasksPage).toContainText('DEV-42')

  await searchInput.fill('完全不存在的关键词')
  await expect(tasksPage.locator('[data-slot="tasks-empty"]')).toBeVisible()
  await tasksPage.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(tasksPage.locator('[data-slot="task-row"]')).toHaveCount(4)

  // Fail-closed canSteer=false check on DEV-43 (编辑 button and mutable pickers must NOT render)
  await tasksPage.getByRole('button', { name: /DEV-43\s*整理自动化执行历史文案/ }).click()
  const roDialog = page.getByRole('dialog')
  const roDetail = roDialog.locator('[data-slot="task-detail"]')
  await expect(roDetail).toBeVisible()
  await expect(roDetail.getByRole('button', { name: '编辑', exact: true })).toHaveCount(0)
  await expect(roDetail.getByLabel('任务优先级')).toHaveCount(0)
  await expect(roDetail.getByLabel('详情任务状态')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(roDialog).toHaveCount(0)

  // Status filter (进行中) + Priority filter (紧急)
  await tasksPage.locator('[data-slot="tasks-toolbar"]').getByText('进行中', { exact: true }).click()
  await expect(tasksPage.locator('[data-slot="task-row"]')).toHaveCount(1)
  await expect(tasksPage).toContainText('DEV-41')

  await tasksPage.getByLabel('筛选优先级').click()
  await page.getByRole('option', { name: '紧急', exact: true }).click()
  await expect(tasksPage.locator('[data-slot="task-row"]')).toHaveCount(1)

  // Open TaskDetail L3 right drawer for DEV-41
  await tasksPage.getByRole('button', { name: /DEV-41\s*接入真实 Git Checkpoint Diff/ }).click()
  const dialog = page.getByRole('dialog')
  const detail = dialog.locator('[data-slot="task-detail"]')
  await expect(detail).toBeVisible()

  // Live Warp Factory badge + honest read-only description with 正文由协作文档维护
  await expect(detail.locator('[data-slot="task-factory-stage"]')).toContainText('交给你')
  const desc = detail.locator('[data-slot="task-description"]')
  await expect(desc).toContainText('在右侧检查器接入真实 Git 变更、折叠未修改行与沙箱生命周期控制。')
  await expect(desc).toContainText('正文由协作文档维护')

  // Honest title-only inline edit via issues.saveIssue (NO fake 任务描述 input!)
  await detail.getByRole('button', { name: '编辑', exact: true }).click()
  const editor = detail.locator('[data-slot="task-editor"]')
  await expect(editor).toBeVisible()
  await expect(editor.getByLabel('任务描述')).toHaveCount(0)
  await editor.getByLabel('任务标题').fill('接入真实 Git Checkpoint Diff（已验证）')
  await editor.getByRole('button', { name: '保存更改', exact: true }).click()

  await expect(detail).toContainText('接入真实 Git Checkpoint Diff（已验证）')
  await expect(desc).toContainText('在右侧检查器接入真实 Git 变更、折叠未修改行与沙箱生命周期控制。')

  // Priority change via issues.changeIssuePriority
  await detail.getByLabel('任务优先级').click()
  await page.getByRole('option', { name: '高', exact: true }).click()
  await expect(detail.getByLabel('任务优先级')).toContainText('高')

  const saveMutation = session.mutations.find((m) => m.action === 'issues.saveIssue')
  expect(saveMutation).toBeTruthy()
  expect(saveMutation?.apiVersion).toBe('1')
  expect(saveMutation?.idempotencyKey).toBeTruthy()

  const priorityMutation = session.mutations.find((m) => m.action === 'issues.changeIssuePriority')
  expect(priorityMutation).toBeTruthy()
  expect(priorityMutation?.apiVersion).toBe('1')
  expect(priorityMutation?.idempotencyKey).toBeTruthy()

  // Linked WorkThreads: R-62 teammate privacy + one-click jump into owned thread
  const threadsSection = detail.locator('[data-slot="task-threads"]')
  await expect(threadsSection.locator('[data-slot="task-thread-item"]')).toHaveCount(2)
  await expect(threadsSection).toContainText('协作成员线程 · 仅本人可查看')
  await assertAccessibleAndNoOverflow(page)

  await threadsSection.getByRole('button', { name: /实现 Checkpoint Diff 与沙箱控制/ }).click()
  await expect(page.locator('[data-slot="thread-screen"]')).toBeVisible()
  await expect(page).toHaveURL(new RegExp('thread%3A' + THREAD_ID))
  errors.assertClean()
})

test('An automation creator can rename without changing the runner, timing, or instructions', async ({
  page,
}) => {
  await mockWave4Workspace(page)
  const definition = {
    title: '巡检',
    timezone: 'UTC',
    timing: { kind: 'interval', start: '2024-01-01T00:00:00.000Z', minutes: 30 },
    task: { kind: 'dispatch_task', botId: BOT.id, prompt: '汇总本周新增的问题' },
    eachRun: 'same_task',
    misfire: 'skip',
    maxLatenessMinutes: 60,
  }
  const item = {
    id: AUTO_2_ID,
    version: 1,
    owner_id: USER_ID,
    owner_name: 'Alex',
    run_as_user_id: crypto.randomUUID(),
    run_as_name: 'Rui',
    status: 'paused',
    next_at: null,
    definition,
  }
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'automations.getAutomation' && args[0] === item.id)
      return route.fulfill({ json: { version: 1, ok: true, result: { automation: item } } })
    if (action === 'automations.updateAutomation') {
      expect(args[0]).toEqual({
        scheduleId: item.id,
        version: 1,
        definition: { ...definition, title: '每周巡检' },
      })
      item.version++
      item.definition = args[0].definition
      return route.fulfill({ json: { version: 1, ok: true, result: { schedule: item } } })
    }
    return route.fallback()
  })
  await page.goto('/?view=automations&automation=' + item.id)
  const detail = page.locator('[data-slot="automation-detail"]')
  await expect(detail).toContainText('创建者 · Alex')
  await expect(detail).toContainText('执行人')
  await expect(detail).toContainText('Rui')
  await expect(detail.getByLabel('自动化工作内容')).not.toBeEditable()
  await detail.getByLabel('自动化标题').fill('每周巡检')
  await detail.getByRole('button', { name: '保存', exact: true }).click()
  await expect(detail.getByText('已保存更改')).toBeVisible()
  await expect(detail).toContainText('Rui')
})

test('An automation opens the recipient’s private Factory thread and returns to the same detail view', async ({
  page,
}) => {
  await mockWave4Workspace(page)
  const receipt = { threadId: THREAD_ID, requestedBy: USER_ID, title: '每周巡检结果', continued: true }
  const row = {
    id: OCC_1_ID,
    due_at: ISO,
    started_at: ISO,
    finished_at: ISO,
    status: 'succeeded',
    attempts: 1,
    error: null,
  }
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'automations.automationHistory' || args[0] !== AUTO_2_ID) return route.fallback()
    const occurrences = [
      { ...row, result: receipt },
      { ...row, id: OCC_2_ID, result: null },
    ]
    return route.fulfill({ json: { version: 1, ok: true, result: { occurrences } } })
  })
  const location = '/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_2_ID
  await page.goto(location)
  const detail = page.locator('[data-slot="automation-detail"]')
  await detail.getByText('运行历史', { exact: true }).click()
  const rows = detail.locator('[data-slot="automation-history-item"]')
  await expect(rows.first()).toContainText('已交给工厂')
  await expect(rows.nth(1)).toContainText('调度完成')
  await expect(rows.nth(1).getByRole('button')).toHaveCount(0)
  const link = rows.first().getByRole('button', { name: receipt.title, exact: true })
  await link.click()
  await expect(page.locator('[data-slot="thread-screen"]')).toBeVisible()
  await expect(page).toHaveURL(new RegExp('thread%3A' + THREAD_ID))
  await page.goBack()
  await expect(page).toHaveURL(location)
  await detail.getByText('运行历史', { exact: true }).click()
  await expect(link).toBeVisible()
})

test('Automation links read off-page details directly and never fall back to a revoked list row', async ({
  page,
}) => {
  await mockWave4Workspace(page)
  const cursors: unknown[] = []
  const history: string[] = []
  let revoked = false
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'automations.listAutomations') {
      if (revoked) return route.fallback()
      cursors.push(args[0].cursor)
      return route.fulfill({ json: { version: 1, ok: true, result: { schedules: [], nextCursor: 'next' } } })
    }
    if (action === 'automations.automationHistory') {
      history.push(args[0])
      if (revoked) return route.fulfill({ status: 403 })
    }
    if (action === 'automations.getAutomation') {
      expect(args[1]).toBe(WORKSPACE.id)
      if (revoked) return route.fulfill({ status: 403 })
    }
    return route.fallback()
  })
  await page.goto('/?section=automations&automation=' + AUTO_1_ID)
  const detail = page.locator('[data-slot="automation-detail"]')
  await detail.getByText('运行历史', { exact: true }).click()
  const runs = detail.locator('[data-slot="automation-history-item"]')
  await expect(runs).toHaveCount(2)
  revoked = true
  await detail.getByRole('button', { name: '刷新运行历史' }).click()
  await expect(detail.getByRole('alert')).toBeVisible()
  await expect(runs).toHaveCount(0)
  const historyReads = history.length
  await detail.getByRole('button', { name: '自动化', exact: true }).click()
  await expect(detail).toHaveCount(0)
  await expect(page).toHaveURL('/?view=automations&factory=' + BOT.id)
  await expect(page.getByRole('button', { name: '加载更多', exact: true })).toBeVisible()
  revoked = false
  await page.goto('/?view=automations&automation=' + crypto.randomUUID())
  await expect(detail.getByText('该自动化已不存在或已被删除')).toBeVisible()
  revoked = true
  await page.goto('/?view=automations&automation=' + AUTO_1_ID)
  await expect(detail.getByRole('alert')).toBeVisible()
  await expect(detail.locator('[data-slot="automation-editor"]')).toHaveCount(0)
  expect(cursors.every((value) => value === undefined)).toBe(true)
  expect(history).toHaveLength(historyReads)
  expect(history.every((id) => id === AUTO_1_ID)).toBe(true)
})

test('Wave 4 Test 3: Automations grouped table + switch toggle + full-canvas detail/runs view (zh-CN timestamps, multiline Textarea, strict lossless updateAutomation, pin, 2-step delete)', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const session = await mockWave4Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=automations')

  const autoPage = page.locator('[data-slot="automations-page"]')
  await expect(autoPage.locator('[data-slot="automations-table"]').first()).toBeVisible()
  await expect(autoPage.locator('[data-slot="automations-toolbar"]')).toBeVisible()
  await expect(autoPage.getByRole('columnheader', { name: '自动化', exact: true }).first()).toBeVisible()
  await expect(autoPage.getByRole('columnheader', { name: '触发方式', exact: true }).first()).toBeVisible()
  await expect(autoPage.getByRole('columnheader', { name: '上次触发', exact: true }).first()).toBeVisible()
  await expect(autoPage.getByRole('columnheader', { name: '启用', exact: true }).first()).toBeVisible()
  const rows = autoPage.locator('[data-slot="automation-row"]')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: '每周依赖巡检' })).toContainText('从未')
  await expect(
    rows.filter({ hasText: '每日回归检查' }).locator('time[datetime="2026-12-25T09:00:02.000Z"]'),
  ).toBeVisible()
  await expect(autoPage.locator('[data-slot="automation-pinned-badge"]')).toHaveText('已置顶')

  // Accessible role="switch" pauses and resumes directly via real schedule RPCs
  const dailySwitch = autoPage.getByRole('switch', { name: '启用 每日回归检查', exact: true })
  await expect(dailySwitch).toHaveAttribute('aria-checked', 'true')
  await dailySwitch.click()
  await expect(dailySwitch).toHaveAttribute('aria-checked', 'false')
  await dailySwitch.click()
  await expect(dailySwitch).toHaveAttribute('aria-checked', 'true')

  // Open full-canvas Automation Detail for 每日回归检查
  await autoPage.getByRole('button', { name: '每日回归检查', exact: true }).click()
  await expect(page).toHaveURL('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_1_ID)
  const detail = page.locator('[data-slot="automation-detail"]')
  await expect(detail).toBeVisible()
  const schedInfo = detail.locator('[data-slot="automation-schedule-info"]')
  await expect(schedInfo).toContainText('生产构建环境')
  // Compact zh-CN 24h timestamp format (ZERO English AM/PM)
  await expect(schedInfo).not.toContainText(/\b(?:AM|PM)\b/)

  // Verify Runs tab KPI summary & execution history items (no AM/PM)
  await detail.getByText('运行历史', { exact: true }).click()
  await expect(detail.locator('[data-slot="automation-runs-summary"]')).toBeVisible()
  const historySection = detail.locator('[data-slot="automation-history"]')
  const historyItems = historySection.locator('[data-slot="automation-history-item"]')
  await expect(historyItems).toHaveCount(2)
  const taskLink = historyItems
    .first()
    .getByRole('button', { name: 'DEV-44 · 每日回归巡检报告', exact: true })
  await expect(historyItems.first()).toContainText('已派发')
  await expect(historyItems.nth(1).getByRole('button')).toHaveCount(0)
  await expect(historyItems.nth(1)).toContainText('尝试 2 次')
  await expect(historyItems.nth(1)).toContainText('沙箱构建超时，请检查依赖缓存')
  await expect(historySection).not.toContainText(/\b(?:AM|PM)\b/)

  await taskLink.click()
  await expect(page).toHaveURL('/?view=tasks&factory=' + BOT.id + '&issue=' + TASK_4_ID)
  const task = page.getByRole('dialog').locator('[data-slot="task-detail"]')
  await expect(task.getByText('DEV-44', { exact: true })).toBeVisible()
  await expect(task.getByText('每日回归巡检报告', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/?view=automations&factory=' + BOT.id + '&automation=' + AUTO_1_ID)
  await detail.getByText('运行历史', { exact: true }).click()
  await expect(taskLink).toBeVisible()

  // Return to Configuration tab
  await detail.getByText('配置', { exact: true }).click()

  // Pin toggle via top-bar menu
  await detail.getByRole('button', { name: '更多操作 每日回归检查', exact: true }).click()
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
  await expect(detail).toContainText('已置顶')

  // Multiline <Textarea aria-label="自动化工作内容"> + strict lossless automations.updateAutomation
  const editor = detail.locator('[data-slot="automation-editor"]')
  const promptArea = editor.locator('textarea[aria-label="自动化工作内容"]')
  await expect(promptArea).toBeVisible()
  const multilinePrompt = '第一行：执行 pnpm verify\n第二行：运行 Playwright E2E 并汇总'
  await editor.getByLabel('自动化标题').fill('每日全量回归检查')
  await promptArea.fill(multilinePrompt)
  await detail.getByRole('button', { name: '保存', exact: true }).click()
  await expect(detail.getByRole('status')).toContainText('已保存更改')

  const updateMutation = session.mutations.find((m) => m.action === 'automations.updateAutomation')
  expect(updateMutation).toBeTruthy()
  const [updateInput] = updateMutation!.payload as [
    { definition: Record<string, unknown> & { task?: Record<string, unknown> } },
  ]
  expect(updateInput.definition).toMatchObject({
    title: '每日全量回归检查',
    events: PRESERVED_SCHEDULE_FIELDS.events,
    webhook: PRESERVED_SCHEDULE_FIELDS.webhook,
    notify: PRESERVED_SCHEDULE_FIELDS.notify,
    maxConcurrent: PRESERVED_SCHEDULE_FIELDS.maxConcurrent,
    maxRunsPerDay: PRESERVED_SCHEDULE_FIELDS.maxRunsPerDay,
    eachRun: PRESERVED_SCHEDULE_FIELDS.eachRun,
    task: {
      kind: 'dispatch_task',
      botId: BOT.id,
      prompt: multilinePrompt,
    },
  })
  // Strict backend definitionSchema rejects legacy extra keys
  expect('model' in updateInput.definition).toBe(false)
  expect('machineSize' in updateInput.definition).toBe(false)
  expect('runs' in updateInput.definition).toBe(false)
  expect('agent' in (updateInput.definition.task ?? {})).toBe(false)
  await assertAccessibleAndNoOverflow(page)

  // 2-step confirm delete via top-bar menu: 1st click opens confirmation banner, NEVER deletes immediately
  await detail.getByRole('button', { name: '更多操作 每日全量回归检查', exact: true }).click()
  await page.getByRole('menuitem', { name: '删除自动化', exact: true }).click()
  const deleteConfirm = detail.locator('[data-slot="automation-delete-confirm"]')
  await expect(deleteConfirm).toBeVisible()
  expect(session.mutations.filter((m) => m.action === 'automations.deleteAutomation')).toHaveLength(0)

  await deleteConfirm.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(detail).toHaveCount(0)
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(1)

  for (const actionName of [
    'automations.pauseAutomation',
    'automations.resumeAutomation',
    'automations.pinAutomation',
    'automations.updateAutomation',
    'automations.deleteAutomation',
  ]) {
    const found = session.mutations.find((m) => m.action === actionName)
    expect(found, `Expected mutation ${actionName}`).toBeTruthy()
    expect(found?.apiVersion).toBe('1')
    expect(found?.idempotencyKey).toBeTruthy()
  }
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Automations L2 toolbar filters by search/status/scheduled, and renders — when last_run_at is omitted', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWave4Workspace(page)
  const manySchedules = [
    { id: AUTO_1_ID, title: '每日回归检查', status: 'active', last_run_at: '2026-12-25T09:00:02.000Z' },
    { id: AUTO_2_ID, title: '每周依赖巡检', status: 'paused', last_run_at: null },
    { id: '00000000-0000-4000-8000-000000000063', title: 'Slack 提及分诊', status: 'active' },
    { id: '00000000-0000-4000-8000-000000000064', title: 'PR 自动审查', status: 'active', last_run_at: null },
    {
      id: '00000000-0000-4000-8000-000000000065',
      title: '安全漏洞扫描',
      status: 'paused',
      last_run_at: null,
    },
    {
      id: '00000000-0000-4000-8000-000000000066',
      title: '周报自动汇总',
      status: 'active',
      last_run_at: null,
    },
  ].map((row) => ({
    id: row.id,
    version: 1,
    owner_id: USER_ID,
    status: row.status,
    next_at: null,
    ...('last_run_at' in row ? { last_run_at: row.last_run_at } : {}),
    definition: {
      title: row.title,
      timezone: 'UTC',
      timing: { kind: 'manual' },
      task: { kind: 'dispatch_task', botId: BOT.id, prompt: row.title },
    },
  }))
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'automations.listAutomations') {
      return route.fulfill({
        json: { version: 1, ok: true, result: { schedules: manySchedules, nextCursor: null } },
      })
    }
    return route.fallback()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=automations')

  const autoPage = page.locator('[data-slot="automations-page"]')
  const toolbar = autoPage.locator('[data-slot="automations-toolbar"]')
  await expect(toolbar).toBeVisible()
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(6)
  await expect(
    autoPage.locator('[data-slot="automation-row"]').filter({ hasText: 'Slack 提及分诊' }),
  ).toContainText('—')

  await toolbar.getByText('已启用', { exact: true }).click()
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(4)

  await toolbar.getByText('已暂停', { exact: true }).click()
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(2)

  await toolbar.getByRole('searchbox', { name: '搜索自动化', exact: true }).fill('漏洞')
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(1)
  await expect(autoPage).toContainText('安全漏洞扫描')

  await toolbar.getByRole('searchbox', { name: '搜索自动化', exact: true }).fill('不存在的自动化')
  await expect(autoPage.locator('[data-slot="automations-empty"]')).toBeVisible()
  await autoPage.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(autoPage.locator('[data-slot="automation-row"]')).toHaveCount(6)

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 4 Test 4: Environments L2/L3 (Claude/Codex snapshot switcher, accessible Textarea PATCH instructions with Stripe headers, clean metadata, wired Settings sibling)', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const session = await mockWave4Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=environments')

  const envList = page.locator('[data-slot="environment-list"]')
  await expect(envList.locator('[data-slot="environment-count"]')).toHaveText('2')
  await expect(envList.locator('[data-slot="environment-card"]')).toHaveCount(2)
  await expect(envList.locator('[data-slot="environment-repo-badge"]').first()).toHaveText(
    'aspectly-labs/Mikka-frontend',
  )

  // Search filter + filtered empty + 清除筛选
  const search = envList.getByRole('searchbox', { name: '搜索环境' })
  await search.fill('预发')
  await expect(envList.locator('[data-slot="environment-card"]')).toHaveCount(1)
  await expect(envList).toContainText('显示 1 / 2')

  await search.fill('no-such-env')
  await expect(envList.locator('[data-slot="environment-empty"]')).toBeVisible()
  await envList.getByRole('button', { name: '清除筛选', exact: true }).click()
  await expect(envList.locator('[data-slot="environment-card"]')).toHaveCount(2)

  // Open L3 Environment Detail Drawer for 生产构建环境
  const prodCard = envList.locator('[data-slot="environment-card"]').first()
  await prodCard.getByRole('button', { name: '配置', exact: true }).click()

  const dialog = page.getByRole('dialog')
  const detail = dialog.locator('[data-slot="environment-detail"]')
  await expect(detail).toBeVisible()

  // Snapshot section: default Claude ready + NO raw UUID prefix + switch to Codex + 重建快照 with templateKind='codex'
  const snapshotSection = detail.locator('[data-slot="environment-snapshot"]')
  await expect(snapshotSection.locator('[data-slot="environment-snapshot-status"]')).toHaveText('就绪')
  await expect(snapshotSection).toContainText('v4')
  await expect(snapshotSection).not.toContainText('97a4f2c1')

  await snapshotSection.getByText('Codex', { exact: true }).click()
  await expect(snapshotSection.locator('[data-slot="environment-snapshot-status"]')).toHaveText('已过期')
  await expect(snapshotSection).toContainText('v2')
  await expect(snapshotSection).toContainText('codex template: lockfile hash changed')
  expect(session.snapshotQueries.some((q) => q.templateKind === 'codex')).toBe(true)

  await snapshotSection.getByRole('button', { name: '重建快照', exact: true }).click()
  await expect(snapshotSection.getByRole('status')).toContainText('已提交快照重建请求（v3）')
  await expect(snapshotSection.locator('[data-slot="environment-snapshot-status"]')).toHaveText('构建中')

  const buildSnapMutation = session.mutations.find((m) => m.action === 'environments.buildSnapshot')
  expect(buildSnapMutation).toBeTruthy()
  expect(buildSnapMutation?.apiVersion).toBe('1')
  expect(buildSnapMutation?.idempotencyKey).toBeTruthy()
  expect((buildSnapMutation!.payload as [{ templateKind: string }])[0].templateKind).toBe('codex')

  // Instructions section: accessible <Textarea aria-label="环境指令"> + multiline PATCH with Stripe headers
  const instSection = detail.locator('[data-slot="environment-instructions"]')
  const editor = instSection.getByRole('textbox', { name: '环境指令', exact: true })
  await expect(editor).toHaveValue('优先运行 pnpm verify 与 Playwright 回归，禁止绕过语义 token。')
  await expect(instSection.locator('[data-slot="environment-instructions-count"]')).toContainText('/ 2000')

  const nextInstructions = '始终使用 Node 24 执行 pnpm verify。\n每次发布前验证 WCAG 2.2 AA。'
  await editor.fill(nextInstructions)
  await expect(instSection.getByRole('button', { name: '放弃更改', exact: true })).toBeVisible()
  await instSection.getByRole('button', { name: '保存指令', exact: true }).click()
  await expect(instSection.locator('p[role="status"]')).toHaveText('已保存环境指令')

  const patchInst = session.mutations.find(
    (m) => m.kind === 'rest' && m.path.endsWith('/environments/' + ENV_1_ID + '/instructions'),
  )
  expect(patchInst).toBeTruthy()
  expect(patchInst?.method).toBe('PATCH')
  expect(patchInst?.apiVersion).toBe('1')
  expect(patchInst?.idempotencyKey).toBeTruthy()
  expect(patchInst?.payload).toEqual({ instructions: nextInstructions, revision: 2 })

  // Clean linked repositories (owner/repo only, NO raw v2/github/... echo)
  const reposSection = detail.locator('[data-slot="environment-repositories"]')
  await expect(reposSection).toContainText('aspectly-labs/Mikka')
  await expect(reposSection).not.toContainText('v2/github/')
  await assertAccessibleAndNoOverflow(page)
  await page.keyboard.press('Escape')

  // Sibling surface wiring: Settings -> 环境 opens the SAME real L3 drawer (zero fallback stub!)
  await page.goto('/?view=settings&section=environments')
  await page
    .locator('[data-slot="environment-card"]')
    .first()
    .getByRole('button', { name: '配置', exact: true })
    .click()
  const settingsDetail = page.getByRole('dialog').locator('[data-slot="environment-detail"]')
  await expect(settingsDetail.locator('[data-slot="environment-snapshot"]')).toBeVisible()
  await expect(settingsDetail.getByRole('textbox', { name: '环境指令', exact: true })).toHaveValue(
    nextInstructions,
  )
  await expect(settingsDetail).not.toContainText('请在左侧「环境」页面管理')
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 4 Test 5: Directory L2 ⋯ actions (置顶/归档/复制链接) + Sidebar single-line workspace header + Mobile Factory stage auto-scroll & left fade', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await page.addInitScript(() => {
    const writes: string[] = []
    ;(window as unknown as { __copiedTexts: string[] }).__copiedTexts = writes
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          writes.push(text)
        },
      },
    })
  })

  const session = await mockWave4Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=threads')

  // 5A. Icon Rail workspace trigger + Sidebar single-line active context header (ZERO 2-line wrap!)
  const switcherBtn = button(page, '切换工作区')
  await expect(switcherBtn).toBeVisible()
  await expect(switcherBtn).toHaveAttribute('title', '测试工作区')
  const contextHeader = page.getByRole('button', { name: /^切换工厂:/ })
  await expect(contextHeader).toBeVisible()
  const labelMetrics = await contextHeader.evaluate((btn) => {
    const span = btn.querySelector('span.truncate')
    if (!span) return null
    const rect = span.getBoundingClientRect()
    const style = window.getComputedStyle(span)
    const lineHeight = Number.parseFloat(style.lineHeight) || 20
    return { height: rect.height, lineHeight, text: span.textContent?.trim() ?? '' }
  })
  expect(labelMetrics).not.toBeNull()
  expect(labelMetrics!.text).toBe(WORKSPACE.name)
  expect(labelMetrics!.height, 'Sidebar context header title must stay on a single line').toBeLessThanOrEqual(
    labelMetrics!.lineHeight * 1.4,
  )

  // 5B. Directory L2 (Threads): Warp quick-filter pills, count summary, canonical 6-state status badges, inline PR pills, ⋯ DropdownMenu (置顶 / 复制链接 / 归档)
  const directory = page.locator('[data-slot="directory"]')
  await expect(directory.getByRole('heading', { level: 1, name: '线程', exact: true })).toBeVisible()
  await expect(directory.getByRole('button', { name: '全部', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(directory.getByRole('button', { name: 'PR', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('3')
  await expect(directory.locator('[data-slot="directory-row"]')).toHaveCount(3)
  await expect(directory.locator('[data-slot="thread-status-badge"]').first()).toHaveText('需要你')
  await expect(directory.locator('[data-slot="pull-state-badge"]').first()).toHaveText('开放中')

  const firstMore = directory.getByRole('button', { name: '更多操作 实现 Checkpoint Diff 与沙箱控制' })
  await firstMore.click()
  await page.getByRole('menuitem', { name: '置顶', exact: true }).click()
  await expect(directory.locator('[data-slot="directory-status"]')).toHaveText(/^已置顶\u00A0?$/)
  await expect(directory.locator('[data-slot="directory-row"]').first()).toHaveAttribute(
    'data-pinned',
    'true',
  )

  await firstMore.click()
  await page.getByRole('menuitem', { name: '复制链接', exact: true }).click()
  await expect(directory.locator('[data-slot="directory-status"]')).toHaveText(/^已复制链接\u00A0?$/)
  const copied = await page.evaluate(() => (window as unknown as { __copiedTexts: string[] }).__copiedTexts)
  expect(copied[0]).toContain('view=thread%3A' + THREAD_ID)

  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'))
  })
  await firstMore.click()
  await page.getByRole('menuitem', { name: '复制链接', exact: true }).click()
  await expect(directory.locator('[data-slot="directory-status"]')).toHaveText('复制链接失败')
  await expect(directory.locator('[data-slot="directory-status"]')).toHaveAttribute('data-failed', '')

  await directory.getByRole('button', { name: '更多操作 排查环境快照构建日志' }).click()
  await page.getByRole('menuitem', { name: '归档', exact: true }).click()
  await expect(directory.locator('[data-slot="directory-status"]')).toHaveText(/^已归档\u00A0?$/)
  await expect(directory.locator('[data-slot="directory-row"]')).toHaveCount(2)
  await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('2')

  const orgMutations = session.mutations.filter((m) => m.action === 'task-runs.setConversationOrganization')
  expect(orgMutations).toHaveLength(2)
  for (const m of orgMutations) {
    expect(m.apiVersion).toBe('1')
    expect(m.idempotencyKey).toBeTruthy()
  }
  await assertAccessibleAndNoOverflow(page)

  // At 390px and 320px the single-row 44px thread header truncates cleanly with zero overflow.
  const header = page.locator('[data-slot="thread-header"]')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/?view=thread%3A' + THREAD_ID)
    await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
    await expect(header).toHaveAttribute('data-stage', 'handoff')
    await expect(header).toBeVisible()
    await assertAccessibleAndNoOverflow(page)
  }
  errors.assertClean()
})

test('Wave 4 Test 6: Full WCAG 2.2 AA audit + zero overflow + Desktop 1440 & Mobile 390 Light/Dark 7-screenshot matrix', async ({
  page,
}, testInfo) => {
  test.slow()
  const screenshotDir = process.env.WAVE4_SCREENSHOT_DIR || testInfo.outputPath('wave4')
  mkdirSync(screenshotDir, { recursive: true })
  const errors = attachErrorTracking(page)

  await mockWave4Workspace(page, { changesMode: 'ready', initialKeepAwake: true })

  // 1. Desktop 1440x900 Light: Checkpoint Diff in Right Rail Inspector
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /变更/ }).click()
  await expect(panel.locator('[data-slot="diff-viewer"]')).toHaveAttribute('data-diff-source', 'checkpoint')
  await expect(panel.locator('[data-slot="diff-unchanged-divider"]')).toContainText('18 行未修改')
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-light-checkpoint-diff-sandbox.png'),
  })

  // 2. Desktop 1440x900 Light: Environments L2 + L3 detail drawer open (Claude/Codex switcher + Textarea)
  await page.goto('/?view=environments')
  await page
    .locator('[data-slot="environment-card"]')
    .first()
    .getByRole('button', { name: '配置', exact: true })
    .click()
  await expect(page.locator('[data-slot="environment-detail"]')).toBeVisible()
  await expect(page.locator('[data-slot="environment-snapshot-status"]')).toHaveText('就绪')
  await expect(page.locator('[data-slot="environment-instructions"]')).toContainText('已配置')
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-light-environments-l3.png'),
  })
  await page.keyboard.press('Escape')

  // Switch to Dark mode via Settings -> 外观
  await page.goto('/?view=settings&section=appearance')
  await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible()
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await assertAccessibleAndNoOverflow(page)

  // 3. Desktop 1440x900 Dark: Sandbox Inspector tab (pause/resume, persisted 保持唤醒=true, online Git branch/status)
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(page.locator('html')).toHaveClass(/dark/)
  const darkPanel = page.locator('[data-slot="context-panel"]')
  await darkPanel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /沙箱/ }).click()
  await expect(darkPanel.locator('[data-slot="thread-machine-card"]')).toBeVisible()
  await expect(
    darkPanel
      .locator('[data-slot="thread-machine-card"]')
      .getByRole('button', { name: '保持唤醒', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(darkPanel.locator('[data-slot="thread-git-status"]')).toHaveAttribute(
    'data-git-availability',
    'online',
  )
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-dark-sandbox-inspector.png'),
  })

  // 4. Desktop 1440x900 Dark: Tasks L2 + TaskDetail L3 right drawer open
  await page.goto('/?view=tasks')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('button', { name: /DEV-41\s*接入真实 Git Checkpoint Diff/ }).click()
  await expect(page.locator('[data-slot="task-detail"]')).toBeVisible()
  await expect(page.locator('[data-slot="task-factory-stage"]')).toContainText('交给你')
  await expect(page.locator('[data-slot="task-thread-item"]')).toHaveCount(2)
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-dark-task-detail-l3.png'),
  })
  await page.keyboard.press('Escape')

  // 5. Desktop 1440x900 Dark: Automations full-canvas detail & runs view
  await page.goto('/?view=automations')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByRole('button', { name: '每日回归检查', exact: true }).click()
  const darkDetail = page.locator('[data-slot="automation-detail"]')
  await expect(darkDetail).toBeVisible()
  await darkDetail.getByText('运行历史', { exact: true }).click()
  await expect(darkDetail.locator('[data-slot="automation-history-item"]')).toHaveCount(2)
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-dark-automations-l3.png'),
  })
  await darkDetail.getByRole('button', { name: '自动化', exact: true }).click()

  // 6. Mobile 390x844 Dark: Directory L2 with ⋯ actions menu open
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=threads')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('[data-slot="directory-row"]')).toHaveCount(3)
  await page.getByRole('button', { name: '更多操作 实现 Checkpoint Diff 与沙箱控制' }).click()
  await expect(page.getByRole('menuitem', { name: '置顶', exact: true })).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'mobile-390-dark-directory-actions.png'),
  })
  await page.keyboard.press('Escape')

  // Switch back to Light mode for Mobile 390x844 Thread header
  await page.goto('/?view=settings&section=appearance')
  await button(page, '浅色').click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  // 7. Mobile 390x844 Light: Single-row thread header + inline handoff
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const mobileHeader = page.locator('[data-slot="thread-header"]')
  await expect(mobileHeader).toHaveAttribute('data-stage', 'handoff')
  await expect(mobileHeader).toBeVisible()
  await expect(button(page, '合并 PR')).toBeEnabled()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'mobile-390-light-factory-progress.png'),
  })

  errors.assertClean()
})
