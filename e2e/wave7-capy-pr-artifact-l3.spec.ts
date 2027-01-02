import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { claudeRoute, createWave2FixtureState, deepSeekModel } from './fixtures'

const WEB_URL = process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182'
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
const TASK_ID = '00000000-0000-4000-8000-000000000041'
const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000051'
const ENV_ID = '00000000-0000-4000-8000-000000000090'

const MD_ARTIFACT_ID = 'art-wave7-release-report'
const HTML_ARTIFACT_ID = 'art-wave7-arch-preview'
const PR_REPO = 'aspectly-labs/Mikka-frontend'
const PR_NUMBER = 48
const PR_URL = `https://github.com/${PR_REPO}/pull/${PR_NUMBER}`

const ISO = '2026-12-25T16:30:00.000Z'
const ISO_OLD = '2026-12-25T14:10:00.000Z'
const HEAD_SHA = 'a'.repeat(40)
const MERGE_SHA = 'b'.repeat(40)
const ZONE = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

type CapturedMutation = {
  kind: 'rpc' | 'rest'
  method: string
  path: string
  action?: string
  rpcHeader?: string
  apiVersion?: string
  idempotencyKey?: string
  payload: unknown
}

function attachErrorTracking(page: Page, opts?: { allowHttpStatuses?: number[] }) {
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

const CHECKPOINT_CHANGES = {
  state: 'ready' as const,
  changes: {
    additions: 6,
    deletions: 1,
    files: [
      {
        path: 'packages/patterns/src/PullDetailDrawer.tsx',
        previousPath: null,
        status: 'modified' as const,
        binary: false,
        additions: 6,
        deletions: 1,
        url: `${PR_URL}/files#diff-1`,
        blocks: [
          {
            kind: 'line' as const,
            line: {
              kind: 'context' as const,
              old: 10,
              new: 10,
              text: 'export function PullDetailDrawer() {',
            },
          },
          {
            kind: 'line' as const,
            line: { kind: 'removed' as const, old: 11, new: null, text: '  return null' },
          },
          {
            kind: 'line' as const,
            line: { kind: 'added' as const, old: null, new: 11, text: '  return <Modal side="right" />' },
          },
        ],
      },
    ],
  },
}

async function mockWave7Workspace(page: Page, opts?: { failFirstArtifactSaveConflict?: boolean }) {
  const current = WORKSPACE
  const wave2 = createWave2FixtureState({
    userId: USER_ID,
    personalWorkspace: WORKSPACE,
    teamWorkspace: TEAM_WORKSPACE,
    coordinatorBot: BOT,
    environment: {
      id: ENV_ID,
      name: '生产构建环境',
      repositoryKeys: [`v2/github/${PR_REPO}`],
    },
    getCurrentWorkspace: () => current,
  })

  const mutations: CapturedMutation[] = []
  let failSaveOnce = Boolean(opts?.failFirstArtifactSaveConflict)

  // Stateful Artifacts (Markdown v2 + HTML v1)
  const mdTexts: Record<number, string> = {
    1: '# 发布验收报告 v1\n\n初始草稿内容。',
    2: '# 发布验收报告\n\n- **类型检查**：通过（0 错误）\n- **浏览器回归**：通过（WCAG 2.2 AA 零违规）\n- **产物边界**：已启用 `sandbox="allow-scripts"` 隔离预览\n\n详情请查看 [Mikka 文档](https://github.com/aspectly-labs/Mikka-frontend)。',
  }
  const mdArtifact = {
    id: MD_ARTIFACT_ID,
    kind: 'markdown' as const,
    title: '发布验收报告',
    latestVersion: 2,
    engine: 'native' as const,
    runId: RUN_ID,
    issueId: TASK_ID,
    botId: BOT.id,
    issueKey: 'MKA-42',
    shared: false,
    versions: [
      {
        version: 2,
        authorName: 'Codex',
        authorColor: null,
        authorShape: null,
        authorHarness: 'codex',
        createdAt: ISO,
      },
      {
        version: 1,
        authorName: 'Alex',
        authorColor: null,
        authorShape: null,
        authorHarness: null,
        createdAt: ISO_OLD,
      },
    ],
  }
  const htmlArtifact = {
    id: HTML_ARTIFACT_ID,
    kind: 'html' as const,
    title: '架构可视化面板',
    latestVersion: 1,
    engine: 'native' as const,
    runId: RUN_ID,
    issueId: TASK_ID,
    botId: BOT.id,
    issueKey: 'MKA-42',
    shared: false,
    versions: [
      {
        version: 1,
        authorName: 'Codex',
        authorColor: null,
        authorShape: null,
        authorHarness: 'codex',
        createdAt: ISO,
      },
    ],
  }

  // Stateful PR Detail
  const pullDetail = {
    url: PR_URL,
    state: 'open' as 'open' | 'draft' | 'merged' | 'closed',
    isDraft: false,
    title: 'feat: Capy L3 PR & Artifact 详情抽屉',
    additions: 412,
    deletions: 38,
    changedFiles: 8,
    repo: PR_REPO,
    number: PR_NUMBER,
    author: 'alexj11324',
    authorAvatar: null,
    createdAt: ISO_OLD,
    updatedAt: ISO,
    body: '完成 Capy 风格右侧 L3 抽屉：PR 审查/合并与产物版本/分享管理。',
    bodyMarkdown: '完成 Capy 风格右侧 L3 抽屉：PR 审查/合并与产物版本/分享管理。',
    head: 'feat/wave7-capy-pr-and-artifact-l3',
    base: 'main',
    headSha: HEAD_SHA,
    checks: 'FAILURE' as 'SUCCESS' | 'PENDING' | 'FAILURE' | 'ERROR' | 'EXPECTED' | null,
    mergeState: 'BLOCKED',
    reviewDecision: 'REVIEW_REQUIRED',
    labels: ['capy-l3', 'frontend'],
    mergeable: 'MERGEABLE' as 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN',
    viewerCanUpdateBranch: true,
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    mergeSettings: {
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
      autoMergeAllowed: true,
      deleteBranchOnMerge: true,
      allowedMethods: ['squash', 'merge', 'rebase'] as ('merge' | 'squash' | 'rebase')[],
      mergeQueueEnabled: false,
      mergeQueueUrl: null,
    },
    checkRuns: [
      {
        id: 'chk-1',
        name: 'Verify & Typecheck',
        state: 'success' as const,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/actions/runs/100',
        kind: 'check_run' as const,
        title: 'All 315 unit tests passed',
      },
      {
        id: 'chk-2',
        name: 'Browser Smoke',
        state: 'failure' as const,
        url: 'https://github.com/aspectly-labs/Mikka-frontend/actions/runs/101',
        kind: 'check_run' as const,
        title: '1 visual diff check pending confirmation',
      },
    ],
    moreChecks: false,
    reviews: [
      {
        id: 'rev-1',
        databaseId: '101',
        author: 'reviewer-a',
        state: 'COMMENTED' as 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED',
        submittedAt: ISO_OLD,
        body: '请确认 409 冲突刷新逻辑已覆盖。',
        bodyMarkdown: '请确认 409 冲突刷新逻辑已覆盖。',
      },
    ],
    reviewsCount: 1,
    moreReviews: false,
    issueComments: [
      {
        id: 'ic-1',
        databaseId: '201',
        author: 'alexj11324',
        authorAvatar: null,
        authorType: 'User',
        authorAssociation: 'OWNER',
        isMinimized: false,
        body: '已补充端到端验证与 409 冲突恢复。',
        bodyText: '已补充端到端验证与 409 冲突恢复。',
        createdAt: ISO,
        updatedAt: ISO,
        url: `${PR_URL}#issuecomment-201`,
      },
    ],
    issueCommentsCount: 1,
    moreIssueComments: false,
    reviewThreads: [
      {
        id: 'rt-1',
        isResolved: false,
        isOutdated: false,
        isCollapsed: false,
        resolvedBy: null as string | null,
        path: 'packages/patterns/src/PullDetailDrawer.tsx',
        line: 42,
        originalLine: 42,
        startLine: null,
        originalStartLine: null,
        side: 'RIGHT' as const,
        startSide: null,
        diffHunk: '@@ -40,3 +40,4 @@\n const mode = "squash"\n+return confirmModal',
        comments: [
          {
            id: 'rtc-1',
            databaseId: '301',
            author: 'reviewer-b',
            authorAvatar: null,
            authorType: 'User',
            body: '这里强制合并弹窗请默认聚焦到取消按钮。',
            bodyText: '这里强制合并弹窗请默认聚焦到取消按钮。',
            createdAt: ISO_OLD,
            updatedAt: ISO_OLD,
            url: `${PR_URL}#discussion_r301`,
            outdated: false,
          },
        ],
        totalComments: 1,
        hasMoreComments: false,
      },
    ],
    reviewThreadsCount: 1,
    moreReviewThreads: false,
  }

  const context = page.context()
  const gateway = WEB_URL.replace(/^http/, 'ws') + '/mikka/v1/live/test/socket'
  await context.routeWebSocket(gateway + '**', () => {})

  await context.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()

    const recordRest = (payload: unknown) => {
      mutations.push({
        kind: 'rest',
        method,
        path,
        rpcHeader: request.headers()['x-mikka-rpc'],
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        payload,
      })
    }

    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: USER_ID,
          workspace: current,
          accounts: [{ id: USER_ID, email: 'alex@mikka.dev', choices: [WORKSPACE, TEAM_WORKSPACE] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }
    if (path.endsWith('/threads/' + RUN_ID + '/files') && method === 'GET') {
      return route.fulfill({
        json: {
          files: [
            { path: 'packages/patterns/src/ArtifactDetailDrawer.tsx', status: 'added', committed: true },
            { path: 'packages/patterns/src/PullDetailDrawer.tsx', status: 'added', committed: true },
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
          state: 'running',
          sandboxId: 'sbx-wave7-9042',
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
            cpuUsedPct: 12.5,
            cpuCount: 4,
            memUsed: 2048,
            memTotal: 8192,
            diskUsed: 1280,
            diskTotal: 20480,
          },
          uptimeSeconds: 420,
          runningSince: ISO,
          snapshot: { filesystemSnapshotId: 'snap-w7', snapshotTakenAt: ISO, state: 'ready' },
          setup: { command: 'pnpm install --frozen-lockfile', copyFiles: [], approved: true },
          environment: { id: ENV_ID, name: 'Mikka Cloud · Node 24' },
        },
      })
    }
    if (path.endsWith('/account')) {
      return route.fulfill({
        json: {
          signedIn: true,
          user: { id: USER_ID, name: 'Alex', email: 'alex@mikka.dev' },
          workspace: current,
          workspaces: [WORKSPACE, TEAM_WORKSPACE],
        },
      })
    }
    if (path.endsWith('/desktop/live')) {
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: ': keepalive\n\n' })
    }
    if (path.endsWith('/artifacts/' + HTML_ARTIFACT_ID + '/versions/1/frame')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><html lang="zh-CN"><body><h1>Mikka 架构总览</h1><p>沙箱预览已就绪</p></body></html>',
      })
    }

    // PR Detail & Mutation REST endpoints
    if (path.endsWith('/integrations/github/repositories/pulls/detail') && method === 'GET') {
      return route.fulfill({ json: pullDetail })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/files') && method === 'GET') {
      expect(url.searchParams.get('repo')).toBe(PR_REPO)
      expect(url.searchParams.get('number')).toBe(String(PR_NUMBER))
      return route.fulfill({
        json: {
          repository: PR_REPO,
          number: PR_NUMBER,
          url: PR_URL,
          base: { ref: pullDetail.base, sha: 'b'.repeat(40) },
          head: { ref: pullDetail.head, sha: pullDetail.headSha },
          changes: {
            ...CHECKPOINT_CHANGES.changes,
            files: CHECKPOINT_CHANGES.changes.files.map((file) => ({ ...file, path: 'src/published.tsx' })),
          },
          moreFiles: true,
          patchUnavailable: 0,
        },
      })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/lifecycle') && method === 'POST') {
      const body = request.postDataJSON() as { action: string }
      recordRest(body)
      if (body.action === 'convert_to_draft') {
        pullDetail.isDraft = true
        pullDetail.state = 'draft'
      } else if (body.action === 'mark_ready') {
        pullDetail.isDraft = false
        pullDetail.state = 'open'
      } else if (body.action === 'close') {
        pullDetail.state = 'closed'
      } else if (body.action === 'reopen') {
        pullDetail.state = 'open'
      }
      return route.fulfill({
        json: {
          kind: 'updated',
          action: body.action,
          state: pullDetail.state === 'merged' ? 'open' : pullDetail.state,
          isDraft: pullDetail.isDraft,
          message:
            body.action === 'convert_to_draft'
              ? '已转为草稿'
              : body.action === 'mark_ready'
                ? '已标记为可审查'
                : body.action === 'update_branch'
                  ? '分支已更新'
                  : '已更新 PR 状态',
        },
      })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/threads/reply') && method === 'POST') {
      const body = request.postDataJSON() as { threadId: string; body: string }
      recordRest(body)
      const thread = pullDetail.reviewThreads.find((t) => t.id === body.threadId)
      const comment = {
        id: 'rtc-' + (Date.now() % 10000),
        databaseId: '302',
        author: 'alexj11324',
        authorAvatar: null,
        authorType: 'User',
        body: body.body,
        bodyText: body.body,
        createdAt: ISO,
        updatedAt: ISO,
        url: `${PR_URL}#discussion_r302`,
        outdated: false,
      }
      if (thread) {
        thread.comments.push(comment)
        thread.totalComments += 1
      }
      return route.fulfill({ json: { kind: 'replied', threadId: body.threadId, comment } })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/threads/resolve') && method === 'POST') {
      const body = request.postDataJSON() as { threadId: string; resolved: boolean }
      recordRest(body)
      const thread = pullDetail.reviewThreads.find((t) => t.id === body.threadId)
      if (thread) {
        thread.isResolved = body.resolved
        thread.resolvedBy = body.resolved ? 'alexj11324' : null
      }
      return route.fulfill({
        json: {
          kind: 'updated',
          threadId: body.threadId,
          isResolved: body.resolved,
          resolvedBy: body.resolved ? 'alexj11324' : null,
        },
      })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/comments') && method === 'POST') {
      const body = request.postDataJSON() as { body: string }
      recordRest(body)
      const comment = {
        id: 'ic-2',
        databaseId: '202',
        author: 'alexj11324',
        authorAvatar: null,
        authorType: 'User',
        authorAssociation: 'OWNER',
        isMinimized: false,
        body: body.body,
        bodyText: body.body,
        createdAt: ISO,
        updatedAt: ISO,
        url: `${PR_URL}#issuecomment-202`,
      }
      pullDetail.issueComments.push(comment)
      pullDetail.issueCommentsCount += 1
      return route.fulfill({ json: { kind: 'commented', comment } })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/review') && method === 'POST') {
      const body = request.postDataJSON() as { event?: string; body?: string }
      recordRest(body)
      pullDetail.reviews.push({
        id: 'rev-2',
        databaseId: '102',
        author: 'alexj11324',
        state: body.event === 'APPROVE' ? 'APPROVED' : 'COMMENTED',
        submittedAt: ISO,
        body: body.body ?? '',
        bodyMarkdown: body.body ?? '',
      })
      if (body.event === 'APPROVE') pullDetail.reviewDecision = 'APPROVED'
      return route.fulfill({ json: { kind: 'submitted', id: 102 } })
    }
    if (path.endsWith('/integrations/github/repositories/pulls/merge') && method === 'POST') {
      const body = request.postDataJSON() as { confirmFailedChecks?: boolean }
      recordRest(body)
      if (!body.confirmFailedChecks) {
        return route.fulfill({ status: 409, json: { kind: 'needs_confirm', failing: 1 } })
      }
      pullDetail.state = 'merged'
      return route.fulfill({ json: { kind: 'merged', mergeCommitSha: MERGE_SHA } })
    }

    const merged = pullDetail.state === 'merged'
    const flowState = {
      version: 2,
      id: FACTORY_TASK_ID,
      issueId: TASK_ID,
      threadId: THREAD_ID,
      botId: BOT.id,
      revision: merged ? 2 : 1,
      stage: merged ? 'completed' : 'handoff',
      stages: ['triage', 'implement', 'review', 'handoff', ...(merged ? ['completed'] : [])],
      ...(merged ? { completion: 'merged' } : { needsYou: { kind: 'pr_review', since: ISO } }),
      workStatus: merged ? 'done' : 'needs_you',
      pullRequest: { url: PR_URL, state: pullDetail.state },
    }
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/flow') && method === 'GET') {
      return route.fulfill({ json: flowState })
    }
    if (path.endsWith('/factory/tasks/' + FACTORY_TASK_ID + '/activity') && method === 'GET') {
      return route.fulfill({
        json: {
          version: 1,
          observedAt: ISO,
          liveWorkspaceId: current.id,
          task: {
            ...flowState,
            status: merged ? 'passed' : 'waiting',
            createdAt: ISO,
            startedAt: ISO,
            endedAt: merged ? ISO : null,
            endedAtSource: merged ? 'merged' : null,
          },
          timeline: { attempts: [], computers: [], waits: [] },
          agents: [],
          artifacts: [],
          events: [],
        },
      })
    }

    if (await wave2.handleRest(route, path)) return
    if (method !== 'POST') return route.fulfill({ status: 404, json: { error: 'unhandled_get', path } })

    const { action, args } = request.postDataJSON() as { action: string; args: unknown[] }
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) {
      return route.fulfill({
        headers: { 'X-Request-Id': 'req_rpc_w7' },
        json: { version: 1, ok: true, result: rpcHandled.result },
      })
    }

    const recordRpc = () => {
      mutations.push({
        kind: 'rpc',
        method,
        path,
        action,
        rpcHeader: request.headers()['x-mikka-rpc'],
        apiVersion: request.headers()['x-mikka-api-version'],
        idempotencyKey: request.headers()['idempotency-key'],
        payload: args,
      })
    }

    // Artifacts RPCs
    if (action === 'artifacts.listRunArtifacts') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: [
            {
              id: mdArtifact.id,
              kind: mdArtifact.kind,
              title: mdArtifact.title,
              latestVersion: mdArtifact.latestVersion,
              engine: mdArtifact.engine,
              runId: RUN_ID,
              issueId: TASK_ID,
              botId: BOT.id,
              authorName: 'Codex',
              issueKey: mdArtifact.issueKey,
              updatedAt: ISO,
            },
            {
              id: htmlArtifact.id,
              kind: htmlArtifact.kind,
              title: htmlArtifact.title,
              latestVersion: htmlArtifact.latestVersion,
              engine: htmlArtifact.engine,
              runId: RUN_ID,
              issueId: TASK_ID,
              botId: BOT.id,
              authorName: 'Codex',
              issueKey: htmlArtifact.issueKey,
              updatedAt: ISO,
            },
          ],
        },
      })
    }
    if (action === 'artifacts.getArtifact') {
      const [artifactId] = args as [string]
      const found =
        artifactId === MD_ARTIFACT_ID ? mdArtifact : artifactId === HTML_ARTIFACT_ID ? htmlArtifact : null
      return route.fulfill({ json: { version: 1, ok: true, result: found } })
    }
    if (action === 'artifacts.getArtifactText') {
      const [artifactId, version] = args as [string, number]
      const text = artifactId === MD_ARTIFACT_ID ? (mdTexts[version] ?? null) : null
      return route.fulfill({ json: { version: 1, ok: true, result: text } })
    }
    if (action === 'artifacts.saveArtifactVersion') {
      recordRpc()
      const [, input] = args as [string, { title?: string; content: string; expectedVersion?: number }]
      if (failSaveOnce) {
        failSaveOnce = false
        const concurrentVersion = mdArtifact.latestVersion + 1
        mdArtifact.latestVersion = concurrentVersion
        mdTexts[concurrentVersion] = '# 并发更新 v3\n\n另一位协作者刚保存了 v3。'
        mdArtifact.versions.unshift({
          version: concurrentVersion,
          authorName: 'Teammate',
          authorColor: null,
          authorShape: null,
          authorHarness: 'claude_code',
          createdAt: ISO,
        })
        return route.fulfill({
          status: 409,
          json: {
            version: 1,
            ok: false,
            error: { code: 'artifactVersionConflict', message: 'version conflict' },
          },
        })
      }
      if (input.expectedVersion !== undefined && input.expectedVersion !== mdArtifact.latestVersion) {
        return route.fulfill({
          status: 409,
          json: {
            version: 1,
            ok: false,
            error: { code: 'artifactVersionConflict', message: 'stale expectedVersion' },
          },
        })
      }
      const nextVersion = mdArtifact.latestVersion + 1
      mdArtifact.latestVersion = nextVersion
      if (input.title) mdArtifact.title = input.title
      mdTexts[nextVersion] = input.content
      mdArtifact.versions.unshift({
        version: nextVersion,
        authorName: 'Alex',
        authorColor: null,
        authorShape: null,
        authorHarness: null,
        createdAt: ISO,
      })
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            artifactId: mdArtifact.id,
            version: nextVersion,
            title: mdArtifact.title,
            kind: 'markdown',
            authorName: 'Alex',
            authorHarness: null,
            createdAt: ISO,
            artifact: mdArtifact,
          },
        },
      })
    }
    if (action === 'artifacts.shareArtifact') {
      recordRpc()
      const [, visibility] = args as [string, 'private' | 'workspace' | 'link' | undefined]
      mdArtifact.shared = true
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            token: 'mks_wave7_onetime_token_9042',
            scope: { visibility: visibility ?? 'workspace', workspaceId: current.id },
            source: 'explicit',
          },
        },
      })
    }
    if (action === 'artifacts.stopSharingArtifact') {
      recordRpc()
      mdArtifact.shared = false
      return route.fulfill({ json: { version: 1, ok: true, result: { revoked: 1 } } })
    }

    // Thread, Files, Pulls & Checkpoint Diff RPCs
    if (action === 'agents.getThreadModelMenu') {
      expect(args).toEqual([{ threadId: THREAD_ID, expectedLatestRunId: RUN_ID }])
      return route.fulfill({ json: { version: 1, ok: true, result: null } })
    }
    if (action === 'agents.getThreadChanges') {
      return route.fulfill({ json: { version: 1, ok: true, result: CHECKPOINT_CHANGES } })
    }
    if (action === 'agents.listThreadFiles') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            source: 'live',
            files: [
              { path: 'packages/patterns/src/ArtifactDetailDrawer.tsx', status: 'added' },
              { path: 'packages/patterns/src/PullDetailDrawer.tsx', status: 'added' },
            ],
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
              repo: PR_REPO,
              number: PR_NUMBER,
              title: pullDetail.title,
              url: PR_URL,
              state: pullDetail.state,
              headSha: HEAD_SHA,
              autoMerge: false,
              mergeIntentState: null,
            },
          ],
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
              issueId: TASK_ID,
              factoryTaskId: FACTORY_TASK_ID,
              continuation: null,
              detail: { name: '实现 PR 与产物 L3 详情抽屉', agentName: 'Codex' },
              ownedByCurrentUser: true,
              status: 'succeeded',
              stopping: false,
              replyAvailable: true,
              prompt: '为右侧检查器补齐 Capy 风格 PR 审查抽屉与产物版本/分享抽屉',
            },
            chunks: [
              {
                at: { $mikka: 'date', value: ISO },
                chunk: {
                  type: 'text',
                  text: '已完成 `ArtifactDetailDrawer`（版本切换、409 冲突编辑、一次性分享链接与二步撤销）及 `PullDetailDrawer`（CI 检查、行内审查回复/解决、生命周期与二步强制合并）。',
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
    if (action === 'task-runs.listConversations') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            items: [
              {
                kind: 'run',
                id: 'dir-w7-1',
                title: '实现 PR 与产物 L3 详情抽屉',
                threadId: THREAD_ID,
                state: 'waiting',
                unread: false,
                at: ISO,
                pinned: false,
                pulls: [{ state: pullDetail.state, url: PR_URL }],
              },
            ],
            cursor: null,
          },
        },
      })
    }

    const responses: Record<string, unknown> = {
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

  return { mutations }
}

test('Wave 7 Test 1: Artifact Detail L3 Drawer (Markdown/HTML, version switch, 409 optimistic edit, one-time share & 2-step revoke)', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [409] })
  const { mutations } = await mockWave7Workspace(page, { failFirstArtifactSaveConflict: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  const artifactRows = panel.locator('[data-slot="thread-artifacts-list"] button')
  await expect(artifactRows).toHaveCount(2)

  // Open Markdown artifact drawer
  await artifactRows.first().click()
  const drawer = page.locator('[data-slot="artifact-detail"]')
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('类型检查')
  await expect(drawer.locator('[data-slot="work-area-viewer-header"]')).toContainText('MKA-42')
  const version = drawer.getByRole('combobox', { name: '切换产物版本' })
  await expect(version).toHaveText('v2（最新）')
  await expect(page.getByText('服务版本不匹配，请刷新页面')).toHaveCount(0)

  // Switch version Picker to v1 -> read-only historical view with "切换至最新版编辑"
  await version.click()
  await page.getByRole('option', { name: /v1/ }).click()
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('初始草稿内容')
  await expect(button(page, '切换至最新版编辑')).toBeVisible()
  await button(page, '切换至最新版编辑').click()
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('浏览器回归')

  // Optimistic-concurrency edit: first save triggers 409 conflict (server moved to v3),
  // disables Save, user clicks explicit "加载最新版本" CTA, then re-edits and saves v4 cleanly.
  await button(page, '编辑').click()
  await expect(drawer.locator('[data-slot="artifact-editor"]')).toBeVisible()
  await drawer.getByLabel('标题').fill('发布验收报告（终版）')
  await drawer.getByLabel('Markdown 内容').fill('# 发布验收报告 v4\n\n全部盲审通过。')
  await button(page, '保存新版本').click()
  await expect(drawer.getByRole('alert')).toBeVisible()
  await expect(button(page, '保存新版本')).toBeDisabled()
  await button(page, '加载最新版本').click()
  await expect(version).toHaveText('v3（最新）')
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText(
    '另一位协作者刚保存了 v3',
  )
  await button(page, '编辑').click()
  await drawer.getByLabel('标题').fill('发布验收报告（终版）')
  await drawer.getByLabel('Markdown 内容').fill('# 发布验收报告 v4\n\n全部盲审通过。')
  await button(page, '保存新版本').click()
  await expect(version).toHaveText('v4（最新）')
  await expect(drawer.locator('[data-slot="artifact-markdown-preview"]')).toContainText('全部盲审通过')

  // Create one-time share token & revoke via 2-step alertdialog confirmation modal
  await button(page, '创建分享链接').click()
  const onceBox = drawer.locator('[data-slot="artifact-share-once"]')
  await expect(onceBox).toBeVisible()
  await expect(onceBox).toContainText('mks_wave7_onetime_token_9042')
  await expect(drawer.locator('[data-slot="artifact-shared-badge"]')).toHaveText('已开启分享')

  await button(page, '撤销所有分享').click()
  const revokeDialog = page.getByRole('dialog', { name: '撤销所有分享链接' })
  await expect(revokeDialog).toBeVisible()
  await expect(revokeDialog).toHaveAttribute('aria-describedby', /.+/)
  await expect(revokeDialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await button(page, '确认撤销').click()
  await expect(drawer.locator('[data-slot="artifact-shared-badge"]')).toHaveCount(0)

  // Verify Stripe headers on all RPC mutations
  const rpcNames = mutations.map((m) => m.action)
  expect(rpcNames).toEqual([
    'artifacts.saveArtifactVersion',
    'artifacts.saveArtifactVersion',
    'artifacts.shareArtifact',
    'artifacts.stopSharingArtifact',
  ])
  expect(mutations.every((m) => m.apiVersion === '1' && Boolean(m.idempotencyKey))).toBe(true)

  // Close Markdown drawer and open HTML artifact -> sandboxed iframe
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await artifactRows.nth(1).click()
  const htmlFrame = page.locator('[data-slot="artifact-html-frame"]')
  await expect(htmlFrame).toBeVisible()
  await expect(htmlFrame).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(htmlFrame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(htmlFrame).toHaveAttribute('src', `/mikka/api/artifacts/${HTML_ARTIFACT_ID}/versions/1/frame`)

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 7 Test 2: PR Detail & Review L3 Drawer (Overview, Checks, Lifecycle, Inline Thread Reply/Resolve, Review, Diff & 2-Step Merge)', async ({
  page,
}) => {
  const errors = attachErrorTracking(page, { allowHttpStatuses: [409, 503] })
  const { mutations } = await mockWave7Workspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)

  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('button', { name: /查看 PR 详情/ }).click()

  const drawer = page.locator('[data-slot="pull-detail"]')
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('[data-slot="pull-header-summary"]')).toContainText('#48')
  await expect(drawer.locator('[data-slot="pull-state-pill"]')).toHaveText('开放中')
  await expect(drawer.locator('[data-slot="pull-rollup-pill"]')).toContainText('检查失败')
  await expect(drawer.locator('[data-slot="pull-check-item"]')).toHaveCount(2)
  const checkLinkBox = await drawer.locator('[data-slot="pull-check-item"] a').first().boundingBox()
  expect(checkLinkBox && checkLinkBox.width >= 24 && checkLinkBox.height >= 24).toBe(true)

  // Lifecycle actions: convert_to_draft -> mark_ready -> close dialog cancel (aria-describedby + Cancel focused)
  await button(page, '转为草稿').click()
  await expect(drawer.locator('[data-slot="pull-state-pill"]')).toHaveText('草稿')
  await button(page, '标记为可审查').click()
  await expect(drawer.locator('[data-slot="pull-state-pill"]')).toHaveText('开放中')
  await button(page, '关闭 PR').click()
  const closeDialog = page.getByRole('dialog', { name: '关闭 PR' })
  await expect(closeDialog).toBeVisible()
  await expect(closeDialog).toHaveAttribute('aria-describedby', /.+/)
  await expect(closeDialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await button(page, '取消').click()
  await expect(page.locator('[data-slot="pull-confirm-modal"]')).toHaveCount(0)

  // Switch to Discussion tab: reply + resolve inline thread, add general comment, approve review
  const prTabs = drawer.getByRole('tablist', { name: 'PR 详情视图' })
  await prTabs.getByRole('tab', { name: /讨论/ }).click()
  const reviewThread = drawer.locator('[data-slot="pull-review-thread"]')
  await expect(reviewThread).toHaveCount(1)
  await reviewThread.getByRole('button', { name: '回复', exact: true }).click()
  await drawer.getByLabel('回复行内讨论').fill('已确认取消按钮默认聚焦。')
  await button(page, '发送回复').click()
  await expect(reviewThread).toContainText('已确认取消按钮默认聚焦。')

  await reviewThread.getByRole('button', { name: '标记已解决', exact: true }).click()
  await expect(drawer.locator('[data-slot="pull-review-threads"]')).toContainText('当前没有未解决的行内讨论')

  await drawer.getByLabel('添加 PR 评论').fill('所有端到端用例已补齐。')
  await drawer.getByLabel('审查意见').fill('未提交的审查意见')
  await page.route(
    '**/integrations/github/repositories/pulls/detail?*',
    (route) => route.fulfill({ status: 503, json: { error: 'githubUnavailable' } }),
    { times: 1 },
  )
  await drawer.getByRole('button', { name: '刷新 PR 详情' }).click()
  await drawer.getByRole('alert').getByRole('button', { name: '重试' }).click()
  await expect(drawer.getByRole('alert')).toHaveCount(0)
  await expect(drawer.getByLabel('审查意见')).toHaveValue('未提交的审查意见')
  await expect(drawer.getByLabel('添加 PR 评论')).toHaveValue('所有端到端用例已补齐。')
  await button(page, '发表评论').click()
  await expect(drawer.locator('[data-slot="pull-discussion"]')).toContainText('所有端到端用例已补齐。')

  await drawer.getByText('批准', { exact: true }).click()
  await drawer.getByLabel('审查意见').fill('LGTM')
  await button(page, '提交审查').click()
  await expect(drawer.locator('[data-slot="pull-review-decision-pill"]')).toHaveText('审查通过')

  // Files shows the published PR rather than the thread checkpoint
  await prTabs.getByRole('tab', { name: /文件/ }).click()
  await expect(drawer.locator('[data-slot="pull-diff-section"] [data-diff-source="pull"]')).toContainText(
    'src/published.tsx',
  )

  // Return to Overview tab -> Merge with failing checks triggers 2-step force-merge modal -> confirm -> merged!
  await prTabs.getByRole('tab', { name: /总览/ }).click()
  await button(page, '合并 PR').click()
  const forceDialog = page.getByRole('dialog', { name: '存在失败检查，确认强制合并？' })
  await expect(forceDialog).toContainText('1 项 CI 检查未通过')
  await expect(forceDialog).toHaveAttribute('aria-describedby', /.+/)
  await expect(forceDialog.getByRole('button', { name: '取消', exact: true })).toBeFocused()
  await button(page, '确认强制合并').click()
  await expect(drawer.locator('[data-slot="pull-state-pill"]')).toHaveText('已合并')

  // Verify every REST mutation sent Stripe headers + Idempotency-Key
  expect(mutations.length).toBeGreaterThanOrEqual(8)
  expect(
    mutations.every((m) => m.rpcHeader === '1' && m.apiVersion === '1' && Boolean(m.idempotencyKey)),
  ).toBe(true)

  await assertAccessibleAndNoOverflow(page)
  errors.assertClean()
})

test('Wave 7 Test 3: WCAG 2.2 AA audit + zero overflow + Desktop 1440 & Mobile 390 Light/Dark 6-screenshot matrix', async ({
  page,
}, testInfo) => {
  test.slow()
  const screenshotDir = process.env.WAVE7_SCREENSHOT_DIR || testInfo.outputPath('wave7')
  mkdirSync(screenshotDir, { recursive: true })
  const errors = attachErrorTracking(page)

  await mockWave7Workspace(page)

  // 1. Desktop 1440x900 Light: Artifact Markdown L3 Drawer (with one-time share token visible)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  await panel.locator('[data-slot="thread-artifacts-list"] button').first().click()
  await expect(page.locator('[data-slot="artifact-markdown-preview"]')).toBeVisible()
  await button(page, '创建分享链接').click()
  await expect(page.locator('[data-slot="artifact-share-once"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'desktop-1440-light-artifact-l3.png') })
  await page.keyboard.press('Escape')

  // 2. Desktop 1440x900 Light: PR Detail L3 Drawer Overview
  await panel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /总览/ }).click()
  await panel.getByRole('button', { name: /查看 PR 详情/ }).click()
  await expect(page.locator('[data-slot="pull-header-summary"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'desktop-1440-light-pr-overview-l3.png') })
  await page.keyboard.press('Escape')

  // Switch to Dark mode
  await page.goto('/?view=settings&section=appearance')
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)

  // 3. Desktop 1440x900 Dark: Artifact HTML L3 Drawer
  await page.goto('/?view=thread%3A' + THREAD_ID)
  const darkPanel = page.locator('[data-slot="context-panel"]')
  await darkPanel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  await darkPanel.locator('[data-slot="thread-artifacts-list"] button').nth(1).click()
  await expect(page.locator('[data-slot="artifact-html-frame"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'desktop-1440-dark-artifact-html-l3.png') })
  await page.keyboard.press('Escape')

  // 4. Desktop 1440x900 Dark: PR Detail L3 Drawer Discussion & Inline Review Threads
  await darkPanel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /总览/ }).click()
  await darkPanel.getByRole('button', { name: /查看 PR 详情/ }).click()
  await page
    .locator('[data-slot="pull-detail"]')
    .getByRole('tablist', { name: 'PR 详情视图' })
    .getByRole('tab', { name: /讨论/ })
    .click()
  await expect(page.locator('[data-slot="pull-review-thread"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'desktop-1440-dark-pr-review-l3.png') })
  await page.keyboard.press('Escape')

  // 5. Mobile 390x844 Dark: PR Detail L3 Drawer via right-drawer Modal inspector (zero horizontal overflow)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await expect(page.getByRole('navigation', { name: '线程标签' })).toHaveCount(0)
  await button(page, '线程上下文').click()
  await expect(page.getByRole('dialog', { name: '线程检查器' })).toBeVisible()
  await page
    .locator('[data-slot="context-panel"]')
    .getByRole('button', { name: /查看 PR 详情/ })
    .click()
  await expect(page.locator('[data-slot="pull-header-summary"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'mobile-390-dark-pr-l3.png') })
  await page.keyboard.press('Escape')

  // 6. Mobile 390x844 Light: Artifact Markdown L3 Drawer via right-drawer Modal inspector (zero horizontal overflow)
  await page.goto('/?view=settings&section=appearance')
  await button(page, '浅色').click()
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await button(page, '线程上下文').click()
  const mobilePanel = page.locator('[data-slot="context-panel"]')
  await expect(mobilePanel).toBeVisible()
  await mobilePanel.getByRole('tablist', { name: '线程检查器' }).getByRole('tab', { name: /文件/ }).click()
  await mobilePanel.locator('[data-slot="thread-artifacts-list"] button').first().click()
  await expect(page.locator('[data-slot="artifact-markdown-preview"]')).toBeVisible()
  await assertAccessibleAndNoOverflow(page)
  await page.screenshot({ path: join(screenshotDir, 'mobile-390-light-artifact-l3.png') })

  errors.assertClean()
})

test('private artifacts use the connected server for HTML, popup and both HTML and Markdown downloads', async ({
  page,
}) => {
  await mockWave7Workspace(page, { failFirstArtifactSaveConflict: false })
  await page.setViewportSize({ width: 1440, height: 900 })
  const calls: string[] = []
  await page.exposeFunction('assetCall', (action: string) => {
    calls.push(action)
  })
  await page.goto('/?view=thread%3A' + THREAD_ID)
  await button(page, '线程上下文').click()
  const panel = page.locator('[data-slot="context-panel"]')
  await panel.getByRole('tab', { name: /文件/ }).click()
  const row = panel.locator('[data-slot="thread-artifacts-list"] button').nth(1)
  await expect(row).toBeVisible()
  await page.evaluate(() => {
    const call = Reflect.get(window, 'assetCall')
    Reflect.set(
      window,
      Symbol.for('mikka.web.server-transport'),
      Object.assign(() => true, {
        getSnapshot: () => ({ version: 2, account: { server: 'https://other.example/mikka' } }),
        readConnectedFrame: async (path: string) => {
          await call('read ' + path)
          return '<h2>Remote HTML</h2>'
        },
        openConnectedAsset: (path: string, kind: string) => call(kind + ' ' + path),
      }),
    )
  })
  await row.click()
  const drawer = page.locator('[data-slot="artifact-detail"]')
  const frame = drawer.locator('iframe')
  await expect(frame).not.toHaveAttribute('src')
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(frame.contentFrame().getByRole('heading', { name: 'Remote HTML' })).toBeVisible()
  await expect(drawer.locator('a[href*="/api/artifacts/"]')).toHaveCount(0)
  await drawer.getByRole('button', { name: '新窗口打开' }).click()
  const download = drawer.getByRole('button', { name: '下载' })
  await download.click()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await panel.locator('[data-slot="thread-artifacts-list"] button').first().click()
  await download.click()
  const url = '/mikka/api/artifacts/' + HTML_ARTIFACT_ID + '/versions/1/'
  expect(calls).toEqual([
    'read ' + url + 'frame',
    'frame ' + url + 'frame',
    'download ' + url + 'download',
    'download /mikka/api/artifacts/' + MD_ARTIFACT_ID + '/versions/2/download',
  ])
})

test('shared artifacts open directly, without initializing a workspace', async ({ page }) => {
  const requests = new Set<string>()
  const base = '/mikka/api/artifacts/shared/'
  await page.route('**/mikka/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    requests.add(path)
    if (path === base + 'mks_missing') return route.fulfill({ status: 404, json: { error: 'not_found' } })
    if (path.endsWith('/frame')) return route.fulfill({ contentType: 'text/html', body: '<h2>Preview</h2>' })
    const html = path === base + 'mks_html'
    return route.fulfill({
      json: {
        artifact: {
          id: html ? HTML_ARTIFACT_ID : MD_ARTIFACT_ID,
          title: 'Release notes',
          kind: html ? 'html' : 'markdown',
          latestVersion: 1,
          runId: null,
          issueId: null,
          versions: [],
        },
        markdown: html ? null : '## Highlights\n<img src="https://example.test/track" />',
      },
    })
  })
  await page.goto('/a/mks_notes')
  await expect(page.getByRole('heading', { name: 'Release notes' })).toBeVisible()
  await expect(page.getByRole('article').getByRole('heading', { name: 'Highlights' })).toBeVisible()
  await expect(page.locator('article img')).toHaveCount(0)
  await page.goto('/a/mks_html')
  const frame = page.locator('main iframe')
  await expect(frame).toHaveAttribute('sandbox', 'allow-scripts')
  await expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer')
  await expect(frame.contentFrame().getByRole('heading', { name: 'Preview' })).toBeVisible()
  await page.goto('/a/mks_missing')
  await expect(page.getByRole('alert')).toHaveText('分享链接不可用或已过期。')
  expect([...requests]).toEqual(
    ['mks_notes', 'mks_html', 'mks_html/frame', 'mks_missing'].map((path) => base + path),
  )
})
