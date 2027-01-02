import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { claudeRoute, createWave2FixtureState, deepSeekModel } from './fixtures'

const WEB_URL = process.env.E2E_WEB_URL ?? process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182'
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
const QA_THREAD_ID = '00000000-0000-4000-8000-000000000014'
const QA_TASK_ID = '00000000-0000-4000-8000-000000000016'
const QA_RUN_ID = '00000000-0000-4000-8000-000000000015'
const ISSUE_ID = '00000000-0000-4000-8000-000000000021'
const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000022'
const ATTEMPT_ID = '00000000-0000-4000-8000-000000000023'
const CANDIDATE_ID = '00000000-0000-4000-8000-000000000024'
const EVENT_ID = '00000000-0000-4000-8000-000000000026'
const QUESTION_ID = '00000000-0000-4000-8000-000000000027'
const APPROVAL_ID = '00000000-0000-4000-8000-000000000028'
const ISO = '2026-12-25T15:00:00.000Z'
const SHA = 'a'.repeat(40)
const PR_URL = 'https://github.com/aspectly-labs/Mikka-frontend/pull/42'
const DIGEST = 'b'.repeat(64)
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

const REVIEW_PLAN = {
  runId: RUN_ID,
  digest: 'c'.repeat(64),
  title: '文件差异检查器',
  summary: '在同一个检查器里查看文件改动，保留当前选择。',
  sections: [{ heading: '布局', items: ['宽屏下对照显示修改前后的内容。', '窄屏下合并为单列。'] }],
  criteria: [
    { heading: '切换文件', items: ['用方向键切换文件时，焦点留在文件树中。'] },
    { heading: '调整窗口', items: ['改变窗口宽度后，选中的文件保持不变。'] },
  ],
}

const SAMPLE_CHANGES = {
  state: 'ready',
  changes: {
    files: [
      {
        path: 'packages/ui/src/tabs.tsx',
        previousPath: null,
        status: 'modified',
        binary: false,
        additions: 2,
        deletions: 1,
        blocks: [
          { kind: 'line', line: { kind: 'removed', old: 12, new: null, text: 'const active = value' } },
          {
            kind: 'line',
            line: { kind: 'added', old: null, new: 12, text: 'const active = value || items[0]?.value' },
          },
          {
            kind: 'line',
            line: {
              kind: 'added',
              old: null,
              new: 13,
              text: 'const hasBadges = items.some((item) => item.badge)',
            },
          },
        ],
      },
    ],
    additions: 2,
    deletions: 1,
  },
}

const SAMPLE_CODE_BODY = [
  'export function computeWarpScore(stages: readonly string[]): number {',
  '  return stages.filter(Boolean).length * 25',
  '}',
].join('\n')

const SAMPLE_BOT_MARKDOWN = [
  '已完成代码检查并定位关键变更，汇总如下：',
  '',
  '```ts',
  SAMPLE_CODE_BODY,
  '```',
  '',
  '- **Warp Factory**：已接入真实 `flow` / `activity` / `approval` 协议',
  '- **WCAG 2.2 AA**：浅色与深色模式通过自动可访问性与零横向溢出检查',
].join('\n')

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
  await page.evaluate(async () => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const finite = document.getAnimations().filter((animation) => {
      const timing = animation.effect?.getComputedTiming()
      return Boolean(
        timing && Number.isFinite(Number(timing.endTime)) && Number.isFinite(Number(timing.iterations)),
      )
    })
    if (finite.length) await Promise.allSettled(finite.map((animation) => animation.finished))
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  })
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const seriousOrCritical = violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')
  expect(
    seriousOrCritical.map((v) => [v.id, v.impact, v.nodes.map((n) => [n.html, n.failureSummary])]),
    'Expected zero critical/serious WCAG 2.2 AA violations',
  ).toEqual([])
  expect(
    violations.map((v) => [v.id, v.impact, v.nodes.map((n) => [n.html, n.failureSummary])]),
    'Expected zero total WCAG 2.2 AA violations',
  ).toEqual([])
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }))
  expect(metrics.scrollWidth, 'Expected zero horizontal overflow').toBeLessThanOrEqual(metrics.clientWidth)
}

type MutationCapture = {
  method: string
  path: string
  apiVersion?: string
  idempotencyKey?: string
  body: unknown
}

const replied = {
  stage: 'completed',
  stages: ['triage', 'completed'],
  workStatus: 'done',
  completion: 'answered',
}

type MachineScenario = 'ready' | 'error_then_no_setup_then_ready'

async function mockWave3Workspace(
  page: Page,
  options?: {
    initialFlowMode?: 'spec_review' | 'implement' | 'handoff_pr' | 'question' | 'deliverable_handoff'
    failFirstSpecApprove?: boolean
    machineScenario?: MachineScenario
    botFlow?: Record<string, unknown>
    botSources?: Record<string, unknown>
    botArtifacts?: Record<string, unknown>
    botItems?: {
      position: number
      from: 'person' | 'coordinator'
      text: string
      tools: string[]
      threads?: string[]
      artifacts?: string[]
      createdAt: string
    }[]
    duplicateTitle?: string
    duplicateIdentifiers?: [string, string]
    threadStatus?: string
    attemptStatus?: 'running' | 'passed'
    activityAgents?: unknown[]
    activityArtifacts?: unknown[]
    laterAttempts?: unknown[]
    threadHasDiff?: boolean
    threadText?: string
    documents?: { id: string; title: string; version: number }[]
    threadTools?: string[]
    toolResults?: { type: string; toolCallId: string; preliminary?: boolean }[]
  },
) {
  let current = WORKSPACE
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    getCurrentWorkspace: () => current,
  })

  // The flow identifies the pending candidate. Its review evidence is a separate read.
  const flowMode = options?.initialFlowMode ?? 'spec_review'
  let flowState: Record<string, unknown> =
    flowMode === 'handoff_pr'
      ? {
          version: 2,
          id: FACTORY_TASK_ID,
          issueId: ISSUE_ID,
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
              branch: 'feat/wave3-capy-grade-ui-and-live-warp-factory',
              additions: 148,
              deletions: 22,
              changedFiles: 4,
              headSha: SHA,
              checks: { passed: 6, failed: 0, pending: 0, skipped: 0 },
              checksUpdatedAt: ISO,
            },
          },
          acceptance: null,
          pullRequest: { url: PR_URL, state: 'open' },
        }
      : flowMode === 'question'
        ? {
            version: 2,
            id: FACTORY_TASK_ID,
            issueId: ISSUE_ID,
            botId: BOT.id,
            revision: 2,
            stage: 'spec',
            stages: ['triage', 'spec'],
            needsYou: { kind: 'question', since: ISO },
            workStatus: 'needs_you',
            review: null,
            acceptance: null,
            pullRequest: null,
          }
        : flowMode === 'deliverable_handoff'
          ? {
              version: 2,
              id: FACTORY_TASK_ID,
              issueId: ISSUE_ID,
              botId: BOT.id,
              revision: 5,
              stage: 'handoff',
              stages: ['triage', 'implement', 'handoff'],
              needsYou: { kind: 'pr_review', since: ISO },
              workStatus: 'needs_you',
              review: null,
              acceptance: null,
              pullRequest: null,
            }
          : {
              version: 2,
              id: FACTORY_TASK_ID,
              issueId: ISSUE_ID,
              botId: BOT.id,
              revision: 2,
              stage: 'spec',
              stages: ['triage', 'spec'],
              threadId: THREAD_ID,
              needsYou: { kind: 'spec_review', since: ISO, runId: RUN_ID },
              workStatus: 'needs_you',
              review: null,
              acceptance: null,
              pullRequest: null,
            }

  if (flowMode === 'implement') {
    flowState = {
      version: 2,
      id: FACTORY_TASK_ID,
      issueId: ISSUE_ID,
      botId: BOT.id,
      revision: 3,
      stage: 'implement',
      stages: ['triage', 'spec', 'implement'],
      workStatus: 'working',
    }
  }
  const binding = {
    taskId: FACTORY_TASK_ID,
    issueId: ISSUE_ID,
    attemptId: ATTEMPT_ID,
    revision: Number(flowState.revision ?? 2),
    candidateId: CANDIDATE_ID,
  }
  const questionReference = {
    questionId: QUESTION_ID,
    questionRevision: 1,
    binding,
    originRunId: RUN_ID,
    originSessionId: 'sess-w3-q1',
  }

  const pendingQuestion = {
    questionId: QUESTION_ID,
    taskId: FACTORY_TASK_ID,
    runId: RUN_ID,
    status: 'waiting_user',
    type: 'decision',
    originalText: '默认 Diff 视图使用分栏还是统一？',
    question: '默认 Diff 视图使用分栏还是统一？',
    header: '选择默认 Diff 视图',
    options: ['优先分栏对比', '保持统一视图'].map((label) => ({ label, description: '', value: label })),
    multiSelect: false,
    reference: questionReference,
    createdAt: ISO,
  }
  const threadAccess: { ownedByCurrentUser: boolean; factoryTaskId: string | null; issueId: string | null } =
    { ownedByCurrentUser: true, issueId: ISSUE_ID, factoryTaskId: FACTORY_TASK_ID }
  let threadStatus = options?.threadStatus ?? 'succeeded'
  const factoryMutations: MutationCapture[] = []
  const questionMutations: MutationCapture[] = []
  const approvalMutations: MutationCapture[] = []
  const machineMutations: MutationCapture[] = []
  const replyMutations: MutationCapture[] = []
  const stopMutations: MutationCapture[] = []
  const unexpectedLookups: string[] = []
  let threadReads = 0
  let filesRequests = 0
  let machineRequests = 0
  let approvalEvidenceRequests = 0
  let specApproveAttempts = 0

  const context = page.context()
  const gateway = WEB_URL.replace(/^http/, 'ws') + '/mikka/v1/live/test/socket'
  let live: import('@playwright/test').WebSocketRoute
  await context.routeWebSocket(gateway + '**', (socket) => {
    live = socket
  })

  const toolsList = options?.threadTools ?? []
  const threadChunks = [
    ...toolsList.map((toolName, index) => ({
      at: { $mikka: 'date', value: `2026-12-25T15:00:0${index + 1}.000Z` },
      chunk: { type: 'tool-input-start', toolName, toolCallId: RUN_ID + ':tool-' + index },
    })),
    ...(options?.toolResults ?? []).map((chunk) => ({
      at: { $mikka: 'date', value: '2026-12-25T15:00:08.000Z' },
      chunk,
    })),
    {
      at: { $mikka: 'date', value: '2026-12-25T15:00:09.000Z' },
      documents: options?.documents,
      chunk: {
        type: 'text',
        id: RUN_ID + ':text',
        text:
          options?.threadText ??
          (options?.threadHasDiff
            ? '已更新选项卡，未指定当前项时会默认选中第一项。'
            : '已生成实现方案，批准后将进入自动实现与审阅流程。'),
      },
    },
  ]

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

    // Live Warp Factory Flow GET & POST
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/flow')) {
      if (method === 'GET') {
        return route.fulfill({
          json: {
            ...flowState,
            specification: flowMode === 'spec_review' && flowState.stage === 'spec' ? REVIEW_PLAN : undefined,
          },
        })
      }
      if (method === 'POST') {
        specApproveAttempts++
        const body = request.postDataJSON()
        factoryMutations.push({
          method,
          path,
          apiVersion: request.headers()['x-mikka-api-version'],
          idempotencyKey: request.headers()['idempotency-key'],
          body,
        })
        if (options?.failFirstSpecApprove && specApproveAttempts === 1) {
          return route.fulfill({
            status: 503,
            headers: { 'X-Request-Id': 'req_spec_retry_1' },
            json: { error: 'temporary_unavailable' },
          })
        }
        flowState = {
          ...flowState,
          revision: 3,
          stage: 'implement',
          stages: ['triage', 'spec', 'implement'],
          needsYou: null,
          workStatus: 'working',
        }
        return route.fulfill({
          json: {
            binding: { ...binding, revision: 3 },
            stage: 'implement',
            replayed: false,
          },
        })
      }
    }

    // Live Warp Factory Pending Questions & Answer (`GET /api/factory/questions?taskId=...`, `POST /api/factory/questions/:id`)
    if (path.endsWith('/factory/questions') && method === 'GET') {
      return route.fulfill({
        json: {
          questions: [pendingQuestion],
        },
      })
    }

    if (path.endsWith('/factory/questions/' + QUESTION_ID) && method === 'POST') {
      questionMutations.push({
        method,
        path,
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        body: request.postDataJSON(),
      })
      flowState = {
        ...flowState,
        revision: 3,
        stage: 'implement',
        stages: ['triage', 'spec', 'implement'],
        needsYou: null,
        workStatus: 'working',
      }
      return route.fulfill({
        json: {
          questionId: QUESTION_ID,
          continuationRunId: RUN_ID,
          replayed: false,
          task: {
            id: FACTORY_TASK_ID,
            issueId: ISSUE_ID,
            stage: 'implement',
            status: 'running',
            revision: 3,
          },
        },
      })
    }

    // Live Warp Factory Approval Evidence & Submission (`GET/POST /api/factory/tasks/:taskId/approval`)
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/approval')) {
      if (method === 'GET') {
        approvalEvidenceRequests++
        return route.fulfill({
          json: {
            binding,
            evidenceDigest: DIGEST,
            mergeTarget: flowMode === 'handoff_pr' ? { url: PR_URL, sha: SHA, status: 'ready' } : undefined,
            manifest: {
              candidateId: CANDIDATE_ID,
              candidate: {
                sha: SHA,
                repository: 'aspectly-labs/Mikka-frontend',
                environment: 'cloud',
                scope: 'workspace',
                kind: flowMode === 'handoff_pr' ? 'repository' : 'deliverable',
              },
              artifacts: [],
              reviewHistory: [],
            },
            evidence: [],
          },
        })
      }
      if (method === 'POST') {
        approvalMutations.push({
          method,
          path,
          apiVersion: request.headers()['x-mikka-api-version'],
          idempotencyKey: request.headers()['idempotency-key'],
          body: request.postDataJSON(),
        })
        flowState = {
          ...flowState,
          revision: 6,
          stage: 'completed',
          stages: ['triage', 'implement', 'handoff', 'completed'],
          needsYou: null,
          completion: 'accepted',
          workStatus: 'done',
        }
        return route.fulfill({
          json: {
            status: 'accepted',
            acceptanceId: APPROVAL_ID,
            binding: { ...binding, revision: 6 },
          },
        })
      }
    }

    // Live Warp Factory Activity Timeline
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/activity') && method === 'GET') {
      const attemptStatus = options?.attemptStatus ?? (threadStatus === 'running' ? 'running' : 'passed')
      const attemptRunning = attemptStatus === 'running'
      return route.fulfill({
        json: {
          version: 1,
          observedAt: attemptRunning ? '2026-12-25T15:02:15.000Z' : ISO,
          liveWorkspaceId: WORKSPACE.id,
          task: {
            ...flowState,
            status: attemptRunning ? 'running' : 'waiting',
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
                stage: flowMode === 'spec_review' ? 'spec' : 'implement',
                role: flowMode === 'spec_review' ? 'plan' : 'implement',
                title:
                  flowMode === 'spec_review' ? '已整理实现步骤与验收条件' : '实现 Capy 检查器与语义 Diff',
                revisionOf: null,
                status: attemptStatus,
                artifactIds: [],
                plan: null,
                createdAt: ISO,
                startedAt: ISO,
                endedAt: attemptRunning ? null : '2026-12-25T15:02:15.000Z',
              },
              ...(options?.laterAttempts ?? []),
            ],
            computers: [],
            waits: [],
          },
          agents: options?.activityAgents ?? [],
          artifacts: options?.activityArtifacts ?? [],
          events: [
            {
              kind: 'factory_gate',
              id: 'gate:1',
              at: '2026-12-25T15:00:00.000Z',
              factoryTaskId: FACTORY_TASK_ID,
              sourceId: EVENT_ID,
              revision: 1,
              stage: 'triage',
              status: 'passed',
              attemptId: ATTEMPT_ID,
              runId: RUN_ID,
              candidateId: null,
            },
            {
              kind: 'factory_gate',
              id: 'gate:2',
              at: '2026-12-25T15:02:00.000Z',
              factoryTaskId: FACTORY_TASK_ID,
              sourceId: EVENT_ID,
              revision: 2,
              stage: 'spec',
              status: 'passed',
              attemptId: ATTEMPT_ID,
              runId: RUN_ID,
              candidateId: null,
            },
            {
              kind: 'evidence',
              id: 'evidence:1',
              at: '2026-12-25T15:05:00.000Z',
              factoryTaskId: FACTORY_TASK_ID,
              sourceId: 'pr:' + RUN_ID,
              evidenceKind: 'pull_request',
              title: 'Wave 3 Capy Inspector',
              attemptId: ATTEMPT_ID,
              runId: RUN_ID,
              candidateId: CANDIDATE_ID,
              artifactId: null,
              version: null,
            },
          ],
        },
      })
    }

    // Real Thread Files (`GET /api/threads/:runId/files`)
    if (path.endsWith('/threads/' + RUN_ID + '/files') && method === 'GET') {
      filesRequests++
      return route.fulfill({
        json: {
          files: [
            { path: 'packages/ui/src/tabs.tsx', status: 'added', committed: true },
            { path: 'packages/patterns/src/ContextPanel.tsx', status: 'modified', committed: false },
            { path: 'packages/patterns/src/legacy-diff.ts', status: 'deleted', committed: false },
          ],
          source: 'live',
        },
      })
    }

    // Real Thread Machine (`GET/POST /api/threads/:runId/machine`)
    if (path.endsWith('/threads/' + RUN_ID + '/machine')) {
      if (method === 'GET') {
        machineRequests++
        const scenario = options?.machineScenario ?? 'ready'
        if (scenario === 'error_then_no_setup_then_ready' && machineRequests === 1) {
          return route.fulfill({
            status: 503,
            headers: { 'X-Request-Id': 'req_machine_503' },
            json: { error: 'temporary_unavailable' },
          })
        }
        const setupCommand =
          scenario === 'error_then_no_setup_then_ready' && machineRequests === 2
            ? null
            : 'pnpm install --frozen-lockfile'
        return route.fulfill({
          json: {
            runId: RUN_ID,
            kind: 'cloud',
            state: 'running',
            sandboxId: 'sbx-wave3-8899',
            templateKind: 'node-24',
            createdAt: ISO,
            lastActiveAt: ISO,
            sandbox: {
              state: 'running',
              startedAt: ISO,
              endAt: null,
              cpuCount: 4,
              memoryMB: 8192,
              templateId: 'tpl-mikka-node',
            },
            metrics: {
              timestamp: ISO,
              cpuUsedPct: 18.4,
              cpuCount: 4,
              memUsed: 2048,
              memTotal: 8192,
              diskUsed: 1200,
              diskTotal: 20480,
            },
            uptimeSeconds: 540,
            runningSince: ISO,
            snapshot: { filesystemSnapshotId: 'snap-wave3', snapshotTakenAt: ISO, state: 'ready' },
            setup: { command: setupCommand, copyFiles: ['.env.local'], approved: true },
            environment: { id: WORKSPACE.id, name: 'Mikka Cloud · Node 24' },
          },
        })
      }
      if (method === 'POST') {
        machineMutations.push({
          method,
          path,
          apiVersion: request.headers()['x-mikka-api-version'],
          idempotencyKey: request.headers()['idempotency-key'],
          body: request.postDataJSON(),
        })
        return route.fulfill({ json: { exitCode: 0, stdout: 'setup ok', stderr: '' } })
      }
    }

    if (await wave2.handleRest(route, path)) return

    const { action, args } = request.postDataJSON()
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) {
      return route.fulfill({
        headers: { 'X-Request-Id': 'req_rpc_w3' },
        json: { version: 1, ok: true, result: rpcHandled.result },
      })
    }

    if (action === 'agents.findThreadIssue' && args[0] === RUN_ID && options?.botSources?.[RUN_ID]) {
      return route.fulfill({ json: { version: 1, ok: true, result: { threadId: THREAD_ID } } })
    }
    if (action === 'agents.findThreadIssue' || action === 'task-domain.getTaskPresentations') {
      unexpectedLookups.push(action)
      return route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } })
    }
    if (action === 'agents.getIssueThread') {
      threadReads++
      const requestedId = args[1] as string
      if (requestedId === QA_THREAD_ID) {
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              thread: {
                id: QA_RUN_ID,
                threadId: QA_THREAD_ID,
                latestRunId: QA_RUN_ID,
                issueId: null,
                factoryTaskId: QA_TASK_ID,
                factoryFlow: replied,
                continuation: null,
                detail: { name: options?.duplicateTitle ?? '快速解释 Diff 视图', agentName: 'Coordinator' },
                ownedByCurrentUser: true,
                status: 'succeeded',
                stopping: false,
                replyAvailable: true,
                prompt: '统一视图和分栏对比有什么区别？',
              },
              chunks: [
                {
                  at: { $mikka: 'date', value: '2026-12-25T15:00:05.000Z' },
                  chunk: {
                    type: 'text',
                    text: '统一视图将增删行按顺序纵向合并，分栏对比则并排展示变更前与变更后代码。',
                  },
                },
              ],
              chunksAppend: false,
              chunkCursor: null,
              messages: [],
              historyPage: { count: 1, latest: null, before: null, append: false, chain: QA_THREAD_ID },
            },
          },
        })
      }
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            thread: {
              id: RUN_ID,
              threadId: THREAD_ID,
              latestRunId: RUN_ID,
              continuation: null,
              detail: {
                name: options?.duplicateTitle ?? '实现 Capy 检查器与 Warp Factory',
                agentName: 'Codex',
                harness: 'codex',
              },
              ...threadAccess,
              status: threadStatus,
              stopping: false,
              replyAvailable: true,
              prompt: '为工作线程接入右侧四标签页检查器与实时 Warp Factory 流程条',
            },
            chunks: threadChunks,
            chunksAppend: false,
            chunkCursor: null,
            messages: [],
            historyPage: {
              count: threadChunks.length,
              latest: null,
              before: null,
              append: false,
              chain: THREAD_ID,
            },
          },
        },
      })
    }

    if (action === 'agents.replyToThread') {
      replyMutations.push({
        method,
        path,
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        body: args[0],
      })
      return route.fulfill({
        json: { version: 1, ok: true, result: { sent: true, runId: RUN_ID, continued: true } },
      })
    }

    if (action === 'agents.stopThread') {
      stopMutations.push({
        method,
        path,
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        body: args[0],
      })
      threadStatus = 'stopped'
      return route.fulfill({
        json: { version: 1, ok: true, result: { stoppedRunIds: [RUN_ID] } },
      })
    }

    if (action === 'agents.listThreadPulls') {
      const requestedId = args[1] as string
      if (requestedId === QA_THREAD_ID || flowMode === 'deliverable_handoff') {
        return route.fulfill({ json: { version: 1, ok: true, result: [] } })
      }
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: [
            {
              runId: RUN_ID,
              repo: 'aspectly-labs/Mikka-frontend',
              number: 42,
              title: 'feat: Wave 3 Capy Inspector & Live Warp Factory',
              url: PR_URL,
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
        {
          id: RUN_ID,
          name: '开发机',
          enabled: true,
          harnesses: [{ harness: 'codex', installed: true }],
        },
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
      'agents.getThreadChanges': options?.threadHasDiff ? SAMPLE_CHANGES : { state: 'none' },
      'agents.getThreadGitStatus': null,
      'agents.getThreadMachineDetail': null,
      'preferences.reportTimeZone': ZONE,
      'preferences.getTimeZoneSetting': ZONE,
      'preferences.setTimeZone': { ...ZONE, source: 'manual', timeZone: args[0] },
      'artifacts.listRunArtifacts': [],
      'bots.listBotsForWorkspace': [BOT],
      'bots.listBotEnvironments': { environments: [] },
      'coordinator.syncCoordinatorChat': {
        chat: {
          botId: BOT.id,
          items: options?.botItems ?? [],
          factoryFlow: options?.botFlow,
          expectedQuestionId: null,
          working: options?.botFlow?.workStatus === 'working',
          enabled: true,
          error: null,
          sources: options?.botSources ?? {},
          artifacts: options?.botArtifacts ?? {},
        },
      },
      'coordinator.getBotCommands': {
        commands: [{ name: 'help', description: '帮助', _meta: { source: 'test' } }],
      },
      'execution-settings.getBotModelMenu': {
        current: deepSeekModel,
        groups: [],
      },
      'task-runs.listConversations': {
        items: [
          {
            kind: 'run',
            title: options?.duplicateTitle ?? '实现 Capy 检查器与 Warp Factory',
            issueId: ISSUE_ID,
            threadId: THREAD_ID,
            id: RUN_ID,
            identifier: options?.duplicateIdentifiers?.[0],
            botId: null,
            state: options?.duplicateTitle ? 'working' : 'idle',
            unread: false,
          },
          {
            kind: 'run',
            title: options?.duplicateTitle ?? '快速解释 Diff 视图',
            threadId: QA_THREAD_ID,
            id: QA_RUN_ID,
            identifier: options?.duplicateIdentifiers?.[1],
            botId: null,
            state: options?.duplicateTitle ? 'working' : 'idle',
            unread: false,
          },
        ],
        cursor: null,
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })

  return {
    flowState,
    pendingQuestion,
    threadAccess,
    factoryMutations,
    questionMutations,
    approvalMutations,
    machineMutations,
    replyMutations,
    stopMutations,
    unexpectedLookups,
    getThreadReads: () => threadReads,
    getLive: () => live,
    getFilesRequests: () => filesRequests,
    getMachineRequests: () => machineRequests,
    getApprovalEvidenceRequests: () => approvalEvidenceRequests,
    wave2,
  }
}

test('an unbound Thread follows its issue’s Factory changes without a second lookup', async ({ page }) => {
  const { threadAccess, unexpectedLookups, getLive, getThreadReads } = await mockWave3Workspace(page, {
    initialFlowMode: 'spec_review',
  })
  threadAccess.factoryTaskId = null
  const header = page.locator('[data-slot="thread-header"]')
  // Separate initial loading and the socket-open refresh from the later Factory event batch.
  await page.route('**/mikka/api/live/ticket**', async (route) => {
    await header.waitFor()
    await route.fallback()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(header).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)
  await button(page, '线程上下文').click()
  await expect(page.locator('[data-slot="inspector-overview"]')).toBeVisible()
  await expect(header).toHaveAttribute('data-source', 'unavailable')
  await expect.poll(getLive).toBeDefined()
  await expect.poll(getThreadReads).toBe(2)
  const reads = getThreadReads()
  threadAccess.factoryTaskId = FACTORY_TASK_ID
  getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  getLive().send(JSON.stringify({ kind: 'factory_issue', id: ISSUE_ID }))
  await expect(header).toHaveAttribute('data-source', 'server')
  expect(getThreadReads()).toBe(reads + 1)
  expect(unexpectedLookups).toEqual([])
})

test('Running Now finds older work beyond a finished Recent page and an empty activity page', async ({
  page,
}) => {
  await mockWave3Workspace(page)
  const cursor = { at: '2026-11-01T12:00:00.000000Z', pinned: false, id: QA_RUN_ID, kind: 'run' }
  // Wait to open the socket so its refresh cannot restart the initial pagination.
  let openSocket!: () => void
  const initialPage = new Promise<void>((resolve) => {
    openSocket = resolve
  })
  await page.route('**/mikka/api/live/ticket**', async (route) => {
    await initialPage
    await route.fallback()
  })
  const reads: string[] = []
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'task-runs.listConversations') return route.fallback()
    const { activity, cursor: after } = args[0]
    const active = activity && after?.id === cursor.id
    reads.push(activity ? (active ? 'older' : 'activity') : 'recent')
    const result = {
      items: active
        ? [
            {
              kind: 'run',
              id: RUN_ID,
              threadId: THREAD_ID,
              botId: BOT.id,
              title: 'Running build',
              state: 'working',
              workStatus: 'working',
              unread: false,
            },
          ]
        : activity
          ? []
          : [
              {
                kind: 'run',
                id: QA_RUN_ID,
                threadId: QA_THREAD_ID,
                botId: BOT.id,
                title: 'Finished check',
                state: 'idle',
                workStatus: 'done',
                unread: false,
              },
            ],
      cursor: after ? null : cursor,
    }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const pill = page.locator('[data-slot="running-now-pill"]')
  await expect(pill).toHaveAttribute('data-state', 'working')
  await pill.getByRole('button').click()
  await expect(page.locator('[data-slot="running-now-item"]')).toContainText('Running build')
  expect(reads).toContain('recent')
  openSocket()
  expect(reads.filter((read) => read !== 'recent')).toEqual(['activity', 'older'])
})

test('Thread approval and a Factory-only event batch refresh Running Now and the sidebar without navigating', async ({
  page,
}) => {
  const { getLive, getThreadReads, factoryMutations } = await mockWave3Workspace(page, {
    initialFlowMode: 'spec_review',
  })
  const header = page.locator('[data-slot="thread-header"]')
  await page.route('**/mikka/api/live/ticket**', async (route) => {
    await header.waitFor()
    await route.fallback()
  })
  let completed = false
  let reads = 0
  const title = 'Release checklist'
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'task-runs.listConversations') return route.fallback()
    reads++
    const item = {
      kind: 'run',
      title,
      id: RUN_ID,
      threadId: THREAD_ID,
      issueId: ISSUE_ID,
      botId: BOT.id,
      unread: false,
      state: completed ? 'idle' : factoryMutations.length ? 'working' : 'waiting',
      workStatus: completed ? 'done' : factoryMutations.length ? 'working' : 'needs_you',
      factoryStage: completed ? 'completed' : factoryMutations.length ? 'implement' : 'spec',
    }
    return route.fulfill({ json: { version: 1, ok: true, result: { items: [item], cursor: null } } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const pill = page.locator('[data-slot="running-now-pill"]')
  const row = page
    .getByRole('navigation', { name: '工作区', exact: true })
    .getByRole('button', { name: title, exact: true })
  const working = row.locator('[data-slot="sidebar-row-working"]')
  const attention = row.locator('[data-slot="sidebar-row-attention"]')
  await expect(attention).toBeVisible()
  await expect(row).toBeVisible()
  await expect(pill).toHaveAttribute('data-state', 'needs_you')
  await expect.poll(getThreadReads).toBe(2)
  await expect.poll(getLive).toBeDefined()
  const before = reads
  await page
    .locator('[data-slot="factory-handoff"]')
    .getByRole('button', { name: '批准方案', exact: true })
    .click()
  await expect(pill).toHaveAttribute('data-state', 'working')
  await expect(working).toBeVisible()
  await expect(attention).toHaveCount(0)
  expect(reads).toBe(before + 1)
  completed = true
  getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  getLive().send(JSON.stringify({ kind: 'factory_issue', id: ISSUE_ID }))
  await expect(pill).toHaveCount(0)
  await expect(working).toHaveCount(0)
  await expect(row).toBeVisible()
  expect(reads).toBe(before + 2)
})

test('same-name threads stay distinct across the sidebar, directory, command palette and open tabs', async ({
  page,
}) => {
  const title = 'Release checklist'
  const errors = attachErrorTracking(page)
  await mockWave3Workspace(page, { duplicateTitle: title })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=threads')
  const sidebar = page.getByRole('navigation', { name: '工作区', exact: true })
  const directory = page.locator('[data-slot="directory"]')
  const tabs = page.locator('[data-slot="workspace-tab-bar"]')
  for (const id of [THREAD_ID, QA_THREAD_ID]) {
    await expect(
      sidebar.getByRole('button', { name: title + ' · ' + id.slice(-6), exact: true }),
    ).toBeVisible()
    await expect(directory.getByText(id.slice(-6), { exact: true })).toBeVisible()
  }
  await page.locator('[data-slot="running-now-pill"]').getByRole('button').click()
  await expect(page.locator('[data-slot="running-now-meta"]')).toHaveText(['000004', '000014'])
  await page.keyboard.press('Escape')
  await sidebar.getByRole('button', { name: /Release checklist · 000004/ }).click()
  await expect(tabs.getByRole('button', { name: title, exact: true })).toBeVisible()
  await page.keyboard.press('Control+KeyK')
  const palette = page.locator('[data-slot="command-palette"]')
  await palette.getByRole('combobox').fill(title)
  await expect(palette.getByRole('option').filter({ hasText: '000004' })).toBeVisible()
  const second = palette.getByRole('option').filter({ hasText: '000014' })
  await expect(second).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(second).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(QA_THREAD_ID))
  await expect(tabs.getByRole('button', { name: title + ' · 000004', exact: true })).toBeVisible()
  const current = tabs.getByRole('button', { name: title + ' · 000014', exact: true })
  await expect(current).toHaveAttribute('aria-current', 'page')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(current).toBeVisible()
  await expect(tabs).toContainText('000014')
  await current.press('Delete')
  await expect(tabs.getByRole('button', { name: title, exact: true })).toBeVisible()
  errors.assertClean()
})

test.describe('long thread identifiers', () => {
  test.use({ hasTouch: true })
  test('same-name tabs expose the difference without hover', async ({ page }) => {
    const title = 'Release checklist'
    const identifiers: [string, string] = ['Infrastructure-frontend', 'Infrastructure-backend']
    await mockWave3Workspace(page, { duplicateTitle: title, duplicateIdentifiers: identifiers })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/?view=threads')
    const sidebar = page.getByRole('navigation', { name: '工作区', exact: true })
    const tabs = page.locator('[data-slot="workspace-tab-bar"]')
    for (const identifier of identifiers) {
      await sidebar.getByRole('button', { name: title + ' · ' + identifier, exact: true }).click()
    }
    for (const [index, identifier] of identifiers.entries()) {
      const tab = tabs.getByRole('button', { name: title + ' · ' + identifier, exact: true })
      await tab.click()
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(tab).toHaveAttribute('aria-current', 'page')
      const context = tab.locator('span').last()
      await expect(context).toHaveText(index ? 'backend' : 'frontend')
      await expect
        .poll(() => context.evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth))
        .toBe(true)
      await page.setViewportSize({ width: 1440, height: 900 })
    }
  })
})

test('revoking task access clears the directory entry and tab title until access returns', async ({
  page,
}) => {
  const { getLive, getThreadReads } = await mockWave3Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const title = '实现 Capy 检查器与 Warp Factory'
  const tab = page.locator('[data-slot="workspace-tab"]').filter({ hasText: title })
  const nav = page.getByRole('navigation', { name: '工作区', exact: true }).getByText(title, { exact: true })
  await expect(tab).toBeVisible()
  await expect(nav).toBeVisible()
  await expect.poll(getLive).toBeDefined()
  await expect.poll(getThreadReads).toBeGreaterThanOrEqual(2)
  await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-source', 'server')
  let revoked = true
  let directories = 0
  await page.route('**/mikka/api/rpc', (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'task-runs.listConversations') {
      directories++
      if (revoked)
        return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
    }
    if (revoked && action === 'agents.getIssueThread')
      return route.fulfill({ status: 400, json: { version: 1, ok: false, error: { code: 'runNotFound' } } })
    return route.fallback()
  })
  const change = () => getLive().send(JSON.stringify({ kind: 'issue_document', id: ISSUE_ID }))
  change()
  await expect(page.locator('[data-slot="thread-header"]')).toHaveCount(0)
  await expect(tab).toHaveCount(0)
  await expect(nav).toHaveCount(0)
  expect(directories).toBe(1)
  revoked = false
  change()
  await expect(tab).toBeVisible()
  await expect(nav).toBeVisible()
  expect(directories).toBe(2)
})

test('thread handoff drops old Factory state on denial, explicit unlink and loss of ownership', async ({
  page,
}) => {
  const { threadAccess, getLive, getThreadReads } = await mockWave3Workspace(page, {
    initialFlowMode: 'spec_review',
  })
  const header = page.locator('[data-slot="thread-header"]')
  const overview = page.locator('[data-slot="inspector-overview"]')
  const refreshFactory = () => getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  const refreshThread = () => getLive().send(JSON.stringify({ kind: 'thread', id: THREAD_ID }))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(header).toHaveAttribute('data-source', 'server')
  await button(page, '线程上下文').click()
  await expect(overview).toContainText('方案待审')
  const preview = page.locator('[data-slot="specification-preview"]')
  await expect(preview).toContainText(REVIEW_PLAN.summary)
  // A socket-open refresh must finish before we revoke the grant mid-session.
  await expect.poll(getLive).toBeDefined()
  await expect.poll(getThreadReads).toBeGreaterThanOrEqual(2)
  const flow = '**/factory/tasks/' + FACTORY_TASK_ID + '/flow'
  await page.route(flow, (route) => route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } }))
  refreshFactory()
  await expect(header).toHaveAttribute('data-source', 'unavailable')
  await expect(header.getByRole('link')).toHaveCount(0)
  await expect(preview).toHaveCount(0)
  await expect(button(page, '批准方案')).toHaveCount(0)
  await expect(overview.locator('[data-slot="inspector-stage-badge"]')).toHaveCount(0)
  await expect(overview.locator('[data-slot="factory-activity-timeline"]')).toHaveCount(0)
  await page.unroute(flow)
  refreshFactory()
  await expect(header).toHaveAttribute('data-source', 'server')
  const factory = '**/factory/tasks/' + FACTORY_TASK_ID + '/**'
  await page.route(factory, (route) =>
    route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } }),
  )
  refreshFactory()
  await expect(header).toHaveAttribute('data-source', 'unavailable')
  await expect(overview).not.toContainText('方案待审')
  await page.unroute(factory)
  refreshFactory()
  await expect(header).toHaveAttribute('data-source', 'server')
  threadAccess.factoryTaskId = null
  threadAccess.issueId = null
  refreshThread()
  await expect(header).toHaveAttribute('data-source', 'unavailable')
  await expect(overview).not.toContainText('方案待审')
  threadAccess.issueId = ISSUE_ID
  threadAccess.factoryTaskId = FACTORY_TASK_ID
  refreshThread()
  await expect(header).toHaveAttribute('data-source', 'server')
  threadAccess.ownedByCurrentUser = false
  refreshThread()
  await expect(page.getByText('此线程当前只读')).toBeVisible()
  await expect(header).toHaveAttribute('data-source', 'unavailable')
  await expect(overview).not.toContainText('方案待审')
  await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
  await expect(preview).toHaveCount(0)
})

async function mockDecisionInbox(page: Page, kind: 'spec_review' | 'pr_review' | 'question') {
  const review = kind === 'pr_review'
  const session = await mockWave3Workspace(page, {
    initialFlowMode: review ? 'deliverable_handoff' : kind,
  })
  const item = {
    id: ISSUE_ID,
    type: 'task',
    source: 'agent',
    title: '检查器',
    threadId: THREAD_ID,
    runId: RUN_ID,
    botId: BOT.id,
    factoryTaskId: FACTORY_TASK_ID,
    factoryRevision: session.flowState.revision,
    factoryStage: session.flowState.stage,
    workStatus: 'needs_you',
    attentionKind: kind,
    needsYouKind: kind,
    reason: kind === 'question' ? 'needsReply' : 'review',
    actions: ['open', 'reply'],
    snoozedUntil: null,
  }
  await page.route('**/mikka/api/inbox**', (route) =>
    route.fulfill({
      json: new URL(route.request().url()).searchParams.has('count')
        ? { count: 1 }
        : { items: [item], nextCursor: null },
    }),
  )
  const openInbox = () =>
    page
      .getByRole('navigation', { name: '工作区', exact: true })
      .getByRole('button', { name: /^收件箱/ })
      .click()
  return { ...session, item, openInbox, detail: page.locator('[data-slot="inbox-detail"]') }
}

async function holdFactoryWrite(page: Page) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const posts: string[] = []
  await page.route('**/mikka/api/factory/**', async (route) => {
    if (route.request().method() === 'POST') {
      posts.push(route.request().url())
      await gate
    }
    return route.fallback()
  })
  return { release, posts }
}

for (const kind of ['spec_review', 'pr_review'] as const) {
  test(`a pending Thread ${kind} blocks the same decision in Inbox`, async ({ page }) => {
    const { detail, openInbox } = await mockDecisionInbox(page, kind)
    const { posts, release } = await holdFactoryWrite(page)
    const name = kind === 'spec_review' ? '批准方案' : '确认验收'
    await page.goto('/?view=thread%3A' + THREAD_ID)
    await page.locator('[data-slot="factory-handoff"]').getByRole('button', { name }).click()
    await expect.poll(() => posts.length).toBe(1)
    await openInbox()
    const action = detail.getByRole('button', { name })
    await expect(action).toBeVisible()
    await expect(action).toBeDisabled()
    if (kind === 'pr_review') await expect(detail.getByRole('button', { name: '要求修改' })).toBeDisabled()
    await expect(detail.getByRole('textbox')).toBeDisabled()
    release()
    await expect(action).toHaveCount(0)
    expect(posts).toHaveLength(1)
  })
}

test('a pending Inbox answer blocks only that exact question in the Thread', async ({ page }) => {
  const { pendingQuestion, detail, openInbox } = await mockDecisionInbox(page, 'question')
  const other = crypto.randomUUID()
  const second = {
    ...pendingQuestion,
    question: '另一个问题',
    questionId: other,
    reference: { ...pendingQuestion.reference, questionId: other },
  }
  await page.route('**/mikka/api/factory/questions?*', (route) =>
    route.fulfill({ json: { questions: [pendingQuestion, second] } }),
  )
  const { posts, release } = await holdFactoryWrite(page)
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-slot="decision-card"]')
  const option = card.getByRole('button', { name: '保持统一视图' })
  await expect(option).toBeEnabled()
  await openInbox()
  await detail.getByRole('button', { name: '发送', exact: true }).click()
  await expect.poll(() => posts.length).toBe(1)
  await page.goBack()
  await expect(option).toBeDisabled()
  await card.getByRole('button', { name: '下一个问题' }).click()
  await expect(card).toContainText(second.question)
  await expect(option).toBeEnabled()
  await card.getByRole('button', { name: '上一个问题' }).click()
  await expect(option).toBeDisabled()
  release()
  await expect(card).toHaveCount(0)
  expect(posts).toEqual([WEB_URL + '/mikka/api/factory/questions/' + QUESTION_ID])
})

for (const entry of ['thread', 'inbox'] as const) {
  test(`${entry} cannot approve a missing or mismatched plan and refresh only reads the current plan`, async ({
    page,
  }) => {
    const { flowState, factoryMutations, detail } = await mockDecisionInbox(page, 'spec_review')
    const path = '**/factory/tasks/' + FACTORY_TASK_ID + '/flow'
    if (entry === 'thread') await page.setViewportSize({ width: 390, height: 844 })
    let specification: typeof REVIEW_PLAN | undefined =
      entry === 'thread' ? undefined : { ...REVIEW_PLAN, runId: crypto.randomUUID() }
    await page.route(path, (route) =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: { ...flowState, specification } })
        : route.fallback(),
    )
    const target = entry === 'thread' ? page.locator('[data-slot="factory-handoff"]') : detail
    await page.goto(entry === 'thread' ? '/?view=thread%3A' + THREAD_ID : '/?view=inbox')
    const approve = target.getByRole('button', { name: '批准方案' })
    await expect(target.getByText('暂时无法审阅')).toBeVisible()
    await expect(approve).toHaveCount(0)
    await expect(target).not.toContainText(REVIEW_PLAN.summary)
    const refresh = target.getByRole('button', { name: '刷新', exact: true })
    await expect(refresh).toBeEnabled()
    const longPath = 'src/' + 'editor'.repeat(120) + '.tsx'
    specification = {
      ...REVIEW_PLAN,
      sections: [{ heading: '兼容性', items: ['在 <input> 内保留原始字符。', longPath] }],
    }
    await refresh.press('Enter')
    await expect(target.getByText(REVIEW_PLAN.summary)).toBeVisible()
    const preview = target.getByRole('region', { name: '方案', exact: true })
    await expect(preview.getByText('在 <input> 内保留原始字符。')).toBeVisible()
    await expect(preview.getByText(longPath)).toHaveCount(1)
    expect(await preview.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await preview.press('PageDown')
    await expect.poll(() => preview.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await expect(approve).toBeEnabled()
    expect(factoryMutations).toEqual([])
  })

  test(`${entry} requires a new approval when only the plan changes and keeps oversized plans readable`, async ({
    page,
  }) => {
    const { flowState, detail, getLive } = await mockDecisionInbox(page, 'spec_review')
    const writes: { digest: string; key: string }[] = []
    let digest: string | null = REVIEW_PLAN.digest
    let summary = REVIEW_PLAN.summary
    await page.route('**/factory/tasks/' + FACTORY_TASK_ID + '/flow', (route) => {
      const request = route.request()
      if (request.method() === 'GET')
        return route.fulfill({ json: { ...flowState, specification: { ...REVIEW_PLAN, digest, summary } } })
      const key = request.headers()['idempotency-key']
      const { input } = request.postDataJSON()
      expect(input.eventId).toBe(key)
      writes.push({ digest: input.specificationDigest, key })
      return route.fulfill({
        status: writes.length === 1 ? 503 : 409,
        headers: { 'X-Request-Id': 'req_plan_' + writes.length },
        json: { error: writes.length === 1 ? 'internal' : 'factoryStale' },
      })
    })
    const target = entry === 'thread' ? page.locator('[data-slot="factory-handoff"]') : detail
    await page.goto(entry === 'thread' ? '/?view=thread%3A' + THREAD_ID : '/?view=inbox')
    await expect.poll(getLive).toBeDefined()
    const approve = target.getByRole('button', { name: '批准方案' })
    const preview = target.getByRole('region', { name: '方案', exact: true })
    const alert = target.getByRole('alert')
    await expect(preview).toContainText(summary)
    await approve.click()
    await expect(alert).toContainText('req_plan_1')
    expect(writes[0].digest).toBe(REVIEW_PLAN.digest)
    expect(writes[0].key).toBeTruthy()

    digest = 'd'.repeat(64)
    summary = '只检查当前文件。'
    getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
    await expect(preview).toContainText(summary)
    await expect(alert).toHaveCount(0)
    await expect(approve).toBeEnabled()
    expect(writes).toHaveLength(1)
    await approve.click()
    await expect(alert).toContainText('req_plan_2')
    expect(writes[1].digest).toBe(digest)
    expect(writes[1].key).not.toBe(writes[0].key)

    digest = null
    summary = '检查所有文件的历史版本。'
    await alert.getByRole('button', { name: '重试' }).click()
    await expect(preview).toContainText(summary)
    await expect(target.getByText('方案过大，无法批准。请缩小范围。')).toBeVisible()
    await expect(approve).toHaveCount(0)
    await expect(alert).toHaveCount(0)
    expect(writes).toHaveLength(2)
  })
}

test('Inbox review notes require the current thread target and send the exact expected turn', async ({
  page,
}) => {
  const { item, detail, replyMutations } = await mockDecisionInbox(page, 'spec_review')
  item.runId = crypto.randomUUID()
  await page.goto('/?view=inbox')
  const note = detail.getByRole('textbox')
  await expect(detail.getByRole('button', { name: '批准方案' })).toBeEnabled()
  await expect(note).toHaveCount(0)
  item.runId = RUN_ID
  await page.reload()
  await note.fill('请补充窄屏支持')
  await expect(detail.getByRole('button', { name: '批准方案' })).toHaveCount(0)
  await expect(detail.getByText(REVIEW_PLAN.summary)).toBeVisible()
  await note.press('Enter')
  await expect.poll(() => replyMutations.length).toBe(1)
  expect(replyMutations[0].body).toEqual({
    threadId: THREAD_ID,
    expectedOwnerId: USER_ID,
    expectedWorkspaceId: WORKSPACE.id,
    expectedLatestRunId: RUN_ID,
    text: '请补充窄屏支持',
    requestId: replyMutations[0].idempotencyKey,
  })
})

test('Wave 3 Test 1: Live Warp Factory uses the thread binding and approves spec with retry-stable Idempotency-Key', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [503] })
  const { factoryMutations, getThreadReads, unexpectedLookups } = await mockWave3Workspace(page, {
    initialFlowMode: 'spec_review',
    failFirstSpecApprove: true,
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  const header = page.locator('[data-slot="thread-header"]')
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(header).toHaveAttribute('data-source', 'server')
  await expect(header).toHaveAttribute('data-stage', 'spec')
  await expect(header).toHaveAttribute('data-outcome', 'pending')
  expect(unexpectedLookups).toEqual([])

  // Right panel stays closed by default on Thread open; toggling opens Inspector Overview synced to live serverFlow
  const panel = page.locator('[data-slot="context-panel"]')
  await expect(panel).toHaveCount(0)
  await button(page, '线程上下文').click()
  await expect(panel.locator('[data-slot="inspector-stage-badge"]')).toHaveText('方案')
  await expect(panel.locator('[data-slot="inspector-overview"]')).toContainText('方案待审')

  // Single tab bar & inline airy Warp worker timeline renders worker row directly without outer box
  await expect(page.getByRole('navigation', { name: '线程标签' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '侧栏标签' })).toHaveCount(0)
  await expect(panel.getByRole('searchbox', { name: '查找工作线程' })).toHaveCount(0)
  const workerTimeline = page.locator('[data-slot="worker-run-timeline"]')
  await expect(workerTimeline).toBeVisible()
  await expect(workerTimeline.locator('[data-slot="worker-run-step"]')).toHaveCount(1)
  await expect(workerTimeline.getByRole('button', { name: /规划员/ })).toContainText(
    '已整理实现步骤与验收条件',
  )
  await expect(workerTimeline).not.toContainText('已启动 1 个工作单元')

  const reads = getThreadReads()
  await button(page, '线程上下文').click()
  await expect(panel).toHaveCount(0)
  await button(page, '线程上下文').click()
  await expect(panel.locator('[data-slot="inspector-overview"]')).toContainText('方案待审')
  expect(getThreadReads()).toBe(reads)
  expect(unexpectedLookups).toEqual([])

  const handoff = page.locator('[data-slot="thread-screen"] [data-slot="factory-handoff"]')
  await expect(handoff).toHaveAttribute('data-handoff-kind', 'spec_review')
  const preview = handoff.getByRole('region', { name: '方案', exact: true })
  await expect(preview).toContainText(REVIEW_PLAN.title)
  await expect(preview).toContainText(REVIEW_PLAN.summary)
  await expect(preview).toContainText('布局')
  await expect(preview).toContainText('验收条件')
  for (const group of [...REVIEW_PLAN.sections, ...REVIEW_PLAN.criteria]) {
    await expect(preview.getByText(group.heading, { exact: true })).toBeVisible()
    for (const item of group.items) await expect(preview.getByText(item, { exact: true })).toBeVisible()
  }
  await expect(preview).not.toContainText(RUN_ID)
  await expect(page.getByText(REVIEW_PLAN.summary)).toHaveCount(1)
  await expect(handoff.getByRole('button', { name: '批准方案', exact: true })).toBeVisible()

  // First click hits transient 503 -> surfaces Request ID + retry; retry reuses EXACT Idempotency-Key
  await handoff.getByRole('button', { name: '批准方案', exact: true }).click()
  await expect(handoff.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_spec_retry_1')
  await handoff.getByRole('button', { name: '批准方案', exact: true }).click()

  await expect.poll(() => factoryMutations.length).toBe(2)
  expect(factoryMutations[0].apiVersion).toBe('1')
  expect(factoryMutations[0].idempotencyKey).toBeTruthy()
  expect(factoryMutations[1].apiVersion).toBe('1')
  expect(factoryMutations[1].idempotencyKey).toBe(factoryMutations[0].idempotencyKey)
  expect(factoryMutations[1].body).toEqual(factoryMutations[0].body)
  expect(factoryMutations[0].body).toEqual({
    operation: 'approve_spec',
    input: {
      binding: { taskId: FACTORY_TASK_ID, revision: 2 },
      specificationDigest: REVIEW_PLAN.digest,
      eventId: factoryMutations[0].idempotencyKey,
    },
  })

  // Flow transitions cleanly to implement and removes spec_review handoff
  await expect(header).toHaveAttribute('data-stage', 'implement')
  await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('ThreadScreen surfaces factoryActivity HTTP 503 via Notice with Request ID and Retry CTA even when inspector is collapsed', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [503] })
  await mockWave3Workspace(page, { initialFlowMode: 'spec_review' })
  let failActivity = true
  let activityAttempts = 0
  await page.route('**/factory/tasks/' + FACTORY_TASK_ID + '/activity', (route) => {
    activityAttempts++
    if (failActivity) {
      return route.fulfill({
        status: 503,
        headers: { 'X-Request-Id': 'req_activity_503' },
        json: { error: { code: 'internal' } },
      })
    }
    return route.fallback()
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_activity_503')
  await expect(page.getByText('暂无消息')).toHaveCount(0)
  const beforeRetry = activityAttempts
  failActivity = false
  await button(page, '重试').click()
  const timeline = page.locator('[data-slot="worker-run-timeline"]')
  await expect(timeline).toBeVisible()
  await expect(timeline.getByRole('button', { name: /规划员/ })).toBeVisible()
  expect(activityAttempts).toBeGreaterThan(beforeRetry)
  errors.assertClean()
})

test('Factory does not label a working Bot as having replied', async ({ page }) => {
  await mockWave3Workspace(page, {
    botFlow: { stage: 'triage', stages: ['triage'], workStatus: 'working' },
    botItems: [{ position: 0, from: 'person', text: 'How can I switch themes?', tools: [], createdAt: ISO }],
  })
  await page.goto('/')
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="bot-dispatched-work"]')).toHaveCount(0)
})

test('Wave 3 Test 2: Minimal 44px headers render cleanly without top stage-stepper banner on both BotChat and zero-tool WorkThread', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWave3Workspace(page, {
    botFlow: replied,
    botItems: [
      {
        position: 0,
        from: 'person',
        text: '如何快速切换深色模式？',
        tools: [],
        createdAt: ISO,
      },
      {
        position: 1,
        from: 'coordinator',
        text: '按下 D 键或打开命令面板（⌘K）选择“切换深色/浅色主题”即可。',
        tools: [],
        createdAt: ISO,
      },
    ],
  })
  await page.setViewportSize({ width: 1440, height: 900 })

  // Part A: BotChat single minimal header (no top stage pipeline strip)
  await page.goto('/')
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)

  // The direct answer has a Factory identity, with no delegated review or acceptance gate.
  const taskReads: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/factory/tasks/' + QA_TASK_ID)) taskReads.push(request.url())
  })
  await page.goto('/?view=thread%3A' + QA_THREAD_ID)
  const threadHeader = page.locator('[data-slot="thread-header"]')
  await expect(threadHeader).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(threadHeader).toHaveAttribute('data-outcome', 'answer')
  await expect(threadHeader).toHaveAttribute('data-stage', 'completed')
  await expect(threadHeader.getByRole('link')).toHaveCount(0)
  await expect(page.getByText(/统一视图将增删行按顺序纵向合并/)).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  expect(taskReads).toEqual([])
  errors.assertClean()
})

for (const state of ['reported', 'ready', 'tooLarge'] as const)
  test(`report-only file delivery (${state}) stays visible through the next blocked turn without an acceptance action`, async ({
    page,
  }) => {
    const errors = attachErrorTracking(page)
    await mockWave3Workspace(page)
    await page.setViewportSize({ width: 390, height: 844 })
    const at = (seconds: number) => ({ $mikka: 'date', value: '2026-12-25T15:00:0' + seconds + '.000Z' })
    let blocked = false
    const opened: string[][] = []
    await page.route('**/mikka/api/rpc', async (route) => {
      const { action, args } = route.request().postDataJSON()
      if (action === 'agents.getThreadTurnChanges') {
        opened.push(args)
        const file = {
          path: 'notes.txt',
          previousPath: null,
          status: 'added',
          binary: false,
          additions: 1,
          deletions: 0,
          blocks: [
            { kind: 'line', line: { kind: 'added', old: null, new: 1, text: 'First reply saved here' } },
          ],
        }
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              state: 'ready',
              changes: {
                files: [
                  file,
                  {
                    ...file,
                    path: '[draft](https://example.test)',
                    blocks: [
                      { kind: 'line', line: { kind: 'added', old: null, new: 1, text: 'Other file' } },
                    ],
                  },
                ],
                additions: 2,
                deletions: 0,
              },
            },
          },
        })
      }
      if (action !== 'agents.getIssueThread' || args[1] !== QA_THREAD_ID) return route.fallback()
      const factoryFlow = blocked
        ? {
            stage: 'triage',
            stages: ['triage'],
            workStatus: 'blocked',
            needsYou: { kind: 'blocked', since: at(3).value },
          }
        : {
            stage: 'completed',
            stages: ['triage', 'implement', 'completed'],
            completion: 'delivered',
            workStatus: 'done',
          }
      const thread = {
        id: QA_RUN_ID,
        threadId: QA_THREAD_ID,
        latestRunId: blocked ? RUN_ID : QA_RUN_ID,
        issueId: null,
        factoryTaskId: QA_TASK_ID,
        factoryFlow,
        continuation: null,
        detail: { name: '整理笔记', harness: 'codex' },
        ownedByCurrentUser: true,
        status: 'succeeded',
        stopping: false,
        replyAvailable: true,
        prompt: '导出笔记',
      }
      const messages = blocked ? [{ id: EVENT_ID, at: at(2), mine: true, text: '继续', author: 'Alex' }] : []
      const chunks = [
        { at: at(1), chunk: { type: 'text-delta', id: QA_RUN_ID + ':empty', delta: '\n\t\u00a0\u3000' } },
        {
          at: at(1),
          chunk: { type: 'text', id: QA_RUN_ID + ':result', text: '已导出笔记。' },
          delivery: {
            turnRunId: QA_RUN_ID,
            state,
            ...(state === 'ready' ? { additions: 2, deletions: 0 } : {}),
            fileCount: 2,
            files: ['notes.txt', '[draft](https://example.test)'],
          },
        },
      ]
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            thread,
            chunks,
            messages,
            chunksAppend: false,
            chunkCursor: null,
            historyPage: {
              count: 1 + messages.length,
              latest: null,
              before: null,
              append: false,
              chain: QA_THREAD_ID,
            },
          },
        },
      })
    })
    const delivery = page.locator('[data-slot="turn-changes"]')
    const marker = page.locator('[data-slot="thread-blocked"]')
    await page.goto('/?view=thread%3A' + QA_THREAD_ID)
    await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-outcome', 'delivery')
    await expect(marker).toHaveCount(0)
    await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
    const readOnly = async () => {
      await expect(delivery).toContainText('notes.txt')
      await expect(delivery).toContainText('[draft](https://example.test)')
      await expect(delivery.getByRole('link')).toHaveCount(0)
      await expect(delivery.getByRole('button')).toHaveCount(0)
      if (state === 'tooLarge') await expect(delivery).toContainText('这次改动过大，无法预览。')
      expect(opened).toHaveLength(0)
    }
    if (state !== 'ready') await readOnly()
    else await expect(delivery).toContainText('+2')
    blocked = true
    await page.reload()
    await expect(marker).toBeVisible()
    await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-outcome', 'unknown')
    await expect(delivery).toHaveCount(1)
    await expect(
      page.locator('[data-slot="message-content"] p').filter({ hasText: '已导出笔记。' }),
    ).toHaveCount(1)
    await expect(page.locator('[data-streamdown="code-block"]')).toHaveCount(0)
    expect(opened).toHaveLength(0)
    if (state !== 'ready') {
      await readOnly()
      await assertAccessibleAndNoOverflow(page)
      errors.assertClean()
      return
    }
    const saved = delivery
    const summary = saved.getByRole('button', { name: /2 个文件/ })
    await summary.press('Enter')
    await saved.getByRole('button', { name: /notes\.txt/ }).click()
    await expect(saved.getByText('notes.txt', { exact: true })).toHaveCount(1)
    await expect(saved).not.toContainText('代码变更')
    await expect(saved).toContainText('First reply saved here')
    await expect(saved.getByText(/First reply saved here/).first()).toBeInViewport()
    await expect(page.locator('[data-slot="message-turn"]').filter({ has: saved })).toContainText(
      '已导出笔记。',
    )
    expect(opened).toEqual([[null, QA_THREAD_ID, QA_RUN_ID]])
    await assertAccessibleAndNoOverflow(page)
    await summary.click()
    await expect(saved).not.toContainText('First reply saved here')
    await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
    await assertAccessibleAndNoOverflow(page)
    errors.assertClean()
  })

test('Wave 3 Test 3: Capy MessageRenderer collapses multi-tool traces on BOTH BotChat & WorkThread and code block copy uses external role=status without disabling button', async ({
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

  await mockWave3Workspace(page, {
    threadTools: ['read_file', 'grep_search', 'run_tests'],
    botItems: [
      {
        position: 0,
        from: 'person',
        text: '检查并汇总 Wave 3 状态',
        tools: [],
        createdAt: ISO,
      },
      {
        position: 1,
        from: 'coordinator',
        text: SAMPLE_BOT_MARKDOWN,
        tools: ['read_file', 'grep_search', 'run_tests'],
        createdAt: ISO,
      },
    ],
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')

  // Part A: BotChat multi-tool Disclosure trace (click + Enter/Space keyboard toggle)
  const trace = page.locator('[data-slot="tool-trace"]')
  await expect(trace).toBeVisible()
  // Neither text nor tool calls establish Factory completion.
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  const trigger = trace.locator('[data-slot="collapsible-trigger"]')
  await expect(trigger).toContainText('工具调用 · 3')
  await expect(trace).toHaveAttribute('data-state', 'recorded')
  await expect(trace.locator('[data-slot="tool-trace-steps"]')).not.toBeVisible()

  await trigger.click()
  await expect(trace.locator('[data-slot="tool-trace-steps"]')).toBeVisible()
  await expect(trace.locator('[data-slot="tool-trace-step"]')).toHaveCount(3)
  await expect(trace).toContainText('读取文件')
  await expect(trace).toContainText('搜索代码')
  await expect(trace).toContainText('运行测试')

  await trigger.focus()
  await page.keyboard.press('Enter')
  await expect(trace.locator('[data-slot="tool-trace-steps"]')).not.toBeVisible()
  await page.keyboard.press('Space')
  await expect(trace.locator('[data-slot="tool-trace-steps"]')).toBeVisible()

  // Fenced code block: language badge + language-aware copy button + external role="status" + never disabled
  const codeBlock = page.locator('[data-slot="code-block"]')
  await expect(codeBlock).toBeVisible()
  await expect(codeBlock.locator('[data-streamdown="code-block-header"]')).toHaveText('ts')

  const copyBtn = codeBlock.getByRole('button', { name: '复制 ts 代码', exact: true })
  const liveStatus = codeBlock.locator('[role="status"]')
  await expect(liveStatus).toHaveCount(1)
  await expect(copyBtn.locator('[role="status"]')).toHaveCount(0)

  await copyBtn.click()
  await expect(copyBtn).toBeEnabled()
  await expect(liveStatus).toHaveText(/^已复制\u00A0?$/)
  await expect(codeBlock).toHaveAttribute('data-copied', '')

  // Repeat click keeps button enabled and appends VoiceOver dedupe NBSP cleanly
  const firstText = await liveStatus.textContent()
  await copyBtn.click()
  await expect(copyBtn).toBeEnabled()
  await expect.poll(() => liveStatus.textContent()).not.toBe(firstText)
  await expect(liveStatus).toHaveText(/^已复制\u00A0?$/)

  const copiedTexts = await page.evaluate(
    () => (window as unknown as { __copiedTexts: string[] }).__copiedTexts,
  )
  expect(copiedTexts).toEqual([SAMPLE_CODE_BODY, SAMPLE_CODE_BODY])

  // Message-level copy action also keeps button enabled and updates external role="status"
  const msgActions = page.locator('[data-slot="message-actions"]')
  const msgCopyBtn = msgActions.getByRole('button', { name: '复制回复', exact: true })
  const msgLiveStatus = msgActions.locator('[role="status"]')
  await expect(msgCopyBtn.locator('[role="status"]')).toHaveCount(0)
  await msgCopyBtn.click()
  await expect(msgCopyBtn).toBeEnabled()
  await expect(msgLiveStatus).toHaveText(/^已复制\u00A0?$/)

  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await msgCopyBtn.click()
  await expect(msgLiveStatus).toHaveText('复制失败')
  await expect(msgActions).toHaveAttribute('data-failed', '')
  await expect(msgLiveStatus).toBeEmpty()
  await expect(msgActions).not.toHaveAttribute('data-failed', '')

  // Part B: WorkThread coalesces 3 consecutive tool-input-start chunks into ONE Disclosure trace
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const threadTraces = page.locator('[data-slot="thread-screen"] [data-slot="tool-trace"]')
  await expect(threadTraces).toHaveCount(1)
  const threadTrigger = threadTraces.locator('[data-slot="collapsible-trigger"]')
  await expect(threadTrigger).toContainText('工具调用 · 3')
  await threadTrigger.click()
  await expect(threadTraces.locator('[data-slot="tool-trace-step"]')).toHaveCount(3)
  await expect(threadTraces).toContainText('读取文件')
  await expect(threadTraces).toContainText('搜索代码')
  await expect(threadTraces).toContainText('运行测试')

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('WorkThread separates successful, failed and partial tool receipts, including repeated names', async ({
  page,
}) => {
  await mockWave3Workspace(page, {
    threadStatus: 'running',
    initialFlowMode: 'implement',
    threadTools: ['read_file', 'run_tests', 'run_tests'],
    toolResults: [
      { type: 'tool-output-available', toolCallId: RUN_ID + ':tool-0' },
      { type: 'tool-output-error', toolCallId: RUN_ID + ':tool-1' },
      { type: 'tool-output-available', toolCallId: RUN_ID + ':tool-2', preliminary: true },
      { type: 'tool-output-available', toolCallId: QA_RUN_ID + ':tool-2' },
    ],
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const trace = page.locator('[data-slot="thread-screen"] [data-slot="tool-trace"]')
  await expect(trace).toHaveAttribute('data-state', 'running')
  await expect(trace.locator('[data-slot="tool-group-heading"]')).toContainText('正在执行 1 个工具')
  await expect(trace.locator('[data-slot="tool-group-errors"]')).toContainText('1 个工具执行失败')
  const calls = trace.locator('[data-slot="tool-trace-step"] [data-slot="tool-call-row"]')
  await expect(calls).toHaveCount(3)
  for (const [index, status] of ['completed', 'error', 'running'].entries()) {
    await expect(calls.nth(index)).toHaveAttribute('data-status', status)
  }
})

async function openReviewPanel(page: Page, failure?: 'conflict' | 'lost', width = 1440) {
  await mockWave3Workspace(page, { initialFlowMode: 'implement', threadStatus: 'running' })
  const reviewRef = { snapshotId: '00000000-0000-4000-8000-000000000285', sourceVersion: DIGEST }
  const path = 'src/login.ts'
  const submitted: { body: Record<string, unknown>; key: string }[] = []
  const files: string[] = []
  let current = true
  await page.route('**/api/tasks/' + ISSUE_ID + '/review**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (req.method() === 'POST') {
      submitted.push({ body: req.postDataJSON(), key: req.headers()['idempotency-key'] })
      if (failure === 'lost' && submitted.length === 1) return route.abort('failed')
      if (failure === 'conflict' && submitted.length === 1)
        return route.fulfill({
          status: 409,
          headers: { 'x-request-id': 'req_snapshot' },
          json: { error: 'workspace_snapshot_outdated' },
        })
      return route.fulfill({ json: { state: 'sent', agent: { state: 'accepted' }, github: null } })
    }
    expect(url.searchParams.get('workspaceId')).toBe(WORKSPACE.id)
    if (url.pathname.endsWith('/file')) {
      const name = url.searchParams.get('path')!
      files.push(name)
      expect(url.searchParams.get('snapshotId')).toBe(reviewRef.snapshotId)
      expect(url.searchParams.get('sourceVersion')).toBe(reviewRef.sourceVersion)
      return route.fulfill({
        json: {
          reviewRef,
          file: {
            path: name,
            format: 'text',
            patch: '@@ -41,2 +41,2 @@\n export function login() {\n-  return false\n+  return true\n',
          },
        },
      })
    }
    const file = { path, additions: 1, deletions: 1, status: 'modified' }
    return route.fulfill({
      json: {
        summary: { taskId: ISSUE_ID, activeRunId: current ? RUN_ID : QA_RUN_ID },
        diff: { reviewRef, source: { kind: 'machine' }, files: [file, { ...file, path: 'src/other.ts' }] },
      },
    })
  })
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  const tabs = panel.getByRole('tablist', { name: '线程检查器' })
  const changes = tabs.getByRole('tab', { name: /变更/ })
  await changes.click()
  const review = panel.locator('[data-slot="agent-review"]')
  const old = '评论 src/login.ts 原第 42 行'
  const next = '评论 src/login.ts 第 42 行'
  await expect(review.getByRole('button', { name: old })).toBeVisible()
  return {
    review,
    panel,
    changes,
    tabs,
    files,
    submitted,
    reviewRef,
    path,
    old,
    next,
    switchRun: () => {
      current = false
    },
  }
}

test('line feedback stays with the executing worker across inspector tabs and layouts', async ({ page }) => {
  const { review, tabs, changes, submitted, reviewRef, path, old, next, files } = await openReviewPanel(page)
  expect(files).toEqual([path])
  await review.getByRole('button', { name: old }).click()
  const before = review.getByRole('textbox', { name: old })
  await expect(before).toBeFocused()
  await before.fill('保留未登录时的分支。')
  await review.getByText('分栏对比', { exact: true }).click()
  await expect(before).toHaveValue('保留未登录时的分支。')
  await review.getByRole('button', { name: next }).click()
  const after = review.getByRole('textbox', { name: next })
  await after.fill('有有效会话时才能返回 true。')
  await review.getByRole('textbox', { name: '评审备注' }).fill('改完补一条测试。')
  await tabs.getByRole('tab', { name: /总览/ }).click()
  await changes.click()
  await expect(before).toHaveValue('保留未登录时的分支。')
  await expect(after).toHaveValue('有有效会话时才能返回 true。')
  await expect(review.getByText('−42', { exact: true })).toBeVisible()
  await expect(review.getByText('+42', { exact: true })).toBeVisible()
  if (process.env.MIKKA_REVIEW_SCREENSHOT)
    await page.screenshot({ path: process.env.MIKKA_REVIEW_SCREENSHOT })
  await review.getByRole('button', { name: /发给 Agent/ }).click()
  await expect(review.getByText('已发给 Agent')).toBeVisible()
  await expect(review.getByRole('textbox')).toHaveCount(0)
  expect(submitted).toHaveLength(1)
  expect(submitted[0].key).toBeTruthy()
  expect(submitted[0].body).toEqual({
    workspaceId: WORKSPACE.id,
    reviewRef,
    targetRunId: RUN_ID,
    idempotencyKey: submitted[0].key,
    comments: [
      { path, side: 'old', line: 42, body: '保留未登录时的分支。' },
      { path, side: 'new', line: 42, body: '有有效会话时才能返回 true。' },
    ],
    note: '改完补一条测试。',
    attachedChecks: [],
  })
})

test('line feedback fits a narrow inspector and can be removed without sending', async ({ page }) => {
  const { review, next, submitted } = await openReviewPanel(page, undefined, 390)
  await review.getByRole('button', { name: next }).click()
  await review.getByRole('textbox', { name: next }).fill('检查登录后的跳转。')
  await expect(review.getByText('+42', { exact: true })).toBeVisible()
  const send = review.getByRole('button', { name: /发给 Agent/ })
  await expect(send).toBeInViewport()
  expect(await review.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  if (process.env.MIKKA_REVIEW_SCREENSHOT)
    await page.screenshot({ path: process.env.MIKKA_REVIEW_SCREENSHOT.replace('.png', '-mobile.png') })
  await review.getByRole('button', { name: '移除评论' }).click()
  await expect(send).toHaveCount(0)
  expect(submitted).toHaveLength(0)
})

test('line feedback distinguishes an unavailable workspace from an empty diff', async ({ page }) => {
  const { review, panel, submitted } = await openReviewPanel(page)
  let available = false
  await page.route('**/api/tasks/' + ISSUE_ID + '/review?**', (route) =>
    route.fulfill({
      json: {
        summary: { taskId: ISSUE_ID, activeRunId: RUN_ID },
        diff: {
          reviewRef: available
            ? { snapshotId: '00000000-0000-4000-8000-000000000285', sourceVersion: DIGEST }
            : null,
          files: [],
        },
      },
    }),
  )
  await review.getByRole('button', { name: '刷新文件列表' }).click()
  await expect(panel.getByText('暂时无法读取当前变更。')).toBeVisible()
  available = true
  await panel.getByRole('button', { name: '刷新文件列表' }).click()
  await expect(panel.getByText('当前线程暂无变更文件')).toBeVisible()
  expect(submitted).toHaveLength(0)
})

test('line feedback waits for an explicit send and reuses its receipt key after losing a response', async ({
  page,
}) => {
  const { review, submitted, next, changes } = await openReviewPanel(page, 'lost')
  await review.getByRole('button', { name: next }).click()
  const comment = review.getByRole('textbox', { name: next })
  await comment.fill('检查已登录用户。')
  const send = review.getByRole('button', { name: /发给 Agent/ })
  await page.context().setOffline(true)
  await expect(send).toBeDisabled()
  await expect(comment).toBeEditable()
  await page.context().setOffline(false)
  await expect(send).toBeEnabled()
  expect(submitted).toHaveLength(0)
  await send.click()
  await expect(review.getByRole('alert')).toBeVisible()
  expect(submitted).toHaveLength(1)
  expect(submitted[0].key).toBeTruthy()
  await button(page, '线程上下文').click()
  await expect(review).toHaveCount(0)
  await button(page, '线程上下文').click()
  await changes.click()
  await expect(comment).toHaveValue('检查已登录用户。')
  await send.click()
  await expect(review.getByText('已发给 Agent')).toBeVisible()
  expect(submitted).toHaveLength(2)
  expect(submitted[1]).toEqual(submitted[0])
})

test('stale review keeps comments for the author and never resends them to a different worker', async ({
  page,
}) => {
  const { review, panel, submitted, next, switchRun } = await openReviewPanel(page, 'conflict')
  await review.getByRole('button', { name: next }).click()
  await review.getByRole('textbox', { name: next }).fill('检查过期会话。')
  await review.getByRole('button', { name: /发给 Agent/ }).click()
  await expect(review.getByRole('alert')).toContainText('发送未确认')
  await expect(review.getByRole('button', { name: '复制请求编号' })).toBeVisible()
  await expect(review.getByRole('textbox', { name: next })).toHaveValue('检查过期会话。')
  await expect(review.getByRole('button', { name: '刷新文件列表' })).toBeDisabled()
  switchRun()
  await review.getByRole('button', { name: '放弃评论' }).click()
  await review.getByRole('button', { name: '刷新文件列表' }).click()
  await expect(panel.getByText(/这份变更已过期/)).toBeVisible()
  await expect(review).toHaveCount(0)
  expect(submitted).toHaveLength(1)
})

test('Wave 3 Test 4: Capy Right Rail Tabbed Inspector supports 总览/变更/文件/沙箱, inline Diff Split, Files, HTTP 503 retry, and setup.command-gated setup_rerun', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [503] })
  const { machineMutations, unexpectedLookups, getFilesRequests, getMachineRequests } =
    await mockWave3Workspace(page, {
      initialFlowMode: 'handoff_pr',
      threadHasDiff: true,
      threadTools: ['read_file'],
      machineScenario: 'error_then_no_setup_then_ready',
    })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  // Workspace quick-pill row [PR | 线程 | 环境] is omitted on Thread Inspector (zero duplicate 环境 label)
  await expect(panel.getByRole('button', { name: '打开环境', exact: true })).toHaveCount(0)

  const tablist = panel.getByRole('tablist', { name: '线程检查器' })
  await expect(tablist).toBeVisible()
  const overviewTab = tablist.getByRole('tab', { name: /总览/ })
  const diffTab = tablist.getByRole('tab', { name: /变更/ })
  const filesTab = tablist.getByRole('tab', { name: /文件/ })
  const sandboxTab = tablist.getByRole('tab', { name: /沙箱/ })
  await expect(overviewTab).toBeVisible()
  await expect(diffTab).toBeVisible()
  await expect(filesTab).toBeVisible()
  await expect(sandboxTab).toBeVisible()

  await expect(panel.locator('[data-slot="inspector-overview"]')).toBeVisible()
  await expect(panel.locator('[data-slot="inspector-stage-badge"]')).toHaveText('交给你')
  await expect(panel.locator('[data-slot="factory-activity-timeline"]')).toBeVisible()
  await expect(panel).toContainText('Wave 3 Capy Inspector')
  await expect(panel.getByRole('link', { name: /Wave 3 Capy Inspector/ })).toBeVisible()
  expect(unexpectedLookups).toEqual([])
  expect(getFilesRequests()).toBe(0)
  expect(getMachineRequests()).toBe(0)

  // Diff tab: inline 统一视图 <-> 分栏对比 SegmentedControl + semantic diff tokens
  await diffTab.click()
  const inspectorDiff = panel.locator('[data-slot="inspector-diff"]')
  const diffViewer = inspectorDiff.locator('[data-slot="diff-viewer"]')
  await expect(diffViewer).toHaveAttribute('data-diff-layout', 'unified')
  await expect(diffViewer.locator('[data-diff-hunk="unified"]')).toBeVisible()

  await inspectorDiff.getByText('分栏对比', { exact: true }).click()
  await expect(diffViewer).toHaveAttribute('data-diff-layout', 'split')
  await expect(diffViewer.locator('[data-diff-split-row="true"]').first()).toBeVisible()

  await inspectorDiff.getByText('统一视图', { exact: true }).click()
  await expect(diffViewer).toHaveAttribute('data-diff-layout', 'unified')

  // Files tab: lazy GET /api/threads/:runId/files with localized status badges
  await filesTab.click()
  await expect.poll(getFilesRequests).toBe(1)
  const filesList = panel.locator('[data-slot="thread-files-list"]')
  await expect(filesList).toBeVisible()
  await expect(panel).toContainText('实时工作区')
  await expect(filesList).toContainText('packages/ui/src/tabs.tsx')
  await expect(filesList).toContainText('新增')
  await expect(filesList).toContainText('packages/patterns/src/ContextPanel.tsx')
  await expect(filesList).toContainText('修改')
  await expect(filesList).toContainText('packages/patterns/src/legacy-diff.ts')
  await expect(filesList).toContainText('删除')

  // Sandbox tab: HTTP 503 surfaces honest <Notice retry /> with Request ID (NEVER mislabeled "未挂载云端环境")
  await sandboxTab.click()
  await expect.poll(getMachineRequests).toBe(1)
  await expect(panel.locator('[data-slot="thread-machine-empty"]')).toHaveCount(0)
  await expect(panel.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_machine_503')
  await panel.getByRole('button', { name: '重试', exact: true }).click()

  // Attempt 2: running machine WITHOUT setup.command -> 重新运行配置 disabled honestly
  await expect.poll(getMachineRequests).toBe(2)
  const machineCard = panel.locator('[data-slot="thread-machine-card"]')
  await expect(machineCard).toBeVisible()
  await expect(machineCard).toContainText('Mikka Cloud · Node 24')
  await expect(machineCard).toContainText('运行中')
  await expect(machineCard).toContainText('sbx-wave3-8899')
  await expect(machineCard).toContainText('9 分钟')
  await expect(machineCard).toContainText('已就绪')
  await expect(machineCard.getByRole('button', { name: '重新运行配置', exact: true })).toBeDisabled()
  await expect(machineCard).toContainText('当前环境未配置初始化脚本')

  // Attempt 3: refresh loads machine WITH setup.command -> 重新运行配置 enabled & submits setup_rerun
  await panel.getByRole('button', { name: '刷新环境状态', exact: true }).click()
  await expect.poll(getMachineRequests).toBe(3)
  await expect(machineCard).toContainText('pnpm install --frozen-lockfile')
  const rerunBtn = machineCard.getByRole('button', { name: '重新运行配置', exact: true })
  await expect(rerunBtn).toBeEnabled()
  await rerunBtn.click()

  await expect.poll(() => machineMutations.length).toBe(1)
  expect(machineMutations[0].apiVersion).toBe('1')
  expect(machineMutations[0].idempotencyKey).toBeTruthy()
  expect(machineMutations[0].body).toEqual({ action: 'setup_rerun' })
  await expect(machineCard.getByRole('status')).toHaveText('配置重新运行成功')

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 3 Test 5: ⌘K / Ctrl+K Command Palette exposes WAI-ARIA APG Combobox/Listbox + aria-activedescendant and jumps to Settings L3 & Threads', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  await mockWave3Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  // Header trigger button is visible on desktop for mouse discoverability
  await expect(button(page, '命令面板')).toBeVisible()

  // Open via Control+k -> verify full WAI-ARIA APG Combobox + Listbox + live aria-activedescendant
  await page.keyboard.press('Control+KeyK')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const combobox = dialog.getByRole('combobox', { name: '搜索命令与页面' })
  await expect(combobox).toBeFocused()
  await expect(combobox).toHaveAttribute('aria-expanded', 'true')
  await expect(combobox).toHaveAttribute('aria-autocomplete', 'list')
  const listbox = dialog.getByRole('listbox')
  await expect(listbox).toBeVisible()
  const controlsId = await combobox.getAttribute('aria-controls')
  expect(controlsId).toBeTruthy()
  await expect(listbox).toHaveAttribute('id', controlsId!)

  const firstActiveDescendant = await combobox.getAttribute('aria-activedescendant')
  expect(firstActiveDescendant).toBeTruthy()
  await expect(dialog.locator(`[id="${firstActiveDescendant}"]`)).toHaveAttribute('role', 'option')
  await expect(dialog.locator(`[id="${firstActiveDescendant}"]`)).toHaveAttribute('aria-selected', 'true')

  // ArrowDown moves live aria-activedescendant and aria-selected to the next option
  await page.keyboard.press('ArrowDown')
  const secondActiveDescendant = await combobox.getAttribute('aria-activedescendant')
  expect(secondActiveDescendant).toBeTruthy()
  expect(secondActiveDescendant).not.toBe(firstActiveDescendant)
  await expect(dialog.locator(`[id="${secondActiveDescendant}"]`)).toHaveAttribute('aria-selected', 'true')

  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // Search "外观" -> Enter jumps directly to Settings L3 外观 panel
  await page.keyboard.press('Control+KeyK')
  await dialog.getByRole('combobox', { name: '搜索命令与页面' }).fill('外观')
  await expect(dialog.locator('[data-command-id="settings:appearance"]')).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible()

  // Search English keyword "billing" while already on Settings -> jumps directly to 账单与用量
  await page.keyboard.press('Control+KeyK')
  await dialog.getByRole('combobox', { name: '搜索命令与页面' }).fill('billing')
  await expect(dialog.locator('[data-command-id="settings:billing"]')).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: '账单与用量', exact: true })).toBeVisible()
  await expect(page.getByText('按成本透明计费')).toBeVisible()

  // Search thread title -> Enter jumps directly to the WorkThread
  await page.keyboard.press('Control+KeyK')
  await dialog.getByRole('combobox', { name: '搜索命令与页面' }).fill('快速解释 Diff')
  await expect(dialog.getByRole('option').first()).toContainText('快速解释 Diff 视图')
  await page.keyboard.press('Enter')
  await expect(page.getByText('统一视图和分栏对比有什么区别？')).toBeVisible()

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('a replacement question clears the draft and a missing pending list cannot revive it', async ({
  page,
}) => {
  const { pendingQuestion, getLive } = await mockWave3Workspace(page, { initialFlowMode: 'question' })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-handoff-kind="question"]')
  await expect(card.getByRole('button', { name: '优先分栏对比' })).toBeVisible()
  await card.getByRole('textbox').fill('旧问题草稿')
  await expect.poll(getLive).toBeDefined()
  const id = crypto.randomUUID()
  pendingQuestion.questionId = pendingQuestion.reference.questionId = id
  pendingQuestion.question = '是否采用新方案？'
  pendingQuestion.options = [{ label: '采用新方案', value: '采用新方案', description: '' }]
  getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  await expect(card.getByRole('button', { name: '采用新方案' })).toBeVisible()
  await expect(card.getByRole('button', { name: '优先分栏对比' })).toHaveCount(0)
  await expect(card.getByRole('textbox')).toHaveValue('')
  await expect(card.getByRole('button', { name: '提交回复' })).toBeDisabled()
  await page.route('**/factory/questions?taskId=*', (route) => route.fulfill({ status: 404, json: {} }))
  getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  await expect(card).toHaveCount(0)
  await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-source', 'server')
})

test('PR review confirms a specific head, then checks an uncertain merge without a second write', async ({
  page,
}) => {
  const url = PR_URL
  const approval = {
    id: 'approval',
    position: 2,
    stage: 'handoff',
    role: null,
    runId: null,
    candidateId: CANDIDATE_ID,
    title: null,
    revisionOf: null,
    status: 'pending',
    artifactIds: [],
    plan: null,
    createdAt: ISO,
    startedAt: null,
    endedAt: null as string | null,
  }
  const laterAttempts = [approval]
  const threadText = '实现 Capy 检查器与语义 Diff'
  const { flowState } = await mockWave3Workspace(page, {
    initialFlowMode: 'handoff_pr',
    laterAttempts,
    threadText,
    activityArtifacts: [
      {
        id: 'pr',
        kind: 'pull_request',
        title: 'Inspector',
        url,
        state: 'open',
        runId: RUN_ID,
        attemptId: ATTEMPT_ID,
        candidateId: CANDIDATE_ID,
        createdAt: ISO,
      },
    ],
  })
  const binding = {
    taskId: FACTORY_TASK_ID,
    issueId: ISSUE_ID,
    revision: 4,
    candidateId: CANDIDATE_ID,
    attemptId: ATTEMPT_ID,
  }
  const mergeId = crypto.randomUUID()
  const ops: string[] = []
  let state: 'ready' | 'merging' = 'ready'
  await page.route('**/factory/tasks/' + FACTORY_TASK_ID + '/approval', async (route) => {
    const request = route.request()
    if (request.method() === 'GET')
      return route.fulfill({
        json: {
          binding,
          evidenceDigest: DIGEST,
          mergeTarget: { url, sha: SHA, status: state },
          evidence: [],
          manifest: {
            candidateId: CANDIDATE_ID,
            candidate: {
              sha: SHA,
              repository: 'aspectly-labs/Mikka-frontend',
              environment: 'cloud',
              scope: 'workspace',
            },
            artifacts: [],
          },
        },
      })
    const { operation, input } = request.postDataJSON()
    expect(input).toEqual({ binding, eventId: request.headers()['idempotency-key'] })
    ops.push(operation)
    if (operation === 'merge') {
      state = 'merging'
      return route.fulfill({ status: 202, json: { status: 'merging', mergeId, pullRequestUrl: url } })
    }
    expect(operation).toBe('check_merge')
    approval.status = 'passed'
    approval.endedAt = ISO
    laterAttempts.push({ ...approval, id: 'publish', position: 3 })
    Object.assign(flowState, {
      revision: 7,
      stage: 'completed',
      workStatus: 'done',
      completion: 'merged',
      needsYou: undefined,
      pullRequest: { url, state: 'merged' },
    })
    return route.fulfill({
      json: { status: 'merged', mergeId, pullRequestUrl: url, binding: { ...binding, revision: 7 } },
    })
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-handoff-kind="pr_review"]')
  const merge = card.getByRole('button', { name: '合并 PR' })
  await expect(merge).toBeEnabled()
  const screen = page.locator('[data-slot="thread-screen"]')
  const timeline = screen.locator('[data-slot="worker-run-timeline"]')
  const receipt = screen.locator('[data-slot="thread-delivery"]')
  const link = screen.locator('a[href="' + url + '"]')
  await expect(timeline.getByRole('button', { name: /实现员/ })).toBeVisible()
  await expect(timeline).not.toContainText(threadText)
  await expect(screen.getByText(threadText, { exact: true })).toHaveCount(1)
  await expect(link).toHaveCount(1)
  await expect(card.getByRole('link', { name: '在 GitHub 审阅' })).toHaveAttribute('href', url)
  await expect(receipt).toHaveCount(0)
  await expect(card.getByRole('button', { name: '确认验收' })).toHaveCount(0)
  await merge.click()
  const dialog = page.getByRole('dialog', { name: /确认合并/ })
  await expect(dialog).toContainText('aspectly-labs/Mikka-frontend#42')
  await expect(dialog).toContainText(SHA)
  await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(ops).toEqual([])
  await merge.click()
  await dialog.getByRole('button', { name: '确认合并', exact: true }).click()
  await expect(card.getByText('正在等待 GitHub 确认合并结果')).toBeVisible()
  await expect(receipt).toHaveCount(0)
  await expect(merge).toHaveCount(0)
  await expect(card.getByRole('button', { name: '要求修改' })).toHaveCount(0)
  await page.reload()
  await card.getByRole('button', { name: '检查合并结果' }).click()
  await expect(card).toHaveCount(0)
  await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-outcome', 'delivery')
  await expect(receipt.getByRole('status')).toHaveText('已合并')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(timeline.getByRole('button', { name: /实现员/ })).toBeVisible()
  await expect(timeline).not.toContainText('交给你')
  await expect(receipt.getByRole('status')).toHaveText('已合并')
  await expect(link).toHaveCount(1)
  await expect(receipt.getByRole('link')).toHaveAttribute('href', url)
  await expect(card).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)
  expect(ops).toEqual(['merge', 'check_merge'])
})

test('a PR handoff without an approval binding cannot reuse cached deliverable evidence', async ({
  page,
}) => {
  const { flowState, getApprovalEvidenceRequests, getLive } = await mockWave3Workspace(page, {
    initialFlowMode: 'deliverable_handoff',
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-handoff-kind="pr_review"]')
  await expect(card.getByRole('button', { name: '确认验收' })).toBeVisible()
  flowState.pullRequest = { url: PR_URL, state: 'open' }
  flowState.revision = 6
  await expect.poll(getLive).toBeDefined()
  getLive().send(JSON.stringify({ kind: 'factory_task', id: FACTORY_TASK_ID }))
  await expect(card.getByRole('link', { name: '在 GitHub 审阅' })).toBeVisible()
  await expect(card.getByRole('button', { name: '确认验收' })).toHaveCount(0)
  expect(getApprovalEvidenceRequests()).toBeGreaterThan(0)
})

test('Wave 3 Test 6: Real QuestionHandoff & Deliverable ApprovalHandoff (pullRequest=null, acceptance=null) execute with Stripe headers', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)

  // Part A: QuestionHandoff loads GET /api/factory/questions?taskId=... and submits option answer
  const qSession = await mockWave3Workspace(page, { initialFlowMode: 'question' })
  // The list echoes each label as value, but the answer accepts 4000 characters only in text.
  const longAnswer = 'X'.repeat(4000)
  qSession.pendingQuestion.options.unshift({ label: longAnswer, description: '', value: longAnswer })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  const qHeader = page.locator('[data-slot="thread-header"]')
  const qHandoff = page.locator('[data-slot="thread-screen"] [data-slot="factory-handoff"]')
  await expect(qHandoff).toHaveAttribute('data-handoff-kind', 'question')
  const question = qHandoff.getByText('默认 Diff 视图使用分栏还是统一？', { exact: true })
  const lastOption = qHandoff.getByRole('button', { name: '保持统一视图' })
  const longOption = qHandoff.getByRole('button', { name: longAnswer, exact: true })
  await expect(question).toBeInViewport()
  await expect(lastOption).not.toBeInViewport()
  await expect(qHandoff.getByRole('textbox')).toBeInViewport()
  await question.hover()
  await page.mouse.wheel(0, await longOption.evaluate((button) => button.scrollHeight))
  await expect(lastOption).toBeInViewport()
  await expect(qHandoff.getByRole('button', { name: '提交回复' })).toBeInViewport()
  await longOption.click()

  await expect.poll(() => qSession.questionMutations.length).toBe(1)
  expect(qSession.questionMutations[0].apiVersion).toBe('1')
  expect(qSession.questionMutations[0].idempotencyKey).toBeTruthy()
  expect(qSession.questionMutations[0].body).toEqual({
    reference: qSession.pendingQuestion.reference,
    text: longAnswer,
    answerId: qSession.questionMutations[0].idempotencyKey,
  })
  await expect(qHeader).toHaveAttribute('data-stage', 'implement')
  await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)

  // Part B: Deliverable ApprovalHandoff when pullRequest=null & acceptance=null fetches /approval -> 确认验收
  await page.context().unroute('**/mikka/api/**')
  const aSession = await mockWave3Workspace(page, { initialFlowMode: 'deliverable_handoff' })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await page.reload()

  const aHeader = page.locator('[data-slot="thread-header"]')
  const aHandoff = page.locator('[data-slot="thread-screen"] [data-slot="factory-handoff"]')
  await expect(aHandoff).toHaveAttribute('data-handoff-kind', 'pr_review')
  await expect.poll(aSession.getApprovalEvidenceRequests).toBeGreaterThan(0)
  await expect(aHandoff).toContainText('交付物已就绪，请确认验收')
  await aHandoff.getByRole('button', { name: '确认验收', exact: true }).click()

  await expect.poll(() => aSession.approvalMutations.length).toBe(1)
  expect(aSession.approvalMutations[0].apiVersion).toBe('1')
  expect(aSession.approvalMutations[0].idempotencyKey).toBeTruthy()
  expect(aSession.approvalMutations[0].body).toEqual({
    operation: 'accept',
    input: {
      binding: {
        taskId: FACTORY_TASK_ID,
        issueId: ISSUE_ID,
        attemptId: ATTEMPT_ID,
        revision: 5,
        candidateId: CANDIDATE_ID,
      },
      eventId: aSession.approvalMutations[0].idempotencyKey,
    },
  })
  await expect(aHeader).toHaveAttribute('data-stage', 'completed')
  await expect(page.locator('[data-slot="thread-delivery"]')).toHaveText('已验收')
  await expect(page.locator('[data-slot="factory-handoff"]')).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 3 Test 7: WCAG 2.2 AA accessibility audit + zero overflow + Desktop 1440 & Mobile 390 Light/Dark screenshot matrix', async ({
  page,
}, testInfo) => {
  test.slow()
  const screenshotDir = process.env.WAVE3_SCREENSHOT_DIR || testInfo.outputPath('wave3')
  mkdirSync(screenshotDir, { recursive: true })
  const errors = attachErrorTracking(page)

  await mockWave3Workspace(page, {
    initialFlowMode: 'handoff_pr',
    threadHasDiff: true,
    threadTools: ['read_file', 'grep_search', 'run_tests'],
    botFlow: replied,
    botItems: [
      {
        position: 0,
        from: 'person',
        text: '请汇总 Wave 3 的 Warp Factory 与 Capy 能力验证状态，并附一段示例函数。',
        tools: [],
        createdAt: ISO,
      },
      {
        position: 1,
        from: 'coordinator',
        text: SAMPLE_BOT_MARKDOWN,
        tools: ['read_file', 'grep_search', 'run_tests'],
        createdAt: ISO,
      },
    ],
  })

  async function openHandoff() {
    const [flow] = await Promise.all([
      page.waitForResponse('**/factory/tasks/' + FACTORY_TASK_ID + '/flow'),
      page.goto('/?view=thread%3A' + THREAD_ID),
    ])
    expect(flow.ok()).toBe(true)
    const header = page.locator('[data-slot="thread-header"]')
    await expect(header).toHaveAttribute('data-source', 'server')
    await expect(header).toHaveAttribute('data-stage', 'handoff')
    await expect(button(page, '合并 PR')).toBeEnabled()
  }

  // 1. Desktop 1440x900 Light: WorkThread + minimal ThreadHeader + Right Rail Inspector
  await page.setViewportSize({ width: 1440, height: 900 })
  await openHandoff()

  await expect(page.locator('[data-slot="thread-screen"] [data-slot="diff-viewer"]')).toHaveCount(0)
  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await expect(panel.locator('[data-slot="factory-activity-timeline"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-light-thread-factory-inspector.png'),
  })

  // 2. Desktop 1440x900 Light: Command Palette open
  await page.keyboard.press('Control+KeyK')
  const paletteDialog = page.getByRole('dialog')
  await expect(paletteDialog).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-light-command-palette.png'),
  })
  await page.keyboard.press('Escape')
  await expect(paletteDialog).toHaveCount(0)

  // Audit Settings in Light mode, switch to Dark mode, audit Settings in Dark mode
  await page.goto('/?view=settings&section=appearance')
  await expect(page.getByRole('heading', { name: '外观', exact: true })).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await assertAccessibleAndNoOverflow(page)

  // 3. Desktop 1440x900 Dark: WorkThread + minimal ThreadHeader + Right Rail Inspector
  await openHandoff()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('[data-slot="thread-screen"] [data-slot="diff-viewer"]')).toHaveCount(0)
  await expect(
    page.locator('[data-slot="context-panel"] [data-slot="factory-activity-timeline"]'),
  ).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-dark-thread-factory-inspector.png'),
  })

  // 4. Desktop 1440x900 Dark: BotChat with minimal header + expanded Tool Trace + Code Copy block
  await page.goto('/?view=home')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  const traceTrigger = page.locator('[data-slot="tool-trace"] [data-slot="collapsible-trigger"]')
  await traceTrigger.click()
  await expect(page.locator('[data-slot="tool-trace-steps"]')).toBeVisible()
  const codeBlock = page.locator('[data-slot="code-block"]')
  await expect(codeBlock).toBeVisible()
  await codeBlock.hover()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'desktop-1440-dark-bot-chat-trace.png'),
  })

  // 5. Mobile 390x844 Dark: Command Palette open + zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 })
  await page.keyboard.press('Control+KeyK')
  await expect(page.getByRole('dialog')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'mobile-390-dark-command-palette.png'),
  })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Switch back to Light mode for Mobile 390x844 WorkThread + minimal ThreadHeader
  await page.goto('/?view=settings&section=appearance')
  await button(page, '浅色').click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  // 6. Mobile 390x844 Light: WorkThread + minimal ThreadHeader + zero horizontal overflow
  await openHandoff()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({
    path: join(screenshotDir, 'mobile-390-light-thread-factory.png'),
  })

  errors.assertClean()
})

test('Work thread live steer composer stays editable while running with docked status strip, Stop + Steer, retry-stable Idempotency-Key, and Stop transition', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [503] })
  const { replyMutations, stopMutations } = await mockWave3Workspace(page, {
    initialFlowMode: 'implement',
    threadStatus: 'running',
  })
  let failFirstSteer = true
  await page.route('**/mikka/api/rpc', (route) => {
    const body = route.request().postDataJSON()
    if (body?.action === 'agents.replyToThread' && failFirstSteer) {
      failFirstSteer = false
      replyMutations.push({
        method: route.request().method(),
        path: new URL(route.request().url()).pathname,
        apiVersion: route.request().headers()['x-mikka-api-version'],
        idempotencyKey: route.request().headers()['idempotency-key'],
        body: body.args[0],
      })
      return route.fulfill({
        status: 503,
        headers: { 'X-Request-Id': 'req_steer_503' },
        json: { version: 1, ok: false, error: { code: 'internal' } },
      })
    }
    return route.fallback()
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  // ThreadHeader has a hairline bottom border separating the 44px header from scrolled messages
  const headerBorder = await page
    .locator('[data-slot="thread-header"]')
    .evaluate((el) => getComputedStyle(el).borderBottomWidth)
  expect(headerBorder).toBe('1px')

  // Docked live status strip appears directly above the Steer composer with clickable active worker chip
  const statusStrip = page.locator('[data-slot="thread-status-strip"]')
  await expect(statusStrip).toBeVisible()
  await expect(statusStrip).toContainText('实现')
  const mark = statusStrip.locator('[data-slot="worker-mark"]')
  await expect(mark).toHaveAttribute('data-icon', 'chevrons')
  await expect(mark).toHaveAttribute('data-motion', 'working')
  await expect(statusStrip).toContainText('2m 15s')
  const row = page.locator('[data-slot="worker-run-step"]')
  await expect(row.getByRole('button', { name: /实现员/ })).toContainText('进行中')
  await expect(row.locator('[data-slot="worker-mark"]')).toHaveAttribute('data-motion', 'working')
  await expect(row).not.toContainText('2m 15s')
  await statusStrip.getByRole('button', { name: /查看工作单元.*实现员/ }).click()
  await expect(page.locator('[data-slot="worker-step-pane"]')).toBeVisible()
  await expect(page.locator('[data-slot="worker-step-pane"]')).not.toContainText('2m 15s')
  await page
    .locator('[data-slot="worker-step-pane"]')
    .getByRole('button', { name: '关闭', exact: true })
    .click()
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)

  const editor = page.getByLabel('消息', { exact: true })
  await expect(editor).toBeEditable()
  await expect(editor).toHaveAttribute('placeholder', '补充说明或实时引导…')
  await expect(button(page, '停止')).toBeVisible()
  await expect(button(page, '引导')).toBeDisabled()

  await editor.fill('请优先补充边界测试')
  await expect(button(page, '引导')).toBeEnabled()
  await button(page, '引导').click()
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_steer_503')
  await expect(editor).toHaveValue('请优先补充边界测试')

  // Retry without editing reuses exact Idempotency-Key and clears draft on success
  await button(page, '引导').click()
  await expect.poll(() => replyMutations.length).toBe(2)
  expect(replyMutations[0].apiVersion).toBe('1')
  expect(replyMutations[0].idempotencyKey).toBeTruthy()
  expect(replyMutations[1].idempotencyKey).toBe(replyMutations[0].idempotencyKey)
  await expect(editor).toHaveValue('')

  // Subsequent edit rotates Idempotency-Key while still running
  await editor.fill('确认移动端抽屉布局')
  await button(page, '引导').click()
  await expect.poll(() => replyMutations.length).toBe(3)
  expect(replyMutations[2].idempotencyKey).not.toBe(replyMutations[0].idempotencyKey)

  // Clicking Stop transitions thread to stopped and idle composer placeholder
  await button(page, '停止').click()
  await expect.poll(() => stopMutations.length).toBe(1)
  await expect(editor).toHaveAttribute('placeholder', '输入消息…')
  await expect(button(page, '发送')).toBeVisible()
  await expect(statusStrip).toHaveCount(0)

  // When a running thread only has a completed step, status strip never misattributes completed duration/chip
  await page.context().unroute('**/mikka/api/**')
  await mockWave3Workspace(page, {
    initialFlowMode: 'implement',
    threadStatus: 'running',
    attemptStatus: 'passed',
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(page.locator('[data-slot="worker-stage-summary"]')).toContainText('已完成，用时 2m 15s')
  await expect(statusStrip).toBeVisible()
  await expect(statusStrip).not.toContainText('2m 15s')
  await expect(statusStrip.getByRole('button', { name: /查看工作单元/ })).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Timeline, step drawer and Overview show the recorded version or an explicit notice, never the latest', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const id = '00000000-0000-4000-8000-000000000099'
  await mockWave3Workspace(page, {
    initialFlowMode: 'handoff_pr',
    documents: [{ id, title: '当时的报告', version: 2 }],
    activityArtifacts: [2, 1].map((version) => ({
      id: 'doc-step-' + version,
      artifactId: id,
      kind: version === 2 ? 'acceptance' : 'document',
      format: 'markdown',
      title: '当时的报告',
      runId: RUN_ID,
      attemptId: ATTEMPT_ID,
      candidateId: CANDIDATE_ID,
      version,
      size: 512,
      createdAt: ISO,
      url: 'https://example.test/art-1',
      downloadUrl: 'https://example.test/art-1/dl',
    })),
  })
  let present = true
  const reads: number[] = []
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'artifacts.getArtifact' && args[0] === id) {
      const result = {
        id,
        title: '新版标题',
        kind: 'markdown',
        latestVersion: 3,
        runId: RUN_ID,
        issueId: ISSUE_ID,
        versions: (present ? [3, 2, 1] : [3, 1]).map((version) => ({
          version,
          authorName: 'Codex',
          authorColor: null,
          authorShape: null,
          createdAt: ISO,
        })),
      }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    }
    if (action === 'artifacts.getArtifactText' && args[0] === id) {
      reads.push(args[1])
      return route.fulfill({
        json: { version: 1, ok: true, result: 'v' + args[1] + ' evidence' },
      })
    }
    return route.fallback()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const document = page.locator('[data-slot="message-turn"] [data-slot="turn-documents"]')
  await expect(document.getByRole('button')).toHaveCount(1)
  await document.getByRole('button', { name: /当时的报告.*v2/ }).click()
  await expect(page.getByRole('dialog')).toContainText('v2 evidence')
  await expect(page.getByRole('dialog')).not.toContainText('新版标题')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const timeline = page.locator('[data-slot="worker-run-timeline"]')
  await expect(timeline.locator('[data-slot="collapsible-trigger"]')).toHaveCount(0)
  await expect(timeline.getByRole('button', { name: /当时的报告/ })).toHaveCount(1)
  await timeline.getByRole('button', { name: /当时的报告.*v2/ }).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer).toContainText('v2 evidence')
  await expect(drawer).toContainText('当时的报告')
  await expect(drawer.getByRole('button', { name: /编辑|分享|切换版本/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  const step = page.locator('[data-slot="worker-run-step"] [data-slot="button"]').first()
  await step.click()
  const pane = page.locator('[data-slot="worker-step-pane"]')
  await expect(pane.getByRole('button', { name: /当时的报告.*v1/ })).toBeEnabled()
  await pane.getByRole('button', { name: /当时的报告.*v2/ }).click()
  await expect(drawer).toContainText('v2 evidence')
  await expect(drawer).toContainText('当时的报告')
  await expect(drawer).not.toContainText('新版标题')
  await expect(drawer.getByRole('button', { name: /编辑|分享|切换版本/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pane.getByRole('button', { name: '关闭', exact: true }).click()
  await button(page, '线程上下文').click()
  await page.locator('[data-slot="overview-artifact-chips"] button').first().click()
  const detail = page.locator('[data-slot="artifact-detail"]')
  await expect(detail).toContainText('v2 evidence')
  await expect(detail).not.toContainText('新版标题')
  await expect(detail.getByRole('button', { name: /编辑|分享|切换版本/ })).toHaveCount(0)
  present = false
  await detail.getByRole('button', { name: '刷新产物', exact: true }).click()
  await expect(detail).toContainText('记录的文档版本暂时不可用。')
  await expect(detail).not.toContainText('v2 evidence')
  expect(reads.length).toBeGreaterThan(2)
  expect(new Set(reads)).toEqual(new Set([2]))
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await step.click()
  await pane.getByRole('button', { name: /当时的报告.*v1/ }).click()
  await expect(drawer).toContainText('v1 evidence')
  expect(reads.at(-1)).toBe(1)
  errors.assertClean()
})

test('Sub-worker step click auto-opens right Split Pane on desktop, closes cleanly via X or returns to Inspector tabs, resets across thread switch, and opens mobile drawer', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const ART_ID = '00000000-0000-4000-8000-000000000099'
  const workerMarkdown = [
    '| 文件 | 状态 |',
    '| --- | --- |',
    '| 日志 | ~~待查~~已查 |',
    '',
    '- [x] 验证通过',
    '',
    'Updated `src/webhooks/retryQueue.ts` (`0.00%` errors) — see [docs](https://example.test/guide) and [blocked](javascript:alert(1)). <script>window.__xss=1</script>',
    '',
    '```ts',
    SAMPLE_CODE_BODY,
    '```',
  ].join('\n')
  await mockWave3Workspace(page, {
    initialFlowMode: 'handoff_pr',
    threadTools: ['read_file', 'run_tests', 'run_tests'],
    threadText: workerMarkdown,
    activityAgents: [
      {
        attemptId: ATTEMPT_ID,
        runId: RUN_ID,
        candidateId: CANDIDATE_ID,
        stage: 'implement',
        role: 'implement',
        title: null,
        revisionOf: null,
        artifactIds: ['doc-step-1', 'pr-step-1', 'pr-spoof'],
        plan: null,
        status: 'passed',
        createdAt: ISO,
        startedAt: '2026-12-25T15:00:00.000Z',
        endedAt: '2026-12-25T15:02:15.000Z',
        agentId: 'ag-coder',
        name: 'Coder',
        harness: 'claude_code',
        model: 'claude-opus-4-5',
        machine: { id: 'm-cloud', name: 'Mikka Cloud', kind: 'cloud' },
      },
    ],
    activityArtifacts: [
      {
        id: 'doc-step-1',
        artifactId: ART_ID,
        kind: 'plan',
        format: 'markdown',
        title: '实现方案文档',
        runId: RUN_ID,
        attemptId: ATTEMPT_ID,
        candidateId: CANDIDATE_ID,
        version: 1,
        size: 512,
        createdAt: ISO,
        url: 'https://example.test/art-1',
        downloadUrl: 'https://example.test/art-1/dl',
      },
      {
        id: 'pr-step-1',
        kind: 'pull_request',
        title: 'PR #64',
        url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/64',
        state: 'open',
        runId: RUN_ID,
        attemptId: ATTEMPT_ID,
        candidateId: CANDIDATE_ID,
        createdAt: ISO,
      },
      {
        id: 'pr-spoof',
        kind: 'pull_request',
        title: 'Spoofed PR',
        url: 'https://evil.example/pull/64',
        state: 'open',
        runId: RUN_ID,
        attemptId: ATTEMPT_ID,
        candidateId: CANDIDATE_ID,
        createdAt: ISO,
      },
    ],
  })

  // Even on wide 1440x900 desktop, right panel stays CLOSED by default on Thread open
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)

  const timeline = page.locator('[data-slot="worker-run-timeline"]')
  await expect(timeline).toBeVisible()
  await expect(timeline).not.toContainText('Coder')
  await expect(timeline.getByRole('button', { name: /实现方案文档.*v1/ })).toBeVisible()
  await expect(timeline.getByText(/2m 15s/)).toHaveCount(1)
  await expect(timeline.locator('[data-slot="worker-stage-summary"]')).toContainText('已完成，用时')
  await expect(timeline.locator('[data-slot="worker-runtime"]')).toContainText(
    'Claude Code · claude-opus-4-5',
  )
  const stepButton = timeline.getByRole('button', { name: /实现员/ })
  await expect(stepButton).toHaveAttribute('aria-pressed', 'false')

  // Open the step from the keyboard. The recorded document has its own action.
  await stepButton.press('Enter')
  await expect(stepButton).toHaveAttribute('aria-pressed', 'true')
  const pane = page.locator('[data-slot="worker-step-pane"]')
  await expect(pane).toBeVisible()
  await expect(pane.getByRole('heading', { name: /实现员/ })).toBeVisible()
  await expect(pane).not.toContainText('2m 15s')
  await expect(pane.locator('[data-slot="worker-step-prompt"]')).toContainText('实现 Capy 检查器与语义 Diff')
  await expect(pane.locator('[data-slot="worker-step-runtime"]')).toContainText(
    'Coder · Claude Code · claude-opus-4-5 · Mikka Cloud',
  )
  const summary = pane.locator('[data-slot="worker-step-summary"]')
  await expect(summary).toBeVisible()
  await expect(summary.getByRole('cell', { name: '日志' })).toBeVisible()
  await expect(summary.locator('del')).toHaveText('待查')
  await expect(summary.getByRole('checkbox', { name: '任务完成' })).toBeChecked()
  await expect(summary.locator('code', { hasText: 'src/webhooks/retryQueue.ts' })).toBeVisible()
  await expect(summary.locator('[data-slot="code-block"]')).toBeVisible()
  await expect(summary.locator('[data-streamdown="code-block-header"]')).toHaveText('ts')
  await expect(summary).not.toContainText('```ts')
  await expect(summary.locator('script')).toHaveCount(0)
  const summaryLinks = summary.locator('a')
  await expect(summaryLinks).toHaveCount(1)
  await expect(summaryLinks.first()).toHaveAttribute('href', 'https://example.test/guide')
  const summaryTools = summary.locator('[data-slot="tool-trace"]')
  await summaryTools.locator('[data-slot="collapsible-trigger"]').click()
  const summaryToolNames = summaryTools.locator('[data-slot="tool-call-name"]')
  await expect(summaryToolNames).toHaveCount(3)
  await expect(summaryToolNames).toHaveText(['读取文件', '运行测试', '运行测试'])
  await pane.locator('[data-slot="worker-step-tools"] [data-slot="collapsible-trigger"]').click()
  await expect(pane.locator('[data-slot="worker-step-events"] li')).not.toHaveCount(0)
  await expect(pane.locator('[data-slot="worker-step-artifacts"]')).toContainText('实现方案文档')
  const prLink = pane.locator('[data-slot="worker-step-pulls"] a')
  await expect(prLink).toHaveCount(1)
  await expect(prLink.locator('img[data-provider="github"]')).toBeVisible()
  await expect(page.locator('[data-slot="thread-header"] img[data-provider="codex"]').first()).toBeVisible()
  await expect(pane.locator('img[data-provider="claude_code"]')).toBeVisible()
  await expect(prLink).toHaveClass(/\bborder\b/)
  await expect(prLink).toHaveAttribute('href', 'https://github.com/aspectly-labs/Mikka-frontend/pull/64')
  await expect(pane).not.toContainText('Spoofed PR')
  await expect(pane.locator('[data-slot="worker-step-footer"]')).toContainText('工作任务已完成')
  await assertAccessibleAndNoOverflow(page)

  // Clicking X when pane was opened only for a worker step closes the Split Pane cleanly back to full-width Thread
  await pane.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(pane).toHaveCount(0)
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)
  await expect(stepButton).toHaveAttribute('aria-pressed', 'false')

  // When Inspector IS open first, clicking a worker step and then X returns to Inspector Overview tabs
  await button(page, '线程上下文').click()
  await expect(page.locator('[data-slot="inspector-overview"]')).toBeVisible()
  await stepButton.click()
  await expect(pane).toBeVisible()
  await pane.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(pane).toHaveCount(0)
  await expect(page.locator('[data-slot="inspector-overview"]')).toBeVisible()

  // Re-open step pane, then switch threads -> selected step resets cleanly (no cross-thread bleed)
  await stepButton.click()
  await expect(pane).toBeVisible()
  await page.getByRole('navigation', { name: '工作区', exact: true }).getByText('快速解释 Diff 视图').click()
  await expect(page.locator('[data-slot="worker-step-pane"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="inspector-overview"]')).toBeVisible()

  // Mobile 390px: clicking a sub-worker card opens right-drawer Modal with WorkerStepPane
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await timeline.locator('[data-slot="worker-run-step"] [data-slot="button"]').first().click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('[data-slot="worker-step-pane"]')).toContainText('实现 Capy 检查器与语义 Diff')
  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Bot Chat opens authorized dispatches after a reply and suppresses unlinked Q&A turns', async ({
  page,
}) => {
  const errors = attachErrorTracking(page)
  const documentId = '00000000-0000-4000-8000-000000000099'
  // Keep the RPC handler installed while opening a thread triggers its own reads.
  const history: NonNullable<Parameters<typeof mockWave3Workspace>[1]> = {
    botFlow: replied,
    botItems: [
      { position: 0, from: 'person', text: '帮我实现实时引导和步骤检查', tools: [], createdAt: ISO },
      {
        position: 1,
        from: 'coordinator',
        text: '实时引导的实现已经开始。',
        tools: ['dispatch_run'],
        threads: [RUN_ID],
        artifacts: [documentId, documentId, QA_RUN_ID],
        createdAt: ISO,
      },
      { position: 2, from: 'person', text: '目标用户是谁？', tools: [], createdAt: ISO },
      { position: 3, from: 'coordinator', text: '第一次使用工作区的用户。', tools: [], createdAt: ISO },
    ],
    botSources: {
      [RUN_ID]: { kind: 'run', name: '实现实时引导与步骤检查', status: 'running', harness: 'codex' },
    },
    botArtifacts: {
      [documentId]: { id: documentId, title: '交互方案.md', kind: 'markdown', latestVersion: 1 },
    },
  }
  await mockWave3Workspace(page, history)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  const card = page.getByRole('region', { name: '已派发线程', exact: true })
  await expect(card).toBeVisible()
  const dispatchedReply = page
    .locator('[data-slot="message-turn"]')
    .filter({ hasText: '实时引导的实现已经开始。' })
  await expect(dispatchedReply.getByRole('region', { name: '已派发线程' })).toHaveCount(1)
  await expect(dispatchedReply.locator('[data-slot="bot-reply-documents"] button')).toHaveCount(1)
  await expect(dispatchedReply.locator('[data-slot="bot-reply-documents"]')).toContainText('交互方案')
  const later = page.locator('[data-slot="message-turn"]').filter({ hasText: '第一次使用工作区的用户。' })
  await expect(later).toBeVisible()
  await expect(
    later.locator('[data-slot="bot-reply-documents"], [data-slot="bot-dispatched-work"]'),
  ).toHaveCount(0)
  await expect(card).toHaveAttribute('data-slot', 'bot-dispatched-work')
  await expect(card).toContainText('实现实时引导与步骤检查')
  await expect(card).not.toContainText('工作项')
  await expect(card).not.toContainText('打开工作线程')
  await expect(card.locator('[data-slot="bot-dispatched-status"]')).toContainText('进行中')
  await expect(card.locator('[data-slot="stage-pill"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await assertAccessibleAndNoOverflow(page)

  // Open thread jumps directly to thread:<THREAD_ID>
  await card.getByRole('button', { name: '打开线程', exact: true }).click()
  await expect(page).toHaveURL(new RegExp('view=thread%3A' + THREAD_ID))
  await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-stage', 'spec')

  // The coordinator's own reply is complete, the two dispatched threads are not.
  history.botItems = [
    {
      position: 1,
      from: 'coordinator',
      text: '两个线程已启动。',
      tools: ['dispatch_run'],
      threads: [RUN_ID, QA_RUN_ID, RUN_ID],
      createdAt: ISO,
    },
  ]
  history.botSources = {
    [RUN_ID]: { kind: 'run', name: '生成变更', status: 'running', harness: 'codex' },
    [QA_RUN_ID]: { kind: 'run', name: '审阅变更', status: 'waiting_input', harness: 'claude_code' },
  }
  await page.goto('/?view=home')
  await expect(card).toHaveCount(2)
  await expect(card.first()).toContainText('进行中')
  await expect(card.last().locator('[data-provider="claude_code"]')).toBeVisible()
  await card.first().getByRole('button', { name: '打开线程', exact: true }).click()
  await expect(page).toHaveURL(new RegExp('view=thread%3A' + THREAD_ID))
  await expect(page.locator('[data-slot="thread-header"]')).toHaveAttribute('data-stage', 'spec')

  // Pure Q&A Bot reply suppresses Dispatched Thread card completely
  history.botItems = [
    { position: 0, from: 'person', text: '目标用户是谁？', tools: [], createdAt: ISO },
    { position: 1, from: 'coordinator', text: '第一次使用工作区的用户。', tools: [], createdAt: ISO },
  ]
  await page.goto('/?view=home')
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await expect(later).toBeVisible()
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(page.locator('[data-slot="bot-dispatched-work"]')).toHaveCount(0)
  errors.assertClean()
})

test('a stale question needs a fresh read and an explicit answer even if its revision stays the same', async ({
  page,
}) => {
  const { pendingQuestion } = await mockWave3Workspace(page, { initialFlowMode: 'question' })
  const posts: string[] = []
  await page.route('**/mikka/api/factory/questions/' + pendingQuestion.questionId, (route) => {
    posts.push(route.request().headers()['idempotency-key'])
    return route.fulfill({
      status: 409,
      headers: { 'X-Request-Id': 'req_retry_question' },
      json: { error: 'factoryStale' },
    })
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-slot="decision-card"]')
  const input = card.getByRole('textbox')
  await input.fill('保留原来的草稿')
  await input.press('Enter')
  const alert = page.getByRole('alert').filter({ hasText: 'req_retry_question' })
  await expect(alert).toBeVisible()
  await expect(input).toBeDisabled()
  const recheck = page.waitForRequest(
    (req) => req.method() === 'GET' && req.url().includes('/factory/questions?'),
  )
  await alert.getByRole('button', { name: '重试' }).click()
  await recheck
  await expect(input).toBeEnabled()
  await expect(input).toHaveValue('保留原来的草稿')
  await expect(alert).toHaveCount(0)
  expect(posts).toHaveLength(1)
  await input.press('Enter')
  await expect.poll(() => posts.length).toBe(2)
  expect(posts[0]).toBeTruthy()
  expect(posts[1]).not.toBe(posts[0])
})

test('Thread multi-select uses the declared order and waits for an explicit submit', async ({ page }) => {
  const { pendingQuestion } = await mockWave3Workspace(page, { initialFlowMode: 'question' })
  pendingQuestion.multiSelect = true
  pendingQuestion.header = '选择测试范围'
  pendingQuestion.question = '要运行哪些测试？'
  pendingQuestion.options = ['单元测试', '界面测试'].map((label) => ({
    label,
    value: label,
    description: '',
  }))
  const posts: string[] = []
  await page.route('**/mikka/api/factory/questions/' + pendingQuestion.questionId, (route) => {
    posts.push(route.request().postDataJSON().text)
    return route.fulfill({
      status: 503,
      headers: { 'X-Request-Id': 'req_multi_retry' },
      json: { error: 'internal' },
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-slot="decision-card"]')
  await expect(card).toContainText('可选择一项或多项')
  const send = card.locator('button[type="submit"]')
  await expect(send).toBeDisabled()
  await card.locator('[data-slot="decision-option"] button').first().focus()
  await page.keyboard.press('2')
  await card.getByRole('button', { name: '单元测试' }).click()
  await expect(card.locator('[aria-pressed="true"]')).toHaveCount(2)
  expect(posts).toEqual([])
  await send.click()
  await expect.poll(() => posts).toEqual(['单元测试\n界面测试'])
  await expect(card.locator('[aria-pressed="true"]')).toHaveCount(2)
})

test('Thread decision shortcuts preview a choice without sending and custom reply retries follow edits', async ({
  page,
}) => {
  const { pendingQuestion } = await mockWave3Workspace(page, { initialFlowMode: 'question' })
  Object.assign(pendingQuestion.options[1], {
    description: '适合窄屏阅读',
    recommended: true,
    pros: ['保留完整上下文'],
    cons: ['需要滚动'],
  })
  const posts: { key: string; text: string }[] = []
  await page.route('**/mikka/api/factory/questions/' + pendingQuestion.questionId, (route) => {
    const request = route.request()
    posts.push({ key: request.headers()['idempotency-key'], text: request.postDataJSON().text })
    return route.fulfill({
      status: 503,
      headers: { 'X-Request-Id': 'req_question_retry' },
      json: { error: 'internal' },
    })
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const card = page.locator('[data-slot="decision-card"]')
  await expect(card).toBeVisible()
  await card.locator('[data-slot="decision-option"] button').first().focus()
  await page.keyboard.press('2')
  const recommended = card.getByRole('button', { name: '保持统一视图' })
  await expect(recommended).toHaveAttribute('aria-pressed', 'true')
  await expect(recommended).toHaveAccessibleName(/保持统一视图.*推荐.*适合窄屏阅读.*保留完整上下文.*需要滚动/)
  expect(posts).toEqual([])
  await page.keyboard.press('Escape')
  await expect(card).toHaveAttribute('data-collapsed', '')
  await card.getByRole('button').click()
  const input = card.getByRole('textbox')
  await input.fill('Draft one')
  const toggle = button(page, '线程上下文')
  await toggle.focus()
  await expect(toggle).toBeFocused()
  await page.keyboard.press('2')
  await expect(input).toHaveValue('Draft one')
  await expect(card.locator('[aria-pressed="true"]')).toHaveCount(0)
  await input.press('Enter')
  const alert = page.getByRole('alert').filter({ hasText: 'req_question_retry' })
  await expect(alert).toBeVisible()
  await expect(input).toHaveValue('Draft one')
  const retried = page.waitForResponse(
    (res) => res.url().includes('/factory/questions/' + pendingQuestion.questionId) && res.status() === 503,
  )
  await alert.getByRole('button', { name: '重试' }).click()
  await retried
  await expect(alert).toBeVisible()
  await expect(input).toBeEnabled()
  expect(posts).toHaveLength(2)
  expect(posts[0].key).toBeTruthy()
  expect(posts[1]).toEqual(posts[0])
  await input.fill('Draft two')
  await expect(alert).toHaveCount(0)
  await input.fill('Draft one')
  const resent = page.waitForResponse(
    (res) => res.url().includes('/factory/questions/' + pendingQuestion.questionId) && res.status() === 503,
  )
  await input.press('Enter')
  await resent
  await expect(alert).toBeVisible()
  expect(posts).toHaveLength(3)
  expect(posts[2].key).not.toBe(posts[0].key)
  await assertAccessibleAndNoOverflow(page)
})
