import { expect, test, type Locator, type Page, type Request, type WebSocketRoute } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { claudeRoute, createWave2FixtureState, deepSeekModel } from './fixtures'

const WEB_URL = process.env.E2E_WEB_URL ?? process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182'
test.use({ baseURL: WEB_URL })
const user = '00000000-0000-4000-8000-000000000001'
const workspace = { id: '00000000-0000-4000-8000-000000000002', name: '测试工作区', kind: 'personal' }
const teamWorkspace = {
  ...workspace,
  id: '00000000-0000-4000-8000-000000000006',
  name: '研发工作区',
  kind: 'team',
}
const bot = {
  id: '00000000-0000-4000-8000-000000000003',
  name: 'Coordinator',
  factoryName: null,
  coordinator: true as const,
}
const id = '00000000-0000-4000-8000-000000000004'
const directoryId = '00000000-0000-4000-8000-000000000005'
const zone = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function expectBrand(scope: Locator, brand: string) {
  const mark = scope.locator('img[data-provider="' + brand + '"]')
  await expect(mark).toBeVisible()
  const attributes = await mark.evaluate(async (image: HTMLImageElement) => {
    await image.decode()
    return {
      alt: image.getAttribute('alt'),
      hidden: image.getAttribute('aria-hidden'),
      origin: new URL(image.currentSrc).origin,
    }
  })
  expect(attributes).toEqual({ alt: '', hidden: 'true', origin: new URL(WEB_URL).origin })
}
async function accessible(page: Page) {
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
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => [n.html, n.failureSummary])])).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
}
test.describe('English sign-in', () => {
  test.use({ locale: 'en-US', viewport: { width: 390, height: 844 } })

  test('brand marks leave sign-in controls named once on mobile', async ({ page }) => {
    await mockWorkspace(page, false)
    await page.route('**/mikka/api/desktop/config', (route) =>
      route.fulfill({ json: { emailEnabled: true, githubEnabled: true, googleEnabled: true } }),
    )
    await page.goto('/sign-in')
    await expectBrand(button(page, 'Sign in with GitHub'), 'github')
    await expectBrand(button(page, 'Sign in with Google'), 'google')
    await accessible(page)
  })

  test('language updates in place, survives reload and follows the system again', async ({ page }) => {
    await mockWorkspace(page, false)
    const path = '/sign-in?next=%2Fsettings'
    await page.goto(path)
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page.getByRole('heading', { name: 'Sign in to Mikka' })).toBeVisible()
    await accessible(page)
    await page.getByLabel('Email').fill('test@example.test')
    const picker = page.getByLabel('Language', { exact: true })
    await expect(picker).toContainText('System')
    await picker.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.getByLabel('邮箱')).toHaveValue('test@example.test')
    await expect(page).toHaveURL(path)
    await button(page, '继续').click()
    await page.getByRole('link', { name: '忘记密码？' }).click()
    await expect(page.getByRole('heading', { name: '找回密码' })).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('语言')).toContainText('简体中文')
    await page.getByLabel('语言').click()
    await page.getByRole('option', { name: '系统' }).click()
    await expect(page.getByRole('heading', { name: 'Recover password' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'language', { value: 'zh-Hans-SG' })
      window.dispatchEvent(new Event('languagechange'))
    })
    await expect(page.getByRole('heading', { name: '找回密码' })).toBeVisible()
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
  })

  test('an invitation without an inviter name preserves the workspace name', async ({ page }) => {
    await mockWorkspace(page, false)
    const token = 'b'.repeat(64)
    await page.route('**/mikka/api/invitations/' + token, (route) =>
      route.fulfill({ json: { workspaceName: '测试 & QA', inviterName: null, role: 'member' } }),
    )
    await page.goto('/invite/' + token)
    await expect(page.getByRole('heading', { name: 'Join 测试 & QA' })).toBeVisible()
    await expect(page.getByText('Someone invited you to join as a member')).toBeVisible()
  })
})

test('personal language keeps settings search, route and the current draft', async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/?view=settings')
  const tabs = page.locator('[data-slot="workspace-tab-bar"]')
  await page.locator('.workspace-nav').getByRole('button', { name: 'Bot', exact: true }).click()
  const editor = page.locator('[data-slot="composer"]').getByRole('textbox')
  await editor.fill('保留我的草稿 & notes')
  await tabs.getByRole('button', { name: '设置', exact: true }).click()
  const search = page.getByRole('searchbox', { name: '搜索设置' })
  await search.fill('语言')
  const url = page.url()
  await page.getByLabel('语言', { exact: true }).click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('searchbox', { name: 'Search settings' })).toHaveValue('语言')
  await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible()
  await expect(page).toHaveURL(url)
  await tabs.getByRole('button', { name: '测试工作区', exact: true }).click()
  await expect(editor).toHaveValue('保留我的草稿 & notes')
  await page.goto('/settings?section=account')
  await expect(page.getByText(/1 linked account$/)).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('blocked browser storage allows sign-in and in-memory appearance changes', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage blocked', 'SecurityError')
      },
    })
  })
  await mockWorkspace(page, false)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await page.getByLabel('邮箱').fill('test@example.test')
  await button(page, '继续').click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await button(page, '登录').click()
  await expect(button(page, '切换工作区')).toBeVisible()
  await page.goto('/?view=settings')
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await page.getByLabel('语言', { exact: true }).click()
  await page.getByRole('option', { name: 'English' }).click()
  await expect(button(page, 'Dark')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('mobile sign-in precedes the workspace and preserves email through registration and retry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/mikka/api/desktop/config', (route) =>
    route.fulfill({ json: { emailEnabled: true, githubEnabled: false, googleEnabled: false } }),
  )
  await page.route('**/mikka/api/workspace/switcher', (route) => route.fulfill({ status: 401 }))
  await page.goto('/')
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await expect(button(page, '工作区导航')).toHaveCount(0)
  await expect(page.getByLabel('消息', { exact: true })).toHaveCount(0)
  await accessible(page)
  await page.getByLabel('邮箱').fill('test@example.test')
  await button(page, '注册账号').click()
  await expect(page.getByLabel('姓名')).toBeVisible()
  await button(page, '已有账号，去登录').click()
  await expect(page.getByLabel('邮箱')).toHaveValue('test@example.test')
  await button(page, '继续').click()
  await page.route('**/mikka/api/auth/sign-in/email', (route) => route.fulfill({ status: 401 }))
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await button(page, '登录').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: /更改/ }).click()
  await expect(page.getByLabel('邮箱')).toHaveValue('test@example.test')
  await accessible(page)
})

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function eveTurn(
  message: string,
  outcome: 'question' | 'answer' | 'execution' | 'cancelled' | null = null,
  response: string | null = null,
) {
  const at = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    message,
    outcome,
    response,
    at,
    childThreadId: undefined as string | undefined,
    finishedAt: outcome ? at : null,
  }
}

function eveHistory(
  turns: ReturnType<typeof eveTurn>[],
  chosen: { id: string; modelId: string },
  {
    threadId = id,
    botId = bot.id,
    latestRunId = null,
  }: {
    threadId?: string
    botId?: string
    latestRunId?: string | null
  } = {},
) {
  const last = turns.at(-1)!
  const stage =
    last.outcome === 'answer' ? 'completed' : last.outcome === 'cancelled' ? 'cancelled' : 'triage'
  const waiting = last.outcome === 'question'
  const factoryFlow = {
    stage,
    stages: stage === 'triage' ? [stage] : ['triage', stage],
    needsYou: waiting ? { kind: 'question', since: last.finishedAt } : undefined,
    completion: stage === 'completed' ? 'answered' : undefined,
    workStatus: waiting
      ? 'needs_you'
      : stage === 'triage'
        ? 'working'
        : stage === 'cancelled'
          ? 'archived'
          : 'done',
  }
  return {
    thread: {
      id: threadId,
      threadId,
      latestRunId,
      issueId: null,
      factoryTaskId: null,
      factoryFlow,
      prompt: '',
      detail: { name: turns[0].message, botId },
      status: !last.outcome ? 'running' : last.outcome === 'cancelled' ? 'stopped' : 'succeeded',
      stopping: false,
      ownedByCurrentUser: true,
      replyAvailable: !!last.outcome,
    },
    foreman: {
      target: 'foreman',
      turnId: last.id,
      turns,
      model: chosen.modelId,
      choice: { id: chosen.id },
    },
    chunks: [],
    messages: [],
    chunksAppend: false,
    chunkCursor: null,
    historyPage: { chain: threadId, count: 0, before: null, latest: null, append: false },
  }
}

async function sendLive(sockets: Set<WebSocketRoute>, kind: string, id: string, rev = 1) {
  await expect.poll(() => sockets.size).toBe(1)
  for (const socket of sockets) socket.send(JSON.stringify({ kind, id, rev }))
}

async function mockWorkspace(
  page: Page,
  signedIn = true,
  order = { location: 'cloud', cloudReady: true },
  options?: {
    ticketReady?: Promise<void>
    readReceipts?: { id: string; through: string | null; revision: number; unread: boolean }[]
    prompt?: string
    startInTeam?: boolean
    chatEnabled?: boolean
    withExtraBot?: boolean
    repositoryKeys?: string[]
    configuredRepositoryKeys?: string[]
    linearEnabled?: boolean
    threadStatus?: string
    failureCategory?: string
    ownedByCurrentUser?: boolean
    threadIdentity?: { harness: string; agentName: string }
    factoryFlow?: object
    workerTask?: { id: string; factoryTaskId: string }
    chunks?: object[]
  },
) {
  const team = teamWorkspace
  let current = options?.startInTeam ? team : workspace
  const wave2 = createWave2FixtureState({
    userId: user,
    personalWorkspace: workspace,
    teamWorkspace: team,
    coordinatorBot: bot,
    extraBot: options?.withExtraBot
      ? {
          id: '00000000-0000-4000-8000-000000000077',
          name: '发布检查 Bot',
          environmentId: '00000000-0000-4000-8000-000000000090',
          visibility: 'shared',
        }
      : undefined,
    environment: options?.withExtraBot
      ? {
          id: '00000000-0000-4000-8000-000000000090',
          name: '生产构建环境',
          configuredRepositoryKeys: options.configuredRepositoryKeys,
          repositoryKeys: options.repositoryKeys ?? ['v2/github.com/aspectly-labs/mikka-frontend'],
        }
      : undefined,
    getCurrentWorkspace: () => current,
    linearEnabled: options?.linearEnabled,
  })
  const actions: string[] = []
  let auto = false
  const continuationId = crypto.randomUUID()
  let continuation: { id: string; status: string; stopping: boolean } | null = null
  const context = page.context()
  const sockets = new Set<WebSocketRoute>()
  const gateway = WEB_URL.replace(/^http/, 'ws') + '/mikka/v1/live/test/socket'
  const { promise: reply, resolve: finishReply } = deferred()
  await context.routeWebSocket(gateway + '**', (socket) => {
    sockets.add(socket)
    socket.onClose(() => sockets.delete(socket))
  })
  await context.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/auth/sign-in/email')) {
      signedIn = true
      return route.fulfill({ json: { user: { id: user } } })
    }
    if (path.endsWith('/desktop/config'))
      return route.fulfill({ json: { emailEnabled: true, githubEnabled: false, googleEnabled: false } })
    if (path.endsWith('/auth/get-session'))
      return route.fulfill({
        json: signedIn ? { user: { id: user, email: 'test@example.test' }, session: { id: 'active' } } : null,
      })
    if (!signedIn) return route.fulfill({ status: 401 })
    if (path.endsWith('/enterprise/logout-target')) return route.fulfill({ json: { target: null } })
    if (path.endsWith('/auth/sign-out')) {
      signedIn = false
      return route.fulfill({ json: { success: true } })
    }
    if (path.endsWith('/switcher'))
      return route.fulfill({
        json: {
          currentAccountId: user,
          workspace: current,
          accounts: [{ id: user, email: 'test@example.test', choices: [workspace, team] }],
        },
      })
    if (path.endsWith('/ticket')) {
      if (options?.ticketReady) await options.ticketReady
      return route.fulfill({
        json: {
          url: gateway + new URL(request.url()).search,
          protocol: 'test',
          expiresAt: Date.now() + 60000,
        },
      })
    }
    if (await wave2.handleRest(route, path)) return
    const { action, args } = request.postDataJSON()
    actions.push(action)
    if (action === 'workspace.switchWorkspace') {
      const targetId = typeof args[0] === 'string' ? args[0] : args[0]?.workspaceId
      if (targetId === team.id) {
        current = team
        return route.fulfill({
          json: { version: 1, ok: true, result: { ok: true, data: { workspaceId: team.id } } },
        })
      }
      if (targetId === workspace.id) {
        current = workspace
        return route.fulfill({
          json: { version: 1, ok: true, result: { ok: true, data: { workspaceId: workspace.id } } },
        })
      }
    }
    const rpcHandled = wave2.handleRpc(request, action, args)
    if (rpcHandled) {
      return route.fulfill({
        headers: { 'X-Request-Id': 'req_rpc_fix' },
        json: { version: 1, ok: true, result: rpcHandled.result },
      })
    }
    if (action === 'agents.replyToThread') {
      expect(args[0].threadId).toBe(id)
      expect(args[0]).not.toHaveProperty('runId')
      await reply
      continuation = { id: continuationId, status: 'running', stopping: false }
      return route.fulfill({
        json: { version: 1, ok: true, result: { sent: true, runId: continuationId, continued: true } },
      })
    }
    if (action === 'agents.stopThread') {
      expect(args).toEqual([{ threadId: id, expectedLatestRunId: continuationId }])
      continuation = { id: continuationId, status: 'cancelled', stopping: false }
      return route.fulfill({
        json: { version: 1, ok: true, result: { stoppedRunIds: [continuationId] } },
      })
    }
    if (action === 'agents.findThreadIssue') expect(args).toEqual([id])
    if (action === 'agents.getIssueThread')
      expect(args).toEqual([null, id, expect.objectContaining({ kind: 'history' })])
    if (action === 'agents.setThreadPullMergeWhenReady') {
      expect(args.slice(0, 2)).toEqual([null, id])
      if (auto) expect(args[2]).toEqual({ repo: 'example/docs', number: 42, enabled: false })
      else expect(args[2].headSha).toBe('a'.repeat(40))
      auto = args[2].enabled
      for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: auto ? 1 : 2 }))
    }
    const responses: Record<string, unknown> = {
      'desktop.bootstrap': { daemonPackageName: '@company/mikka' },
      'issues.listWorkspaceTaskPage': { workspaceId: current.id, items: [], next: null, reset: false },
      'issue-states.getIssueStates': { states: [] },
      'agents.listDevices': [
        {
          id: directoryId,
          name: '开发机',
          enabled: true,
          harnesses: [{ harness: 'codex', installed: true }],
        },
        { id, name: '离线设备', enabled: true, harnesses: [] },
      ],
      'model-order.getModelOrder': {
        preferredHarness: 'codex',
        defaultEffort: 'medium',
        ...order,
        entries: [{ id: 'cloud', model: 'cloud-model', ...claudeRoute, block: null }],
        cloudModels: { cloud: 'ready' },
        candidates: [
          { model: 'cloud-model', name: '云端模型', ...claudeRoute },
          {
            model: 'local-model',
            name: '本地模型',
            provider: 'codex',
            harness: 'codex',
            source: { kind: 'subscription', connectionId: directoryId },
            capabilities: { efforts: ['medium', 'high'] },
          },
        ],
      },
      'agents.listAgents': [{ id: bot.id, name: '设备 Codex', deviceId: directoryId, harness: 'codex' }],
      'preferences.reportTimeZone': zone,
      'preferences.getTimeZoneSetting': zone,
      'preferences.setTimeZone': { ...zone, source: 'manual', timeZone: args[0] },
      'bots.listBotsForWorkspace': [bot],
      'bots.listBotEnvironments': { environments: [] },
      'coordinator.syncCoordinatorChat': {
        chat: {
          botId: bot.id,
          items: [],
          expectedQuestionId: null,
          working: false,
          enabled: options?.chatEnabled ?? true,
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
        groups: [
          {
            options: [
              deepSeekModel,
              {
                id: 'local-model',
                provider: 'local',
                modelId: 'local-model',
                name: '本地模型',
                capabilities: { defaultEffort: 'medium', efforts: ['medium', 'high'] },
              },
            ],
          },
        ],
      },
      'task-runs.listConversations': {
        items: [
          {
            kind: 'run',
            title: '校对文档',
            threadId: id,
            id: directoryId,
            botId: bot.id,
            state: 'idle',
            unread: options?.readReceipts?.some((r) => r.unread) ?? false,
          },
        ],
        cursor: null,
      },
      'agents.getThreadChanges': { state: 'none' },
      'agents.getThreadGitStatus': null,
      'agents.getThreadMachineDetail': null,
      'agents.getThreadModelMenu': null,
      'agents.pollIssueThreads': { threads: [] },
      'task-domain.getTaskPresentations': { version: 1, workspaceId: current.id, items: {} },
      'environments.getSnapshot': { enabled: false, snapshot: null },
      'agents.findThreadIssue': { issueId: null, threadId: id },
      'agents.getIssueThread': {
        readReceipts: options?.readReceipts,
        thread: {
          id: directoryId,
          threadId: id,
          issueId: options?.workerTask?.id ?? null,
          factoryTaskId: options?.workerTask?.factoryTaskId ?? null,
          factoryFlow: options?.factoryFlow,
          latestRunId: continuation?.id ?? directoryId,
          detail: { name: '校对文档', botId: bot.id, ...options?.threadIdentity },
          ownedByCurrentUser: options?.ownedByCurrentUser ?? true,
          status: continuation?.status ?? options?.threadStatus ?? 'succeeded',
          failureDetails: options?.failureCategory && { category: options.failureCategory },
          stopping: continuation?.stopping ?? false,
          stopRequestedAt:
            continuation?.status === 'cancelled' ? { $mikka: 'date', value: new Date().toISOString() } : null,
          replyAvailable: true,
          prompt: options?.prompt ?? '检查文档内容',
        },
        chunks: options?.chunks ?? [],
        chunksAppend: false,
        chunkCursor: null,
        messages: [],
        historyPage: { count: 0, latest: null, before: null, append: false, chain: id },
      },
      'agents.listThreadPulls': [
        {
          runId: directoryId,
          repo: 'example/docs',
          number: 42,
          title: '修订',
          url: 'https://github.com/example/docs/pull/42',
          state: 'open',
          headSha: 'a'.repeat(40),
          autoMerge: auto,
          mergeIntentState: auto ? 'armed' : null,
        },
      ],
      'agents.setThreadPullMergeWhenReady': auto ? { state: 'armed', outcome: null } : null,
      'artifacts.listRunArtifacts': [],
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })
  return {
    actions,
    suggestionMethods: wave2.suggestionMethods,
    inboxScopes: wave2.inboxScopes,
    sockets,
    async reconnect() {
      await expect.poll(() => sockets.size).toBe(1)
      const [socket] = sockets
      sockets.delete(socket)
      await socket.close()
      await expect.poll(() => sockets.size).toBe(1)
    },
    finishReply,
    finishRun: () => {
      continuation = { id: continuationId, status: 'succeeded', stopping: false }
    },
    wave2,
    expire: () => {
      signedIn = false
    },
  }
}

test('a cross-workspace thread link resolves once after confirmation', async ({ page }) => {
  // Opening the live socket refreshes the visible history independently of navigation.
  const { promise: ticketReady, resolve: connect } = deferred()
  const { actions } = await mockWorkspace(page, true, undefined, { ticketReady })
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  // The hosted router mounts at /mikka/ while preview serves its assets from /.
  await page.route(/\/mikka\/\?thread=/, async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace('data-base="/"', 'data-base="/mikka/"')
    await route.fulfill({ response, body })
  })
  await page.goto('/mikka/?thread=' + id + '&workspace=' + teamWorkspace.id)
  await button(page, '切换至 研发工作区 打开链接').click()
  await expect(page.getByRole('region', { name: '线程消息' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('view')).toBe('thread:' + id)
  const reads = () =>
    actions.filter((action) => ['agents.findThreadIssue', 'agents.getIssueThread'].includes(action))
  expect(reads()).toEqual(['agents.findThreadIssue', 'agents.getIssueThread'])
  connect()
  await expect
    .poll(reads)
    .toEqual(['agents.findThreadIssue', 'agents.getIssueThread', 'agents.getIssueThread'])
  expect(errors).toEqual([])
})

test('only a focused thread at the bottom acknowledges the observed run, preserving later unread activity', async ({
  page,
}) => {
  const through = '2026-12-01T08:00:00.123Z'
  const runId = crypto.randomUUID()
  const readReceipts = [
    { id: directoryId, through, revision: 1, unread: false },
    { id: runId, through, revision: 2, unread: true },
  ]
  const { sockets } = await mockWorkspace(page, true, undefined, {
    readReceipts,
    prompt: '检查文档内容。'.repeat(800),
  })
  const writes: unknown[] = []
  await page.route('**/api/conversations/read-state', (route) => {
    writes.push(route.request().postDataJSON())
    if (writes.length === 1) readReceipts[1].revision++
    else readReceipts[1].unread = false
    return route.fulfill({ json: { ok: true } })
  })
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false })
  })
  await page.goto('/?view=thread%3A' + id)
  const unread = page.locator('[aria-label="未读"]').first()
  const log = page.getByRole('region', { name: '线程消息' })
  await expect(unread).toBeVisible()
  await log.hover()
  await page.mouse.wheel(0, -10_000)
  await expect(button(page, '回到底部')).toBeVisible()
  await page.reload()
  await expect(button(page, '回到底部')).toBeVisible()
  const focus = () =>
    page.evaluate(() => {
      Reflect.deleteProperty(document, 'hasFocus')
      window.dispatchEvent(new Event('focus'))
    })
  await focus()
  expect(writes).toEqual([])
  const refreshed = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/rpc') && r.request().postDataJSON()?.action === 'task-runs.listConversations',
  )
  await button(page, '回到底部').click()
  await refreshed
  await expect.poll(() => writes).toEqual([{ action: 'read', runId, through, revision: 2 }])
  await expect(unread).toBeVisible()
  await log.press('Home')
  await expect(button(page, '回到底部')).toBeVisible()
  await button(page, '回到底部').click()
  await expect(button(page, '回到底部')).toHaveCount(0)
  expect(writes).toHaveLength(1)
  await page.reload()
  await expect(log).toBeVisible()
  await focus()
  await expect(unread).toHaveCount(0)
  expect(writes).toEqual([
    { action: 'read', runId, through, revision: 2 },
    { action: 'read', runId, through, revision: 3 },
  ])
  const later = '2026-12-01T08:01:00.123Z'
  Object.assign(readReceipts[1], { through: later, unread: true })
  await expect.poll(() => sockets.size).toBe(1)
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: 1 }))
  await expect.poll(() => writes.slice(2)).toEqual([{ action: 'read', runId, through: later, revision: 3 }])
  await expect(unread).toHaveCount(0)
  expect(writes).toHaveLength(3)
})

test('site cookie expiry then another login clears the thread without a session notification', async ({
  page,
}) => {
  const { sockets } = await mockWorkspace(page)
  const other = crypto.randomUUID()
  let expired = false
  let signedInAsB = false
  const leaked: string[] = []
  await page.route('**/mikka/api/auth/sign-in/email', (route) => {
    signedInAsB = true
    return route.fulfill({ json: { user: { id: other } } })
  })
  await page.route('**/mikka/api/workspace/switcher', (route) => {
    if (!expired) return route.fallback()
    if (!signedInAsB) return route.fulfill({ status: 401 })
    return route.fulfill({
      json: {
        currentAccountId: other,
        workspace: { ...workspace, name: 'Account B' },
        accounts: [{ id: other, email: 'b@example.test', choices: [workspace] }],
      },
    })
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (expired && !signedInAsB && action === 'agents.getIssueThread') return route.fulfill({ status: 401 })
    if (signedInAsB && JSON.stringify(args).includes(id)) leaked.push(action)
    if (signedInAsB && action === 'task-runs.listConversations')
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
    return route.fallback()
  })
  await page.goto('/?view=thread%3A' + id)
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await expect.poll(() => sockets.size).toBeGreaterThan(0)
  expired = true
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: 1 }))
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await page.getByLabel('邮箱').fill('b@example.test')
  await button(page, '继续').click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await button(page, '登录').click()
  if ((page.viewportSize()?.width ?? 768) < 768) await button(page, '工作区导航').click()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', 'Account B')
  await expect(page).toHaveURL('/')
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
  expect(leaked).toEqual([])
})

test('switching workspaces retires the old thread even on Back in the same account', async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/?view=thread%3A' + id)
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await page.locator('[data-slot="factory-rail"]').getByRole('button', { name: '设置' }).click()
  await expect(page).toHaveURL(/view=settings/)
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', teamWorkspace.name)
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.postData()?.includes(id) || request.url().includes(id)) requests.push(request.url())
  })
  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(button(page, '切换工作区')).toHaveAttribute('title', teamWorkspace.name)
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
  expect(requests).toEqual([])
})

test('sign-in restores the requested thread and workspace changes survive reload until logout', async ({
  page,
}) => {
  const session = await mockWorkspace(page, false)
  await page.goto('/?view=thread%3A' + id)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  async function signIn() {
    await page.getByLabel('邮箱').fill('test@example.test')
    await button(page, '继续').click()
    await expect(page.getByLabel('密码')).toBeFocused()
    await page.getByLabel('密码').fill(crypto.randomUUID())
    await button(page, '登录').click()
  }
  await signIn()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await page.goto('/')
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const inbox = nav.getByRole('button', { name: /^收件箱/ })
  await expect(inbox).toHaveAccessibleName('收件箱 · 1 项待处理')
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveText('1')
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(inbox).toHaveAccessibleName('收件箱 · 2 项待处理')
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveText('2')
  expect(session.inboxScopes.at(-1)).toBe(teamWorkspace.id)
  await expect(button(page, '切换工作区')).toHaveAttribute('title', '研发工作区')
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
  await page.reload()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', '研发工作区')
  await nav.getByRole('button', { name: /^收件箱/ }).click()
  await button(page, '查看今日建议').click()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  session.expire()
  await button(page, '刷新建议').click()
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await signIn()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  await page.getByRole('button', { name: /^账号菜单:/ }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
})

for (const protocol of ['oidc', 'saml'])
  test('site logout via ' + protocol, async ({ page }) => {
    const session = await mockWorkspace(page)
    const providerId = 'enterprise-' + protocol
    const endpoint =
      '/mikka/api/auth/sso/' + (protocol === 'saml' ? 'saml2' : 'oidc') + '/logout/' + providerId
    const calls: string[] = []
    const destination = 'https://idp.example.test/signed-out'
    await page.route('**/mikka/api/enterprise/logout-target', (route) => {
      calls.push(route.request().method())
      return route.fulfill({ json: { target: { providerId, protocol } } })
    })
    await page.route('**' + endpoint, (route) => {
      const request = route.request()
      calls.push(request.method())
      if (protocol === 'saml') {
        expect(request.isNavigationRequest()).toBeTruthy()
        expect([...new URLSearchParams(request.postData()!)]).toEqual([
          ['callbackURL', new URL(request.url()).origin + '/sign-in?login=1'],
        ])
        session.expire()
        return route.fulfill({ status: 302, headers: { location: '/sign-in?login=1' } })
      }
      expect(request.postDataJSON()).toEqual({})
      expect(request.headers()['idempotency-key']).toBeTruthy()
      return route.fulfill({ json: { localSessionRevoked: true, upstream: 'requested', url: destination } })
    })
    await page.route(destination, (route) => route.fulfill({ contentType: 'text/html', body: 'IdP' }))
    await page.goto('/')
    await page.getByRole('button', { name: /^账号菜单:/ }).click()
    await page.getByRole('menuitem', { name: '退出登录' }).click()
    if (protocol === 'saml') await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
    else await expect(page.locator('body')).toHaveText('IdP')
    expect(calls).toEqual(['GET', 'POST'])
  })

test('a failed account refresh after adding an identity cannot reopen the previous workspace', async ({
  page,
}) => {
  const { inboxScopes } = await mockWorkspace(page)
  await page.goto('/?view=thread%3A' + id)
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: '添加账号' }).click()
  await page.getByLabel('邮箱').fill('other@example.test')
  await button(page, '继续').click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  const other = crypto.randomUUID()
  await page.route('**/auth/sign-in/email', (route) => route.fulfill({ json: { user: { id: other } } }))
  let available = false
  const team = { ...workspace, id: crypto.randomUUID(), name: '新账号工作区' }
  await page.route('**/workspace/switcher', (route) =>
    available
      ? route.fulfill({
          json: {
            currentAccountId: other,
            workspace: team,
            accounts: [{ id: other, email: 'other@example.test', choices: [team] }],
          },
        })
      : route.fulfill({ status: 503 }),
  )
  await button(page, '登录').click()
  await expect(button(page, '重试')).toBeVisible()
  await expect(button(page, '返回当前账号')).toHaveCount(0)
  await expect(page.getByRole('navigation')).toHaveCount(0)
  available = true
  await button(page, '重试').click()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', team.name)
  await expect.poll(() => inboxScopes.at(-1)).toBe(team.id)
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
})

test('retrying a background account check restores drafts only for the same workspace', async ({ page }) => {
  const { sockets } = await mockWorkspace(page)
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('保留这个草稿')
  const switcher = '**/mikka/api/workspace/switcher'
  await page.route(switcher, (route) => route.fulfill({ status: 503 }))
  await sendLive(sockets, 'workspace_settings', workspace.id)
  await expect(button(page, '重试')).toBeVisible()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await page.unroute(switcher)
  await button(page, '重试').click()
  await expect(input).toHaveValue('保留这个草稿')
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', '研发工作区')
  await page
    .getByRole('navigation', { name: '工作区', exact: true })
    .getByRole('button', { name: '新建线程', exact: true })
    .click()
  await expect(input).toHaveValue('')
})

function keyboardPlatform(page: Page, platform: 'Linux x86_64' | 'MacIntel') {
  return page.addInitScript((value) => Object.defineProperty(navigator, 'platform', { value }), platform)
}

for (const [preference, key] of [
  ['modEnter', 'Control+Enter'],
  ['modEnter', 'Meta+Enter'],
  ['enter', 'Enter'],
  [undefined, 'Enter'],
] as const) {
  test(`composer send key: ${preference ?? 'legacy'} via ${key}`, async ({ page }) => {
    const apple = key === 'Meta+Enter'
    await keyboardPlatform(page, apple ? 'MacIntel' : 'Linux x86_64')
    const { wave2, actions, finishReply } = await mockWorkspace(page)
    if (preference) wave2.getPersonalValues().sendKey = { value: preference, source: 'personal' }
    await page.goto('/?view=thread%3A' + id)
    const editor = page.getByLabel('消息', { exact: true })
    const modified = preference === 'modEnter'
    const hint = page.locator('[data-slot="composer-shortcut-hint"]')
    await expect(hint).toBeVisible()
    await expect(hint.locator('[data-slot="kbd"]')).toHaveText(
      modified ? [apple ? '⌘' : 'Ctrl', 'Enter', 'Enter'] : ['Enter', 'Shift', 'Enter'],
    )
    await expect(hint.locator('[data-slot="kbd-group"]')).toHaveAttribute('dir', 'ltr')
    await expect(hint).toContainText('发送 ·')
    await expect(hint).toContainText('换行')
    await expect(button(page, '发送')).toHaveAttribute('aria-keyshortcuts', key)
    await editor.fill('草稿')
    for (const guarded of [{ isComposing: true }, { repeat: true }, { keyCode: 229 }]) {
      await editor.dispatchEvent('keydown', {
        key: 'Enter',
        ctrlKey: modified && !apple,
        metaKey: apple,
        ...guarded,
      })
    }
    await editor.press('Shift+Enter')
    if (modified) await editor.press('Enter')
    await expect(editor).toHaveValue(modified ? '草稿\n\n' : '草稿\n')
    expect(actions).not.toContain('agents.replyToThread')
    finishReply()
    await editor.press(key)
    await expect.poll(() => actions.filter((action) => action === 'agents.replyToThread')).toHaveLength(1)
  })
}

test('composer send key: no accidental sends while settings are pending or unavailable', async ({ page }) => {
  await mockWorkspace(page)
  const { promise: pending, resolve: deny } = deferred()
  await page.route('**/mikka/api/settings/personal?*', async (route) => {
    await pending
    await route.fulfill({ status: 503 })
  })
  const response = page.waitForResponse('**/mikka/api/settings/personal?*')
  let sends = 0
  await page.route('**/mikka/api/agents**', (route) => {
    sends++
    return route.abort()
  })
  await page.goto('/?view=home')
  const input = page.getByRole('textbox', { name: '消息', exact: true })
  await input.fill('待发送')
  await input.press('Enter')
  await expect(input).toHaveValue('待发送\n')
  deny()
  expect((await response).status()).toBe(503)
  await input.press('Enter')
  await expect(input).toHaveValue('待发送\n\n')
  await input.fill('')
  await button(page, '命令').click()
  await expect(page.getByText('帮助')).toBeVisible()
  await input.press('Control+Enter')
  await expect(input).toHaveValue('/')
  await input.press('Enter')
  await expect(input).toHaveValue('/help ')
  expect(sends).toBe(0)
})

test('editing before a selected Bot mention moves its reference with the text', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/agents**', (route) => route.fulfill({ status: 503 }))
  await page.goto('/?view=home')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('@Co')
  await page.getByRole('option', { name: /Coordinator/ }).click({ timeout: 4000 })
  await expect(input).toHaveValue('@Coordinator ')
  await input.press('Home')
  await page.keyboard.insertText('请 ')
  const sent = page.waitForRequest('**/mikka/api/agents**')
  await button(page, '发送').click()
  expect((await sent).postDataJSON().clientContext.mentions).toEqual([
    { kind: 'bot', id: bot.id, label: bot.name, start: 2, end: 14 },
  ])
})

for (const location of ['cloud', 'local']) {
  test('the composer leaves placement to the saved Worker in ' + location, async ({ page }) => {
    await mockWorkspace(page, true, { location, cloudReady: false })
    await page.goto('/?view=new')
    const input = page.getByLabel('消息', { exact: true })
    await input.fill('检查机器选择')
    const machine = page.getByLabel('执行机器')
    await expect(machine).toHaveCount(0)
    await expect(input).toHaveValue('检查机器选择')
    await expect(button(page, '发送')).toBeEnabled()
    await expect(page.getByLabel('创建方式')).toHaveCount(0)
    await button(page, '命令面板').click()
    await page.getByRole('option', { name: '任务', exact: true }).click()
    await expect(button(page, '创建并派发')).toHaveCount(0)
    await expect(input).toHaveCount(0)
    await page.goBack()
    await expect(input).toHaveValue('检查机器选择')
    await expect(machine).toHaveCount(0)
  })
}

test.describe('Worker placement belongs to the Blueprint', () => {
  test.use({ locale: 'en-US' })
  for (const view of ['new', 'thread'] as const) {
    test(view + ' can ask Eve without sending a device or selecting a machine', async ({ page }) => {
      const { actions, sockets } = await mockWorkspace(page)
      const history = eveHistory([eveTurn('Ready?', 'answer', 'Yes.')], deepSeekModel)
      const sends: Request[] = []
      await page.route('**/mikka/api/rpc', (route) => {
        const request = route.request()
        const { action } = request.postDataJSON()
        const ok = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
        if (action === 'agents.getIssueThread')
          return ok({
            ...history,
            foreman: { ...history.foreman, machine: { kind: 'device', deviceId: directoryId } },
          })
        if (action === 'agents.startThread' || action === 'agents.replyToThread') {
          sends.push(request)
          return ok({ threadId: id, duplicate: false, sent: true })
        }
        return route.fallback()
      })
      await page.goto('/?view=' + (view === 'new' ? view : 'thread%3A' + id))
      const composer = page.locator('[data-slot="composer"]')
      await expect(composer.getByLabel('Choose model')).toHaveText(deepSeekModel.name)
      const input = composer.getByRole('textbox')
      await input.fill('Check the build.')
      for (const socket of sockets) socket.send(JSON.stringify({ kind: 'device_list', id: workspace.id }))
      await expect(composer.getByLabel('Machine', { exact: true })).toHaveCount(0)
      await expect(input).toHaveValue('Check the build.')
      await button(page, 'Send').click()
      await expect.poll(() => sends.length).toBe(1)
      const body = sends[0].postDataJSON().args[0]
      expect(body.machine).toBeUndefined()
      expect(body.agentId).toBeUndefined()
      expect(body.deviceId).toBeUndefined()
      expect(body.message ?? body.text).toBe('Check the build.')
      expect(actions).not.toContain('model-order.getModelOrder')
    })
  }
})

test('a new task after acceptance opens its own thread and Back returns to the receipt', async ({ page }) => {
  await mockWorkspace(page)
  const childThreadId = crypto.randomUUID()
  const next = '再加微信登录'
  const origin = eveHistory(
    [eveTurn('登录功能', 'answer', '已验收'), { ...eveTurn(next, 'execution'), childThreadId }],
    deepSeekModel,
  )
  const child = eveHistory([eveTurn(next, 'answer', '微信登录单独处理')], deepSeekModel, {
    threadId: childThreadId,
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.getIssueThread') return route.fallback()
    return route.fulfill({
      json: { version: 1, ok: true, result: args[1] === childThreadId ? child : origin },
    })
  })
  await page.goto('/?view=thread%3A' + id)
  const link = page.getByRole('link', { name: '查看新任务' })
  await expect(link).toBeVisible()
  await expect(page.getByText(next, { exact: true })).toHaveCount(1)
  await link.click()
  await expect(page).toHaveURL(new RegExp(childThreadId))
  await expect(page.getByText('微信登录单独处理', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(link).toBeVisible()
  await expect(page.getByText('已验收', { exact: true })).toBeVisible()
})

test('a workspace without a ready machine can still ask its Foreman', async ({ page }) => {
  await mockWorkspace(page, true, { location: 'cloud', cloudReady: false })
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'model-order.getModelOrder') return route.fallback()
    const result = {
      cloudReady: false,
      location: 'cloud',
      preferredHarness: 'codex',
      defaultEffort: 'medium',
      entries: [],
      candidates: [],
      cloudModels: {},
    }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/?view=new')
  await expect(page.getByLabel('执行机器')).toHaveCount(0)
  await page.getByLabel('消息', { exact: true }).fill('解释一下这个产品')
  await expect(button(page, '发送')).toBeEnabled()
})

test('a missing execution gateway does not block the Foreman and an unavailable Foreman keeps the draft', async ({
  page,
}) => {
  await mockWorkspace(page, true)
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'model-order.getModelOrder') return route.fallback()
    const result = {
      cloudReady: false,
      location: 'local',
      preferredHarness: 'codex',
      defaultEffort: 'medium',
      entries: [
        {
          id: 'key',
          model: 'gpt-5',
          harness: 'codex',
          provider: 'openai',
          source: { kind: 'api_key', keyId: crypto.randomUUID() },
          block: { reason: 'gatewayNotConfigured' },
        },
      ],
      candidates: [],
      cloudModels: {},
    }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/?view=new')
  const draft = page.getByLabel('消息', { exact: true })
  await draft.fill('稍后发送')
  await expect(button(page, '发送')).toBeEnabled()
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'execution-settings.getBotModelMenu')
      return route.fallback()
    return route.fulfill({
      json: {
        version: 1,
        ok: true,
        result: {
          current: { ...deepSeekModel, unavailable: { reason: 'gatewayNotConfigured' } },
          groups: [],
        },
      },
    })
  })
  await page.reload()
  await draft.fill('稍后发送')
  await expect(page.getByText(/模型网关未配置。/)).toBeVisible()
  await expect(button(page, '发送')).toBeDisabled()
  await page.getByRole('link', { name: '打开模型设置' }).click()
  await expect(page.getByText('受限 · 模型网关未配置', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(draft).toHaveValue('稍后发送')
})

test.describe('English composer', () => {
  test.use({ locale: 'en-US', viewport: { width: 390, height: 844 } })

  test('language changes preserve Eve model choices and an offline draft', async ({ page, context }) => {
    const { actions } = await mockWorkspace(page)
    await page.goto('/?view=new')
    const composer = page.locator('[data-slot="composer"]')
    const input = composer.getByRole('textbox')
    await expect(page.getByRole('heading', { level: 1, name: 'New chat' })).toBeVisible()
    await expect(input).toHaveAccessibleName('Message')
    await expect(input).toHaveAttribute('placeholder', 'Describe a task or ask a question…')
    await expect(composer.getByLabel('Environment')).toHaveCount(0)
    await expect(composer.getByLabel('Machine')).toHaveCount(0)
    await expect(composer.getByLabel('Device agent')).toHaveCount(0)
    await composer.getByLabel('Choose model').click()
    await page.getByRole('option', { name: '本地模型' }).click()
    await expect(composer.getByLabel('Reasoning effort')).toHaveText('Medium')
    await input.fill('Check this change & 保留草稿')
    await expect(button(page, 'Send')).toBeEnabled()
    await accessible(page)
    await context.setOffline(true)
    const offline = composer.locator('[data-slot="composer-meta"]').getByRole('status')
    await expect(offline).toHaveText('You’re offline. Send your message when you’re back online.')
    await expect(button(page, 'Send')).toBeDisabled()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'language', { value: 'zh-CN' })
      window.dispatchEvent(new Event('languagechange'))
    })
    await expect(page.getByRole('heading', { level: 1, name: '新建线程' })).toBeVisible()
    await expect(input).toHaveAccessibleName('消息')
    await expect(input).toHaveValue('Check this change & 保留草稿')
    await expect(composer.getByLabel('执行机器')).toHaveCount(0)
    await expect(composer.getByLabel('设备 Agent')).toHaveCount(0)
    await expect(composer.getByLabel('选择模型')).toHaveText('本地模型')
    await expect(offline).toHaveText('当前离线。重新联网后请手动发送。')
    await context.setOffline(false)
    await expect(button(page, '发送')).toBeEnabled()
    expect(actions).not.toContain('agents.startThread')
  })
})

test('a draft entered offline needs an explicit send after reconnect', async ({ page, context }) => {
  await mockWorkspace(page)
  const sent: string[] = []
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.startThread') return route.fallback()
    sent.push(args[0].message)
    return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: false } } })
  })
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('准备校对')
  const send = button(page, '发送')
  const hint = page.locator('[data-slot="composer-shortcut-hint"]')
  const offline = page.getByRole('status').filter({ hasText: '当前离线。重新联网后请手动发送。' })
  await expect(send).toBeEnabled()
  await context.setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await input.fill('核对文档')
  await expect(send).toBeDisabled()
  await expect(hint).toBeHidden()
  await expect(offline).toBeVisible()
  await input.press('Enter')
  const refreshed = page.waitForResponse('**/mikka/api/workspace/switcher')
  await context.setOffline(false)
  await refreshed
  expect(sent).toEqual([])
  await expect(offline).toBeHidden()
  await expect(hint).toHaveCount(0)
  await expect(send).toHaveAttribute('aria-keyshortcuts', 'Enter')
  await expect(input).toBeEditable()
  await expect(input).toHaveValue('核对文档')
  await send.click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  expect(sent).toEqual(['核对文档'])
})

for (const entry of ['new', 'thread', 'bot'] as const) {
  test(entry + ' keeps the failed message and retries only when clicked', async ({ page, context }) => {
    const { actions } = await mockWorkspace(page)
    const sent: Request[] = []
    const isBot = entry === 'bot'
    await page.route(isBot ? '**/mikka/api/agents**' : '**/mikka/api/rpc', async (route) => {
      const request = route.request()
      if (request.method() !== 'POST') return route.fallback()
      if (
        !isBot &&
        request.postDataJSON().action !== (entry === 'new' ? 'agents.startThread' : 'agents.replyToThread')
      )
        return route.fallback()
      sent.push(request)
      if (sent.length === 1) return route.abort('internetdisconnected')
      if (isBot)
        return route.fulfill({
          status: 409,
          json: { ok: false, code: 'threadReplaced', error: 'threadReplaced' },
        })
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result:
            entry === 'new'
              ? { threadId: id, duplicate: false }
              : { sent: true, runId: id, continued: false },
        },
      })
    })
    await page.goto('/?view=' + (entry === 'new' ? 'new' : entry + '%3A' + (isBot ? bot.id : id)))
    const input = page.getByLabel('消息', { exact: true })
    await input.fill('继续')
    await button(page, '发送').click()
    const failure = page.locator('[data-slot="send-failure"]')
    await expect(failure).toContainText('网络连接已断开')
    await expect(failure.locator('svg')).toBeVisible()
    await expect(input).toHaveValue('继续')
    if (entry === 'thread') {
      const switcher = button(page, '切换工作区')
      const warning = page.getByText('请先处理当前工作区的草稿。')
      await switcher.click()
      await page.getByRole('menuitem', { name: /研发工作区/ }).click()
      await expect(warning).toBeVisible()
      await switcher.click()
      await page.getByRole('menuitem', { name: '创建工作区' }).click()
      await page.getByLabel('工作区名称').fill('新工作区')
      await expect(warning).toHaveCount(0)
      await button(page, '创建').click()
      await expect(warning).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(input).toHaveValue('继续')
      expect(actions).not.toContain('workspace.switchWorkspace')
      expect(actions).not.toContain('workspace.createWorkspace')
    }
    const retry = failure.getByRole('button', { name: '重试', exact: true })
    await context.setOffline(true)
    await expect(retry).toBeDisabled()
    await context.setOffline(false)
    await expect(retry).toBeEnabled()
    expect(sent).toHaveLength(1)
    await retry.click()
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1].headers()['idempotency-key']).toBeTruthy()
    expect(sent[1].headers()['idempotency-key']).toEqual(sent[0].headers()['idempotency-key'])
    expect(sent[1].postDataJSON()).toEqual(sent[0].postDataJSON())
    await expect(failure).toHaveCount(0)
    if (entry === 'thread') {
      await expect(input).toHaveValue('')
      await input.fill('继续')
      await button(page, '发送').click()
      await expect.poll(() => sent.length).toBe(3)
      expect(sent[2].headers()['idempotency-key']).not.toBe(sent[1].headers()['idempotency-key'])
    }
  })
}

test('a new thread can be rate limited without losing the request', async ({ page }) => {
  await mockWorkspace(page)
  const attempts: unknown[] = []
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.startThread') return route.fallback()
    attempts.push(args)
    if (attempts.length === 1) return route.fulfill({ status: 429 })
    return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: false } } })
  })
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('校对文档')
  await button(page, '发送').click()
  const failure = page.getByRole('alert').filter({ hasText: '请求过于频繁，请稍后重试' })
  await expect(failure.locator('svg.lucide-circle-alert')).toBeVisible()
  await expect(input).not.toBeEditable()
  await expect(input).toHaveValue('校对文档')
  await page.context().setOffline(true)
  await expect(button(page, '重试创建')).toBeDisabled()
  await page.context().setOffline(false)
  await button(page, '重试创建').click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  expect(attempts).toHaveLength(2)
  expect(attempts[0]).toEqual([
    expect.objectContaining({ requestId: expect.any(String), message: '校对文档' }),
  ])
  expect(attempts[1]).toEqual(attempts[0])
})

test('a new thread retries the same Eve request and never dispatches a task', async ({ page }) => {
  const { actions } = await mockWorkspace(page)
  const attempts: unknown[] = []
  const keys: string[] = []
  let dispatches = 0
  await page.route('**/mikka/api/agents**', (route) => {
    dispatches++
    return route.abort()
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.startThread') return route.fallback()
    attempts.push(args)
    keys.push(route.request().headers()['idempotency-key'])
    if (attempts.length <= 2) {
      expect(args[0].machine).toBeUndefined()
      return route.fulfill({
        status: 400,
        json: { version: 1, ok: false, error: { code: 'executionAccountUnavailable' } },
      })
    }
    if (attempts.length === 3) return route.abort()
    if (attempts.length === 4) return route.fulfill({ status: 429 })
    return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: true } } })
  })
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('  校对文档  ')
  await button(page, '发送').click()
  await expect(page.getByText('执行账号不可用')).toBeVisible()
  await button(page, '发送').click()
  await expect.poll(() => attempts.length).toBe(2)
  await expect(page.getByText('执行账号不可用')).toBeVisible()
  expect(attempts[1]).toEqual(attempts[0])
  await expect(page.getByLabel('执行机器')).toHaveCount(0)
  await expect(page.getByLabel('设备 Agent')).toHaveCount(0)
  await expect(page.locator('[data-slot="composer"] [data-provider="codex"]')).toHaveCount(0)
  await page.getByLabel('选择模型').click()
  await expect(page.getByRole('option', { name: '云端模型' })).toHaveCount(0)
  await page.getByRole('option', { name: '本地模型' }).click()
  await page.getByLabel('推理强度').click()
  await page.getByRole('option', { name: '高', exact: true }).click()
  await button(page, '发送').click()
  const failure = page.locator('[data-slot="send-failure"]')
  await expect(failure).toContainText('网络连接已断开')
  await expect(failure.getByRole('button', { name: '重试', exact: true })).toBeEnabled()
  await expect(input).not.toBeEditable()
  await button(page, '线程').click()
  await expect(page).toHaveURL(new RegExp('view=threads&factory=' + bot.id))
  expect(attempts).toHaveLength(3)
  await page.goBack()
  await button(page, '重试创建').click()
  await expect(page.getByText('请求过于频繁，请稍后重试')).toBeVisible()
  await expect(input).not.toBeEditable()
  await button(page, '重试创建').click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  expect(attempts).toHaveLength(5)
  expect(keys[0]).toBeTruthy()
  expect(keys[2]).not.toBe(keys[0])
  expect(keys).toEqual([keys[0], keys[0], keys[2], keys[2], keys[2]])
  expect(attempts[2]).toEqual([
    {
      message: '校对文档',
      botId: bot.id,
      expectedOwnerId: user,
      expectedWorkspaceId: workspace.id,
      requestId: expect.any(String),
      foremanModel: { id: 'local-model', effort: 'high' },
    },
  ])
  expect(attempts[3]).toEqual(attempts[2])
  expect(attempts[4]).toEqual(attempts[2])
  expect(dispatches).toBe(0)
  expect(actions).not.toContain('issues.getDispatchedTaskReceipt')
})

test('a new thread binds its only matching factory and sends once without asking for a mode or task', async ({
  page,
}) => {
  const repositoryKeys = ['v2/github.com/team/api', 'v2/github.com/team/web']
  const { actions } = await mockWorkspace(page, true, undefined, {
    withExtraBot: true,
    repositoryKeys,
    configuredRepositoryKeys: [...repositoryKeys, 'v2/github.com/team/docs'],
  })
  const { promise: pending, resolve: complete } = deferred()
  const starts: Request[] = []
  const dispatches: Request[] = []
  await page.route('**/mikka/api/agents**', (route) => {
    dispatches.push(route.request())
    return route.abort()
  })
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'bots.listBotsForWorkspace')
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: [{ ...bot, environmentId: '00000000-0000-4000-8000-000000000090' }],
        },
      })
    if (action !== 'agents.startThread') return route.fallback()
    starts.push(route.request())
    await pending
    return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: false } } })
  })
  await page.goto('/?view=environments')
  await expect(
    page
      .locator('[data-slot="environment-card"]')
      .filter({ hasText: '生产构建环境' })
      .getByRole('button', { name: '新建线程' }),
  ).toHaveCount(0)
  await page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }).click()
  const composer = page.locator('[data-slot="composer"]')
  const input = composer.getByLabel('消息', { exact: true })
  await expect(input).toBeEditable()
  await expect(page.getByLabel('创建方式')).toHaveCount(0)
  await expect(composer.getByText(/独立线程|同时创建任务/)).toHaveCount(0)
  await expect(composer.locator('[data-slot="composer-shortcut-hint"], .composer-examples')).toHaveCount(0)
  await expect(composer.getByLabel('环境', { exact: true })).toHaveCount(0)
  await expect(composer.getByRole('button', { name: '仓库 · 2 个仓库' })).toBeVisible()
  const tabs = page.locator('[data-slot="workspace-tab"]')
  const draftCount = await tabs.count()
  await input.fill('  核对构建状态  ')
  const send = button(page, '发送')
  await expect(send).toBeEnabled()
  await expect(send).toHaveAttribute('aria-keyshortcuts', 'Enter')
  await input.press('Enter')
  await input.press('Enter')
  await expect(send).toBeDisabled()
  await expect(input).not.toBeEditable()
  await expect.poll(() => starts.length).toBe(1)
  complete()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await expect(tabs).toHaveCount(draftCount)
  await expect(tabs.filter({ hasText: '新建线程' })).toHaveCount(0)
  expect(starts).toHaveLength(1)
  const requestId = starts[0].headers()['idempotency-key']
  expect(requestId).toBeTruthy()
  expect(starts[0].postDataJSON().args).toEqual([
    {
      expectedOwnerId: user,
      expectedWorkspaceId: workspace.id,
      requestId,
      message: '核对构建状态',
      botId: bot.id,
      foremanModel: { id: deepSeekModel.id },
      environmentId: '00000000-0000-4000-8000-000000000090',
      repositoryKeys,
    },
  ])
  expect(dispatches).toEqual([])
  expect(actions).not.toContain('issues.createTaskOnly')
  expect(actions).not.toContain('issues.getDispatchedTaskReceipt')
})

test('new chat narrows the Factory repositories by keyboard and requires a primary for a PR', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const repositoryKeys = ['v2/github.com/team/api', 'v2/github.com/team/web']
  await mockWorkspace(page, true, undefined, {
    withExtraBot: true,
    repositoryKeys: [repositoryKeys[0]],
    configuredRepositoryKeys: repositoryKeys,
  })
  await page.goto('/?view=new')
  const composer = page.locator('[data-slot="composer"]')
  await composer.getByLabel('消息', { exact: true }).fill('同步接口')
  const trigger = composer.getByRole('button', { name: /^仓库 · / })
  await expect(trigger).toHaveText('team/api')
  await trigger.press('Enter')
  const api = page.getByRole('menuitemcheckbox', { name: 'team/api', exact: true })
  const web = page.getByRole('menuitemcheckbox', { name: 'team/web', exact: true })
  await expect(api).toBeChecked()
  await expect(web).not.toBeChecked()
  await web.press('Space')
  await expect(web).toBeChecked()
  await api.press('Space')
  await expect(trigger).toHaveText('team/web')
  await expect(web).toBeDisabled()
  await api.press('Space')
  await expect(trigger).toHaveText('2 个仓库')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await composer.getByLabel('交付方式').click()
  await page.getByRole('option', { name: '创建 PR', exact: true }).click()
  await expect(button(page, '发送')).toBeDisabled()
  await expect(page.getByText('请选择主仓库。')).toBeVisible()
  await trigger.click()
  await page.getByRole('menuitem', { name: '主仓库', exact: true }).press('ArrowRight')
  await page.getByRole('menuitemradio', { name: 'team/web', exact: true }).click()
  await expect(button(page, '发送')).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const start = page.waitForRequest(
    (request) =>
      request.url().endsWith('/mikka/api/rpc') && request.postDataJSON().action === 'agents.startThread',
  )
  await button(page, '发送').click()
  expect((await start).postDataJSON().args[0]).toMatchObject({
    repositoryKeys,
    repositoryKey: repositoryKeys[1],
    delivery: 'pull_request',
  })
})

test('new chat leaves a demand-only repository out until selected and allows clearing it', async ({
  page,
}) => {
  await mockWorkspace(page, true, undefined, {
    withExtraBot: true,
    repositoryKeys: [],
    configuredRepositoryKeys: ['v2/github.com/team/docs'],
  })
  await page.goto('/?view=new')
  const composer = page.locator('[data-slot="composer"]')
  await composer.getByLabel('消息', { exact: true }).fill('核对说明')
  const trigger = composer.getByRole('button', { name: /^仓库 · / })
  await expect(trigger).toHaveText('0 个仓库')
  await trigger.click()
  const docs = page.getByRole('menuitemcheckbox', { name: 'team/docs', exact: true })
  await docs.click()
  await expect(trigger).toHaveText('team/docs')
  await docs.click()
  await expect(trigger).toHaveText('0 个仓库')
  await page.keyboard.press('Escape')
  const start = page.waitForRequest(
    (request) =>
      request.url().endsWith('/mikka/api/rpc') && request.postDataJSON().action === 'agents.startThread',
  )
  await button(page, '发送').click()
  const input = (await start).postDataJSON().args[0]
  expect(input).not.toHaveProperty('repositoryKeys')
  expect(input).not.toHaveProperty('repositoryKey')
})

test('switching factory resets narrowed multi-repo selection and primary repository cleanly', async ({
  page,
}) => {
  const repositoryKeys = ['v2/github.com/team/api', 'v2/github.com/team/web']
  const firstEnvId = '00000000-0000-4000-8000-000000000090'
  const secondEnvId = '00000000-0000-4000-8000-000000000099'
  const secondBotId = '00000000-0000-4000-8000-000000000077'
  const secondRepo = 'v2/github.com/team/mobile'
  await mockWorkspace(page, true, undefined, {
    withExtraBot: true,
    repositoryKeys: [repositoryKeys[0]],
    configuredRepositoryKeys: repositoryKeys,
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'bots.listBotEnvironments')
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            environments: [
              {
                id: firstEnvId,
                name: '生产构建环境',
                repositoryKeys: [repositoryKeys[0]],
                configuredRepositoryKeys: repositoryKeys,
              },
              {
                id: secondEnvId,
                name: '预发构建环境',
                repositoryKeys: [secondRepo],
                configuredRepositoryKeys: [secondRepo],
              },
            ],
          },
        },
      })
    if (action !== 'bots.listBotsForWorkspace') return route.fallback()
    return route.fulfill({
      json: {
        version: 1,
        ok: true,
        result: [
          { ...bot, environmentId: firstEnvId },
          {
            ...bot,
            id: secondBotId,
            name: '发布检查 Bot',
            factoryName: '发布检查 Bot',
            environmentId: secondEnvId,
            coordinator: false,
          },
        ],
      },
    })
  })
  await page.goto('/?view=new')
  const composer = page.locator('[data-slot="composer"]')
  await composer.getByLabel('消息', { exact: true }).fill('切换工厂检查')
  const trigger = composer.getByRole('button', { name: /^仓库 · / })
  await trigger.click()
  await page.getByRole('menuitemcheckbox', { name: 'team/web', exact: true }).click()
  await page.getByRole('menuitem', { name: '主仓库', exact: true }).press('ArrowRight')
  await page.getByRole('menuitemradio', { name: 'team/web', exact: true }).click()
  await expect(trigger).toHaveText('2 个仓库')
  await composer.getByRole('combobox', { name: '选择工厂', exact: true }).click()
  await page.getByRole('option', { name: '发布检查 Bot', exact: true }).click()
  await expect(composer.getByRole('combobox', { name: '仓库', exact: true })).toHaveText('team/mobile')
  const start = page.waitForRequest(
    (request) =>
      request.url().endsWith('/mikka/api/rpc') && request.postDataJSON().action === 'agents.startThread',
  )
  await button(page, '发送').click()
  const input = (await start).postDataJSON().args[0]
  expect(input).toMatchObject({
    botId: secondBotId,
    environmentId: secondEnvId,
    repositoryKeys: [secondRepo],
  })
  expect(input).not.toHaveProperty('repositoryKey')
})

test('the task directory has no secondary launch UI and cannot dispatch as the default Bot', async ({
  page,
}) => {
  const { actions } = await mockWorkspace(page)
  const submissions: Request[] = []
  await page.route('**/mikka/api/agents**', (route) => {
    submissions.push(route.request())
    return route.abort()
  })
  await page.goto('/?view=tasks')
  const tasks = page.locator('[data-slot="tasks-page"]')
  await expect(tasks.getByRole('heading', { name: '任务', exact: true })).toBeVisible()
  await expect(tasks.getByRole('button', { name: /新建任务|创建并派发/ })).toHaveCount(0)
  await expect(tasks.locator('[data-slot="composer"]')).toHaveCount(0)
  await expect(page.locator('.workspace-nav').getByRole('button', { name: 'Bot', exact: true })).toBeVisible()
  await expect(
    page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }),
  ).toHaveCount(1)
  await expect(page.getByRole('button', { name: /开始新线程|新建标签页/ })).toHaveCount(0)
  expect(submissions).toHaveLength(0)
  expect(actions).not.toContain('issues.createTaskOnly')
  expect(actions).not.toContain('agents.startThread')
})

for (const [label, delivery, needsSpec] of [
  ['创建 PR', 'pull_request', false],
  ['创建 PR', 'pull_request', true],
  ['只给方案或报告', 'report', false],
  ['自动', undefined, true],
] as const) {
  test(
    'new chat dispatches ' +
      delivery +
      (needsSpec ? ' after approval' : '') +
      ' in place and reuses a single request after disconnect',
    async ({ page }) => {
      const { actions } = await mockWorkspace(page, true, undefined, {
        withExtraBot: true,
        configuredRepositoryKeys: ['v2/github.com/aspectly-labs/mikka-frontend'],
      })
      const environmentId = '00000000-0000-4000-8000-000000000090'
      const launches: Request[] = []
      const additional = '00000000-0000-4000-8000-000000000091'
      await page.route('**/mikka/api/rpc', (route) => {
        const { action } = route.request().postDataJSON()
        if (action === 'bots.listBotsForWorkspace')
          return route.fulfill({
            json: {
              version: 1,
              ok: true,
              result: [
                bot,
                {
                  ...bot,
                  id: additional,
                  name: '公共网站',
                  factoryName: '公共网站',
                  environmentId,
                  coordinator: false,
                },
              ],
            },
          })
        if (action !== 'agents.startThread') return route.fallback()
        launches.push(route.request())
        if (launches.length === 1) return route.abort()
        return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: true } } })
      })
      await page.goto('/?view=bot%3A' + additional)
      const nav = page.locator('.workspace-nav')
      await nav.getByRole('button', { name: '新建线程', exact: true }).click()
      const composer = page.locator('[data-slot="composer"]')
      await expect(composer.getByRole('combobox', { name: '选择工厂', exact: true })).toHaveText('公共网站')
      await expect(page.getByText(/去工厂对话|在工厂对话中发起|回答和文件会/)).toHaveCount(0)
      await composer.getByLabel('交付方式').click()
      await page.getByRole('option', { name: label, exact: true }).click()
      if (needsSpec) await composer.getByRole('button', { name: '先确认计划' }).click()
      if (delivery === 'report')
        await expect(composer.getByRole('button', { name: '先确认计划' })).toHaveCount(0)
      await composer.getByLabel('消息', { exact: true }).fill('生成文档页面')
      const factory = composer.getByRole('combobox', { name: '选择工厂', exact: true })
      await factory.click()
      await page.getByRole('option', { name: workspace.name, exact: true }).click()
      await expect(composer.getByLabel('交付方式')).toHaveText(label)
      if (needsSpec)
        await expect(composer.getByRole('button', { name: '先确认计划' })).toHaveAttribute(
          'aria-pressed',
          'true',
        )
      await expect(button(page, '发送')).toBeDisabled()
      await expect(page.getByText('请选择已连接仓库的工厂。')).toBeVisible()
      await expect(composer.getByRole('combobox', { name: '仓库', exact: true })).toBeDisabled()
      await factory.click()
      await page.getByRole('option', { name: '公共网站', exact: true }).click()
      await expect(page.getByText('请选择这项任务使用的仓库。')).toBeVisible()
      await expect(button(page, '发送')).toBeDisabled()
      await composer.getByRole('combobox', { name: '仓库', exact: true }).click()
      await page.getByRole('option', { name: 'aspectly-labs/mikka-frontend' }).click()
      const draft = page.url()
      await button(page, '发送').click()
      const failure = composer.locator('[data-slot="send-failure"]')
      await expect(failure).toContainText('网络连接已断开')
      await expect(composer.getByRole('combobox', { name: '选择工厂', exact: true })).toBeDisabled()
      await failure.getByRole('button', { name: '重试', exact: true }).click()
      await expect(page).toHaveURL(new RegExp('view=thread%3A' + id))
      expect(launches).toHaveLength(2)
      const submitted = launches[1].postDataJSON().args[0]
      expect(submitted.machine).toBeUndefined()
      expect(submitted.delivery).toBe(delivery)
      expect(submitted.needsSpec ?? false).toBe(needsSpec)
      expect(launches[1].postDataJSON()).toEqual(launches[0].postDataJSON())
      expect(launches[1].postDataJSON().args[0]).toMatchObject({
        expectedOwnerId: user,
        expectedWorkspaceId: workspace.id,
        requestId: launches[0].headers()['idempotency-key'],
        message: '生成文档页面',
        environmentId,
        botId: additional,
        ...(delivery ? { delivery } : {}),
        ...(needsSpec ? { needsSpec: true } : {}),
        repositoryKey: 'v2/github.com/aspectly-labs/mikka-frontend',
        repositoryKeys: ['v2/github.com/aspectly-labs/mikka-frontend'],
      })
      await page.goBack()
      await expect(page).toHaveURL(new RegExp('view=bot%3A' + additional))
      expect(page.url()).not.toBe(draft)
      await page.goForward()
      await expect(page).toHaveURL(new RegExp('view=thread%3A' + id))
      expect(actions).not.toContain('issues.createTaskOnly')
      expect(launches).toHaveLength(2)
    },
  )
}

test('background admission replaces only its own draft without stealing focus or duplicating a thread', async ({
  page,
}) => {
  await mockWorkspace(page)
  const pending = deferred()
  const launches: Request[] = []
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action } = route.request().postDataJSON()
    if (action !== 'agents.startThread') return route.fallback()
    launches.push(route.request())
    await pending.promise
    return route.fulfill({ json: { version: 1, ok: true, result: { threadId: id, duplicate: false } } })
  })
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('独立处理文档')
  await button(page, '发送').click()
  await expect.poll(() => launches.length).toBe(1)
  await page.locator('.workspace-nav').getByRole('button', { name: 'Bot', exact: true }).click()
  await input.fill('另外一个问题')
  const tabs = page.locator('[data-slot="workspace-tab-bar"]')
  await expect(tabs.getByRole('button', { name: '独立处理文档', exact: true })).toBeVisible()
  pending.resolve()
  await expect(tabs.getByRole('button', { name: '独立处理文档', exact: true })).toHaveCount(0)
  await expect(input).toHaveValue('另外一个问题')
  await page.goBack()
  await expect(page).toHaveURL(new RegExp('view=thread%3A' + id))
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await expect(tabs.locator('[data-slot="workspace-tab"]')).toHaveCount(2)
  expect(launches).toHaveLength(1)
})

test('the sidebar and default thread directory share one live refresh', async ({ page }) => {
  const { promise: ticketReady, resolve: connect } = deferred()
  const { sockets } = await mockWorkspace(page, true, undefined, { ticketReady })
  const sidebar = page.getByRole('navigation', { name: '工作区', exact: true })
  const directory = page.locator('[data-slot="directory"]')
  let reads = 0
  let title = '文档草稿'
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'task-runs.listConversations') return route.fallback()
    reads++
    const row = { kind: 'run', id: directoryId, threadId: id, botId: bot.id, state: 'idle', unread: false }
    const items = [{ ...row, title: args[0].search === '发布' ? '发布说明' : title }]
    return route.fulfill({ json: { version: 1, ok: true, result: { items, cursor: null } } })
  })
  async function expectBoth() {
    await expect(sidebar.getByText(title, { exact: true })).toBeVisible()
    await expect(directory.getByText(title, { exact: true })).toBeVisible()
  }
  await page.goto('/?view=threads')
  await expectBoth()
  title = '文档初审'
  connect()
  await expect.poll(() => sockets.size).toBe(1)
  await expectBoth()

  const before = reads
  title = '文档终审'
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread_list', id: workspace.id, rev: 1 }))
  await expectBoth()
  expect(reads - before).toBe(1)

  await directory.getByRole('searchbox').fill('发布')
  await expect(directory.getByText('发布说明')).toBeVisible()
  await expect(sidebar.getByText(title)).toBeVisible()
})

test('task list reads only when a live revision is missing from a loaded page', async ({ page }) => {
  const { sockets } = await mockWorkspace(page, true, undefined, { startInTeam: true })
  const team = teamWorkspace.id
  let reads = 0,
    stateReads = 0,
    revision = 1
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'issue-states.getIssueStates') {
      stateReads++
      return route.fulfill({ json: { version: 1, ok: true, result: { states: [] } } })
    }
    if (action !== 'issues.listWorkspaceTaskPage') return route.fallback()
    reads++
    const second = !!args[0].after
    const task = {
      id: second ? directoryId : id,
      title: second ? '后页' : '首页',
      status: 'todo',
      issuedIdentifier: null,
      stateId: null,
      revision: 1,
      canSteer: true,
    }
    const result = {
      workspaceId: team,
      reset: false,
      items: [task],
      next: second ? null : { id, updatedAt: '2026-01-01T00:00:00Z' },
      live: {
        revisions: { ['issue_list:' + workspace.id]: 2, ['issue_list:' + team]: second ? 2 : revision },
      },
    }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/?view=tasks')
  await expect.poll(() => sockets.size).toBe(2)
  await button(page, '加载更多').click()
  await expect(page.getByRole('button', { name: /后页/ }).first()).toBeVisible()
  const loaded = reads
  async function push(id: string, rev: number) {
    const before = stateReads
    for (const socket of sockets) socket.send(JSON.stringify({ kind: 'issue_list', id, rev }))
    // The independent states query always refreshes and proves the batch was processed.
    await expect.poll(() => stateReads).toBeGreaterThan(before)
  }
  await push(workspace.id, 1)
  expect(reads).toBe(loaded)
  revision = 2
  await push(team, 2)
  await expect.poll(() => reads).toBe(loaded + 2)
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'issue_list', id: team, rev: 2 }))
  await push(workspace.id, 2)
  expect(reads).toBe(loaded + 2)
})

test('task details open by keyboard independently of the status picker', async ({ page }) => {
  await mockWorkspace(page)
  const task = {
    id,
    title: '检查导航',
    status: 'todo',
    issuedIdentifier: 'DEV-12',
    stateId: directoryId,
    revision: 1,
    canSteer: true,
  }
  const detailIds: string[] = []
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    const results: Record<string, unknown> = {
      'issues.listWorkspaceTaskPage': { workspaceId: workspace.id, reset: false, next: null, items: [task] },
      'issue-states.getIssueStates': {
        states: [{ id: directoryId, name: '待办', category: 'todo', isDefault: true }],
      },
      'issues.getIssue': {
        issue: {
          ...task,
          botIds: [bot.id],
          metadata: { assignee: bot, delegate: null },
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '确认快捷键' }] }],
          },
        },
      },
    }
    if (!(action in results)) return route.fallback()
    if (action === 'issues.getIssue') detailIds.push(args[0])
    return route.fulfill({ json: { version: 1, ok: true, result: results[action] } })
  })
  await page.goto('/?view=tasks')
  const title = page.getByRole('button', { name: /DEV-12\s*检查导航/ })
  await title.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('确认快捷键')
  await expect(dialog.getByText('未关联工厂', { exact: true })).toBeVisible()
  const properties = dialog.locator('[data-slot="task-properties"]')
  await expect(properties.getByText('负责人', { exact: true })).toBeVisible()
  await expect(properties.getByText(bot.name, { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByLabel('任务状态 检查导航').click()
  await expect(page.getByRole('option', { name: '待办' })).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(detailIds).toEqual([id])
})

test('command search pages tasks and threads independently and opens an unlisted task', async ({ page }) => {
  await mockWorkspace(page)
  const task = {
    id,
    title: '远程任务',
    status: 'todo',
    issuedIdentifier: 'DEV-93',
    stateId: directoryId,
    revision: 1,
    canSteer: true,
  }
  const cursor = { id: directoryId, kind: 'chat', at: new Date().toISOString(), pinned: false }
  const reads: (string | null)[] = []
  await page.route('**/mikka/api/search?*', (route) => {
    const params = new URL(route.request().url()).searchParams
    expect(params.get('source')).toBe('tasks')
    expect(params.get('workspaceId')).toBe(workspace.id)
    expect(params.get('q')).toBe('DEV-93')
    expect(params.get('botId')).toBe(bot.id)
    const next = params.get('cursor')
    reads.push(next)
    const hit = {
      type: 'task',
      title: task.title,
      id,
      identifier: task.issuedIdentifier,
      timestamp: cursor.at,
      status: 'todo',
      priority: 'normal',
    }
    return route.fulfill({
      json: {
        source: 'tasks',
        items: [next ? hit : { ...hit, id: directoryId, title: '另一任务' }],
        nextCursor: next ? null : 'next_1',
      },
    })
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    const reply = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
    if (action === 'task-runs.listConversations' && args[0].search === 'DEV-93') {
      expect(args[0].botId).toBe(bot.id)
      if (!args[0].cursor)
        return reply({
          items: [{ kind: 'chat', id: directoryId, title: '会话', state: 'idle', unread: false }],
          cursor,
        })
      expect(args[0].cursor).toEqual(cursor)
      return reply({
        items: [
          { kind: 'run', id: directoryId, threadId: id, title: '关联工作线程', state: 'idle', unread: false },
        ],
        cursor: null,
      })
    }
    if (action === 'issues.listWorkspaceTaskPage')
      return reply({ workspaceId: workspace.id, reset: false, next: null, items: [] })
    if (action === 'issue-states.getIssueStates')
      return reply({ states: [{ id: directoryId, name: '待办', category: 'todo', isDefault: true }] })
    if (action === 'issues.getIssue') {
      expect(args).toEqual([id])
      return reply({
        issue: {
          ...task,
          botIds: [bot.id],
          metadata: { assignee: bot, delegate: null },
          content: {
            type: 'doc',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '任务搜索成功' }] }],
          },
        },
      })
    }
    return route.fallback()
  })
  await page.goto('/')
  await button(page, '命令面板').click()
  const box = page.getByRole('combobox', { name: '搜索命令与页面' })
  await box.fill(' DEV-93 ')
  await button(page, '加载更多线程').click()
  await expect(page.getByRole('option', { name: /关联工作线程/ })).toBeVisible()
  await button(page, '加载更多任务').click()
  await page.getByRole('option', { name: /远程任务/ }).click()
  await expect(page).toHaveURL(new RegExp('issue=' + id))
  await expect(page).toHaveURL(new RegExp('factory=' + bot.id))
  await expect(page.getByRole('dialog')).toContainText('任务搜索成功')
  expect(reads).toEqual([null, 'next_1'])
})

test('command search isolates late results, denied pages and workspace changes', async ({ page }) => {
  await mockWorkspace(page)
  const { promise: held, resolve: resume } = deferred()
  const scopes: string[] = []
  await page.route('**/mikka/api/search?*', async (route) => {
    const params = new URL(route.request().url()).searchParams
    const q = params.get('q')
    const scope = params.get('workspaceId')!
    scopes.push(scope)
    if (q === '旧') await held
    if (params.has('cursor')) return route.fulfill({ status: 403, json: { error: 'searchAccessDenied' } })
    const title = q === '旧' ? '旧结果' : scope === workspace.id ? '个人任务' : '团队任务'
    const hit = {
      type: 'task',
      id,
      title,
      identifier: null,
      timestamp: new Date().toISOString(),
      status: 'todo',
      priority: 'normal',
    }
    return route.fulfill({
      json: { source: 'tasks', items: q === '空空' ? [] : [hit], nextCursor: q === '7' ? 'second' : null },
    })
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'task-runs.listConversations' || !args[0].search) return route.fallback()
    return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
  })
  await page.goto('/')
  const box = page.getByRole('combobox', { name: '搜索命令与页面' })
  await button(page, '命令面板').click()
  await box.fill('旧')
  await expect.poll(() => scopes.length).toBe(1)
  await box.fill('7')
  const personal = page.getByRole('option', { name: /个人任务/ })
  await expect(personal).toBeVisible()
  resume()
  await button(page, '加载更多任务').click()
  await expect(page.getByText('没有此工作区的访问权限')).toBeVisible()
  await expect(personal).toHaveCount(0)
  await expect(page.getByText('旧结果')).toHaveCount(0)
  await box.fill('空空')
  await expect(page.getByText('未找到匹配的命令、任务或线程')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(box).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(box).toHaveCount(0)
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(button(page, '切换工作区')).toHaveAttribute('title', '研发工作区')
  await button(page, '命令面板').click()
  await box.fill('7')
  await expect(page.getByRole('option', { name: /团队任务/ })).toBeVisible()
  await expect(personal).toHaveCount(0)
  expect(scopes.at(-1)).toBe(teamWorkspace.id)
})

const manualSchedule = {
  id,
  version: 1,
  owner_id: user,
  status: 'active',
  next_at: null,
  definition: { title: '周报', timezone: 'UTC', timing: { kind: 'manual' } },
}

test.describe('Automation Factory binding', () => {
  test.use({ locale: 'en-US' })
  const firstEnv = { id: crypto.randomUUID(), name: 'Main checkout', repositoryKeys: [] }
  const secondEnv = { id: crypto.randomUUID(), name: 'Review checkout', repositoryKeys: [] }
  const first = { ...bot, environmentId: firstEnv.id }
  const second = { id: crypto.randomUUID(), name: 'Reviewer', factoryName: 'QA', environmentId: secondEnv.id }

  async function setup(page: Page) {
    const { sockets } = await mockWorkspace(page)
    const requests: Request[] = []
    const state = { bots: [first, second], environments: [firstEnv, secondEnv] }
    const schedules: (typeof manualSchedule & {
      definition: { task?: { kind: string; botId?: string | null; prompt?: string } }
    })[] = []
    const filters: (string | undefined)[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      const ok = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
      if (action === 'bots.listBotsForWorkspace') return ok(state.bots)
      if (action === 'bots.listBotEnvironments') return ok({ environments: state.environments })
      if (action === 'automations.listAutomations') {
        const { botId } = args[0]
        filters.push(botId)
        return ok({
          schedules: schedules.filter((s) => !botId || s.definition.task?.botId === botId),
          nextCursor: null,
        })
      }
      if (action === 'automations.getAutomation')
        return ok({ automation: schedules.find((s) => s.id === args[0]) ?? null })
      if (action === 'automations.automationHistory') return ok({ occurrences: [] })
      if (action !== 'automations.createAutomation') return route.fallback()
      requests.push(request)
      const schedule = { ...manualSchedule, definition: args[0].definition }
      schedules.push(schedule)
      return ok({ schedule, replayed: false })
    })
    const dialog = page.locator('[data-slot="automation-create"]')
    const open = async () => {
      await button(page, 'New automation').click()
      await dialog.getByLabel('Title').fill('Nightly docs')
      await dialog.getByLabel('Instructions').fill('Review the changelog')
      await expect(dialog.getByRole('combobox', { name: 'Execution agent' })).toHaveCount(0)
    }
    const target = dialog.getByRole('combobox', { name: 'Assign to bot' })
    const env = dialog.locator('[data-slot="automation-env"]')
    const save = dialog.getByRole('button', { name: 'Create automation', exact: true })
    const refresh = async () => {
      await expect.poll(() => sockets.size).toBeGreaterThan(0)
      for (const socket of sockets) socket.send(JSON.stringify({ kind: 'bot_list', id: workspace.id }))
    }
    return { requests, state, dialog, open, target, env, save, refresh, schedules, filters }
  }

  test('list, shared automation, direct link and Back use the assignment rather than the report chat', async ({
    page,
  }) => {
    const ui = await setup(page)
    const assigned = (title: string, botId: string | null) => ({
      ...manualSchedule,
      id: crypto.randomUUID(),
      definition: {
        ...manualSchedule.definition,
        title,
        task: { kind: 'dispatch_task', botId, prompt: title },
      },
    })
    const build = assigned('Build tests', first.id)
    const review = assigned('Review changes', second.id)
    const shared = { ...assigned('Shared report', crypto.randomUUID()), owner_id: 'colleague' }
    ui.schedules.push(build, review, shared, assigned('Unassigned audit', null))
    const rows = page.locator('[data-slot="automation-row"]')
    const detail = page.locator('[data-slot="automation-detail"]')
    const home = '/?view=automations&factory=home'
    const qa = '/?view=automations&factory=' + second.id
    await page.goto(home)
    await expect(rows).toHaveCount(4)
    expect(new Set(ui.filters)).toEqual(new Set([undefined]))
    await rows.getByText('Review changes', { exact: true }).click()
    await expect(detail).toBeVisible()
    await expect(detail).toContainText('Review changes')
    await expect(page).toHaveURL(qa + '&automation=' + review.id)
    expect(ui.filters.at(-1)).toBe(second.id)
    await page.goBack()
    await expect(page).toHaveURL(home)
    await expect(detail).toHaveCount(0)
    await expect(rows).toHaveCount(4)
    await page.goto(qa + '&automation=' + build.id)
    await expect(detail).toBeVisible()
    await expect(detail).toContainText('Build tests')
    await expect(page).toHaveURL('/?view=automations&factory=' + first.id + '&automation=' + build.id)
    expect(ui.filters.at(-1)).toBe(first.id)
    await detail.getByRole('button', { name: 'Automations', exact: true }).click()
    await expect(rows).toHaveCount(1)
    await expect(rows).toContainText('Build tests')
    await page.goto(qa + '&automation=' + shared.id)
    await expect(detail).toContainText('Shared report')
    await expect(page).toHaveURL(home + '&automation=' + shared.id)
    await detail.getByRole('button', { name: 'Automations', exact: true }).click()
    await expect(rows).toHaveCount(4)
  })

  test('creates for the active second Factory and its bound environment', async ({ page }) => {
    const ui = await setup(page)
    const showNav = async () => {
      if ((page.viewportSize()?.width ?? 768) < 768) await button(page, 'Workspace navigation').click()
    }
    await page.goto('/')
    await showNav()
    await button(page, 'QA · Review checkout').click()
    await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('bot:' + second.id)
    await showNav()
    await page
      .getByRole('navigation', { name: 'Workspace', exact: true })
      .getByRole('button', { name: 'Automations', exact: true })
      .click()
    await expect.poll(() => new URL(page.url()).searchParams.get('factory')).toBe(second.id)
    await ui.open()
    await expect(ui.target).toHaveText(second.name)
    await expect(ui.env).toHaveText(secondEnv.name)
    await expect(ui.dialog.getByRole('combobox', { name: 'Environment' })).toHaveCount(0)
    await ui.save.click()
    await expect(ui.dialog).toHaveCount(0)
    const [request] = ui.requests
    expect(ui.requests).toHaveLength(1)
    const [input, scope] = request.postDataJSON().args
    expect(scope).toBe(workspace.id)
    expect(input.requestId).toBe(request.headers()['idempotency-key'])
    expect(input.definition).toEqual({
      environmentId: secondEnv.id,
      title: 'Nightly docs',
      timezone: expect.any(String),
      timing: { kind: 'manual' },
      eachRun: 'new_task',
      misfire: 'skip',
      maxLatenessMinutes: 60,
      task: { kind: 'dispatch_task', botId: second.id, prompt: 'Review the changelog' },
    })
    await expect(page.locator('[data-slot="automation-row"]')).toContainText('Nightly docs')
    expect(ui.filters.at(-1)).toBe(second.id)
  })

  test('New factory requires a current environment even when there is only one', async ({ page }) => {
    const ui = await setup(page)
    ui.state.environments = []
    await page.goto('/')
    if ((page.viewportSize()?.width ?? 768) < 768) await button(page, 'Workspace navigation').click()
    await button(page, 'New factory').click()
    const dialog = page.getByRole('dialog', { name: 'New factory' })
    const name = dialog.getByLabel('Name')
    const save = dialog.getByRole('button', { name: 'Create', exact: true })
    const picker = dialog.getByRole('combobox', { name: 'Choose environment' })
    await name.fill('Docs')
    await expect(save).toBeDisabled()
    await dialog.getByRole('button', { name: 'Create environment' }).click()
    const environment = page.getByRole('dialog', { name: 'New workspace environment' })
    await expect(environment.getByLabel('Name')).toHaveValue('')
    await environment.getByLabel('Name').fill('Scratch')
    await environment.getByRole('button', { name: 'Cancel' }).click()
    await expect(name).toHaveValue('Docs')
    ui.state.environments = [secondEnv]
    await ui.refresh()
    await expect(picker).toHaveText('Choose environment')
    await expect(save).toBeDisabled()
    await picker.click()
    await page.getByRole('option', { name: secondEnv.name }).click()
    await expect(save).toBeEnabled()
    ui.state.environments = [firstEnv]
    await ui.refresh()
    await expect(picker).toHaveText('Choose environment')
    await expect(save).toBeDisabled()
    await name.press('Enter')
    await expect(dialog).toBeVisible()
  })

  test('global Home requires a Bot choice and does not silently choose the coordinator', async ({ page }) => {
    const ui = await setup(page)
    await page.goto('/?view=automations&factory=home')
    await ui.open()
    await expect(ui.target).toHaveText('Choose factory')
    await expect(ui.save).toBeDisabled()
    await ui.target.click()
    await page.getByRole('option', { name: second.name, exact: true }).click()
    await expect(ui.env).toHaveText(secondEnv.name)
    await expect(ui.save).toBeEnabled()
    expect(ui.requests).toEqual([])
  })

  test('a deliberate Bot change updates the environment and a revoked environment blocks submit', async ({
    page,
  }) => {
    const ui = await setup(page)
    await page.goto('/?view=automations&factory=' + second.id)
    await ui.open()
    await ui.target.click()
    await page.getByRole('option', { name: first.name, exact: true }).click()
    await expect(ui.env).toHaveText(firstEnv.name)
    ui.state.environments = [secondEnv]
    await ui.refresh()
    await expect(ui.env).toHaveText('Environment unavailable')
    await expect(ui.save).toBeDisabled()
    await ui.dialog.getByLabel('Title').press('Enter')
    expect(ui.requests).toEqual([])
    ui.state.environments = [secondEnv, firstEnv]
    await ui.refresh()
    await expect(ui.env).toHaveText(firstEnv.name)
    await ui.save.click()
    await expect(ui.dialog).toHaveCount(0)
    expect(ui.requests).toHaveLength(1)
    expect(ui.requests[0].postDataJSON().args[0].definition).toMatchObject({
      environmentId: firstEnv.id,
      task: { botId: first.id },
    })
    await expect(page).toHaveURL('/?view=automations&factory=' + first.id)
    await expect(page.locator('[data-slot="automation-row"]')).toContainText('Nightly docs')
  })

  test('the same Bot moving to another environment requires an explicit choice', async ({ page }) => {
    const ui = await setup(page)
    await page.goto('/?view=automations&factory=' + second.id)
    await ui.open()
    await expect(ui.env).toHaveText(secondEnv.name)
    ui.state.bots = [first, { ...second, environmentId: firstEnv.id }]
    await ui.refresh()
    await expect(ui.dialog.getByRole('alert')).toContainText('This draft’s factory changed')
    await expect(ui.save).toBeDisabled()
    expect(ui.requests).toEqual([])
    await ui.target.click()
    await page.getByRole('option', { name: second.name, exact: true }).click()
    await expect(ui.env).toHaveText(firstEnv.name)
    await ui.save.click()
    await expect(ui.dialog).toHaveCount(0)
    expect(ui.requests).toHaveLength(1)
    expect(ui.requests[0].postDataJSON().args[0].definition).toMatchObject({
      environmentId: firstEnv.id,
      task: { botId: second.id },
    })
  })
})

test('a rejected manual run can submit the refreshed schedule version', async ({ page }) => {
  await mockWorkspace(page)
  let schedule = manualSchedule
  const attempts: { requestId: string; version: number }[] = []
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'automations.listAutomations')
      return route.fulfill({
        json: { version: 1, ok: true, result: { schedules: [schedule], nextCursor: null } },
      })
    if (action !== 'automations.runAutomationNow') return route.fallback()
    attempts.push(args[0])
    schedule = {
      ...manualSchedule,
      version: 2,
      definition: { ...manualSchedule.definition, title: '新版周报' },
    }
    const result = args[0].version === schedule.version ? { schedule } : { error: 'scheduleVersionConflict' }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/?view=automations&factory=home')
  await page.getByRole('button', { name: '更多操作 周报', exact: true }).click()
  await page.getByRole('menuitem', { name: '立即运行', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('新版周报')).toBeVisible()
  await page.getByRole('button', { name: '更多操作 新版周报', exact: true }).click()
  await page.getByRole('menuitem', { name: '立即运行', exact: true }).click()
  await expect.poll(() => attempts.map((a) => a.version)).toEqual([1, 2])
  expect(attempts[1].requestId).not.toBe(attempts[0].requestId)
  await expect(page.getByText('已请求运行')).toBeVisible()
})

test('a manual automation run retains its request across tabs and actions on other rows', async ({
  page,
}) => {
  const { sockets } = await mockWorkspace(page)
  const first = { ...manualSchedule }
  const second = { ...first, id: directoryId, definition: { ...first.definition, title: '月报' } }
  const requests: string[] = []
  const { promise: pending, resolve: release } = deferred()
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'automations.listAutomations')
      return route.fulfill({
        json: { version: 1, ok: true, result: { schedules: [first, second], nextCursor: null } },
      })
    if (action !== 'automations.runAutomationNow') return route.fallback()
    requests.push(args[0].requestId)
    if (requests.length === 1) {
      await pending
      first.version = 2
      return route.fulfill({ status: 503 })
    }
    const schedule = args[0].scheduleId === id ? first : second
    expect(args[0].version).toBe(schedule.version)
    return route.fulfill({
      json: { version: 1, ok: true, result: { schedule, replayed: schedule === first } },
    })
  })
  await page.goto('/?view=automations&factory=home')
  const firstMenu = page.getByRole('button', { name: '更多操作 周报', exact: true })
  const secondMenu = page.getByRole('button', { name: '更多操作 月报', exact: true })
  await expect(page.getByRole('cell', { name: '手动运行', exact: true })).toHaveCount(2)
  await firstMenu.click()
  await page.getByRole('menuitem', { name: '立即运行', exact: true }).click()
  await expect.poll(() => requests.length).toBe(1)
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  await nav.getByRole('button', { name: /^收件箱/ }).click()
  await nav.getByRole('button', { name: '自动化', exact: true }).click()
  await firstMenu.click()
  await expect(page.getByRole('menuitem', { name: '立即运行', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  const switcher = '**/mikka/api/workspace/switcher'
  await page.route(switcher, (route) => route.fulfill({ status: 503 }))
  await sendLive(sockets, 'workspace_settings', workspace.id)
  await expect(button(page, '重试')).toBeVisible()
  await page.unroute(switcher)
  await button(page, '重试').click()
  await firstMenu.click()
  await expect(page.getByRole('menuitem', { name: '立即运行', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  release()
  await expect(page.getByRole('alert')).toBeVisible()
  await secondMenu.click()
  await page.getByRole('menuitem', { name: '立即运行', exact: true }).click()
  await expect(page.getByText('已请求运行')).toBeVisible()
  await page.reload()
  await firstMenu.click()
  await page.getByRole('menuitem', { name: '立即运行', exact: true }).click()
  await expect.poll(() => requests.length).toBe(3)
  expect(requests[0]).toBeTruthy()
  expect(requests[1]).not.toBe(requests[0])
  expect(requests[2]).toBe(requests[0])
})

test('compact tabs keep prompt drafts accessible under their full names', async ({ page }) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=home')
  const input = page.getByLabel('消息', { exact: true })
  await button(page, '跟进线程').click()
  await expect(input).toBeFocused()
  await expect(input).toHaveValue(/汇总最近的工作线程/)
  await expect(button(page, '梳理待办')).toHaveCount(0)
  const add = {
    click: async () => {
      await button(page, '工作区导航').click()
      await page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }).click()
    },
  }
  await add.click()
  await input.fill('第一份草稿')
  await add.click()
  await button(page, '更多标签页').click()
  await expect(page.getByRole('menuitem', { name: '第一份草稿' })).toBeVisible()
  await page.getByRole('menuitem', { name: '测试工作区' }).click()
  await expect(input).toHaveValue(/汇总最近的工作线程/)
  await accessible(page)
})

test.describe('touch tab strip', () => {
  test.use({ hasTouch: true, viewport: { width: 612, height: 844 } })

  test('visible drafts retain text and hidden drafts can be opened by name', async ({ page }) => {
    await mockWorkspace(page)
    await page.goto('/?view=home')
    const strip = page.getByRole('navigation', { name: '工作区标签' })
    const input = page.getByLabel('消息', { exact: true })
    for (const name of ['检查接口', '修复构建', '审阅变更', '更新文档']) {
      await button(page, '工作区导航').tap()
      await page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }).tap()
      await input.fill(name)
    }
    const title = strip.getByText('检查接口', { exact: true })
    await expect(title).toBeVisible()
    await expect(strip.getByText('测试工作区', { exact: true })).toBeVisible()
    for (const label of [title, strip.getByText('测试工作区', { exact: true })]) {
      expect(await label.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
    }
    await button(page, '更多标签页').tap()
    await page.getByRole('menuitem', { name: '审阅变更' }).tap()
    await expect(input).toHaveValue('审阅变更')
    await page.setViewportSize({ width: 320, height: 720 })
    await button(page, '关闭 审阅变更').tap()
    await expect(input).toHaveValue('更新文档')
    await button(page, '更多标签页').tap()
    await page.getByRole('menuitem', { name: '测试工作区' }).tap()
    for (const label of [
      strip.getByText('测试工作区'),
      page.getByText('DeepSeek V4.1 Flash', { exact: true }),
    ]) {
      await expect(label).toBeVisible()
      await expect
        .poll(() => label.evaluate((node) => node.scrollWidth - node.clientWidth), {
          message: label.toString(),
        })
        .toBe(0)
    }
    await accessible(page)
  })
})

test('workspace tabs preserve drafts, order and focus only within the current window', async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/?view=home')
  await page.locator('[data-slot="factory-rail"]').getByRole('button', { name: '设置' }).click()
  const strip = page.getByRole('navigation', { name: '工作区标签' })
  const tab = (name: string) => strip.getByRole('button', { name, exact: true })
  const editor = page.getByLabel('消息', { exact: true })
  await tab('测试工作区').click()
  await tab('测试工作区').hover()
  await expect(tab('测试工作区')).not.toHaveAttribute('title')
  await expect(tab('关闭 测试工作区')).toBeVisible()
  await page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }).click()
  await editor.fill('第一份草稿')
  await page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true }).click()
  await expect(editor).toHaveValue('')
  await editor.fill('第二份草稿')
  await tab('第一份草稿').click()
  await expect(editor).toHaveValue('第一份草稿')
  await tab('第一份草稿').press('Shift+ArrowLeft')
  await tab('第一份草稿').press('ArrowRight')
  await expect(tab('设置')).toBeFocused()
  await tab('设置').press('Delete')
  await expect(tab('第二份草稿')).toBeFocused()
  await expect(editor).toHaveValue('第二份草稿')
  await tab('第一份草稿').click({ button: 'middle' })
  await expect(tab('第一份草稿')).toHaveCount(0)
  await tab('测试工作区').dragTo(tab('第二份草稿'))
  await expect(tab('第二份草稿')).toHaveAttribute('aria-current', 'page')
  await tab('测试工作区').click()
  await expect(strip.getByRole('button').first()).toHaveAccessibleName('第二份草稿')
  await expect(tab('测试工作区')).toHaveAttribute('aria-current', 'page')
  await tab('测试工作区').click({ button: 'right' })
  await page.getByRole('menuitem', { name: '关闭其他标签页' }).click()
  await expect(strip.getByRole('button')).toHaveCount(1)
  await expect(tab('测试工作区')).toBeFocused()
  await tab('测试工作区').press('Shift+F10')
  await page.getByRole('menuitem', { name: '重新打开关闭的标签页' }).click()
  await expect(tab('第二份草稿')).toHaveAttribute('aria-current', 'page')
  await expect(editor).toHaveValue('第二份草稿')
  const copy = await page.context().newPage()
  await mockWorkspace(copy)
  await copy.goto(page.url())
  await expect(copy.locator('[data-slot="workspace-tab"]')).toHaveCount(1)
  await expect(copy.getByLabel('消息', { exact: true })).toHaveValue('')
  await copy.close()
  await expect(editor).toHaveValue('第二份草稿')
  await page.reload()
  await expect(strip.locator('[data-slot="workspace-tab"]')).toHaveCount(1)
  await expect(tab('新建线程')).toHaveAttribute('aria-current', 'page')
  await expect(editor).toHaveValue('')
  await expect(tab('测试工作区')).toHaveCount(0)
  await accessible(page)
})

test('overflow holds only hidden tabs and keeps the selected tab visible after resizing', async ({
  page,
}) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 800, height: 820 })
  await page.goto('/?view=home')
  const strip = page.getByRole('navigation', { name: '工作区标签' })
  const add = page.locator('.workspace-nav').getByRole('button', { name: '新建线程', exact: true })
  const overflow = strip.getByRole('button', { name: '更多标签页' })
  await expect(overflow).toHaveCount(0)
  for (let i = 0; i < 12; i++) {
    await add.click()
    await page.getByLabel('消息', { exact: true }).fill('草稿 ' + i)
  }
  await expect(strip.getByRole('button', { name: '草稿 11', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await overflow.click()
  await expect(page.getByRole('menuitem', { name: '草稿 11', exact: true })).toHaveCount(0)
  await page.getByRole('menuitem', { name: '草稿 10', exact: true }).click()
  await expect(page.getByLabel('消息', { exact: true })).toHaveValue('草稿 10')
  await expect(strip.getByRole('button', { name: '草稿 10', exact: true })).toBeFocused()
  await strip.getByRole('button', { name: '测试工作区', exact: true }).press('Shift+End')
  await expect(strip.getByRole('button', { name: '测试工作区', exact: true })).toHaveCount(0)
  await expect(strip.getByRole('button', { name: '草稿 10', exact: true })).toBeFocused()
  expect(await strip.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0)
  await page.setViewportSize({ width: 1440, height: 820 })
  await expect(overflow).toHaveCount(0)
  await accessible(page)
})

test('brand marks identify integrations in light and dark mode', async ({ page }) => {
  await mockWorkspace(page, true, undefined, { linearEnabled: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/settings?section=integrations')
  await page.locator('[data-slot="integrations-directory"]').waitFor()
  const cards = page.locator('[data-slot="integration-card"]')
  await Promise.all(
    ['GitHub', 'Linear', 'Slack'].map((name) => {
      const heading = page.getByRole('heading', { name, exact: true })
      return expectBrand(cards.filter({ has: heading }), name.toLowerCase())
    }),
  )
  const github = cards.locator('[data-provider="github"]')
  await expect(github).toHaveCSS('filter', 'none')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(github).toHaveCSS('filter', 'invert(1)')
  await expect(cards.locator('[data-provider="slack"]')).toHaveCSS('filter', 'none')
  await accessible(page)
})

test('brand marks distinguish execution agent, API key and actual cloud availability', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'model-order.getModelOrder') return route.fallback()
    const key = {
      provider: 'deepseek',
      model: 'deepseek-v4',
      harness: 'claude_code',
      source: { kind: 'api_key', keyId: crypto.randomUUID() },
    }
    const result = {
      preferredHarness: 'claude_code',
      defaultEffort: 'medium',
      location: 'cloud',
      cloudReady: false,
      entries: [{ ...key, id: 'key', block: null }],
      candidates: [{ ...key, name: 'DeepSeek' }],
      cloudModels: { key: 'ready' },
    }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/settings?section=models')
  await page.locator('[data-slot="subscription-providers-grid"]').waitFor()
  const providers = page.locator('[data-slot="subscription-provider-card"]')
  const group = page.locator('[data-slot="provider-model-card"]')
  await group.scrollIntoViewIfNeeded()
  await Promise.all([
    expectBrand(providers, 'claude'),
    expectBrand(providers, 'codex'),
    expectBrand(group, 'claude_code'),
    expectBrand(group, 'deepseek'),
  ])
  await expect(group).toContainText('API 密钥')
  await expect(group).toContainText('本地设备')
  await expect(group).not.toContainText(/已连个人订阅|云端可用|云端额度路由/)
})

test.describe('Model account identity', () => {
  test.use({ locale: 'en-US' })

  test('model search keeps saved and available accounts distinct through disconnect confirmation', async ({
    page,
  }) => {
    await mockWorkspace(page)
    let connections = ['1', '2'].map((digit) => ({
      id: '00000000-0000-4000-8000-000' + digit + '12345678',
      provider: 'codex',
      account: 'studio@example.test',
      state: 'connected',
      paused: false,
      revision: Number(digit),
    }))
    const selected = connections[1]
    const removed: unknown[] = []
    await page.route('**/mikka/api/subscriptions**', (route) => {
      if (route.request().method() === 'POST') {
        const input = route.request().postDataJSON()
        removed.push(input)
        connections = connections.filter((c) => c.id !== input.connectionId)
        return route.fulfill({ json: { id: input.connectionId, removed: true } })
      }
      return route.fulfill({
        json: { enabled: true, providers: [{ provider: 'codex', available: true }], connections },
      })
    })
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'model-order.getModelOrder') return route.fallback()
      const candidates = connections.map((c) => ({
        model: 'gpt-5',
        name: 'GPT-5',
        harness: 'codex',
        provider: 'codex',
        source: { kind: 'subscription', connectionId: c.id },
        accountLabel: c.account,
      }))
      const result = {
        location: 'local',
        preferredHarness: 'codex',
        defaultEffort: 'medium',
        cloudReady: false,
        cloudModels: {},
        candidates,
        entries: [{ ...candidates[0], id: 'saved', block: null }],
      }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    })
    await page.goto('/settings?section=models')
    const saved = page.locator('[data-slot="provider-model-card"]')
    const extra = page.getByRole('heading', { name: 'Available models · 1' })
    const filter = page.getByRole('searchbox', { name: 'Filter models' })
    await expect(saved).toContainText('studio@example.test …112345678')
    await expect(extra).toBeVisible()
    await filter.fill('212345678')
    await expect(saved).toHaveCount(0)
    await expect(extra).toBeVisible()
    await expect(
      page.getByText('Subscription · studio@example.test …212345678', { exact: false }),
    ).toBeVisible()
    await filter.fill('112345678')
    await expect(saved).toBeVisible()
    await expect(extra).toHaveCount(0)
    await filter.fill('STUDIO@')
    await expect(extra).toBeVisible()
    await expect(saved).toBeVisible()
    const name = 'Codex · studio@example.test …212345678'
    await page.getByRole('group', { name, exact: true }).getByRole('button', { name: 'Disconnect' }).click()
    const dialog = page.getByRole('dialog', { name: 'Disconnect ' + name })
    await expect(dialog).toBeVisible()
    expect(removed).toHaveLength(0)
    await dialog.getByRole('button', { name: 'Confirm disconnect' }).click()
    await expect(dialog).toBeHidden()
    expect(removed).toEqual([{ action: 'remove', connectionId: selected.id, revision: selected.revision }])
    await expect(page.getByRole('group', { name: 'Codex · studio@example.test', exact: true })).toBeVisible()
    await expect(extra).toHaveCount(0)
  })
})

test('brand marks follow the reported thread harness even when the agent name differs', async ({ page }) => {
  await mockWorkspace(page, true, undefined, {
    threadIdentity: { harness: 'claude_code', agentName: 'Codex reviewer' },
    chunks: [
      { at: { $mikka: 'date', value: '2026-12-25T15:00:05.000Z' }, chunk: { type: 'text', text: 'Done' } },
    ],
  })
  await page.goto('/?view=thread%3A' + id)
  await page.locator('[data-slot="thread-screen"]').waitFor()
  const turn = page.locator('[data-slot="message-turn"]').filter({ hasText: 'Done' })
  await expect(turn).toHaveAccessibleName('Codex reviewer')
  await expectBrand(page.locator('[data-slot="thread-header"]'), 'claude_code')
  await expect(turn.locator('[data-provider]')).toHaveCount(0)
})

test('brand marks follow model routes and preserve keyboard typeahead', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'execution-settings.getBotModelMenu')
      return route.fallback()
    const current = { id: 'custom', name: 'Claude sandbox', modelId: 'openai/gpt-5', provider: 'custom' }
    const personal = {
      id: 'personal',
      name: 'Personal',
      modelId: 'gpt-5',
      provider: 'codex',
      route: { source: 'subscription', service: 'codex', label: 'Studio' },
    }
    const result = { current, groups: [{ options: [current, personal, deepSeekModel] }] }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.goto('/?view=bot%3A' + bot.id)
  await page.locator('[data-slot="composer"]').waitFor()
  const picker = page.getByRole('combobox', { name: '选择模型' })
  await expect(picker).toHaveText('Claude sandbox')
  await expect(picker.locator('[data-provider="neutral"]')).toBeVisible()
  await picker.press('Enter')
  const personal = page.getByRole('option', { name: 'Personal · Studio', exact: true })
  await expectBrand(personal, 'codex')
  await expectBrand(page.getByRole('option', { name: deepSeekModel.name, exact: true }), 'deepseek')
  await page.keyboard.press('p')
  await expect(personal).toHaveAttribute('data-highlighted', '')
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
})

test('Bot model menu accepts an unselected model and saves the chosen route', async ({ page }) => {
  const { promise: ticketReady, resolve: connect } = deferred()
  const { promise: refresh, resolve: release } = deferred()
  await mockWorkspace(page, true, undefined, { chatEnabled: false, ticketReady })
  const empty = { id: '', kind: 'none', provider: '', modelId: '', chosen: false, available: false }
  const model = {
    id: 'model',
    name: 'Test model',
    modelId: 'gpt-5',
    provider: 'codex',
    entryId: 'route-test',
    route: { source: 'subscription', service: 'codex', label: 'Test account' },
  }
  const reads: Request[] = []
  await page.route('**/mikka/api/rpc', async (route) => {
    const request = route.request()
    const { action, args } = request.postDataJSON()
    if (action === 'execution-settings.getBotModelMenu') {
      expect(args).toEqual([bot.id, workspace.id])
      reads.push(request)
      if (reads.length === 2) await refresh
    } else if (action === 'execution-settings.chooseBotModel') {
      expect(args).toEqual([bot.id, model.entryId])
      expect(request.headers()['idempotency-key']).toBeTruthy()
    } else return route.fallback()
    const current = action === 'execution-settings.getBotModelMenu' ? empty : model
    return route.fulfill({
      json: { version: 1, ok: true, result: { current, groups: [{ options: [model] }] } },
    })
  })
  await page.goto('/?view=home')
  const picker = page.getByRole('combobox', { name: '选择模型' })
  await expect(picker).toHaveText('未选择模型')
  await expect(page.getByText('请选择模型后再发送。')).toBeVisible()
  await expect(page.getByText('此 Bot 暂时无法发送消息')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '打开模型设置' })).toHaveCount(0)
  const draft = page.getByRole('textbox', { name: '消息', exact: true })
  await draft.fill('未发送的草稿')
  await expect(button(page, '发送')).toBeDisabled()
  expect(reads).toHaveLength(1)
  connect()
  await expect.poll(() => reads.length).toBe(2)
  await picker.click()
  const recheck = page.waitForRequest(
    (request) =>
      request.url().endsWith('/mikka/api/rpc') &&
      request.postDataJSON().action === 'coordinator.syncCoordinatorChat',
  )
  await page.getByRole('option', { name: 'Test model · Test account' }).click()
  await recheck
  await expect(picker).toHaveText('Test model · Test account')
  release()
  await reads[1]!.response()
  await picker.click()
  await expect(picker).toHaveText('Test model · Test account')
  await page.keyboard.press('Escape')
  expect(reads).toHaveLength(2)
  await expect(draft).toHaveValue('未发送的草稿')
  await expect(button(page, '发送')).toBeDisabled()
})

test.describe('Eve account selection', () => {
  test.use({ locale: 'en-US' })
  const key = (label: string) => ({
    id: 'apikey:' + crypto.randomUUID() + ':gpt-5',
    provider: 'openai',
    name: 'GPT-5',
    modelId: 'gpt-5',
    route: { source: 'byok', label },
    capabilities: { efforts: ['medium', 'high'], defaultEffort: 'medium' },
  })
  const original = key('Studio · …1144')
  const replacement = key('Personal · …2300')
  const subscription = {
    ...key('Office'),
    id: crypto.randomUUID(),
    entryId: 'subscription:' + crypto.randomUUID() + ':gpt-5',
    provider: 'codex',
    route: { source: 'subscription', label: 'Office', service: 'codex' },
  }
  const missing = { kind: 'none', id: '', modelId: '', provider: '', available: false, chosen: true }
  const ok = (result: unknown) => ({ json: { version: 1, ok: true, result } })
  async function open(page: Page, target: string, before: string, message: string) {
    await page.goto('/?view=' + target)
    const composer = page.locator('[data-slot="composer"]')
    const picker = composer.getByRole('combobox', { name: 'Choose model' })
    const input = composer.getByRole('textbox', { name: 'Message', exact: true })
    const send = button(page, 'Send')
    await expect(picker).toHaveText(before)
    await input.fill(message)
    async function select(account: string) {
      await picker.click()
      const name = 'GPT-5 · ' + account
      const option = page.getByRole('option', { name, exact: true })
      await expect(option).toHaveAttribute('aria-selected', 'false')
      await option.click()
      await expect(picker).toHaveText(name)
      await expect(input).toHaveValue(message)
      await expect(send).toBeEnabled()
    }
    return { picker, input, send, select }
  }

  test('Bot rejects a revoked API key and a second tab cannot switch the draft to another account', async ({
    page,
  }) => {
    await mockWorkspace(page)
    const preferences: string[] = []
    const requests: Request[] = []
    let current: typeof missing | typeof original = missing
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (action === 'execution-settings.chooseBotModel') {
        preferences.push(args[1])
        current = args[1] === subscription.entryId ? subscription : replacement
      } else if (action !== 'execution-settings.getBotModelMenu') return route.fallback()
      return route.fulfill(
        ok({
          current,
          ...(current === missing && {
            unavailableSelection: { reason: 'key_rejected', action: 'replace_key' },
          }),
          groups: [{ options: [replacement, subscription] }],
        }),
      )
    })
    await page.route('**/mikka/api/agents**', (route) => {
      requests.push(route.request())
      current = subscription
      const code = requests.length === 1 ? 'threadModelUnavailable' : 'gatewayBusy'
      return route.fulfill({
        status: requests.length === 1 ? 409 : 503,
        headers: { 'x-request-id': code },
        json: { ok: false, code, error: code },
      })
    })
    const ui = await open(page, 'bot%3A' + bot.id, 'Model unavailable', 'Keep this draft.')
    await expect(
      page.getByText('The API key was rejected. Replace it or choose another account.'),
    ).toBeVisible()
    await expect(ui.send).toBeDisabled()
    await ui.input.press('Enter')
    expect(requests).toHaveLength(0)
    await ui.select(replacement.route.label)
    await ui.send.click()
    await expect(
      page.getByText('The chat account changed. Choose an account to send this draft.'),
    ).toBeVisible()
    await expect(ui.picker).toHaveText('Model unavailable')
    await expect(ui.send).toBeDisabled()
    await expect(button(page, 'Retry')).toHaveCount(0)
    await expect(button(page, 'Copy request ID')).toContainText('threadModelUnavailable')
    await ui.input.press('Enter')
    expect(requests).toHaveLength(1)
    await ui.select(subscription.route.label)
    await ui.send.click()
    await button(page, 'Retry').click()
    await expect.poll(() => requests.length).toBe(3)
    expect(preferences).toEqual([replacement.id, subscription.entryId])
    expect(requests.map((request) => request.postDataJSON().clientContext)).toEqual(
      [replacement.id, subscription.id, subscription.id].map((expectedModelId) => ({
        botId: bot.id,
        expectedOwnerId: user,
        expectedWorkspaceId: workspace.id,
        expectedModelId,
        expectedQuestionId: null,
      })),
    )
    const ids = requests.map((request) => request.headers()['idempotency-key'])
    expect(ids[0]).toBeTruthy()
    expect(ids[1]).not.toBe(ids[0])
    expect(ids[1]).toBe(ids[2])
  })

  test('Changing Bot effort does not consent to using a different account', async ({ page }) => {
    await mockWorkspace(page)
    const requests: Request[] = []
    let current = original
    await page.route('**/mikka/api/agents**', (route) => {
      requests.push(route.request())
      return route.fulfill({ status: 503 })
    })
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (action === 'execution-settings.setChatModelOptions') {
        expect(args).toEqual([bot.id, { effort: 'high' }])
        current = replacement
      } else if (action === 'execution-settings.chooseBotModel') {
        expect(args).toEqual([bot.id, original.id])
        current = original
      } else if (action !== 'execution-settings.getBotModelMenu') return route.fallback()
      return route.fulfill(ok({ current, groups: [{ options: [replacement, original] }] }))
    })
    const ui = await open(page, 'bot%3A' + bot.id, 'GPT-5 · ' + original.route.label, 'Review this draft.')
    await page.getByRole('combobox', { name: 'Reasoning effort' }).click()
    await page.getByRole('option', { name: 'High', exact: true }).click()
    await expect(
      page.getByText('The chat account changed. Choose an account to send this draft.'),
    ).toBeVisible()
    await expect(ui.send).toBeDisabled()
    await ui.input.press('Enter')
    expect(requests).toHaveLength(0)
    await ui.select(original.route.label)
    await ui.send.click()
    await expect.poll(() => requests.length).toBe(1)
    expect(requests[0].postDataJSON().clientContext.expectedModelId).toBe(original.id)
  })

  for (const surface of ['Bot', 'New chat', 'Thread'])
    test(
      surface + ' binds a draft typed before the model menu arrives and waits for refresh',
      async ({ page }) => {
        const { sockets } = await mockWorkspace(page)
        const first = deferred()
        const refresh = deferred()
        const reading = deferred()
        const requests: Request[] = []
        const history = eveHistory([eveTurn('Check.', 'answer', 'Done.')], original, {
          latestRunId: crypto.randomUUID(),
        })
        let changed = false
        await page.route('**/mikka/api/agents**', (route) => {
          requests.push(route.request())
          return route.fulfill({ status: 503 })
        })
        await page.route('**/mikka/api/rpc', async (route) => {
          const request = route.request()
          const { action } = request.postDataJSON()
          if (action === 'agents.getIssueThread')
            return route.fulfill(
              ok({ ...history, foreman: { ...history.foreman, turnId: null, turns: [], choice: null } }),
            )
          if (action === 'execution-settings.getBotModelMenu') {
            if (changed) reading.resolve()
            await (changed ? refresh : first).promise
            return route.fulfill(
              ok({
                current: changed ? replacement : { ...original, available: true },
                groups: [{ options: changed ? [replacement, original] : [replacement] }],
              }),
            )
          }
          if (action !== 'agents.startThread' && action !== 'agents.replyToThread') return route.fallback()
          requests.push(request)
          return route.fulfill(ok({ threadId: id, sent: true, duplicate: false }))
        })
        const target = surface === 'Bot' ? 'bot%3A' + bot.id : surface === 'Thread' ? 'thread%3A' + id : 'new'
        await page.goto('/?view=' + target)
        const composer = page.locator('[data-slot="composer"]')
        const input = composer.getByRole('textbox', { name: 'Message', exact: true })
        const picker = composer.getByRole('combobox', { name: 'Choose model' })
        const send = button(page, 'Send')
        const text = 'Start while the account list is loading.'
        await input.fill(text)
        await expect(send).toBeDisabled()
        await input.press('Enter')
        await expect.poll(() => sockets.size).toBe(1)
        first.resolve()
        await expect(picker).toHaveText('GPT-5 · ' + original.route.label)
        await expect(send).toBeEnabled()
        changed = true
        for (const socket of sockets)
          socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: 1 }))
        await reading.promise
        await expect(picker).toHaveText('GPT-5 · ' + original.route.label)
        await expect(send).toBeDisabled()
        await input.press('Enter')
        await expect(input).toHaveValue(text)
        await expect(
          page.getByText(/account changed|account is unavailable|Open model settings/),
        ).toHaveCount(0)
        refresh.resolve()
        expect(requests).toHaveLength(0)
        if (surface === 'Bot') {
          await expect(
            page.getByText('The chat account changed. Choose an account to send this draft.'),
          ).toBeVisible()
          await expect(send).toBeDisabled()
          await input.press('Enter')
          await expect(input).toHaveValue(text)
          expect(requests).toHaveLength(0)
        } else {
          await expect(send).toBeEnabled()
          await expect(picker).toHaveText('GPT-5 · ' + original.route.label)
          await input.press('Enter')
          await expect.poll(() => requests.length).toBe(1)
          expect(requests[0].postDataJSON().args[0].foremanModel).toEqual({ id: original.id })
        }
      },
    )

  test('New chat replaces only the device shown at model selection and retries the exact request', async ({
    page,
  }) => {
    const { sockets, actions } = await mockWorkspace(page)
    const launches: Request[] = []
    let device: string | undefined
    let rev = 0
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'execution-settings.getBotModelMenu') {
        const current = device ? { ...missing, unavailableDeviceId: device } : original
        return route.fulfill(ok({ current, groups: [{ options: [original] }] }))
      }
      if (action !== 'agents.startThread') return route.fallback()
      launches.push(request)
      if (launches.length === 1) return route.fulfill({ status: 429 })
      return route.fulfill(ok({ threadId: id, duplicate: true }))
    })
    const text = 'Keep this draft when my device changes.'
    const ui = await open(page, 'new', 'GPT-5 · ' + original.route.label, text)
    const effort = page.getByRole('combobox', { name: 'Reasoning effort' })
    async function high() {
      await effort.click()
      await page.getByRole('option', { name: 'High', exact: true }).click()
      await expect(effort).toHaveText('High')
    }
    async function changeDevice(next?: string) {
      device = next
      for (const socket of sockets)
        socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: ++rev }))
      await expect(ui.picker).toHaveText('Choose model')
      await expect(effort).toHaveCount(0)
      await expect(ui.send).toBeDisabled()
      await ui.input.press('Enter')
      await expect(ui.input).toHaveValue(text)
      expect(launches).toHaveLength(0)
    }
    await expect.poll(() => sockets.size).toBe(1)
    await high()
    await changeDevice(crypto.randomUUID())
    await expect(
      page.getByText('The default device is unavailable. Choose a model to continue.'),
    ).toBeVisible()
    await ui.select(original.route.label)
    await changeDevice()
    await expect(page.getByText('The default device changed. Choose a model again.')).toBeVisible()
    await ui.select(original.route.label)
    await changeDevice(crypto.randomUUID())
    await ui.select(original.route.label)
    const unavailableDeviceId = crypto.randomUUID()
    await changeDevice(unavailableDeviceId)
    await ui.select(original.route.label)
    await high()
    await ui.input.press('Enter')
    const retry = button(page, 'Retry creation')
    await expect(retry).toBeVisible()
    expect(launches[0].postDataJSON().args[0]).toMatchObject({
      expectedUnavailableDeviceId: unavailableDeviceId,
      foremanModel: { id: original.id, effort: 'high' },
    })
    device = crypto.randomUUID()
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: ++rev }))
    await expect(ui.picker).toHaveText('Choose model')
    await retry.click()
    await expect.poll(() => launches.length).toBe(2)
    expect(launches[1].postDataJSON()).toEqual(launches[0].postDataJSON())
    expect(launches[1].headers()['idempotency-key']).toBe(launches[0].headers()['idempotency-key'])
    expect(actions).not.toContain('execution-settings.chooseBotModel')
  })

  test('switching factories clears device replacement consent from New chat', async ({ page }) => {
    await mockWorkspace(page)
    const other = { ...bot, id: crypto.randomUUID(), coordinator: false, name: 'Other', factoryName: 'Other' }
    const unavailableDeviceId = crypto.randomUUID()
    const launches: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'bots.listBotsForWorkspace') return route.fulfill(ok([bot, other]))
      if (action === 'execution-settings.getBotModelMenu') {
        const current = args[0] === bot.id ? { ...missing, unavailableDeviceId } : original
        return route.fulfill(ok({ current, groups: [{ options: [original] }] }))
      }
      if (action !== 'agents.startThread') return route.fallback()
      launches.push(request)
      return route.fulfill(ok({ threadId: id, duplicate: false }))
    })
    const ui = await open(page, 'new', 'Choose model', 'Keep the draft in the new factory.')
    await ui.select(original.route.label)
    await page.getByRole('combobox', { name: 'Choose factory' }).click()
    await page.getByRole('option', { name: 'Other', exact: true }).click()
    await expect(ui.picker).toHaveText('GPT-5 · ' + original.route.label)
    await ui.send.click()
    await expect.poll(() => launches.length).toBe(1)
    const payload = launches[0].postDataJSON().args[0]
    expect(payload.botId).toBe(other.id)
    expect(payload).not.toHaveProperty('expectedUnavailableDeviceId')
  })

  test('New chat keeps the exact default account through a live model refresh', async ({ page }) => {
    const { sockets, actions } = await mockWorkspace(page)
    const launches: Request[] = []
    const rotated = { ...original, id: replacement.id }
    let withdrawn = false
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'execution-settings.getBotModelMenu')
        return route.fulfill(
          ok({
            current: withdrawn ? rotated : original,
            groups: [{ options: withdrawn ? [rotated] : [original] }],
          }),
        )
      if (action === 'agents.startThread') {
        launches.push(request)
        return route.fulfill(ok({ threadId: id, duplicate: false }))
      }
      return route.fallback()
    })
    const ui = await open(page, 'new', 'GPT-5 · ' + original.route.label, 'Explain the plan.')
    await expect(ui.send).toBeEnabled()
    await expect.poll(() => sockets.size).toBe(1)
    withdrawn = true
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: 1 }))
    await expect(ui.picker).toHaveText('Model unavailable')
    await expect(ui.send).toBeDisabled()
    await ui.input.press('Enter')
    expect(launches).toHaveLength(0)
    await ui.select(rotated.route.label)
    await ui.send.click()
    await expect.poll(() => launches.length).toBe(1)
    expect(launches[0].postDataJSON().args[0].foremanModel).toEqual({ id: rotated.id })
    expect(actions).not.toContain('execution-settings.chooseBotModel')
  })

  test('New chat keeps the exhausted subscription visible and waits for an explicit account choice', async ({
    page,
  }) => {
    const { actions } = await mockWorkspace(page)
    const launches: Request[] = []
    const current = {
      ...subscription,
      available: false,
      availability: 'exhausted',
      unavailable: { reason: 'quota', resetsAt: null },
    }
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'execution-settings.getBotModelMenu')
        return route.fulfill(ok({ current, groups: [{ options: [replacement, current] }] }))
      if (action === 'agents.startThread') {
        launches.push(request)
        return route.fulfill(ok({ threadId: id, duplicate: false }))
      }
      return route.fallback()
    })
    const ui = await open(page, 'new', 'GPT-5 · Office', 'Explain the plan.')
    await expect(
      page.getByText('This account has reached its usage limit. Wait for a reset or choose another account.'),
    ).toBeVisible()
    await expect(ui.send).toBeDisabled()
    await expect(page.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
    await ui.picker.click()
    await expect(page.getByRole('option', { name: 'GPT-5 · Office' })).toHaveAttribute(
      'aria-disabled',
      'true',
    )
    await page.keyboard.press('Escape')
    await accessible(page)
    await ui.select(replacement.route.label)
    await page.getByRole('combobox', { name: 'Reasoning effort' }).click()
    await page.getByRole('option', { name: 'High', exact: true }).click()
    await ui.send.click()
    await expect.poll(() => launches.length).toBe(1)
    expect(launches[0].postDataJSON().args[0].foremanModel).toEqual({ id: replacement.id, effort: 'high' })
    expect(actions).not.toContain('execution-settings.chooseBotModel')
  })

  test('Thread follows only an exact rotated subscription binding, then stops when that account is withdrawn', async ({
    page,
  }) => {
    const { sockets } = await mockWorkspace(page)
    const turn = eveTurn('Summarize.', 'answer', 'Ready.')
    const choice = { id: crypto.randomUUID(), entryId: subscription.entryId, effort: 'high' }
    const view = eveHistory([turn], subscription)
    const other = {
      ...subscription,
      id: crypto.randomUUID(),
      entryId: 'subscription:' + crypto.randomUUID() + ':gpt-5',
      route: { ...subscription.route, label: 'Other' },
    }
    const replies: Request[] = []
    let options = [other, subscription]
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'execution-settings.getBotModelMenu')
        return route.fulfill(ok({ current: other, groups: [{ options }] }))
      if (action === 'agents.getIssueThread')
        return route.fulfill(ok({ ...view, foreman: { ...view.foreman, choice } }))
      if (action === 'agents.replyToThread') {
        replies.push(request)
        return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
      }
      return route.fallback()
    })
    const ui = await open(page, 'thread%3A' + id, 'GPT-5 · Office', 'Is the work complete?')
    const effort = page.getByRole('combobox', { name: 'Reasoning effort' })
    await expect(effort).toHaveText('High')
    await expect(ui.send).toBeEnabled()
    await expect.poll(() => sockets.size).toBe(1)
    options = [other]
    for (const socket of sockets)
      socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: 1 }))
    await expect(ui.picker).toHaveText('Model unavailable')
    await expect(ui.send).toBeDisabled()
    await ui.select('Other')
    await expect(effort).toHaveText('Medium')
    await ui.send.click()
    await expect(ui.input).toHaveValue('')
    expect(replies).toHaveLength(1)
    expect(replies[0].postDataJSON().args[0].foremanModel).toEqual({ id: other.id })
  })

  for (const source of ['revoked', 'missing'])
    test(
      'Thread with ' + source + ' binding cannot infer another account from a matching model name',
      async ({ page }) => {
        const { actions } = await mockWorkspace(page)
        const turn = eveTurn('Summarize.', 'answer', 'Ready.')
        const view = eveHistory([turn], original)
        const replies: Request[] = []
        await page.route('**/mikka/api/rpc', (route) => {
          const request = route.request()
          const { action } = request.postDataJSON()
          if (action === 'execution-settings.getBotModelMenu')
            return route.fulfill(ok({ current: replacement, groups: [{ options: [replacement] }] }))
          if (action === 'agents.getIssueThread')
            return route.fulfill(
              ok({
                ...view,
                foreman: { ...view.foreman, choice: source === 'missing' ? null : view.foreman.choice },
              }),
            )
          if (action === 'agents.replyToThread') {
            replies.push(request)
            return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
          }
          return route.fallback()
        })
        const text = 'What changed?'
        const ui = await open(page, 'thread%3A' + id, 'Model unavailable', text)
        await expect(
          page.getByText('The previous model account is unavailable. Choose another account.'),
        ).toBeVisible()
        await expect(ui.send).toBeDisabled()
        await ui.input.press('Enter')
        expect(replies).toHaveLength(0)
        await ui.select(replacement.route.label)
        await ui.send.click()
        await expect(ui.input).toHaveValue('')
        expect(replies).toHaveLength(1)
        expect(replies[0].postDataJSON().args[0]).toEqual({
          text,
          threadId: id,
          expectedOwnerId: user,
          expectedWorkspaceId: workspace.id,
          expectedTurnId: turn.id,
          requestId: replies[0].headers()['idempotency-key'],
          foremanModel: { id: replacement.id },
        })
        expect(actions).not.toContain('execution-settings.chooseBotModel')
      },
    )
})

test('the composer keeps a local draft as the Bot gains and loses a model', async ({ page }) => {
  const options = { chatEnabled: false }
  const { sockets, actions } = await mockWorkspace(page, true, undefined, options)
  let sends = 0
  page.on('request', (request) => {
    if (request.headers()['x-mikka-submission-id']) sends++
  })
  await page.goto('/?view=home')
  await expect(page.getByRole('alert')).toContainText('暂时无法发送')
  const draft = page.getByRole('textbox', { name: '消息', exact: true })
  await draft.fill('稍后发送')
  await expect(button(page, '发送')).toBeDisabled()
  await draft.press('Enter')
  await expect(draft).toHaveValue('稍后发送')

  options.chatEnabled = true
  await sendLive(sockets, 'device_list', workspace.id)
  await expect(button(page, '发送')).toBeEnabled()
  await expect(draft).toHaveValue('稍后发送')
  options.chatEnabled = false
  await sendLive(sockets, 'model_settings', workspace.id)
  await expect(page.getByRole('alert')).toContainText('暂时无法发送')
  await expect(button(page, '发送')).toBeDisabled()
  await expect(draft).toHaveValue('稍后发送')
  expect(sends).toBe(0)
  expect(actions).not.toContain('agents.startThread')
})

test('single workspace tab bar eliminates stacked inner tabs, persists desktop inspector toggle & width, and opens mobile right-drawer inspector', async ({
  page,
}) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')
  const editor = page.getByRole('textbox', { name: '消息', exact: true })
  await editor.fill('主对话草稿')
  await expect(page.getByRole('navigation', { name: '工作区标签' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '线程标签' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '侧栏标签' })).toHaveCount(0)
  await expect(page.getByRole('searchbox', { name: '查找工作线程' })).toHaveCount(0)

  const panel = page.locator('[data-slot="context-panel"]')
  await expect(panel).toBeVisible()
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const width = () => panel.evaluate((el) => el.getBoundingClientRect().width)
  await expect
    .poll(() => nav.evaluate((el) => el.parentElement!.getBoundingClientRect().width))
    .toBeCloseTo(240, 0)
  const handle = page.getByRole('separator', { name: '调整详情宽度' })
  const available = await handle.evaluate(
    (el) => el.parentElement!.clientWidth - el.getBoundingClientRect().width,
  )
  await expect.poll(width).toBeCloseTo(available * 0.38, 0)
  await handle.press('ArrowLeft')
  await expect.poll(width).toBeCloseTo(available * 0.4, 0)

  // Keyboard toggle keeps focus on the inspector toggle and persists open/closed across reload
  const toggle = button(page, '线程上下文')
  await toggle.focus()
  await toggle.press('Enter')
  await expect(panel).toHaveCount(0)
  await expect(toggle).toBeFocused()
  await expect(editor).toHaveValue('主对话草稿')
  await page.reload()
  await expect(panel).toHaveCount(0)
  await button(page, '线程上下文').click()
  await expect(panel).toBeVisible()
  await expect.poll(width).toBeCloseTo(available * 0.4, 0)
  await accessible(page)

  // Narrow mobile viewport (<768px) starts with inspector closed, keeps ThreadScreen mounted, and opens inspector in a right-drawer Modal
  await editor.fill('跨断点草稿')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(editor).toHaveValue('跨断点草稿')
  await expect(page.getByRole('dialog', { name: '线程检查器' })).toHaveCount(0)
  await button(page, '线程上下文').click()
  const mobileDrawer = page.getByRole('dialog', { name: '线程检查器' })
  await expect(mobileDrawer).toBeVisible()
  await expect(mobileDrawer.locator('[data-slot="context-panel"]')).toBeVisible()
  await accessible(page)
  await page.keyboard.press('Escape')
  await expect(mobileDrawer).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(editor).toHaveValue('跨断点草稿')
})

test('a PR row in the Bot overview opens the full thread view with merge controls', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'task-runs.listConversations' || args[0]?.pullState !== 'open') return route.fallback()
    const row = {
      kind: 'run',
      title: '校对文档',
      threadId: id,
      id: directoryId,
      botId: bot.id,
      state: 'idle',
      unread: false,
      pulls: [{ url: 'https://github.com/example/docs/pull/42', title: '修订草稿', state: 'open' }],
    }
    return route.fulfill({ json: { version: 1, ok: true, result: { items: [row], cursor: null } } })
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')
  const context = page.getByRole('complementary', { name: '上下文' })
  const workspaceTabs = page.getByRole('navigation', { name: '工作区标签' })
  const coordinator = workspaceTabs.getByRole('button', { name: '测试工作区', exact: true })
  await context.getByRole('button', { name: '开放的 PR', exact: true }).click()
  await expect(workspaceTabs.getByRole('button', { name: 'PR', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const directory = page.locator('[data-slot="directory"]')
  await expect(directory.getByRole('heading', { name: '线程', exact: true })).toBeVisible()
  await expect(directory.getByRole('button', { name: 'PR', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(directory.getByRole('searchbox', { name: '搜索 PR' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('view')).toBe('pulls')
  await coordinator.click()
  await context.getByRole('button', { name: '修订草稿' }).click()
  await expect(workspaceTabs.getByRole('button', { name: '校对文档', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(button(page, '检查通过后合并')).toBeVisible()
})

test('a long Bot conversation keeps its reading position when toggling the inspector', async ({ page }) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  const items = Array.from({ length: 80 }, (_, position) => ({
    position,
    from: 'person',
    text: '记录 ' + position,
    tools: [],
    createdAt: '2026-12-01T12:00:00Z',
  }))
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'coordinator.syncCoordinatorChat') return route.fallback()
    const chat = {
      botId: bot.id,
      items,
      expectedQuestionId: null,
      working: false,
      enabled: true,
      error: null,
      sources: {},
      artifacts: {},
    }
    return route.fulfill({ json: { version: 1, ok: true, result: { chat } } })
  })
  await page.goto('/?view=home')
  const navHandle = page.getByRole('separator', { name: '调整导航宽度' })
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const navWidth = () => nav.evaluate((el) => el.parentElement!.getBoundingClientRect().width)
  await navHandle.press('ArrowRight')
  await expect.poll(navWidth).toBeCloseTo(248, 0)
  await navHandle.press('Shift+ArrowRight')
  await expect.poll(navWidth).toBeCloseTo(280, 0)
  await navHandle.dblclick()
  await expect.poll(navWidth).toBeCloseTo(240, 0)
  const log = page.getByRole('region', { name: '聊天消息' })
  await expect(log.getByText('记录 79', { exact: true })).toBeInViewport()
  const message = log.getByText('记录 25', { exact: true })
  const top = () => message.evaluate((el) => el.getBoundingClientRect().top)
  // A wheel gesture tells MessageScroller to stop following new messages.
  await log.hover()
  const center = await log.evaluate((el) => el.getBoundingClientRect().top + el.clientHeight / 2)
  await page.mouse.wheel(0, (await top()) - center)
  await expect(message).toBeInViewport()
  await expect(button(page, '回到底部')).toBeVisible()
  const before = await top()
  const toggle = button(page, '线程上下文')
  await toggle.click()
  await expect(page.locator('[data-slot="context-panel"]')).toBeVisible()
  await expect(message).toBeInViewport()
  await toggle.click()
  await expect(page.locator('[data-slot="context-panel"]')).toHaveCount(0)
  await expect.poll(top).toBeCloseTo(before, 0)
  await expect(toggle).toBeFocused()
})

test('the Bot overview keeps the directory cursor across a chat-only page', async ({ page }) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  const cursor = { id: bot.id, kind: 'chat', at: '2026-12-01T12:00:00Z', pinned: false }
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'task-runs.listConversations' || args[0].botId !== bot.id || args[0].pullState !== 'all')
      return route.fallback()
    // The server's raw waiting state excludes approval and review requests.
    expect(args[0].state).toBeUndefined()
    const row = { kind: 'chat', id: bot.id, title: bot.name, state: 'idle', unread: false }
    if (!args[0].cursor) {
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [row], cursor } } })
    }
    expect(args[0].cursor).toEqual(cursor)
    const items = [
      {
        ...row,
        kind: 'run',
        id: directoryId,
        threadId: id,
        botId: bot.id,
        title: '等待确认的工作',
        state: 'idle',
        workStatus: 'needs_you',
      },
    ]
    return route.fulfill({ json: { version: 1, ok: true, result: { items, cursor: null } } })
  })
  await page.goto('/?view=home')
  const overview = page.getByRole('complementary', { name: '上下文' })
  const more = overview.getByRole('button', { name: '加载更多', exact: true })
  await expect(more).toBeVisible()
  await expect(overview.getByText('暂无线程等待回应')).toHaveCount(0)
  await more.click()
  await overview.getByRole('button', { name: '等待确认的工作', exact: true }).click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
})

async function inboxRun(page: Page, lookup: () => string | null | Promise<string>) {
  const { actions } = await mockWorkspace(page)
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.findThreadIssue') return route.fallback()
    expect(args).toEqual([directoryId])
    const threadId = await lookup()
    const result = threadId === null ? null : { issueId: null, threadId }
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  await page.route('**/mikka/api/inbox**', (route) => {
    if (new URL(route.request().url()).searchParams.has('count')) return route.fallback()
    const item = {
      id: directoryId,
      type: 'conversation',
      title: '工作提醒',
      source: 'agent',
      runId: directoryId,
      reason: 'failed',
      snoozedUntil: null,
      actions: ['open'],
    }
    return route.fulfill({ json: { items: [item], nextCursor: null } })
  })
  return actions
}

test('a delayed inbox lookup respects the latest selection in the sidebar', async ({ page }) => {
  const { promise: waiting, resolve: release } = deferred()
  await inboxRun(page, async () => {
    await waiting
    return crypto.randomUUID()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=inbox')
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const historical = button(page, '打开线程')
  const latest = nav.getByRole('button', { name: /校对文档/ })
  await historical.click()
  await expect(historical).toBeDisabled()
  await latest.click()
  await expect(latest).toHaveAttribute('aria-current', 'page')
  const resolved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/rpc') &&
      response.request().postDataJSON().action === 'agents.findThreadIssue',
  )
  release()
  await (await resolved).finished()
  await expect(historical).toHaveCount(0)
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await expect(latest).toHaveAttribute('aria-current', 'page')
  expect(new URL(page.url()).searchParams.get('view')).toBe('thread:' + id)
})

test('inbox entries need a persistent thread identity before navigation', async ({ page }) => {
  let lookups = 0
  const actions = await inboxRun(page, () => {
    lookups++
    return lookups === 1 ? null : id
  })
  await page.goto('/?view=inbox')
  const entry = button(page, '打开线程')
  await entry.click()
  await expect(page.getByText('线程不可用')).toBeVisible()
  expect(actions).not.toContain('agents.getIssueThread')
  expect(new URL(page.url()).searchParams.get('view')).toBe('inbox')
  await entry.click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('view')).toBe('thread:' + id)
  expect(lookups).toBe(2)
  expect(actions.filter((action) => action === 'agents.getIssueThread')).toHaveLength(1)
})

test('sidebar directory errors remain readable on the workspace surface', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/rpc', (route) =>
    route.request().postDataJSON().action === 'task-runs.listConversations'
      ? route.fulfill({ json: { version: 1, ok: true, result: {} } })
      : route.fallback(),
  )
  await page.goto('/')
  await expect(page.getByText('服务版本不匹配，请刷新页面')).toBeVisible()
  await accessible(page)
})

test('blocked thread replies keep the draft and only display known command guidance', async ({ page }) => {
  const session = await mockWorkspace(page)
  await page.goto('/?view=thread%3A' + id)
  const editor = page.getByLabel('消息', { exact: true })
  const cases = [
    ['login', 'dangerous_passthrough', '此命令不能转发给 Agent，请移除命令后重新发送'],
    ['terminal', 'terminal_only', '此命令仅限终端使用，请在终端中执行'],
    ['cost', 'host_owned', '此命令由应用处理，请改用普通消息描述需求'],
    ['other', 'workspaceOperationFailed', '服务版本不匹配，请刷新页面'],
  ]
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'agents.replyToThread') return route.fallback()
    const entry = cases.find(([command]) => args[0].text === '/' + command)
    if (!entry) return route.abort('aborted')
    const [command, reason] = entry
    const blocked = { command, reason, originalText: 'private text', validCommands: ['private command'] }
    return route.fulfill({
      json: { version: 1, ok: true, result: { sent: true, runId: id, continued: false, blocked } },
    })
  })
  for (const [command, , message] of cases) {
    await editor.fill('/' + command)
    await button(page, '发送').click()
    await expect(page.getByRole('alert')).toHaveText(message)
    await expect(editor).toHaveValue('/' + command)
  }
  await editor.fill('取消请求')
  await button(page, '发送').click()
  await expect(page.getByRole('alert')).toHaveText('网络连接已断开重试')
  await expect(editor).toHaveValue('取消请求')
  await page.unroute('**/mikka/api/rpc')
  session.expire()
  await button(page, '发送').click()
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
})

test('shared workspace opens a thread, reads pulls and changes settings', async ({ page }) => {
  const { actions, suggestionMethods, sockets, finishReply } = await mockWorkspace(page)
  await page.goto('/?view=home')
  await expect(button(page, '添加图片')).toBeVisible()
  await button(page, '命令').click()
  await expect(page.getByText('帮助')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '校对文档').click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await button(page, '线程上下文').click()
  await expect(page.getByRole('link', { name: '修订' })).toBeVisible()
  expect(actions).not.toContain('agents.setThreadPullMergeWhenReady')
  const second = await page.context().newPage()
  await second.goto(page.url())
  await expect(button(second, '线程上下文')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(second, '检查通过后合并')).toBeVisible()
  await expect.poll(() => sockets.size).toBe(2)
  await button(page, '检查通过后合并').click()
  await expect(button(page, '取消自动合并')).toBeVisible()
  await expect(button(second, '取消自动合并')).toBeVisible()
  await button(second, '取消自动合并').click()
  await expect(second.getByText('请核对最新状态')).toBeVisible()
  await expect(button(page, '检查通过后合并')).toBeVisible()
  await second.close()
  const editor = page.getByLabel('消息', { exact: true })
  await editor.fill('确认草稿')
  await button(page, '发送').click()
  await expect.poll(() => actions).toContain('agents.replyToThread')
  const navigation = page.getByRole('navigation', { name: '工作区', exact: true })
  await navigation.getByRole('button', { name: /^收件箱/ }).click()
  await button(page, '查看今日建议').click()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  await navigation.getByText('校对文档').click()
  await expect(editor).not.toBeEditable()
  finishReply()
  await expect(editor).toHaveValue('')
  await button(page, '停止').click()
  await expect.poll(() => actions).toContain('agents.stopThread')
  await expect(editor).toBeEditable()
  expect(actions).toContain('preferences.reportTimeZone')
  expect(actions).not.toContain('agents.syncThreadPullMerges')
  await accessible(page)
  await navigation.getByRole('button', { name: /^收件箱/ }).click()
  await button(page, '查看今日建议').click()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  await expect.poll(() => suggestionMethods).toEqual(['GET', 'GET'])
  await button(page, '刷新建议').click()
  await expect.poll(() => suggestionMethods).toEqual(['GET', 'GET', 'POST', 'GET'])
  await button(page, '切换工作区').click()
  await expect(page.getByRole('menuitem', { name: /测试工作区/ })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '退出登录' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^账号菜单:/ }).click()
  await expect(page.getByRole('menuitem', { name: '退出登录' })).toBeVisible()
  await page.getByRole('menuitem', { name: '设置' }).click()
  await page.getByLabel('时区', { exact: true }).click()
  await page.getByRole('option', { name: 'UTC', exact: true }).click()
  await expect.poll(() => actions).toContain('preferences.setTimeZone')
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await accessible(page)
  await button(page, '工作区导航').click()
  const drawer = page.getByRole('dialog', { name: '工作区导航' })
  const factories = drawer.getByRole('navigation', { name: '工厂', exact: true })
  const home = factories.getByRole('button', { name: '主页' })
  const current = factories.getByRole('button', { name: workspace.name, exact: true })
  await expect(current).toHaveAttribute('aria-pressed', 'true')
  await expect(home).toHaveAttribute('aria-pressed', 'false')
  await expect(drawer.getByRole('button', { name: '新建线程', exact: true })).toBeVisible()
  await home.click()
  await expect(page).toHaveURL('/?view=inbox&factory=home')
  await button(page, '工作区导航').click()
  await expect(home).toHaveAttribute('aria-pressed', 'true')
  await expect(drawer.getByRole('button', { name: '新建线程', exact: true })).toHaveCount(0)
  await current.click()
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await button(page, '工作区导航').click()
  await drawer.getByRole('button', { name: '新建线程', exact: true }).click()
  await expect(button(page, '分析代码')).toHaveCount(0)
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('分析仓库结构')
  await expect(input).toHaveValue(/分析/)
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await input.press('Shift+Enter')
  await button(page, '工作区导航').click()
  await expect(button(page, '切换工作区')).toBeVisible()
  await expect(page.getByRole('button', { name: /^账号菜单:/ })).toBeVisible()
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: '添加账号' }).click()
  await button(page, '返回当前账号').click()
  await expect(input).toHaveValue(/分析/)
  await accessible(page)
})

test('L2/L3 menus support MenuRadioGroup header filter, keyboard traversal, one-level Escape, uniform slots, retry-stable Idempotency-Key, and 390px mobile viewport bounds', async ({
  page,
}) => {
  await mockWorkspace(page)
  const orgCalls: { args: unknown[]; idempotencyKey?: string; apiVersion?: string }[] = []
  const listQueries: Record<string, unknown>[] = []
  let failPinOnce = true
  await page.route('**/mikka/api/rpc', (route) => {
    const req = route.request()
    const { action, args } = req.postDataJSON()
    if (action === 'task-runs.setConversationOrganization') {
      orgCalls.push({
        args,
        idempotencyKey: req.headers()['idempotency-key'],
        apiVersion: req.headers()['x-mikka-api-version'],
      })
      if (failPinOnce) {
        failPinOnce = false
        return route.fulfill({
          status: 503,
          headers: { 'X-Request-Id': 'req_pin_retry_1' },
          json: { error: { code: 'temporary_unavailable' } },
        })
      }
      return route.fulfill({
        json: { version: 1, ok: true, result: { archived: false, pinned: true } },
      })
    }
    if (action === 'task-runs.listConversations') {
      listQueries.push((args[0] ?? {}) as Record<string, unknown>)
    }
    return route.fallback()
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=home')
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })

  // Idle sidebar thread row collapses .nav-row-more to 0px so titles use full width
  const threadRow = nav.locator('.nav-row').last()
  const idleMoreWidth = await threadRow
    .locator('.nav-row-more')
    .evaluate((el) => el.getBoundingClientRect().width)
  expect(idleMoreWidth).toBe(0)

  // Dedicated header state filter uses MenuGroup + MenuRadioGroup (role=menuitemradio) with 6 canonical UserWorkStatus options
  await nav.getByRole('button', { name: '按状态筛选', exact: true }).click()
  await expect(page.getByText('线程状态')).toBeVisible()
  for (const label of ['全部', '执行中', '等待中', '需要你', '已完成', '已阻塞', '已归档']) {
    await expect(page.getByRole('menuitemradio', { name: label, exact: true })).toBeVisible()
  }
  const needsYouRadio = page.getByRole('menuitemradio', { name: '需要你', exact: true })
  await needsYouRadio.click()
  await expect(page.getByText('状态筛选：需要你')).toBeVisible()
  await expect(nav.getByText('未找到线程')).toBeVisible()
  expect(listQueries.some((q) => 'workStatus' in q)).toBe(false)
  await button(page, '清除').click()
  await expect(page.getByText('状态筛选：需要你')).toHaveCount(0)
  await expect(nav.getByRole('button', { name: '校对文档', exact: true })).toBeVisible()

  // Hover row reveals thread ⋯ trigger -> L2 menu has uniform leading icon slot alignment (no context leak, no dead Open in / Side pane / Move-to-Bot)
  await threadRow.hover()
  const moreThread = threadRow.getByRole('button', { name: '更多线程操作' })
  await moreThread.click()
  await expect(page.getByRole('menuitem', { name: '打开方式' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '侧边分栏打开' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '复制链接' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '置顶线程' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: '按状态筛选' })).toHaveCount(0)
  await expect(page.getByRole('menuitem', { name: '移动到 Bot' })).toHaveCount(0)
  await expect(page.locator('hr[aria-hidden="true"]')).toHaveCount(1)

  // Verify every L2 menu item label aligns on one exact X column
  const labelXs = await page.locator('[data-slot="menu-content"] [role="menuitem"]').evaluateAll((els) =>
    els.map((el) => {
      const spans = el.querySelectorAll('span')
      return Math.round((spans[1] ?? spans[0] ?? el).getBoundingClientRect().left)
    }),
  )
  expect(new Set(labelXs).size).toBe(1)
  await page.keyboard.press('Escape')

  // Retry of a failed pin mutation reuses the EXACT same Idempotency-Key
  await threadRow.hover()
  await moreThread.click()
  await page.getByRole('menuitem', { name: '置顶线程' }).click()
  await expect.poll(() => orgCalls.length).toBe(1)
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_pin_retry_1')
  await threadRow.hover()
  await moreThread.click()
  await page.getByRole('menuitem', { name: '置顶线程' }).click()
  await expect.poll(() => orgCalls.length).toBe(2)
  expect(orgCalls[0].args).toEqual([
    { kind: 'run', id: directoryId },
    { field: 'pinned', value: true },
  ])
  expect(orgCalls[0].apiVersion).toBe('1')
  expect(orgCalls[0].idempotencyKey).toBeTruthy()
  expect(orgCalls[1].idempotencyKey).toBe(orgCalls[0].idempotencyKey)
  await accessible(page)

  // Mandatory 390x844 mobile viewport bounding-box assertion for thread ⋯ menu (zero off-screen clipping)
  await page.setViewportSize({ width: 390, height: 844 })
  await button(page, '工作区导航').click()
  const mobileNav = page.getByRole('navigation', { name: '工作区', exact: true })
  const mobileRow = mobileNav.locator('.nav-row').last()
  await mobileRow.hover()
  await mobileRow.getByRole('button', { name: '更多线程操作' }).click()
  const mobileMenu = page.locator('[data-slot="menu-content"]')
  await expect(mobileMenu).toBeVisible()
  const box = await mobileMenu.boundingBox()
  expect(box).not.toBeNull()
  expect(box!.width).toBeGreaterThan(0)
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(390)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await accessible(page)
})

test('Capy grouped L2/L3 Settings has strictly wired sections, clean search & mobile empty state, and real Appearance chatFont persistence', async ({
  page,
}) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings')
  const groups = page.getByRole('complementary', { name: '设置分组' })
  await expect(groups.getByRole('heading', { name: '个人' })).toBeVisible()
  await expect(groups.getByRole('heading', { name: 'Agent' })).toBeVisible()
  await expect(groups.getByRole('heading', { name: '工作区' })).toBeVisible()
  // Unwired stub pages stay hidden (no dead-end stubs)
  await expect(groups.getByRole('button', { name: '通知', exact: true })).toHaveCount(0)

  // Live instant search has zero stray top <hr> divider when matching a single group
  const search = page.getByRole('searchbox', { name: '搜索设置' })
  await search.fill('设备')
  await expect(groups.getByRole('button', { name: '设备', exact: true })).toBeVisible()
  await expect(groups.locator('hr')).toHaveCount(0)

  // Search by English keyword finds 外观 without displaying English subtitles
  await search.fill('font')
  await expect(groups.getByRole('button', { name: '外观', exact: true })).toBeVisible()
  await groups.getByRole('button', { name: '外观', exact: true }).click()
  await expect(page.getByText('Appearance', { exact: true })).toHaveCount(0)

  // Switch chat font to readable + diffView to split -> verify real CSS custom property, Diff layout, and server persistence
  await button(page, '易读字体').click()
  await expect(button(page, '易读字体')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  const previewFont = await page
    .locator('.message')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily)
  expect(previewFont.toLowerCase()).toContain('verdana')
  await button(page, '分栏对比').click()
  await expect(page.locator('html')).toHaveAttribute('data-diff-view', 'split')
  await expect(page.locator('[data-diff-preview="split"]')).toBeVisible()

  // Real Models & Subscriptions (formatted harness labels, zero raw snake_case), Devices, Workspace
  await search.fill('')
  await groups.getByRole('button', { name: '模型与订阅', exact: true }).click()
  await expect(page.getByText('Mikka Cloud', { exact: true })).toBeVisible()
  await expect(page.getByText('云端就绪', { exact: true })).toBeVisible()
  await expect(page.getByText('默认 Agent', { exact: true })).toBeVisible()
  await expect(page.getByText('cloud-model', { exact: true })).toBeVisible()
  await expect(page.getByText('Claude Code').first()).toBeVisible()
  await expect(page.getByText('claude_code')).toHaveCount(0)

  await groups.getByRole('button', { name: '设备', exact: true }).click()
  await expect(page.getByText('开发机')).toBeVisible()
  await expect(page.getByText(/设备 Codex/)).toBeVisible()
  await expect(page.getByText(/执行器/)).toHaveCount(0)
  await button(page, '添加设备').click()
  const setup = page.getByRole('dialog', { name: '添加设备' })
  const server = new URL(page.url()).origin + '/mikka'
  await expect(setup.locator('code')).toHaveText([
    'npm install --global @company/mikka',
    `mikka daemon login --server '${server}'`,
    `mikka daemon --server '${server}'`,
  ])
  await setup.getByRole('button', { name: '完成', exact: true }).click()
  await expect(setup).toHaveCount(0)

  await groups.getByRole('button', { name: '工作区常规', exact: true }).click()
  await expect(page.getByRole('button', { name: /研发工作区/ })).toBeVisible()
  await accessible(page)

  // Navigate to thread and verify chat font persists onto actual thread DOM
  await page.goto('/?view=thread%3A' + id)
  const bubbleFont = await page
    .locator('.message-user')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily)
  expect(bubbleFont.toLowerCase()).toContain('verdana')

  // Responsive mobile Settings shows explicit empty search state + clear button with zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?view=settings')
  await expect(page.getByLabel('设置分区')).toBeVisible()
  await page.getByRole('searchbox', { name: '搜索设置' }).fill('nonexistent-xyz')
  await expect(page.getByText('未找到匹配设置').first()).toBeVisible()
  await expect(page.getByLabel('设置分区')).toHaveCount(0)
  await button(page, '清除搜索').click()
  await expect(page.getByLabel('设置分区')).toBeVisible()
  await accessible(page)
})

test('Factory uses only the current turn, even with a read tool and a historical PR', async ({ page }) => {
  const options = {
    factoryFlow: { stage: 'triage', stages: ['triage'], workStatus: 'working' } as object,
    chunks: [
      {
        at: { $mikka: 'date', value: '2026-12-25T15:00:05.000Z' },
        chunk: { type: 'tool-input-start', toolName: 'read_file' },
      },
    ],
  }
  const { actions } = await mockWorkspace(page, true, undefined, options)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/?view=thread%3A' + id)
  const header = page.locator('[data-slot="thread-header"]')
  await expect(page.locator('[data-slot="factory-flow-bar"]')).toHaveCount(0)
  await expect(header).toHaveAttribute('data-source', 'server')
  await expect(header).toHaveAttribute('data-stage', 'triage')
  await expect(header.getByRole('link')).toHaveCount(0)
  options.factoryFlow = {
    stage: 'completed',
    stages: ['triage', 'completed'],
    completion: 'answered',
    workStatus: 'done',
  }
  await page.reload()
  await expect(header).toHaveAttribute('data-outcome', 'answer')
  await expect(header).toHaveAttribute('data-stage', 'completed')
  await expect(header.getByRole('link')).toHaveCount(0)
  expect(actions).not.toContain('agents.listThreadPulls')
  await accessible(page)
  await button(page, '线程上下文').click()
  await expect(page.getByRole('link', { name: '修订' })).toBeVisible()
  await expect(header).toHaveAttribute('data-outcome', 'answer')
  await expect(header.getByRole('link')).toHaveCount(0)
  await button(page, '线程上下文').click()
  options.factoryFlow = { stage: 'cancelled', stages: ['triage', 'cancelled'], workStatus: 'done' }
  await page.reload()
  await expect(header).toHaveAttribute('data-stage', 'cancelled')
  await expect(header.getByRole('link')).toHaveCount(0)
})

test('Stripe client propagates X-Request-Id, fails closed on HTTP 426, and modal enforces scroll containment and :user-invalid validation', async ({
  page,
}) => {
  await mockWorkspace(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')

  // Modal scroll containment + :user-invalid aria-invalid (false on untouched focus+blur, true after edit/submit)
  await button(page, '切换工作区').click()
  await page.getByRole('menuitem', { name: '创建工作区' }).click()
  const modalStyles = await page.locator('.modal').evaluate((el) => getComputedStyle(el).overscrollBehavior)
  const backdropStyles = await page.locator('.modal-backdrop').evaluate((el) => ({
    overflow: getComputedStyle(el).overflow,
    overscroll: getComputedStyle(el).overscrollBehavior,
  }))
  expect(modalStyles).toBe('contain')
  expect(backdropStyles).toEqual({ overflow: 'hidden', overscroll: 'contain' })
  const wsInput = page.getByLabel('工作区名称')
  await expect(wsInput).toHaveAttribute('aria-invalid', 'false')
  await wsInput.focus()
  await wsInput.blur()
  await expect(wsInput).toHaveAttribute('aria-invalid', 'false')
  await button(page, '创建').click()
  await expect(wsInput).toHaveAttribute('aria-invalid', 'true')
  await wsInput.fill('新工作区')
  await expect(wsInput).toHaveAttribute('aria-invalid', 'false')
  await page.keyboard.press('Escape')

  // X-Request-Id surface on Notice
  await page.route('**/mikka/api/suggestions', (route) =>
    route.fulfill({
      status: 500,
      headers: { 'X-Request-Id': 'req_e2e_500' },
      json: { error: { code: 'internal' } },
    }),
  )
  await page
    .getByRole('navigation', { name: '工作区', exact: true })
    .getByRole('button', { name: /^收件箱/ })
    .click()
  await button(page, '查看今日建议').click()
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_e2e_500')
  await expect(button(page, '重试')).toBeVisible()

  // Fail closed on HTTP 426 with refresh CTA and Request ID
  await page.route('**/mikka/api/workspace/switcher', (route) =>
    route.fulfill({
      status: 426,
      headers: { 'X-Request-Id': 'req_upgrade_426' },
      json: { error: { code: 'hosted_api_upgrade_required' } },
    }),
  )
  await page.reload()
  await expect(page.getByRole('heading', { name: '需要更新客户端' })).toBeVisible()
  await expect(page.getByText('请刷新页面以更新客户端')).toBeVisible()
  await expect(button(page, '刷新页面')).toBeVisible()
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_upgrade_426')
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await accessible(page)
})

test('device appearance follows the server and account across workspaces and failed reads', async ({
  page,
}) => {
  const { wave2, expire } = await mockWorkspace(page)
  wave2.getPersonalValues().appearanceSync = { value: false, source: 'personal' }
  await page.emulateMedia({ colorScheme: 'light' })
  const root = page.locator('html')
  const reset = button(page, '恢复默认外观')
  await page.goto('/?view=settings&section=appearance')
  await expect(reset).toBeEnabled()
  await button(page, '深色').click()
  await expect(root).toHaveClass(/dark/)

  const switcher = '**/mikka/api/workspace/switcher'
  let accountId = user
  await page.route(switcher, (route) =>
    route.fulfill({
      json: {
        currentAccountId: accountId,
        workspace: teamWorkspace,
        accounts: [{ id: accountId, email: 'owner@example.test', choices: [teamWorkspace] }],
      },
    }),
  )
  async function reopenAppearance(workspaceName: string) {
    await page.reload()
    await expect(page).toHaveURL('/')
    await expect(button(page, '切换工作区')).toHaveAttribute('title', workspaceName)
    await expect(reset).toHaveCount(0)
    await page.locator('[data-slot="factory-rail"]').getByRole('button', { name: '设置' }).click()
    await page
      .getByRole('complementary', { name: '设置分组' })
      .getByRole('button', { name: '外观', exact: true })
      .click()
  }
  await reopenAppearance(teamWorkspace.name)
  await expect(reset).toBeEnabled()
  await expect(root).toHaveClass(/dark/)
  accountId = '00000000-0000-4000-8000-000000000022'
  await reopenAppearance(teamWorkspace.name)
  await expect(reset).toBeEnabled()
  await expect(root).not.toHaveClass(/dark/)
  await page.unroute(switcher)
  const personal = '**/mikka/api/settings/personal?*'
  await page.route(personal, (route) =>
    route.fulfill({
      status: 503,
      headers: { 'X-Request-Id': 'req_settings_offline' },
      json: { error: 'offline' },
    }),
  )
  await reopenAppearance(workspace.name)
  await expect(button(page, '复制请求编号')).toContainText('req_settings_offline')
  await expect(reset).toBeDisabled()
  await expect(root).toHaveClass(/dark/)
  await page.unroute(personal)
  await page.reload()
  await expect(reset).toBeEnabled()
  await expect(root).toHaveClass(/dark/)
  await page.addInitScript((id) => {
    if (location.hash !== '#remote') return
    Reflect.set(
      window,
      Symbol.for('mikka.web.server-transport'),
      Object.assign(() => true, {
        siteLinkKind: () => null,
        liveAllowed: () => true,
        getSnapshot: () => ({ version: 2, account: { server: 'https://other.example/mikka', user: { id } } }),
        getServers: () => [],
        subscribe: () => () => undefined,
      }),
    )
  }, user)
  await page.goto('/settings?section=appearance#remote')
  await expect(reset).toBeEnabled()
  await expect(root).not.toHaveClass(/dark/)
  expire()
  await page.goto('/')
  await expect(page.getByLabel('邮箱')).toBeVisible()
  await expect(root).not.toHaveClass(/dark/)
})

for (const sync of [true, false]) {
  test(`appearance reset only touches visible fields and respects sync=${sync}`, async ({ page }) => {
    const { wave2 } = await mockWorkspace(page)
    const stored = wave2.getPersonalValues()
    const hidden = {
      appearanceTheme: { value: 'oled', source: 'personal' as const },
      appearanceAccentColor: { value: '#7aa2ff', source: 'personal' as const },
      appearanceSync: { value: sync, source: 'personal' as const },
    }
    Object.assign(stored, hidden, {
      appearanceColorScheme: { value: 'light', source: 'personal' },
      chatFont: { value: 'sans', source: 'personal' },
      diffView: { value: 'split', source: 'personal' },
    })
    const root = page.locator('html')
    const reset = button(page, '恢复默认外观')
    await page.goto('/?view=settings&section=appearance')
    await expect(reset).toBeEnabled()
    await button(page, '深色').click()
    await expect(root).toHaveClass(/dark/)
    await expect(reset).toBeEnabled()
    await page.reload()
    await expect(reset).toBeEnabled()
    await expect(root).toHaveClass(/dark/)
    expect(stored.appearanceColorScheme.value).toBe(sync ? 'dark' : 'light')
    expect(wave2.mutations.filter((m) => m.path.endsWith('/settings/personal'))).toHaveLength(sync ? 1 : 0)

    const personal = '**/mikka/api/settings/personal?*'
    await page.route(personal, (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({
            status: 500,
            headers: { 'X-Request-Id': 'req_reset_500' },
            json: { error: 'internal' },
          })
        : route.fallback(),
    )
    await reset.click()
    await expect(button(page, '复制请求编号')).toContainText('req_reset_500')
    await expect(root).toHaveClass(/dark/)
    await expect(root).toHaveAttribute('data-chat-font', 'sans')
    await page.unroute(personal)
    await reset.click()
    await expect(button(page, '系统')).toHaveAttribute('aria-pressed', 'true')
    await expect(root).toHaveAttribute('data-chat-font', 'default')
    await expect(root).toHaveAttribute('data-diff-view', 'unified')
    expect(stored).toMatchObject(hidden)
    expect(stored.appearanceColorScheme.value).toBe(sync ? 'system' : 'light')
    expect(wave2.mutations.some((m) => m.path.endsWith('/settings/personal/reset'))).toBe(false)
  })
}

test('Wave 2: User Preferences (theme/chatFont/diffView), honest failure rollback, and live Keyboard Shortcuts (incl. Cmd+K everywhere)', async ({
  page,
}) => {
  await keyboardPlatform(page, 'Linux x86_64')
  const { wave2 } = await mockWorkspace(page)
  wave2.getPersonalValues().sendKey = { value: 'modEnter', source: 'personal' }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings')
  const groups = page.getByRole('complementary', { name: '设置分组' })

  await groups.getByRole('button', { name: '外观', exact: true }).click()
  await button(page, '深色').click()
  await button(page, '无衬线').click()
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'sans')
  const sansFont = await page
    .locator('.message')
    .first()
    .evaluate((el) => getComputedStyle(el).fontFamily)
  expect(sansFont.toLowerCase()).toContain('helvetica')

  await button(page, '易读字体').click()
  await button(page, '分栏对比').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  await expect(page.locator('html')).toHaveAttribute('data-diff-view', 'split')
  await expect
    .poll(
      () =>
        wave2.mutations.filter((m) => m.path.endsWith('/settings/personal') && m.method === 'PATCH').length,
    )
    .toBe(4)
  expect(wave2.mutations.every((m) => m.apiVersion === '1' && Boolean(m.idempotencyKey))).toBe(true)

  // Failed preference PATCH honestly rolls back DOM and does not persist unconfirmed state
  let failNextPatch = true
  await page.route('**/mikka/api/settings/personal**', (route) => {
    if (route.request().method() === 'PATCH' && failNextPatch) {
      failNextPatch = false
      return route.fulfill({
        status: 500,
        headers: { 'X-Request-Id': 'req_pref_500' },
        json: { error: 'internal' },
      })
    }
    return route.fallback()
  })
  await button(page, '浅色').click()
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_pref_500')
  await expect(page.locator('html')).toHaveClass(/dark/)

  // Reload clears local storage to prove server-side persistence hydrates DOM
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  await expect(page.locator('html')).toHaveAttribute('data-diff-view', 'split')

  // Live Keyboard Shortcut recording, runtime execution, conflict 409 handling, and reset
  await groups.getByRole('button', { name: '快捷键', exact: true }).click()
  const messageCaps = page
    .getByText('发送消息 / 换行', { exact: true })
    .locator('..')
    .locator('[data-slot="kbd"]')
  const themeCaps = page
    .getByText('切换浅色与深色模式', { exact: true })
    .locator('..')
    .locator('[data-slot="kbd"]')
  await expect(messageCaps).toHaveText(['Ctrl', 'Enter', 'Enter'])
  await page.getByRole('button', { name: '修改切换浅色与深色模式' }).click()
  await page.keyboard.press('Alt+KeyT')
  await expect(themeCaps).toHaveText(['Alt', 'T'])

  // Live runtime shortcut Alt+T toggles dark -> light immediately
  await page.keyboard.press('Alt+KeyT')
  await expect(page.locator('html')).not.toHaveClass(/dark/)

  // Binding a conflicting key surfaces 409 conflict + Request ID
  await page.getByRole('button', { name: '修改切换浅色与深色模式' }).click()
  await page.keyboard.press('Control+KeyK')
  await expect(page.getByText('快捷键与现有绑定冲突，请更换组合键')).toBeVisible()
  await expect(page.getByRole('button', { name: '复制请求编号' })).toContainText('ID: req_fix_')

  await expect(themeCaps).toHaveText(['Alt', 'T'])

  // Reset restores default key D
  await button(page, '恢复默认快捷键').click()
  await expect(page.getByText('D', { exact: true })).toBeVisible()
  await expect(themeCaps).toHaveText(['D'])
  await expect(messageCaps).toHaveText(['Ctrl', 'Enter', 'Enter'])
  await accessible(page)

  // Cmd/Ctrl + K opens and focuses the canonical Command Palette from Home view
  await page.goto('/?view=home')
  await expect(button(page, '命令面板')).toBeVisible()
  await expect(page.getByRole('combobox', { name: '搜索命令与页面' })).toHaveCount(0)
  await page.keyboard.press('Control+KeyK')
  const paletteSearch = page.getByRole('combobox', { name: '搜索命令与页面' })
  await expect(paletteSearch).toBeVisible()
  await expect(paletteSearch).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(paletteSearch).toHaveCount(0)
})

test('key caps follow live bindings, disabled actions and reset across header, palette and settings', async ({
  page,
}) => {
  await keyboardPlatform(page, 'Linux x86_64')
  const { wave2 } = await mockWorkspace(page)
  const values = wave2.getPersonalValues()
  values['keyboardShortcuts.search.open'] = { value: 'Alt+KeyJ', source: 'personal' }
  values['keyboardShortcuts.theme.toggle'] = { value: '', source: 'personal' }
  await page.goto('/?view=settings')
  const trigger = button(page, '命令面板')
  const caps = '[data-slot="kbd"]'
  const group = '[data-slot="kbd-group"]'
  const palette = page.locator('[data-slot="command-palette"]')
  await expect(trigger).toHaveAccessibleName('命令面板')
  await expect(trigger).toHaveAttribute('title', '命令面板')
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Alt+J')
  await expect(trigger.locator(group)).toHaveAttribute('aria-hidden', 'true')
  await expect(trigger.locator(caps)).toHaveText(['Alt', 'J'])
  await page
    .getByRole('complementary', { name: '设置分组' })
    .getByRole('button', { name: '快捷键', exact: true })
    .click()
  const change = button(page, '修改搜索线程与工作区')
  await change.click()
  await expect(page.getByText('请按下按键…')).toBeVisible()
  await page.keyboard.press('Control+Shift+KeyL')
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+Shift+L')
  await expect(trigger.locator(caps)).toHaveText(['Ctrl', 'Shift', 'L'])
  await page.keyboard.press('Alt+KeyJ')
  await expect(palette).toHaveCount(0)
  await page.keyboard.press('Control+Shift+KeyL')
  await expect(palette).toBeVisible()
  const theme = palette.locator('[data-command-id="action:toggle-theme"]')
  await expect(theme.locator(caps)).toHaveCount(0)
  await expect(theme).not.toHaveAttribute('aria-keyshortcuts')
  const settings = palette.locator('[data-command-id="action:open-settings"]')
  await expect(settings).toHaveAttribute('aria-keyshortcuts', 'Control+,')
  await expect(settings.locator(group)).toHaveAttribute('aria-hidden', 'true')
  await expect(settings.locator(caps)).toHaveText(['Ctrl', ','])
  await expect(palette.getByText('选择 ·').locator(caps)).toHaveText(['↑', '↓', 'Enter', 'Esc'])
  await page.keyboard.press('Escape')
  await button(page, '禁用搜索线程与工作区').click()
  await expect(trigger.locator(caps)).toHaveCount(0)
  await expect(trigger).not.toHaveAttribute('aria-keyshortcuts')
  await page.keyboard.press('Control+Shift+KeyL')
  await expect(palette).toHaveCount(0)
  await trigger.click()
  await expect(palette).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '恢复默认快捷键').click()
  await expect(trigger.locator(caps)).toHaveText(['Ctrl', 'K'])
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K')
})

test('key caps on Apple keyboards expose Meta in ARIA and the command glyph visually', async ({ page }) => {
  await keyboardPlatform(page, 'MacIntel')
  const { wave2 } = await mockWorkspace(page)
  wave2.getPersonalValues().sendKey = { value: 'modEnter', source: 'personal' }
  await page.goto('/?view=home')
  const trigger = button(page, '命令面板')
  await expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Meta+K')
  await expect(trigger.locator('[data-slot="kbd"]')).toHaveText(['⌘', 'K'])
  await expect(button(page, '发送')).toHaveAttribute('aria-keyshortcuts', 'Meta+Enter')
  await expect(page.locator('[data-slot="composer-shortcut-hint"] [data-slot="kbd"]')).toHaveText([
    '⌘',
    'Enter',
    'Enter',
  ])
  await page.keyboard.press('Meta+KeyK')
  await expect(page.getByRole('combobox', { name: '搜索命令与页面' })).toBeFocused()
})

test('saving one Bot leaves another Bot’s unsaved configuration open', async ({ page }) => {
  const { wave2 } = await mockWorkspace(page, true, undefined, { withExtraBot: true })
  const pending = deferred()
  await page.route('**/bots/*?*', async (route) => {
    if (route.request().method() === 'PATCH') await pending.promise
    await route.fallback()
  })
  await page.goto('/?view=settings')
  await page.getByRole('button', { name: 'Bot 管理', exact: true }).click()
  await page.getByRole('button', { name: '配置 发布检查 Bot' }).click()
  const name = page.getByLabel('Bot 名称')
  await name.fill('已保存的发布 Bot')
  const request = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().includes('/bots/'))
  await button(page, '保存配置').click()
  const body = (await request).postDataJSON()
  expect(body).not.toHaveProperty('defaultProfileId')
  await page.getByRole('button', { name: '配置 Coordinator', exact: true }).click()
  await expect(name).toHaveValue('Coordinator')
  await name.fill('未提交的新名称')
  pending.resolve()
  await expect(page.locator('.settings-shell').getByText('已保存的发布 Bot', { exact: true })).toBeVisible()
  await expect(name).toHaveValue('未提交的新名称')
  expect(wave2.mutations.filter((m) => m.method === 'PATCH' && m.path.includes('/bots/'))).toHaveLength(1)
})

test('Wave 2: Bot Configuration CRUD supports effort max, locked bound env, profile filtering, archiving, and confirmed deletion', async ({
  page,
}) => {
  const { wave2 } = await mockWorkspace(page, true, undefined, { withExtraBot: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings')
  const groups = page.getByRole('complementary', { name: '设置分组' })

  await groups.getByRole('button', { name: 'Bot 管理', exact: true }).click()
  const main = page.getByRole('main')
  const settings = main.locator('.settings-shell')
  await expect(settings.getByText('发布检查 Bot')).toBeVisible()
  await page.getByRole('button', { name: '配置 发布检查 Bot' }).click()
  await expect(page.getByRole('heading', { name: '配置 Bot · 发布检查 Bot' })).toBeVisible()
  const collapseBot = page.getByRole('button', { name: '收起 发布检查 Bot', exact: true })
  await expect(collapseBot).toHaveAttribute('aria-expanded', 'true')
  await collapseBot.click()
  const reopenBot = page.getByRole('button', { name: '配置 发布检查 Bot', exact: true })
  await expect(reopenBot).toHaveAttribute('aria-expanded', 'false')
  await reopenBot.click()

  // Bound environment is honestly read-only; personal workspace hides 团队共享; disabled profile excluded
  await expect(settings.getByText('生产构建环境 · 已锁定')).toBeVisible()
  await expect(page.getByLabel('可见范围')).toHaveCount(0)
  await page.getByLabel('默认规划 Worker').click()
  await expect(page.getByRole('option', { name: '代码审查专家' })).toHaveCount(0)
  await page.getByRole('option', { name: '交付规划师', exact: true }).click()
  await page.getByLabel('默认实现 Worker').click()
  await expect(page.getByRole('option', { name: '交付规划师' })).toHaveCount(0)
  await expect(page.getByRole('option', { name: '代码审查专家', exact: true })).toBeVisible()
  await expect(page.getByRole('option', { name: '已停用配置档' })).toHaveCount(0)
  await page.getByRole('option', { name: '代码审查专家', exact: true }).click()

  const nameInput = page.getByLabel('Bot 名称')
  await nameInput.fill('发布守卫 Bot')
  await page.getByLabel('调用别名').fill('release-guard')
  await page.getByLabel('推理强度').click()
  await page.getByRole('option', { name: '最高', exact: true }).click()
  await button(page, '保存配置').click()
  await expect(settings.getByText('发布守卫 Bot')).toBeVisible()
  expect(wave2.mutations.some((m) => m.method === 'PATCH' && m.path.includes('/bots/'))).toBe(true)

  // Archive and restore
  await page.getByRole('button', { name: '配置 发布守卫 Bot' }).click()
  await expect(page.getByLabel('默认规划 Worker')).toHaveText('交付规划师')
  await expect(page.getByLabel('默认实现 Worker')).toHaveText('代码审查专家')
  await button(page, '归档 Bot').click()
  await expect(page.getByRole('heading', { name: /已归档 Bot/ })).toBeVisible()
  const { promise: delayed, resolve: release } = deferred()
  await page.route('**/mikka/api/rpc', async (route) => {
    if (route.request().postDataJSON().action === 'bots.listArchivedOwnBots') await delayed
    await route.fallback()
  })
  await button(page, '取消归档').click()
  await expect(settings.getByRole('button', { name: '配置 发布守卫 Bot' })).toBeVisible()
  await expect(settings.getByText('发布守卫 Bot')).toBeVisible()
  await expect(settings.getByRole('heading', { name: /已归档 Bot/ })).toHaveCount(0)
  release()

  // Delete with confirmation Modal
  await page.getByRole('button', { name: '配置 发布守卫 Bot' }).click()
  await button(page, '删除 Bot').click()
  await expect(page.getByRole('heading', { name: '删除 发布守卫 Bot' })).toBeVisible()
  await button(page, '确认删除').click()
  await expect(main.getByText('发布守卫 Bot')).toHaveCount(0)
  await accessible(page)
})

test('Wave 2: Model Subscriptions OAuth (Codex device + Claude callback), GitHub/Slack handoff URLs, /settings return route, and Pricing-at-Cost Billing', async ({
  page,
}) => {
  await mockWorkspace(page, true, undefined, { withExtraBot: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=integrations&app=github')

  // /settings?section=integrations lands directly on 外部集成 (OAuth callback return route)
  await expect(page.getByRole('heading', { name: '外部集成', exact: true })).toBeVisible()
  await expect(page.getByText('aspectly-dev · 2 个仓库')).toBeVisible()
  await expect(page.getByText('Aspectly Labs · 监听 2 个频道')).toBeVisible()
  await expect(page.getByText('通过 OAuth 同步议题与状态更新')).toBeVisible()
  await expect(button(page, '连接 Linear')).toBeDisabled()
  await expect(button(page, '连接 Linear')).toHaveAttribute('title', '当前环境未启用 Linear 同步')

  // GitHub reconnect returns to the workspace that started the flow
  await button(page, 'GitHub 操作').click()
  await page.getByRole('menuitem', { name: '断开 GitHub', exact: true }).click()
  const ghConnect = page.getByRole('link', { name: '连接 GitHub' })
  await expect(ghConnect).toHaveAttribute(
    'href',
    '/mikka/api/integrations/github/connect?returnTo=' +
      encodeURIComponent('/settings?section=integrations&app=github&workspace=' + workspace.id),
  )

  // Slack uninstall requires confirmation Modal; reconnect returns connect link without leaking raw 43-char token in DOM
  await button(page, 'Slack 操作').click()
  await page.getByRole('menuitem', { name: '卸载', exact: true }).click()
  await expect(page.getByRole('heading', { name: '卸载工作区 Slack' })).toBeVisible()
  await button(page, '确认卸载').click()
  await button(page, '连接 Slack').click()
  const slackLink = page.getByRole('link', { name: '继续完成 Slack 授权' })
  await expect(slackLink).toHaveAttribute(
    'href',
    '/mikka/api/integrations/slack/connect?intent=' + 'S'.repeat(43) + '&settings=integrations',
  )
  await expect(page.getByText('S'.repeat(43))).toHaveCount(0)

  const groups = page.getByRole('complementary', { name: '设置分组' })

  // Model Subscriptions: Codex device code + poll, Claude Max callback_handoff + callback, confirmation Modal on disconnect
  await groups.getByRole('button', { name: '模型与订阅', exact: true }).click()
  await expect(page.getByText('Claude Max · alex@aspectly.dev')).toBeVisible()
  await button(page, '暂停').click()
  await expect(page.getByText('已暂停')).toBeVisible()
  await button(page, '恢复').click()
  await expect(page.getByText('已连接').first()).toBeVisible()

  // Codex device flow (verify retry-stable Idempotency-Key on failed connect retry)
  const connectKeys: string[] = []
  let failFirstConnect = true
  await page.route('**/mikka/api/subscriptions**', (route) => {
    const req = route.request()
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as { action?: string; provider?: string }
      if (body.action === 'connect' && body.provider === 'codex') {
        connectKeys.push(req.headers()['idempotency-key'] ?? '')
        if (failFirstConnect) {
          failFirstConnect = false
          return route.fulfill({ status: 503, json: { error: 'subscription_unavailable' } })
        }
      }
    }
    return route.fallback()
  })
  await button(page, '连接 Codex').click()
  await expect(page.getByText('订阅连接服务暂不可用，请稍后重试')).toBeVisible()
  await button(page, '连接 Codex').click()
  await expect(page.getByText('ABCD-1234')).toBeVisible()
  expect(connectKeys).toHaveLength(2)
  expect(connectKeys[0]).toBeTruthy()
  expect(connectKeys[1]).toBe(connectKeys[0])
  await expect(page.getByRole('link', { name: '前往授权' })).toHaveAttribute(
    'href',
    'https://auth.openai.com/codex/device',
  )
  await button(page, '检查授权状态').click()
  await expect(page.getByText('Codex · codex@aspectly.dev')).toBeVisible()

  // Claude Max callback handoff flow
  await button(page, '连接 Claude Max').click()
  await expect(page.getByRole('link', { name: '前往授权' })).toHaveAttribute(
    'href',
    /https:\/\/claude\.ai\/oauth\/authorize/,
  )
  await page.getByLabel('授权回调码或链接').fill('code-demo-12345')
  await button(page, '完成连接').click()
  await expect(page.getByText('Claude Max · claude2@aspectly.dev')).toBeVisible()

  // Billing & Usage (pricing at cost, real 6-value executionAccount labels, zero referrals)
  await groups.getByRole('button', { name: '账单与用量', exact: true }).click()
  await expect(page.getByText('按成本透明计费')).toBeVisible()
  await expect(page.getByText('$31.00')).toBeVisible()
  await expect(page.getByText('Pro · 生效中')).toBeVisible()
  await expect(page.getByText('18', { exact: true })).toBeVisible()
  await expect(page.getByText('已连接订阅', { exact: true })).toBeVisible()
  await expect(page.getByText('运行时 · E2B 云端沙箱')).toBeVisible()
  await expect(page.getByText(/claude_subscription|api_key|native_login/)).toHaveCount(0)
  await expect(page.getByText(/邀请返利|推荐计划|referral/i)).toHaveCount(0)
  await button(page, '管理账单与发票').click()
  await expect(page.getByRole('link', { name: '打开账单门户' })).toBeVisible()
  await accessible(page)
})

test('workspace billing uses server offers and explicit authenticated checkout, never a return flag', async ({
  page,
}) => {
  const { wave2, actions } = await mockWorkspace(page)
  const { billing } = wave2
  Object.assign(billing.billing, {
    live: false,
    hasCustomer: false,
    entitlementPlan: 'free',
    plan: null,
    status: null,
  })
  const accountWorkspaceId = teamWorkspace.id
  const requests: unknown[] = []
  page.on('request', (request) => {
    if (
      request.method() === 'POST' &&
      request.url().endsWith('/workspaces/' + accountWorkspaceId + '/billing')
    ) {
      expect(request.headers()['idempotency-key']).toBeTruthy()
      requests.push(request.postDataJSON())
    }
  })
  await page.route('**/api/billing/catalog?*', (route) => {
    expect(new URL(route.request().url()).searchParams.get('workspace')).toBe(accountWorkspaceId)
    const plan = {
      id: 'team',
      name: 'Team',
      stripePriceId: 'price_team',
      amountCents: 4300,
      currency: 'usd',
      interval: 'month',
      includedCreditCents: 4300,
      seatModel: 'per_seat',
      active: true,
    }
    return route.fulfill({
      json: {
        configured: true,
        plans: [plan, { ...plan, name: 'Retired', active: false }],
        creditConversion: { topUpAmountsUsd: [25] },
        activeOffer: {
          planId: 'team',
          introAmountCents: 500,
          introInterval: 'week',
          introCreditCents: 500,
          endsAt: '2099-01-01T00:00:00Z',
        },
      },
    })
  })
  await page.goto(
    '/settings?section=billing&workspace=' + accountWorkspaceId + '&topup=success&session_id=example',
  )
  const choose = button(page, '切换至 研发工作区 查看账单')
  await expect(choose).toBeVisible()
  expect(actions).not.toContain('workspace.switchWorkspace')
  await choose.click()
  await expect(page.getByText(/每席位每月 .*43.00.*首周 .*5.00/)).toBeVisible()
  await expect(button(page, '管理账单与发票')).toHaveCount(0)
  await expect(button(page, '订阅 Retired')).toHaveCount(0)
  await expect(page.getByText(/充值成功|付款成功/)).toHaveCount(0)
  expect(requests).toEqual([])
  await button(page, '订阅 Team').click()
  const link = page.getByRole('link', { name: '前往结算' })
  await expect(link).toHaveAttribute('href', 'https://checkout.stripe.com/c/pay/test')
  await button(page, '充值 USD 25').click()
  await expect
    .poll(() => requests)
    .toEqual([
      { action: 'checkout', priceId: 'price_team', accountWorkspaceId },
      { action: 'topup', amount: 25, locale: 'zh-CN', accountWorkspaceId },
    ])
  await expect(link).toBeVisible()
  billing.canPurchasePlatform = false
  billing.billing.hasCustomer = true
  await button(page, '刷新账单').click()
  await expect(button(page, '管理账单与发票')).toBeVisible()
  await expect(link).toHaveCount(0)
  await expect(button(page, '充值 USD 25')).toHaveCount(0)
  await expect(button(page, '订阅 Team')).toHaveCount(0)
  await page.route('**/workspaces/*/billing', (route) =>
    route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } }),
  )
  await button(page, '管理账单与发票').click()
  await expect(page.getByText(/账单管理仅限/)).toBeVisible()
  await expect(page.getByText('$31.00')).toHaveCount(0)
})

test('workspace billing hides stale financial data after revocation and keeps personal usage', async ({
  page,
}) => {
  const { wave2 } = await mockWorkspace(page, true, undefined, { startInTeam: true })
  let scope = 'workspace'
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action !== 'usage.getUsage') return route.fallback()
    if (scope === 'removed') return route.fulfill({ status: 403 })
    const totals = { threads: 4, seconds: 180 }
    const bots = [{ id: bot.id, name: scope === 'own' ? '我的助手' : '同事的助手', ...totals }]
    return route.fulfill({ json: { version: 1, ok: true, result: { month: args[0], scope, totals, bots } } })
  })
  wave2.billing.canManagePayments = false
  await page.goto('/settings?section=billing')
  await expect(page.getByText('当前账单为只读。')).toBeVisible()
  await expect(button(page, '管理账单与发票')).toHaveCount(0)
  wave2.billing.billing.configured = false
  await button(page, '刷新账单').click()
  await expect(page.getByText('当前服务器未启用付款。')).toBeVisible()
  await expect(page.getByText('$31.00')).toBeVisible()
  await expect(page.getByText('同事的助手')).toBeVisible()
  scope = 'own'
  await page.route('**/workspaces/*/billing', (route) =>
    route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } }),
  )
  await button(page, '刷新账单').click()
  await expect(page.getByText(/账单管理仅限/)).toBeVisible()
  await expect(page.getByText('$31.00')).toHaveCount(0)
  await expect(page.getByText('近期额度记录')).toHaveCount(0)
  await expect(page.getByText('同事的助手')).toHaveCount(0)
  await expect(page.getByText('我的助手')).toBeVisible()
  await expect(page.getByText('本月线程数')).toBeVisible()
  scope = 'removed'
  await button(page, '刷新账单').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('我的助手')).toHaveCount(0)
  await expect(page.getByText('本月线程数')).toHaveCount(0)
})

test('only team admins can confirm takeover of a paused Bot, independently of personal archives', async ({
  page,
}) => {
  const { wave2, actions } = await mockWorkspace(page, true, undefined, { startInTeam: true })
  const paused = { id: crypto.randomUUID(), name: '交接助手', color: 'blue', shape: 'circle' }
  wave2.pausedBots.push(paused)
  const viewer = wave2.teamMembers[0]
  const members = async () => {
    await page.goto('/?view=settings')
    await button(page, '成员与角色').click()
    await expect(page.getByRole('heading', { name: /工作区成员/ })).toBeVisible()
  }
  viewer.role = 'member'
  await members()
  await expect(button(page, '接管')).toHaveCount(0)
  expect(actions).not.toContain('workspace-settings.listArchivedBots')

  viewer.role = 'admin'
  await members()
  await expect(button(page, '接管')).toBeVisible()
  await button(page, '撤销邀请').click()
  await expect(page.getByText('pending@example.test')).toHaveCount(0)
  await button(page, '接管').click()
  const dialog = page.getByRole('dialog', { name: '接管 ' + paused.name })
  await expect(dialog).toContainText('使用你的资源')
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(actions).not.toContain('workspace-settings.takeOverArchivedBot')

  await button(page, '接管').click()
  viewer.role = 'member'
  await button(page, '确认接管').click()
  await expect(dialog).toContainText('没有此工作区的访问权限')
  expect(wave2.pausedBots).toEqual([paused])
  viewer.role = 'admin'
  await button(page, '确认接管').click()
  await expect(dialog).toHaveCount(0)
  await expect(button(page, '接管')).toHaveCount(0)
  const writes = wave2.mutations.filter((m) => m.action === 'workspace-settings.takeOverArchivedBot')
  expect(writes).toHaveLength(2)
  expect(writes[0].idempotencyKey).toBeTruthy()
  expect(writes[1].idempotencyKey).toBe(writes[0].idempotencyKey)
  await button(page, 'Bot 管理').click()
  await expect(button(page, '配置 ' + paused.name)).toBeVisible()
  await expect(button(page, '取消归档')).toHaveCount(0)
  expect(actions).not.toContain('bots.archiveBot')
})

test('Wave 2: Workspace Members & Roles enforces team scope, invites, alreadyMember feedback, role changes, and last-admin protection', async ({
  page,
}) => {
  const { actions } = await mockWorkspace(page, true, undefined, { startInTeam: false })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings')
  const groups = page.getByRole('complementary', { name: '设置分组' })

  // Personal workspace shows honest guidance instead of broken invite form
  await groups.getByRole('button', { name: '成员与角色', exact: true }).click()
  await expect(button(page, '创建团队工作区')).toBeVisible()

  expect(actions).not.toContain('workspace-settings.listArchivedBots')

  // Switch to team workspace and reopen Settings -> 成员与角色
  await groups.getByRole('button', { name: '工作区常规', exact: true }).click()
  await page.getByRole('button', { name: /研发工作区/ }).click()
  await expect(page.getByRole('button', { name: '切换工作区' })).toHaveAttribute('title', '研发工作区')
  await page.goto('/?view=settings')
  await groups.getByRole('button', { name: '成员与角色', exact: true }).click()

  // Inviting existing member surfaces explicit alreadyMember feedback
  await page.getByLabel('成员邮箱').fill('lin@example.test')
  await button(page, '发送邀请').click()
  await expect(page.getByText('lin@example.test 已是工作区成员')).toBeVisible()

  // Invite a new teammate & revoke pending invitation
  await page.getByLabel('成员邮箱').fill('newdev@example.test')
  await button(page, '发送邀请').click()
  await expect(page.getByText('newdev@example.test')).toBeVisible()
  await expect(button(page, '复制链接')).toBeVisible()
  await expect(
    page.getByText(new URL('/mikka/invite/' + 'a'.repeat(64), page.url()).href, { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: '撤销邀请' }).first().click()
  await expect(page.getByText('pending@example.test')).toHaveCount(0)

  // Last-admin protection surfaces localized workspaceOperationFailed message
  await page.getByLabel('更改 Alex 角色').click()
  await page.getByRole('option', { name: '成员', exact: true }).click()
  await expect(page.getByText('工作区至少需要保留一位管理员')).toBeVisible()

  // Promote Lin to admin & remove/restore Lin
  await page.getByLabel('更改 Lin 角色').click()
  await page.getByRole('option', { name: '管理员', exact: true }).click()
  await button(page, '移除').click()
  await expect(button(page, '恢复')).toBeVisible()
  await button(page, '恢复').click()
  await expect(button(page, '移除')).toBeVisible()
  await accessible(page)
})

test('Wave 2: Skills & MCP supports flat workspace MCP toggle, account-wide servers, separate Bot instructions, confirmed MCP delete, and 390px mobile responsiveness', async ({
  page,
}) => {
  await mockWorkspace(page, true, undefined, { startInTeam: true, withExtraBot: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=settings')
  const groups = page.getByRole('complementary', { name: '设置分组' })

  await groups.getByRole('button', { name: '技能与 MCP', exact: true }).click()

  // Flat workspace MCP toggle succeeds cleanly without ZodError
  await expect(page.getByText('Sentry Issues · 工作区')).toBeVisible()
  for (const name of ['Sentry Issues · 工作区', 'Context7 Docs']) {
    const row = page.locator('[data-slot="mcp-card"]', { hasText: name })
    await row.getByRole('button', { name: '已启用' }).click()
    await row.getByRole('button', { name: '已停用' }).click()
    await expect(row.getByRole('button', { name: '已启用' })).toBeVisible()
  }
  await expect(page.getByText('服务版本不匹配')).toHaveCount(0)

  // Add personal MCP via Modal + confirmed deletion
  await button(page, '添加 MCP').click()
  await page.getByLabel('名称').fill('Linear MCP')
  await page.getByLabel('服务地址').fill('https://mcp.linear.app/sse')
  await button(page, '添加').click()
  await expect(page.getByText('Linear MCP', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '删除' }).last().click()
  await expect(page.getByRole('heading', { name: '删除 Linear MCP' })).toBeVisible()
  await button(page, '确认删除').click()
  await expect(page.getByText('Linear MCP', { exact: true })).toHaveCount(0)

  // Toggle skill & install from catalog on Skills tab
  await page.getByRole('tab', { name: /技能/ }).click()
  await expect(page.getByText('Security Audit', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '已启用' }).first().click()
  await expect(page.getByRole('button', { name: '已停用' }).first()).toBeVisible()
  await page.getByLabel('搜索技能目录').fill('React')
  await expect(page.getByText('React Perf Review')).toBeVisible()
  await button(page, '安装').click()
  await expect(page.getByText('已安装技能 · 2')).toBeVisible()

  await expect(page.getByRole('tab', { name: 'Bot 绑定' })).toHaveCount(0)
  await groups.getByRole('button', { name: 'Bot 管理', exact: true }).click()
  await page.getByRole('button', { name: '配置 Coordinator', exact: true }).click()
  await expect(page.getByLabel('Bot 专属指令')).toHaveValue('优先汇总 PR 与关键阻塞项')
  await page.getByLabel('Bot 专属指令').fill('先运行单测并输出变更风险')
  await page.getByLabel('Bot 名称').fill('主控 Bot')
  await button(page, '保存配置').click()
  await expect(page.getByRole('heading', { name: '配置 Bot · 主控 Bot' })).toBeVisible()
  await expect(button(page, '保存配置')).toBeEnabled()
  await expect(page.getByLabel('Bot 专属指令')).toHaveValue('先运行单测并输出变更风险')
  await button(page, '保存指令').click()
  await expect(button(page, '保存指令')).toBeDisabled()
  await accessible(page)

  // Responsive 390x844 mobile viewport check across all new Wave 2 panels (zero horizontal overflow & zero a11y violations)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const label of ['外部集成', '账单与用量', 'Bot 管理', '技能与 MCP', '成员与角色']) {
    await page.getByLabel('设置分区').click()
    await page.getByRole('option', { name: label, exact: true }).click()
    await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible()
    await accessible(page)
  }
})

const desktopQuery = () =>
  new URLSearchParams({
    desktop: '1',
    desktop_state: crypto.randomUUID(),
    desktop_callback: 'http://localhost:48123/auth/callback',
  })

test('desktop handoff requires visible account confirmation and only navigates through the API', async ({
  page,
}) => {
  await mockWorkspace(page)
  const workspaceReads: string[] = []
  await page.route(/\/api\/(workspace\/switcher|settings\/personal)/, (route) => {
    workspaceReads.push(route.request().url())
    return route.fulfill({ status: 503 })
  })
  const query = desktopQuery()
  const returns: URL[] = []
  await page.route('**/mikka/api/desktop/return?*', (route) => {
    returns.push(new URL(route.request().url()))
    return route.fulfill({ status: 204 })
  })
  await page.goto('/en/sign-in?' + query)
  await expect(page.getByText('test@example.test')).toBeVisible()
  expect(returns).toHaveLength(0)
  await page.getByTestId('desktop-continue').click()
  await expect.poll(() => returns.length).toBe(1)
  expect(returns[0].searchParams.get('state')).toBe(query.get('desktop_state'))
  expect(returns[0].searchParams.get('callback')).toBe('http://127.0.0.1:48123/auth/callback')
  await page.goto('/sign-in?' + query + '&desktop=1')
  await expect(page.getByRole('alert')).toContainText('登录请求无效')
  expect(returns).toHaveLength(1)
  expect(workspaceReads).toEqual([])
})

test('desktop social login resumes on site once, before an explicit handoff', async ({ page }) => {
  await mockWorkspace(page, false)
  const params = desktopQuery()
  const state = params.get('desktop_state')
  const attempts: URL[] = []
  const returns: URL[] = []
  await page.route('**/mikka/api/desktop/config', (route) =>
    route.fulfill({
      json: {
        emailEnabled: false,
        googleEnabled: true,
        githubEnabled: true,
      },
    }),
  )
  await page.route('**/mikka/api/auth/get-session?*', (route) =>
    route.fulfill({
      json: attempts.length
        ? { user: { id: user, email: 'member@example.test' }, session: { id: 'proof' } }
        : null,
    }),
  )
  await page.route('**/mikka/api/auth/sign-in/social', (route) => {
    const body = route.request().postDataJSON()
    expect(body).toMatchObject({ provider: 'google', disableRedirect: true })
    expect(new URL(body.errorCallbackURL).searchParams.has('continue')).toBe(false)
    attempts.push(new URL(body.callbackURL))
    return route.fulfill({ json: { url: 'https://login.example.test/authorize', redirect: false } })
  })
  await page.route('https://login.example.test/authorize', (route) =>
    route.fulfill({ status: 302, headers: { location: attempts[0].href } }),
  )
  await page.route('**/mikka/api/desktop/return?*', (route) => {
    returns.push(new URL(route.request().url()))
    return route.fulfill({ status: 204 })
  })
  await page.goto('/sign-in?' + params + '&continue=google&addAccount=1')
  await expect(page.getByText('member@example.test')).toBeVisible()
  expect(attempts).toHaveLength(1)
  expect(attempts[0].origin).toBe(new URL(page.url()).origin)
  expect(attempts[0].pathname).toBe('/sign-in')
  expect(attempts[0].searchParams.get('desktop_state')).toBe(state)
  expect(attempts[0].searchParams.has('continue')).toBe(false)
  expect(attempts[0].searchParams.has('addAccount')).toBe(false)
  expect(returns).toHaveLength(0)
  await page.getByTestId('desktop-continue').click()
  await expect.poll(() => returns.length).toBe(1)
  expect(returns[0].searchParams.get('state')).toBe(state)
})

test('web connection returns to the local API after explicit identity confirmation', async ({ page }) => {
  await mockWorkspace(page)
  const callback = 'https://app.example.test/mikka/api/web/complete'
  const state = crypto.randomUUID()
  const query = new URLSearchParams({ web: '1', web_callback: callback, web_state: state })
  const returns: URL[] = []
  await page.route('**/mikka/api/web/return?*', (route) => {
    returns.push(new URL(route.request().url()))
    return route.fulfill({ status: 204 })
  })
  await page.goto('/sign-in?' + query)
  await expect(page.getByText('test@example.test')).toBeVisible()
  expect(returns).toHaveLength(0)
  await page.getByTestId('web-continue').press('Enter')
  await expect.poll(() => returns.length).toBe(1)
  expect(Object.fromEntries(returns[0].searchParams)).toEqual({ callback, state })
  await page.goto('/sign-in?' + query + '&desktop=1')
  await expect(page.getByRole('alert')).toContainText('登录请求无效')
  expect(returns).toHaveLength(1)
})

test('SSO stays available without passwords and rejects an invalid provider destination', async ({
  page,
}) => {
  await mockWorkspace(page, false)
  await page.route('**/mikka/api/desktop/config', (route) =>
    route.fulfill({
      json: {
        emailEnabled: false,
        googleEnabled: false,
        githubEnabled: true,
      },
    }),
  )
  const calls: string[] = []
  await page.route('**/mikka/api/auth/sign-in/sso', (route) => {
    const body = route.request().postDataJSON()
    calls.push(body.email)
    expect(body.callbackURL).toBe(page.url())
    expect(body.password).toBeUndefined()
    return route.fulfill({ json: { url: 'http://login.invalid/' } })
  })
  await page.goto('/sign-in?next=%2Fsettings')
  await expect(button(page, '使用 GitHub 登录')).toBeVisible()
  await expect(button(page, '使用 Google 登录')).toHaveCount(0)
  await button(page, '企业单点登录').click()
  await page.getByLabel('工作邮箱').fill('member@example.test')
  await button(page, '继续').click()
  await expect(page.getByRole('alert')).toContainText('无法启动登录')
  expect(calls).toEqual(['member@example.test'])
})

test('desktop signup authenticates a new account before confirmation', async ({ page }) => {
  await mockWorkspace(page, false)
  const query = desktopQuery()
  await page.goto('/sign-up?' + query)
  await expect(page.getByRole('heading', { name: '创建 Mikka 账号' })).toBeVisible()
  await button(page, '已有账号，去登录').click()
  await page.getByLabel('邮箱').fill('test@example.test')
  await button(page, '继续').click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await button(page, '登录').click()
  await expect(button(page, '使用此账号继续')).toBeVisible()
  await button(page, '使用其他账号').click()
  await expect(page.getByLabel('邮箱')).toBeVisible()
})

test('desktop identity failure must not become an anonymous login', async ({ page }) => {
  await mockWorkspace(page)
  await page.route('**/mikka/api/auth/get-session?disableCookieCache=true', (route) =>
    route.fulfill({ status: 503 }),
  )
  const query = desktopQuery()
  await page.goto('/sign-in?' + query)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByLabel('邮箱')).toHaveCount(0)
  await expect(page.getByTestId('desktop-continue')).toHaveCount(0)
})

test('desktop handoff refuses a replaced browser session even for the same user', async ({ page }) => {
  await mockWorkspace(page)
  await page.goto('/sign-in?' + desktopQuery())
  const confirm = page.getByTestId('desktop-continue')
  await expect(confirm).toBeVisible()
  await page.route('**/mikka/api/auth/get-session?disableCookieCache=true', (route) => {
    const result = { user: { id: user, email: 'test@example.test' }, session: { id: 'changed' } }
    return route.fulfill({ json: result })
  })
  await confirm.click()
  await expect(page.getByRole('alert')).toContainText('无法确认此账号')
})

test('the selected server can disable email login', async ({ page }) => {
  await mockWorkspace(page, false)
  await page.route('**/mikka/api/desktop/config', (route) =>
    route.fulfill({ json: { emailEnabled: false, githubEnabled: false, googleEnabled: false } }),
  )
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('未启用邮箱登录')
  await expect(page.getByLabel('邮箱')).toHaveCount(0)
})

test('site links sign in on the issuing server without offering a remote account', async ({ page }) => {
  await mockWorkspace(page, false)
  await page.addInitScript(() => {
    Reflect.set(
      window,
      Symbol.for('mikka.web.server-transport'),
      Object.assign(() => true, {
        siteLinkKind: (url: URL) =>
          url.pathname === '/w/alpha' || url.pathname === '/alpha'
            ? 'authentication'
            : url.searchParams.get('section') === 'plugins' && url.searchParams.get('app') === 'github'
              ? 'github'
              : null,
        getSnapshot: () => ({ account: null, expiredServer: null }),
        getServers: () => [],
        subscribe: () => () => undefined,
      }),
    )
  })
  for (const path of ['/w/alpha', '/alpha', '/?section=plugins&app=github']) {
    await page.goto(path)
    await expect(page.getByLabel('邮箱')).toBeVisible()
    await expect(button(page, '更改服务器')).toHaveCount(0)
  }
  await page.goto('/')
  await expect(button(page, '更改服务器')).toBeVisible()
})

for (const organization of [false, true]) {
  const kind = organization ? 'organization-invite' : 'invite'
  const token = 'a'.repeat(64)
  const path = '/' + kind + '/' + token
  const preview = '**/mikka/api/' + (organization ? 'organization-invitations/' : 'invitations/') + token
  test(
    kind + ' resumes after sign-in and accepts only on confirmation without a workspace',
    async ({ page }) => {
      await mockWorkspace(page, false)
      const reads: string[] = []
      await page.route(/\/api\/(workspace\/switcher|settings\/personal)/, (route) => {
        reads.push(route.request().url())
        return route.fulfill({ status: 503 })
      })
      const target = organization ? { organizationName: 'Test org' } : { workspaceName: 'Test team' }
      await page.route(preview, (route) =>
        route.fulfill({ json: { ...target, inviterName: 'Alex', role: 'member' } }),
      )
      const attempts: string[] = []
      await page.route(organization ? '**/organization-invitations/accept' : '**/api/rpc', (route) => {
        const req = route.request()
        const body = req.postDataJSON()
        if (organization) expect(body).toEqual({ token })
        else expect(body).toMatchObject({ action: 'workspace.acceptWorkspaceInvitation', args: [token] })
        attempts.push(req.headers()['idempotency-key'])
        if (attempts.length === 1) return route.fulfill({ status: 403 })
        return route.fulfill({
          json: organization
            ? { joined: true, role: 'member', organizationId: id }
            : { version: 1, ok: true, result: { ok: true, data: { workspaceId: workspace.id } } },
        })
      })
      await page.goto('/en' + path)
      await button(page, '登录后加入').click()
      await expect(page.getByLabel('邮箱')).toBeVisible()
      expect(new URL(page.url()).searchParams.get('next')).toBe(path)
      await page.getByLabel('邮箱').fill('test@example.test')
      await button(page, '继续').click()
      await page.getByLabel('密码').fill(crypto.randomUUID())
      await button(page, '登录').click()
      await expect(page).toHaveURL(path)
      await expect(page.getByText('test@example.test')).toBeVisible()
      expect(attempts).toHaveLength(0)
      await button(page, '接受邀请').click()
      await expect(page.getByRole('alert')).toBeVisible()
      await button(page, '接受邀请').click()
      await expect(page.getByRole('status')).toContainText('已加入')
      expect(attempts[0]).toBeTruthy()
      expect(attempts).toEqual([attempts[0], attempts[0]])
      expect(reads).toEqual([])
    },
  )

  test(kind + ' cannot be accepted after expiry', async ({ page }) => {
    await mockWorkspace(page)
    await page.route(preview, (route) =>
      route.fulfill({ status: 404, json: { error: 'invitationNotFound' } }),
    )
    await page.goto(path)
    await expect(page.getByRole('alert')).toContainText('邀请已失效')
    await expect(button(page, '接受邀请')).toHaveCount(0)
  })
}

test('signed-in Composio returns use the exact server callback after login or registration', async ({
  page,
}) => {
  await mockWorkspace(page)
  const callback = '/api/integrations/composio/callback'
  await page.route('**/mikka' + callback, (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'Connected' }),
  )
  for (const action of ['sign-in', 'sign-up']) {
    await page.goto('/' + action + '?next=' + encodeURIComponent(callback))
    await expect(page).toHaveURL('/mikka' + callback)
    await expect(page.locator('body')).toHaveText('Connected')
  }
})

test('signed-in browser follows only supported local login destinations', async ({ page }) => {
  await mockWorkspace(page)
  for (const target of [
    '/settings?section=integrations',
    '//other.invalid',
    '/\\other.invalid',
    '/api/rpc',
    '/api/integrations/composio/callback?next=//other.invalid',
  ]) {
    await page.goto('/sign-in?next=' + encodeURIComponent(target))
    await expect(page).toHaveURL(target.startsWith('/settings') ? target : '/')
  }
})

const githubToken = 'ghi_' + 'A'.repeat(43)
const githubReturn = '/?section=plugins&app=github'
test('a link to the current workspace settles at home without a navigation loop', async ({ page }) => {
  const { actions } = await mockWorkspace(page)
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  await page.route('**/api/rpc', (route) => {
    const body = route.request().postDataJSON()
    if (body.action !== 'desktop.workspaceLink') return route.fallback()
    expect(body.args).toEqual(['alpha'])
    return route.fulfill({ json: { version: 1, ok: true, result: { workspaceId: workspace.id } } })
  })
  for (const path of ['/w/alpha', '/alpha']) {
    await page.goto(path)
    await expect(page).toHaveURL('/')
    await expect(button(page, '切换工作区')).toBeVisible()
  }
  expect(actions).not.toContain('workspace.switchWorkspace')
  expect(errors).toEqual([])
})

test('GitHub settings links preserve the result and require a confirmed workspace', async ({ page }) => {
  const { actions } = await mockWorkspace(page)
  const path = '/settings?section=connections&app=github&workspace='
  const callback = path + teamWorkspace.id + '&github=link-failed&reason=cancelled'
  await page.goto(path + crypto.randomUUID())
  await expect(page.getByText('当前账号无法打开此工作区。')).toBeVisible()
  await page.goto(callback)
  const choose = button(page, '切换至 研发工作区 查看 GitHub')
  await expect(choose).toBeVisible()
  expect(actions).not.toContain('workspace.switchWorkspace')
  await choose.click()
  await expect(page.getByText('GitHub 连接失败，请检查登录账号后重试。')).toBeVisible()
  await expect(page).toHaveURL(callback)
  expect(actions.filter((action) => action === 'workspace.switchWorkspace')).toHaveLength(1)
})

test('Slack workspace links require an explicit switch and preserve the callback on the target', async ({
  page,
}) => {
  // Separate the initial settings read from the socket-open refresh that covers the connection gap.
  const { promise: ticketReady, resolve: release } = deferred()
  const { actions } = await mockWorkspace(page, true, undefined, { ticketReady })
  const target = teamWorkspace.id
  const path = '/settings?section=integrations&app=slack&workspace=' + target
  const reads: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/integrations/slack'))
      reads.push(request.method() + ' ' + url.searchParams.get('workspaceId'))
  })
  await page.goto(path)
  const choose = button(page, '切换至 研发工作区 查看 Slack')
  await expect(choose).toBeVisible()
  expect(actions).not.toContain('workspace.switchWorkspace')
  expect(reads).toEqual([])
  await expect(page.locator('[data-slot="workspace-tab"]')).toHaveCount(0)
  await choose.click()
  await expect(button(page, 'Slack 操作')).toBeVisible()
  await expect(page).toHaveURL(path)
  expect(reads).toEqual(['GET ' + target])
  expect(actions.filter((action) => action === 'workspace.switchWorkspace')).toHaveLength(1)
  release()
  await expect.poll(() => reads).toEqual(['GET ' + target, 'GET ' + target])
  await page.goto(path + '&installation=cancelled')
  await expect(page.getByText('已取消 Slack 授权')).toBeVisible()
  await page.goto('/?section=plugins&app=slack&installation=connected&workspaceId=' + target)
  await expect(page.getByText('已连接 Slack', { exact: true })).toBeVisible()
  await page.goto('/?section=plugins&app=slack&installation=failed')
  await expect(page.getByText('Slack 连接失败，请核对登录账号后重试。')).toBeVisible()
  expect(reads.every((entry) => entry === 'GET ' + target)).toBe(true)
})

test('Slack does not open a missing workspace or trust a success flag alone', async ({ page }) => {
  const { actions } = await mockWorkspace(page)
  const path = '/settings?section=connections&app=slack&workspace='
  for (const value of [crypto.randomUUID(), workspace.id + '&workspace=' + workspace.id]) {
    await page.goto(path + value)
    await expect(page.getByText('当前账号无法打开此工作区。')).toBeVisible()
    await expect(button(page, 'Slack 操作')).toHaveCount(0)
  }
  expect(actions).not.toContain('workspace.switchWorkspace')
  await page.route('**/api/integrations/slack?*', (route) =>
    route.fulfill({
      json: { configured: true, viewerId: user, workspaceId: workspace.id, installation: null, channels: [] },
    }),
  )
  await page.goto(path + workspace.id + '&installation=connected')
  await expect(button(page, '连接 Slack')).toBeVisible()
  await expect(page.getByText('已连接 Slack', { exact: true })).toHaveCount(0)
})

test('GitHub and Slack handoffs use the selected installation and its mount', async ({ page }) => {
  await mockWorkspace(page)
  const server = 'https://selected.example.test/custom'
  const starts: string[] = []
  await page.route('**/api/integrations/github/connect/intent', (route) => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers()['idempotency-key']).toBeTruthy()
    return route.fulfill({ json: { token: githubToken } })
  })
  await page.route('**/api/integrations/github/connect?*', (route) => {
    starts.push(route.request().url())
    return route.fulfill({ status: 204 })
  })
  await page.goto('/settings?section=integrations')
  await expect(button(page, 'GitHub 操作')).toBeVisible()
  await page.evaluate((server) => {
    Reflect.set(
      window,
      Symbol.for('mikka.web.server-transport'),
      Object.assign(() => true, { getSnapshot: () => ({ version: 2, account: { server } }) }),
    )
  }, server)
  await button(page, 'Slack 操作').click()
  await page.getByRole('menuitem', { name: '卸载', exact: true }).click()
  await button(page, '确认卸载').click()
  await button(page, '连接 Slack').click()
  await expect(page.getByRole('link', { name: '继续完成 Slack 授权' })).toHaveAttribute(
    'href',
    server + '/api/integrations/slack/connect?intent=' + 'S'.repeat(43) + '&settings=integrations',
  )
  await button(page, 'GitHub 操作').click()
  await page.getByRole('menuitem', { name: '断开 GitHub', exact: true }).click()
  await button(page, '连接 GitHub').click()
  await expect.poll(() => starts).toEqual([server + '/api/integrations/github/connect?intent=' + githubToken])
})

const linearAttempts = ['first_attempt_01', 'reconnect_attempt_02', 'reconnect_attempt_03']

async function mockLinearAuthorization(page: Page) {
  let next = 0
  await page.route('**/mikka/api/rpc', (route) => {
    if (route.request().postDataJSON().action !== 'linear-sync.startLinearOAuth') return route.fallback()
    return route.fulfill({
      json: {
        version: 1,
        ok: true,
        result: { url: 'https://linear.app/oauth/authorize', authAttemptId: linearAttempts[next++] },
      },
    })
  })
}

test('external OAuth updates the open integration cards and retires completed handoffs', async ({ page }) => {
  const { sockets } = await mockWorkspace(page, true, undefined, { linearEnabled: true })
  let connected = false
  let authAttemptId = linearAttempts[0]
  let pendingReauth = false
  await page.route('**/mikka/api/integrations/**', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const path = new URL(route.request().url()).pathname
    if (!connected && path.endsWith('/github'))
      return route.fulfill({
        json: { viewerId: user, configured: true, connected: false, installed: false, repositories: [] },
      })
    if (!connected && path.endsWith('/slack'))
      return route.fulfill({
        json: {
          configured: true,
          viewerId: user,
          workspaceId: workspace.id,
          installation: null,
          channels: [],
        },
      })
    if (path.endsWith('/linear/status'))
      return route.fulfill({
        json: {
          enabled: true,
          state: connected ? 'connected' : 'disconnected',
          authAttemptId: connected ? authAttemptId : null,
          pendingReauth,
        },
      })
    return route.fallback()
  })
  await mockLinearAuthorization(page)
  await page.goto('/settings?section=integrations')
  await expect(page.getByRole('link', { name: '连接 GitHub' })).toBeVisible()
  await button(page, '连接 Slack').click()
  await button(page, '连接 Linear').click()
  const links = page.getByRole('link', { name: /继续完成 Slack 授权|打开 Linear 授权页/ })
  await expect(links).toHaveCount(2)
  await expect.poll(() => sockets.size).toBe(1)
  const [socket] = sockets
  connected = true
  await sendLive(sockets, 'integration_settings', workspace.id)
  await expect(page.getByText('aspectly-dev · 2 个仓库')).toBeVisible()
  await expect(page.getByText('已启用，可发起 OAuth 授权同步任务')).toBeVisible()
  await expect(links).toHaveCount(1)
  await sendLive(sockets, 'workspace_settings', workspace.id)
  await expect(page.getByText('Aspectly Labs · 监听 2 个频道')).toBeVisible()
  await expect(links).toHaveCount(0)
  await button(page, 'Linear 操作').click()
  await page.getByRole('menuitem', { name: '重新连接', exact: true }).click()
  await expect(page.getByRole('link', { name: '打开 Linear 授权页' })).toBeVisible()
  await sendLive(sockets, 'workspace_settings', workspace.id, 2)
  await expect(page.getByRole('link', { name: '打开 Linear 授权页' })).toBeVisible()
  // Reading the old connected account cannot complete this reconnect.
  pendingReauth = true
  const stale = page.waitForResponse('**/integrations/linear/status')
  await sendLive(sockets, 'integration_settings', workspace.id, 2)
  await (await stale).finished()
  connected = false
  await sendLive(sockets, 'integration_settings', workspace.id, 3)
  await expect(button(page, '连接 Linear')).toBeVisible()
  await expect(links).toHaveCount(1)
  connected = true
  authAttemptId = linearAttempts[1]
  pendingReauth = false
  await sendLive(sockets, 'integration_settings', workspace.id, 4)
  await expect(links).toHaveCount(0)
  // Disconnecting in another tab also revokes pending links.
  await button(page, 'Linear 操作').click()
  await page.getByRole('menuitem', { name: '重新连接', exact: true }).click()
  await expect(links).toHaveCount(1)
  connected = false
  await sendLive(sockets, 'integration_settings', workspace.id, 5)
  await expect(button(page, '连接 Linear')).toBeVisible()
  await expect(links).toHaveCount(0)
  expect(sockets.has(socket)).toBe(true)
  await expect(page).toHaveURL('/settings?section=integrations')
})

test('Integration refetch removes GitHub from Connected and login search until a successful retry', async ({
  page,
}) => {
  const { sockets } = await mockWorkspace(page)
  let denied = false
  let disconnects = 0
  await page.route('**/mikka/api/integrations/github**', (route) => {
    if (route.request().method() === 'DELETE') disconnects++
    if (denied)
      return route.fulfill({
        status: 403,
        headers: { 'x-request-id': 'github-denied' },
        json: { error: 'forbidden' },
      })
    return route.fallback()
  })
  await page.goto('/settings?section=integrations')
  const category = page.getByLabel('集成分类')
  const search = page.getByLabel('筛选外部集成')
  const login = page.getByText('aspectly-dev · 2 个仓库')
  await expect(login).toBeVisible()
  await category.getByText('已连接', { exact: true }).click()
  await search.fill('aspectly-dev')
  await button(page, 'GitHub 操作').click()
  const disconnect = page.getByRole('menuitem', { name: '断开 GitHub' })
  await expect(disconnect).toBeVisible()
  denied = true
  await sendLive(sockets, 'integration_settings', workspace.id)
  await expect(login).toHaveCount(0)
  await expect(disconnect).toHaveCount(0)
  await expect(page.getByText('没有匹配的集成')).toBeVisible()
  const alert = page.getByRole('alert').filter({ hasText: 'github-denied' })
  await expect(alert).toBeVisible()
  await category.getByText('全部', { exact: true }).click()
  await expect(page.getByText('没有匹配的集成')).toBeVisible()
  await search.fill('')
  await expect(button(page, 'GitHub 操作')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '连接 GitHub' })).toHaveCount(0)
  await category.getByText('已连接', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'GitHub', exact: true })).toHaveCount(0)
  denied = false
  await alert.getByRole('button', { name: '重试' }).click()
  await expect(login).toBeVisible()
  await expect(alert).toHaveCount(0)
  expect(disconnects).toBe(0)
})

test('Integration refetch revokes an active GitHub intent and keeps Retry available outside its filter', async ({
  page,
}) => {
  const { sockets } = await mockWorkspace(page)
  let denied = false
  let connections = 0
  await page.route('**/mikka/api/integrations/github', (route) => {
    connections++
    return route.fallback()
  })
  await page.route('**/mikka/api/integrations/github/connect/intent?*', (route) =>
    denied
      ? route.fulfill({
          status: 403,
          headers: { 'x-request-id': 'intent-denied' },
          json: { error: 'forbidden' },
        })
      : route.fulfill({ json: { state: 'waiting' } }),
  )
  await page.goto(githubReturn + '&intent=' + githubToken)
  const proceed = button(page, '继续连接 GitHub')
  const card = page.locator('[data-slot="integration-card"]').filter({ hasText: 'GitHub' })
  await expect(proceed).toBeVisible()
  await expect(card).toContainText('test@example.test')
  denied = true
  const refusal = page.waitForResponse(
    (response) => response.url().includes('/github/connect/intent?') && response.status() === 403,
  )
  await sendLive(sockets, 'integration_settings', workspace.id)
  await refusal
  const alert = page.getByRole('alert').filter({ hasText: 'intent-denied' })
  await expect(alert).toBeVisible()
  await expect(proceed).toHaveCount(0)
  await expect(card).not.toContainText('test@example.test')
  const search = page.getByLabel('筛选外部集成')
  await search.fill('slack')
  await expect(card).toHaveCount(0)
  denied = false
  await alert.getByRole('button', { name: '重试' }).click()
  await expect(alert).toHaveCount(0)
  await search.fill('')
  await expect(proceed).toBeVisible()
  expect(connections).toBe(0)

  // Re-selecting the active tab preserves its pending handoff.
  await page
    .locator('[data-slot="workspace-tab-bar"]')
    .getByRole('button', { name: '设置', exact: true })
    .click()
  await expect(page).toHaveURL(githubReturn + '&intent=' + githubToken)
  await expect(proceed).toBeVisible()

  // Open ordinary integration settings as a new history entry, then go Back.
  await page
    .getByRole('complementary', { name: '设置分组' })
    .getByRole('button', { name: '外部集成', exact: true })
    .click()
  await expect(page).toHaveURL(/view=settings/)
  expect(new URL(page.url()).searchParams.has('intent')).toBe(false)
  await expect(page.getByText('aspectly-dev · 2 个仓库')).toBeVisible()
  const reads = connections
  await page.goBack()
  await expect(page).toHaveURL(githubReturn + '&intent=' + githubToken)
  await expect(proceed).toBeVisible()
  await page.getByLabel('集成分类').getByText('已连接', { exact: true }).click()
  await expect(card).toHaveCount(0)
  await page.getByLabel('集成分类').getByText('全部', { exact: true }).click()
  await search.fill('aspectly-dev')
  await expect(card).toHaveCount(0)
  expect(connections).toBe(reads)
})

test('Integration refetch closes Slack confirmation and removes Slack and Linear actions and handoff links', async ({
  page,
}) => {
  const { wave2, sockets } = await mockWorkspace(page)
  let denied = false
  let revision = 0
  await page.route('**/mikka/api/integrations/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const linear = path.endsWith('/linear/status')
    if (denied && (linear || path.endsWith('/slack')))
      return route.fulfill({
        status: 403,
        headers: { 'x-request-id': linear ? 'linear-denied' : 'slack-denied' },
        json: { error: 'forbidden' },
      })
    if (linear) return route.fulfill({ json: { enabled: true, state: 'connected' } })
    return route.fallback()
  })
  await mockLinearAuthorization(page)
  await page.goto('/settings?section=integrations')
  const uninstall = button(page, '确认卸载')
  const slack = page.getByText('Aspectly Labs · 监听 2 个频道')
  const linear = page.getByText('已启用，可发起 OAuth 授权同步任务')
  const retry = async (name: string) =>
    page
      .getByRole('alert')
      .filter({ hasText: name + '-denied' })
      .getByRole('button', { name: '重试' })
      .click()
  await expect(slack).toBeVisible()
  await expect(linear).toBeVisible()
  await button(page, 'Slack 操作').click()
  await page.getByRole('menuitem', { name: '卸载', exact: true }).click()
  await expect(uninstall).toBeVisible()
  denied = true
  await sendLive(sockets, 'workspace_settings', workspace.id, ++revision)
  await sendLive(sockets, 'integration_settings', workspace.id, revision)
  await expect(uninstall).toHaveCount(0)
  await expect(slack).toHaveCount(0)
  await expect(linear).toHaveCount(0)
  await expect(button(page, 'Slack 操作')).toHaveCount(0)
  await expect(button(page, 'Linear 操作')).toHaveCount(0)
  expect(wave2.mutations.filter((m) => m.path.endsWith('/integrations/slack'))).toHaveLength(0)
  denied = false
  await retry('slack')
  await retry('linear')
  await expect(slack).toBeVisible()
  await expect(linear).toBeVisible()
  await expect(uninstall).toHaveCount(0)
  await button(page, 'Slack 操作').click()
  await page.getByRole('menuitem', { name: '卸载', exact: true }).click()
  await uninstall.click()
  await button(page, '连接 Slack').click()
  await button(page, 'Linear 操作').click()
  await page.getByRole('menuitem', { name: '重新连接', exact: true }).click()
  const slackLink = page.getByRole('link', { name: '继续完成 Slack 授权' })
  const linearLink = page.getByRole('link', { name: '打开 Linear 授权页' })
  await expect(slackLink).toBeVisible()
  await expect(linearLink).toBeVisible()
  denied = true
  await sendLive(sockets, 'workspace_settings', workspace.id, ++revision)
  await sendLive(sockets, 'integration_settings', workspace.id, revision)
  await expect(slackLink).toHaveCount(0)
  await expect(linearLink).toHaveCount(0)
  await expect(button(page, '连接 Slack')).toHaveCount(0)
  denied = false
  await retry('slack')
  await retry('linear')
  await expect(button(page, '连接 Slack')).toBeVisible()
  await expect(linear).toBeVisible()
  await expect(slackLink).toHaveCount(0)
  await expect(linearLink).toHaveCount(0)
})

test('GitHub browser handoff waits for owner confirmation after login', async ({ page }) => {
  await mockWorkspace(page)
  const starts: string[] = []
  await page.route('**/mikka/api/integrations/github/connect?*', (route) => {
    starts.push(route.request().url())
    return route.fulfill({ status: 204 })
  })
  await page.route('**/mikka/api/integrations/github/connect/intent?*', (route) => {
    expect(new URL(route.request().url()).searchParams.get('token')).toBe(githubToken)
    return route.fulfill({ json: { state: 'waiting', browserAccount: null } })
  })
  await page.goto('/sign-in?next=' + encodeURIComponent(githubReturn + '&intent=' + githubToken))
  const proceed = button(page, '继续连接 GitHub')
  await expect(proceed).toBeVisible()
  const link = githubReturn + '&intent=' + githubToken
  await expect(page).toHaveURL(link)
  await page.reload()
  await expect(proceed).toBeVisible()
  await page.goto('/settings?section=general')
  await page.goBack()
  await expect(page).toHaveURL(link)
  await expect(proceed).toBeVisible()
  await expect(page.getByText('test@example.test').first()).toBeVisible()
  expect(starts).toEqual([])
  await proceed.click()
  await expect.poll(() => starts.map((url) => new URL(url).search)).toEqual(['?intent=' + githubToken])
})

test('GitHub browser handoff stops on mismatched, used, expired and ambiguous links', async ({ page }) => {
  await mockWorkspace(page)
  const starts: string[] = []
  await page.route('**/mikka/api/integrations/github/connect?*', (route) => {
    starts.push(route.request().url())
    return route.fulfill({ status: 204 })
  })
  for (const [state, message] of [
    ['otherAccount', '请切换至 o***@example.test'],
    ['started', '已开始授权'],
    ['expired', '链接已失效'],
  ]) {
    await page.route('**/mikka/api/integrations/github/connect/intent?*', (route) =>
      route.fulfill({
        json: { state, appAccount: 'o***@example.test', browserAccount: 'test@example.test' },
      }),
    )
    await page.goto(githubReturn + '&github=link-failed&reason=browser-account&intent=' + githubToken)
    await expect(page.getByText(message)).toBeVisible()
    await expect(button(page, '继续连接 GitHub')).toHaveCount(0)
  }
  await page.route('**/mikka/api/integrations/github/connect/intent?*', (route) =>
    route.fulfill({ status: 403, json: { error: 'sessionRequired' } }),
  )
  await page.goto(githubReturn + '&intent=' + githubToken)
  await expect(button(page, '重试')).toBeVisible()
  await expect(button(page, '继续连接 GitHub')).toHaveCount(0)
  await page.goto(githubReturn + '&intent=' + githubToken + '&intent=' + githubToken)
  await expect(page.getByRole('alert').filter({ hasText: '链接已失效' })).toBeVisible()
  await page.goto(githubReturn + '&github=link-failed&reason=cancelled')
  await expect(page.getByRole('alert').filter({ hasText: 'GitHub 连接失败' })).toBeVisible()
  expect(starts).toEqual([])
})

test('identical account emails and workspace names remain distinct across servers', async ({ page }) => {
  await mockWorkspace(page)
  const sites = ['https://cloud.example.test/mikka', 'https://team.example.test/mikka']
  await page.route('**/mikka/api/workspace/switcher', (route) =>
    route.fulfill({
      json: {
        currentAccountId: user,
        workspace,
        accounts: sites.map((url, i) => ({
          id: i ? 'other' : user,
          email: 'same@example.test',
          choices: [workspace],
          server: { url, cloud: i === 0, name: 'Example' },
        })),
      },
    }),
  )
  await page.goto('/')
  await button(page, '切换工作区').click()
  for (const url of sites) await expect(page.getByRole('menuitem').filter({ hasText: url })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto('/settings?section=general')
  for (const url of sites) await expect(page.locator('.settings-shell').getByText(url)).toBeVisible()
  await page.goto('/settings?section=account')
  await expect(button(page, '退出登录')).toBeVisible()
  await expect(button(page, '更改服务器')).toHaveCount(0)
})

test('Organization access is independent of workspace roles and clears private rows on refusal', async ({
  page,
}) => {
  const { reconnect } = await mockWorkspace(page)
  const admin = crypto.randomUUID()
  const member = crypto.randomUUID()
  const invitationId = crypto.randomUUID()
  let path = '/organization-invite/' + 'f'.repeat(64)
  const email = 'invited@example.test'
  const directory = [
    { id: member, name: '成员组织', role: 'member' },
    { id: admin, name: '管理组织', role: 'owner' },
  ]
  let reads = 0
  let pending = false
  let createdBy = user
  let reissueBeforeRead = false
  const { promise: reissue, resolve: release } = deferred()
  let expiresAt = '2031-01-01T00:00:00.000Z'
  let forbidden = false
  const writes: string[] = []
  await page.route('**/mikka/api/organizations**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    expect(request.headers()['x-mikka-api-version']).toBe('1')
    if (url.pathname.endsWith('/organizations')) {
      reads++
      if (reads === 1) return route.fulfill({ status: 503, json: { error: { code: 'unavailable' } } })
      return route.fulfill({ json: { organizations: reads === 2 ? [] : directory } })
    }
    const [org, resource] = url.pathname.split('/').slice(-2)
    if (resource === 'invitations') {
      const role = org === admin ? 'admin' : 'member'
      if (request.method() !== 'GET') {
        const key = request.headers()['idempotency-key']
        expect(key).toBeTruthy()
        writes.push(key)
        if (request.method() === 'POST') {
          expect(request.postDataJSON()).toEqual({ emails: [email], role })
          pending = true
          const outcome = { created: true, id: invitationId, email, path, expiresAt }
          if (reissueBeforeRead) expiresAt = '2031-01-04T00:00:00.000Z'
          return route.fulfill({ json: { outcomes: [outcome] } })
        }
        expect(request.method()).toBe('DELETE')
        expect(request.postDataJSON()).toEqual({ invitationId })
        pending = false
        return route.fulfill({ json: { revoked: true } })
      }
      if (createdBy !== user) await reissue
      const invitations = pending
        ? [
            {
              id: invitationId,
              email,
              role,
              status: 'pending',
              createdBy,
              expiresAt,
            },
          ]
        : []
      return route.fulfill({ json: { invitations } })
    }
    expect(org).toBe(admin)
    if (resource === 'members')
      return route.fulfill({
        json: { members: [{ name: '私有成员', email: 'admin@example.test', userId: user, role: 'owner' }] },
      })
    expect(resource).toBe('audit-log')
    expect(request.method()).toBe('GET')
    expect(url.searchParams.get('view')).toBe('events')
    const cursor = url.searchParams.get('cursor')
    if (forbidden) {
      expect(cursor).toBe('second')
      return route.fulfill({
        status: 403,
        json: { error: { code: 'governance_denied', detail: 'access_denied' } },
      })
    }
    if (cursor) expect(cursor).toBe('first+/=')
    const action = cursor ? 'organization.member_changed' : 'organization.member_invited'
    return route.fulfill({
      json: {
        events: [
          {
            id: crypto.randomUUID(),
            actorId: user,
            action,
            result: 'success',
            createdAt: '2026-01-01T00:00:00Z',
          },
        ],
        nextCursor: cursor ? 'second' : 'first+/=',
      },
    })
  })
  await page.goto('/?view=settings&section=members')
  await expect(button(page, '创建团队工作区')).toBeVisible()
  expect(reads).toBe(0)
  await button(page, '查看组织').click()
  await button(page, '重试').click()
  await expect(page.getByText('当前账号尚未加入组织')).toBeVisible()
  await button(page, '收起组织').click()
  await button(page, '查看组织').click()
  await button(page, '查看组织 成员组织').click()
  await expect(page.getByLabel('组织成员邮箱')).toBeVisible()
  await expect(page.getByLabel('组织邀请角色')).toHaveCount(0)
  await expect(button(page, '查看审计记录')).toHaveCount(0)
  await page.getByLabel('组织成员邮箱').fill(email)
  await button(page, '发送组织邀请').click()
  await expect(button(page, '复制链接')).toBeVisible()
  await button(page, '撤销邀请').click()
  await expect(button(page, '复制链接')).toHaveCount(0)
  await button(page, '返回组织列表').click()
  await button(page, '查看组织 管理组织').click()
  await expect(page.getByText('私有成员')).toBeVisible()
  await page.getByLabel('组织邀请角色').click()
  await page.getByRole('option', { name: '管理员', exact: true }).click()
  await page.getByLabel('组织成员邮箱').fill(email)
  await button(page, '发送组织邀请').click()
  await expect(button(page, '复制链接')).toBeVisible()
  // Another admin reissued the same row while this tab was disconnected.
  createdBy = crypto.randomUUID()
  expiresAt = '2031-01-02T00:00:00.000Z'
  await reconnect()
  await expect(button(page, '复制链接')).toHaveCount(0)
  await expect(page.getByText(/有效期至 2031-01-01/)).toBeVisible()
  release()
  await expect(page.getByText(/有效期至 2031-01-02/)).toBeVisible()
  await expect(button(page, '复制链接')).toHaveCount(0)
  await expect(button(page, '撤销邀请')).toBeVisible()
  expect(writes).toHaveLength(3)
  await button(page, '撤销邀请').click()
  await expect(button(page, '撤销邀请')).toHaveCount(0)
  createdBy = user
  path = '/organization-invite/' + 'b'.repeat(64)
  // This account reissued the invitation in a second tab before our first list read.
  expiresAt = '2031-01-03T00:00:00.000Z'
  reissueBeforeRead = true
  await page.getByLabel('组织成员邮箱').fill(email)
  await button(page, '发送组织邀请').click()
  await expect(page.getByText(/有效期至 2031-01-04/)).toBeVisible()
  await expect(button(page, '复制链接')).toHaveCount(0)
  await button(page, '撤销邀请').click()
  await expect(button(page, '撤销邀请')).toHaveCount(0)
  reissueBeforeRead = false
  expiresAt = '2031-01-05T00:00:00.000Z'
  path = '/organization-invite/' + 'c'.repeat(64)
  await page.getByLabel('组织成员邮箱').fill(email)
  await button(page, '发送组织邀请').click()
  await expect(button(page, '复制链接')).toBeVisible()
  await expect(page.getByText(path)).toBeVisible()
  await button(page, '查看审计记录').click()
  await expect(page.getByText('organization.member_invited')).toBeVisible()
  await button(page, '加载更多审计记录').click()
  await expect(page.getByText('organization.member_changed')).toBeVisible()
  forbidden = true
  await button(page, '加载更多审计记录').click()
  await expect(page.getByText('没有执行此管理操作的权限')).toBeVisible()
  await expect(page.getByText('私有成员')).toHaveCount(0)
  await expect(page.getByText('organization.member_invited')).toHaveCount(0)
  await expect(button(page, '复制链接')).toHaveCount(0)
  await button(page, '重试').click()
  await button(page, '查看组织 管理组织').click()
  await expect(page.getByText('私有成员')).toBeVisible()
  await expect(button(page, '复制链接')).toHaveCount(0)
  expect(new Set(writes).size).toBe(7)
  expect(page.url()).not.toContain(path)
})

async function expectUnusedInboxKeys(detail: Locator, keys: string[]) {
  const intercepted = await detail.evaluate(
    (pane, keys) =>
      keys.filter(
        (key) => !pane.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
      ),
    keys,
  )
  expect(intercepted).toEqual([])
}

test('inbox uses the active workspace, opaque cursors, receipts and only the actions offered by the server', async ({
  page,
}) => {
  await mockWorkspace(page)
  const entry = {
    type: 'task',
    id,
    title: '团队待办',
    source: 'agent',
    reason: 'needsReply',
    runId: directoryId,
    snoozedUntil: null,
  }
  const cursor = 'task:' + id
  const command = { workspaceId: workspace.id, type: 'task', id, action: 'dismiss' }
  let dismissed = false
  let refused = false
  const keys: string[] = []
  await page.route('**/mikka/api/inbox**', async (route) => {
    const req = route.request()
    if (req.method() === 'POST') {
      expect(req.postDataJSON()).toEqual(command)
      expect(req.headers()['x-mikka-api-version']).toBe('1')
      keys.push(req.headers()['idempotency-key'])
      if (keys.length === 1) return route.fulfill({ status: 503 })
      dismissed = true
      return route.fulfill({ json: { changed: true } })
    }
    const params = new URL(req.url()).searchParams
    expect(params.get('workspaceId')).toBe(workspace.id)
    if (params.has('count')) return route.fulfill({ json: { count: dismissed ? 0 : 1 } })
    if (refused) return route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } })
    if (params.get('tab') === 'done') {
      const items = [directoryId, id].map((receipt) => ({
        ...entry,
        actions: [],
        completion: {
          id: receipt,
          at: new Date().toISOString(),
          action: receipt === directoryId ? 'approved' : 'dismissed',
          runId: null,
        },
      }))
      return route.fulfill({ json: { items, nextCursor: null } })
    }
    if (params.has('cursor')) {
      expect(params.get('cursor')).toBe(cursor)
      return route.fulfill({
        json: {
          items: [{ ...entry, id: directoryId, type: 'conversation', title: '会话提醒', actions: ['open'] }],
          nextCursor: null,
        },
      })
    }
    const items = dismissed ? [] : [{ ...entry, actions: ['dismiss'] }]
    return route.fulfill({ json: { items, nextCursor: dismissed ? null : cursor } })
  })
  await page.goto('/')
  const inbox = page
    .getByRole('navigation', { name: '工作区', exact: true })
    .getByRole('button', { name: '收件箱' })
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveText('1')
  await inbox.click()
  const listPane = page.locator('[data-slot="inbox-list-pane"]')
  const detailPane = page.locator('[data-slot="inbox-detail"]')
  await expect(listPane.getByText('团队待办')).toBeVisible()
  await expect(detailPane.getByRole('button', { name: '回复', exact: true })).toHaveCount(0)
  await button(page, '加载更多').click()
  await expect(listPane.getByText('会话提醒')).toBeVisible()
  await button(page, '标为已处理').click()
  await expect(detailPane.getByRole('alert')).toBeVisible()
  await button(page, '标为已处理').click()
  await expect(detailPane.getByText('已全部处理完成')).toBeVisible()
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveCount(0)
  await expect(inbox).toHaveText('收件箱')
  await listPane.getByText('已处理', { exact: true }).click()
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(2)
  await expect(detailPane.locator('[data-slot="inbox-done"]')).toContainText('已批准')
  await expect(listPane.locator('[data-slot="inbox-shortcuts"] kbd:visible')).toHaveText(['J', 'K'])
  await listPane.getByText('已标为处理').click()
  await expect(detailPane.locator('[data-slot="inbox-done"]')).toContainText('已标为处理')
  await accessible(page)
  refused = true
  await listPane.getByText('待处理', { exact: true }).click()
  await listPane.getByLabel('按处理类型筛选').click()
  await page.getByRole('option', { name: '稍后处理' }).click()
  await expect(listPane.getByRole('alert')).toBeVisible()
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(0)
})

test('inbox reuses the reminder deadline after a lost response and clears rows after revocation', async ({
  page,
}) => {
  await mockWorkspace(page)
  const posts: { key: string; body: { until: string } }[] = []
  const row = {
    type: 'conversation',
    id: directoryId,
    runId: directoryId,
    title: '私人提醒',
    source: 'agent',
    reason: 'confirm',
    snoozedUntil: null,
    actions: ['snooze'],
  }
  await page.route('**/mikka/api/inbox**', (route) => {
    const req = route.request()
    if (req.method() === 'POST') {
      posts.push({ key: req.headers()['idempotency-key'], body: req.postDataJSON() })
      if (posts.length === 1) return route.abort('connectionfailed')
    }
    if (posts.length === 2) return route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } })
    const count = new URL(req.url()).searchParams.has('count')
    return route.fulfill({ json: count ? { count: 1 } : { items: [row], nextCursor: null } })
  })
  await page.goto('/?view=inbox')
  const inbox = page
    .getByRole('navigation', { name: '工作区', exact: true })
    .getByRole('button', { name: '收件箱' })
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveText('1')
  await expect(inbox).toHaveAccessibleName('收件箱 · 1 项待处理')
  const reminder = button(page, '稍后')
  const started = Date.now()
  await reminder.click()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(posts[0].key).toBeTruthy()
  expect(Date.parse(posts[0].body.until)).toBeGreaterThanOrEqual(started + 3600000)
  await reminder.click()
  await expect(page.locator('[data-slot="inbox-list-pane"]').getByText('私人提醒')).toHaveCount(0)
  await expect(inbox.locator('[data-slot="inbox-count-pill"]')).toHaveCount(0)
  await expect(inbox).toHaveText('收件箱')
  expect(posts).toHaveLength(2)
  expect(posts[1]).toEqual(posts[0])
})

async function mockMasterDetailInbox(
  page: Page,
  initial: 'flow-error' | 'pending' | 'resolved',
  reason = 'quota',
) {
  const { actions } = await mockWorkspace(page, true, undefined, {
    prompt: 'Verify deployment checklist and select rollout branch.',
  })
  const specTaskId = '00000000-0000-4000-8000-000000000081'
  const questionTaskId = '00000000-0000-4000-8000-000000000082'
  const questionId = '00000000-0000-4000-8000-000000000083'
  const blockedId = '00000000-0000-4000-8000-000000000084'
  const doneItemId = '00000000-0000-4000-8000-000000000087'
  const attemptId = '00000000-0000-4000-8000-000000000085'
  const originRunId = '00000000-0000-4000-8000-000000000086'
  const approveKeys: string[] = []
  const answerKeys: string[] = []
  const answerTexts: string[] = []
  const reopenCalls: unknown[] = []
  let questionFetches = 0
  let specApproved = initial === 'resolved'
  let questionAnswered = initial === 'resolved'
  let doneReopened = false

  await page.route('**/mikka/api/rpc', async (route) => {
    const body = route.request().postDataJSON() as { action?: string; args?: unknown[] } | null
    if (body?.action === 'artifacts.listRunArtifacts') {
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: [
            {
              id: 'art-rollout-1',
              kind: 'markdown',
              title: 'rollout-plan.md',
              latestVersion: 1,
              runId: directoryId,
              issueId: null,
              botId: null,
              authorName: 'Coordinator',
              issueKey: null,
              updatedAt: '2026-12-28T10:00:00Z',
            },
            {
              id: 'art-csv-1',
              kind: 'markdown',
              title: 'load-test-results.csv',
              latestVersion: 1,
              runId: directoryId,
              issueId: null,
              botId: null,
              authorName: 'Coordinator',
              issueKey: null,
              updatedAt: '2026-12-28T10:02:00Z',
            },
          ],
        },
      })
    }
    if (body?.action === 'artifacts.getArtifact') {
      const artifactId = String(body.args?.[0] ?? 'art-rollout-1')
      const title = artifactId === 'art-csv-1' ? 'load-test-results.csv' : 'rollout-plan.md'
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result: {
            id: artifactId,
            kind: 'markdown',
            title,
            latestVersion: 1,
            runId: directoryId,
            issueId: null,
            versions: [
              {
                version: 1,
                authorName: 'Coordinator',
                authorColor: null,
                authorShape: null,
                createdAt: '2026-12-28T10:00:00Z',
              },
            ],
          },
        },
      })
    }
    if (body?.action === 'artifacts.getArtifactText') {
      const artifactId = String(body.args?.[0] ?? 'art-rollout-1')
      return route.fulfill({
        json: {
          version: 1,
          ok: true,
          result:
            artifactId === 'art-csv-1'
              ? 'Scenario,Region,Throughput (req/s),P95 (ms),P99 (ms),Dropped Events\n10x Burst + R2 Spill,us-west-2,13950,12,18,0\nDB Maintenance,eu-west-1,8640,14,22,0\n'
              : '# Rollout Plan\n\nShip staged canary before full cutover.',
        },
      })
    }
    return route.fallback()
  })

  let flowUnavailable = initial === 'flow-error'
  await page.route('**/mikka/api/factory/tasks/' + specTaskId + '/flow', async (route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      if (flowUnavailable) {
        return route.fulfill({
          status: 503,
          headers: { 'X-Request-Id': 'req_inbox_flow_503' },
          json: { error: { code: 'internal' } },
        })
      }
      return route.fulfill({
        json: {
          version: 2,
          id: specTaskId,
          issueId: specTaskId,
          botId: null,
          revision: 3,
          stage: 'spec',
          stages: ['triage', 'spec'],
          threadId: id,
          needsYou: { kind: 'spec_review', since: '2026-12-28T10:00:00Z' },
          specification: {
            runId: directoryId,
            digest: '9'.repeat(64),
            title: 'Regional rollout',
            summary: 'Enable search for the canary group before expanding access.',
            sections: [{ heading: 'Release', items: ['Deploy the selected branch in one region.'] }],
            criteria: [{ heading: 'Latency', items: ['P95 stays below 100 ms.'] }],
          },
          workStatus: 'needs_you',
          review: null,
          acceptance: null,
          pullRequest: null,
        },
      })
    }
    approveKeys.push(req.headers()['idempotency-key'])
    expect(req.postDataJSON().input.specificationDigest).toBe('9'.repeat(64))
    expect(req.headers()['x-mikka-api-version']).toBe('1')
    if (approveKeys.length === 1) {
      return route.fulfill({
        status: 503,
        headers: { 'X-Request-Id': 'req_inbox_spec_503' },
        json: { error: { code: 'internal' } },
      })
    }
    specApproved = true
    return route.fulfill({
      json: {
        binding: {
          taskId: specTaskId,
          issueId: specTaskId,
          attemptId,
          revision: 4,
          candidateId: null,
        },
        stage: 'implement',
      },
    })
  })
  await page.route('**/mikka/api/factory/tasks/' + questionTaskId + '/flow', (route) =>
    route.fulfill({
      json: {
        version: 2,
        id: questionTaskId,
        issueId: questionTaskId,
        botId: null,
        revision: 2,
        stage: 'implement',
        stages: ['triage', 'implement'],
        needsYou: { kind: 'question', since: '2026-12-28T10:01:00Z' },
        workStatus: 'needs_you',
        review: null,
        acceptance: null,
        pullRequest: null,
      },
    }),
  )
  await page.route('**/mikka/api/factory/questions?taskId=' + questionTaskId, (route) => {
    questionFetches++
    return route.fulfill({
      json: {
        questions: questionAnswered
          ? []
          : [
              {
                questionId,
                taskId: questionTaskId,
                runId: originRunId,
                status: 'waiting_user',
                type: 'decision',
                originalText: 'Choose target branch for release candidate.',
                question: 'Choose target branch?',
                header: 'Branch',
                options: [
                  {
                    label: 'main',
                    description: 'Main branch',
                    value: 'main',
                    recommended: true,
                    pros: ['Zero extra branch'],
                    cons: ['Immediate rollout'],
                  },
                  {
                    label: 'release',
                    description: 'Release branch',
                    value: 'release',
                    pros: ['Extra soak time'],
                    cons: ['Manual cherry-pick'],
                  },
                ],
                multiSelect: true,
                reference: {
                  questionId,
                  questionRevision: 1,
                  binding: {
                    taskId: questionTaskId,
                    issueId: questionTaskId,
                    attemptId,
                    revision: 2,
                    candidateId: null,
                  },
                  originRunId,
                  originSessionId: 'sess-1',
                },
              },
            ],
      },
    })
  })
  await page.route('**/mikka/api/factory/questions/' + questionId, (route) => {
    const req = route.request()
    answerKeys.push(req.headers()['idempotency-key'])
    answerTexts.push(String((req.postDataJSON() as { text?: string }).text ?? ''))
    expect(req.headers()['x-mikka-api-version']).toBe('1')
    questionAnswered = true
    return route.fulfill({
      json: { questionId, continuationRunId: originRunId, replayed: false },
    })
  })
  await page.route('**/mikka/api/inbox**', (route) => {
    const req = route.request()
    if (req.method() === 'POST') {
      const body = req.postDataJSON()
      if (body.action === 'reopen') {
        reopenCalls.push(body)
        doneReopened = true
      }
      return route.fulfill({ json: { changed: true } })
    }
    const params = new URL(req.url()).searchParams
    expect(
      [...params.keys()].every((k) => ['workspaceId', 'botId', 'tab', 'cursor', 'count'].includes(k)),
    ).toBe(true)
    if (params.has('botId')) expect(params.get('botId')).toBe(bot.id)
    const pendingItems = [
      ...(!specApproved
        ? [
            {
              id: specTaskId,
              type: 'task',
              title: 'Architecture plan ready',
              source: 'factory',
              runId: directoryId,
              threadId: id,
              factoryTaskId: specTaskId,
              factoryRevision: 3,
              factoryStage: 'spec',
              needsYouKind: 'spec_review',
              occurredAt: '2026-12-28T10:00:00Z',
              reason: 'review',
              snoozedUntil: null,
              actions: ['open', 'snooze', 'dismiss'],
            },
          ]
        : []),
      ...(!questionAnswered
        ? [
            {
              id: questionTaskId,
              type: 'task',
              title: 'Clarification needed',
              source: 'factory',
              runId: directoryId,
              threadId: id,
              factoryTaskId: questionTaskId,
              factoryRevision: 2,
              factoryStage: 'implement',
              needsYouKind: 'question',
              occurredAt: '2026-12-28T10:01:00Z',
              reason: 'needsReply',
              snoozedUntil: null,
              actions: ['open', 'reply'],
            },
          ]
        : []),
      {
        id: blockedId,
        type: 'conversation',
        title: reason === 'quota' ? 'Quota paused worker' : 'Blocked worker',
        source: 'agent',
        runId: directoryId,
        threadId: id,
        needsYouKind: 'blocked',
        reason,
        snoozedUntil: null,
        actions: ['open'],
      },
    ]
    if (params.has('count')) return route.fulfill({ json: { count: pendingItems.length } })
    if (params.get('tab') === 'done') {
      return route.fulfill({
        json: {
          items: doneReopened
            ? []
            : [
                {
                  id: doneItemId,
                  type: 'task',
                  title: 'Completed deployment plan',
                  source: 'factory',
                  runId: directoryId,
                  threadId: id,
                  factoryStage: 'handoff',
                  reason: 'review',
                  snoozedUntil: null,
                  completion: {
                    id: '00000000-0000-4000-8000-000000000088',
                    action: 'dismissed',
                    runId: directoryId,
                    at: '2026-12-28T09:00:00Z',
                  },
                  actions: ['open', 'reopen'],
                },
              ],
          nextCursor: null,
        },
      })
    }
    return route.fulfill({ json: { items: pendingItems, nextCursor: null } })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  const listPane = page.locator('[data-slot="inbox-list-pane"]')
  const detailPane = page.locator('[data-slot="inbox-detail"]')
  return {
    listPane,
    detailPane,
    threadPane: page.locator('[data-slot="inbox-thread-panel"]'),
    preview: detailPane.getByRole('region', { name: '方案', exact: true }),
    actions,
    approveKeys,
    answerKeys,
    answerTexts,
    reopenCalls,
    questionFetches: () => questionFetches,
    restoreFlow: () => {
      flowUnavailable = false
    },
  }
}

test.describe('touch recovery', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test('failed quota opens read-only usage without resuming the thread', async ({ page }) => {
    const { actions, wave2 } = await mockWorkspace(page, true, undefined, {
      threadStatus: 'failed',
      failureCategory: 'quota',
    })
    wave2.billing.canManagePayments = false
    await page.goto('/?view=thread%3A' + id)
    const failure = page.locator('[data-slot="thread-failed"]')
    await expect(failure).toContainText('额度不足')
    const usage = failure.getByRole('link', { name: '查看用量' })
    await expect(usage).toBeVisible()
    expect(await usage.evaluate((node) => node.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
    await usage.tap()
    await expect(page.getByText('当前账单为只读。')).toBeVisible()
    await expect(button(page, '管理账单与发票')).toHaveCount(0)
    expect(actions.filter((a) => /replyToThread|retryQuota|resumeQuota|setModelOrder/.test(a))).toEqual([])
  })

  test('offline inbox opens devices and returns to the selected item on a narrow screen', async ({
    page,
  }) => {
    const { listPane, detailPane, actions } = await mockMasterDetailInbox(page, 'pending', 'offline')
    await page.goto('/?view=inbox&factory=home')
    await listPane.getByText('Blocked worker').tap()
    await detailPane.getByRole('link', { name: '打开设备设置' }).tap()
    await expect(page.getByRole('heading', { name: '设备', exact: true })).toBeVisible()
    await page.goBack()
    await expect(detailPane.getByRole('heading', { name: 'Blocked worker' })).toBeVisible()
    await expect(detailPane.getByRole('button', { name: '打开线程' })).toBeVisible()
    expect(actions).not.toContain('agents.replyToThread')
  })
})

test('another member’s quota failure does not link to the viewer’s billing', async ({ page }) => {
  await mockWorkspace(page, true, undefined, {
    startInTeam: true,
    threadStatus: 'failed',
    failureCategory: 'quota',
    ownedByCurrentUser: false,
  })
  await page.goto('/?view=thread%3A' + id)
  const failure = page.locator('[data-slot="thread-failed"]')
  await expect(failure).toContainText('额度不足')
  await expect(failure.getByRole('link')).toHaveCount(0)
})

test('failed thread opens model settings without retrying or losing its draft', async ({ page }) => {
  const { actions } = await mockWorkspace(page, true, undefined, {
    threadStatus: 'failed',
    failureCategory: 'api_key',
  })
  await page.goto('/?view=thread%3A' + id)
  const failure = page.locator('[data-slot="thread-failed"]')
  const draft = page.locator('[data-slot="composer"]').getByRole('textbox')
  await draft.fill('先检查账号')
  await failure.getByRole('link', { name: '打开模型设置' }).press('Enter')
  await expect(page.getByRole('heading', { name: '模型与订阅' })).toBeVisible()
  await page.goBack()
  await expect(failure).toContainText('需要 API 密钥')
  await expect(draft).toHaveValue('先检查账号')
  expect(actions.filter((a) => /replyToThread|retryQuota|resumeQuota|setModelOrder/.test(a))).toEqual([])
})

test('master-detail inbox recovers the plan and opens CSV and Markdown in the thread pane', async ({
  page,
}) => {
  const { listPane, detailPane, threadPane, preview, restoreFlow, questionFetches } =
    await mockMasterDetailInbox(page, 'flow-error')
  await page.goto('/?view=inbox')
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(3)
  await expect(listPane.locator('[data-slot="inbox-open-count"]')).toHaveText('3')
  await expect(detailPane.getByRole('heading', { name: 'Architecture plan ready' })).toBeVisible()
  await expect(detailPane.locator('[data-slot="inbox-facts"]')).not.toContainText('方案概要')
  await expect(detailPane.locator('[data-slot="inbox-facts"]')).not.toContainText(
    '实现方案已生成，批准后将开始执行',
  )
  // B1: factoryFlow 503 surfaces copyable Request ID + Retry CTA instead of swallowing
  await expect(detailPane.getByRole('button', { name: '复制请求编号' })).toContainText(
    'ID: req_inbox_flow_503',
  )
  restoreFlow()
  await detailPane.getByRole('button', { name: '重试', exact: true }).click()
  await expect(detailPane.getByRole('button', { name: '复制请求编号' })).toHaveCount(0)
  expect(questionFetches()).toBe(0)
  await expect(preview).toContainText('Regional rollout')
  await expect(preview).toContainText('Enable search for the canary group before expanding access.')
  await expect(preview).toContainText('Deploy the selected branch in one region.')
  await expect(preview).toContainText('验收条件')
  await expect(page.getByText('P95 stays below 100 ms.', { exact: true })).toHaveCount(1)
  await preview.press('ArrowDown')
  await expect(preview).toBeFocused()

  // Pane 3 renders Thread goal, only visited steps, Artifacts chips, and inline viewers
  await expect(threadPane).toBeVisible()
  await expect(threadPane).toContainText('Verify deployment checklist and select rollout branch.')
  await expect(threadPane.locator('[data-slot="inbox-thread-steps"]')).toContainText('需要你')
  await expect(threadPane.locator('[data-slot="inbox-thread-steps"] li')).toHaveCount(2)
  await expect(threadPane.locator('[data-slot="inbox-thread-steps"] li[data-state="later"]')).toHaveCount(0)
  await threadPane.getByRole('button', { name: 'load-test-results.csv' }).click()
  const csvRegion = threadPane.locator('[data-slot="inbox-csv-preview"]')
  await expect(csvRegion).toBeVisible()
  await expect(csvRegion).toHaveAttribute('role', 'region')
  await expect(csvRegion).toHaveAttribute('tabindex', '0')
  const closeCsvBtn = threadPane.getByRole('button', { name: '关闭 load-test-results.csv' })
  const closeBox = await closeCsvBtn.boundingBox()
  expect(closeBox?.width).toBeGreaterThanOrEqual(24)
  expect(closeBox?.height).toBeGreaterThanOrEqual(24)
  await accessible(page)
  await closeCsvBtn.click()
  await threadPane.getByRole('button', { name: 'rollout-plan.md' }).click()
  await expect(threadPane.locator('[data-slot="inbox-artifact-viewer"]')).toContainText(
    'Ship staged canary before full cutover.',
  )
  await threadPane.getByRole('button', { name: '关闭 rollout-plan.md' }).click()
  await expect(threadPane.locator('[data-slot="inbox-thread-summary"]')).toBeVisible()
})

test('master-detail inbox keeps arrow keys on Open/Done and supports J/K, option numbers, approval retry, reply and reopen', async ({
  page,
}) => {
  const {
    listPane,
    detailPane,
    threadPane,
    preview,
    questionFetches,
    approveKeys,
    answerKeys,
    answerTexts,
    reopenCalls,
  } = await mockMasterDetailInbox(page, 'pending')
  await page.goto('/?view=inbox')
  await expect(preview).toContainText('Regional rollout')

  // B3: ArrowDown/ArrowUp inside focused radiogroup controls the Open/Done toggle instead of hijacking list selection
  const openRadio = listPane.getByRole('radio', { name: '待处理' })
  const doneRadio = listPane.getByRole('radio', { name: '已处理' })
  await openRadio.focus()
  await page.keyboard.press('ArrowDown')
  await expect(doneRadio).toBeChecked()
  await expect(detailPane.getByRole('heading', { name: 'Completed deployment plan' })).toBeVisible()
  await expect(preview).toHaveCount(0)
  const shortcuts = listPane.locator('[data-slot="inbox-shortcuts"]')
  await expect(shortcuts).toBeHidden()
  const title = threadPane.locator('[data-slot="inbox-ptab-name"]')
  await expect(title).toHaveText('Completed deployment plan')
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('ArrowUp')
  await expect(openRadio).toBeChecked()
  await expect(detailPane.getByRole('heading', { name: 'Architecture plan ready' })).toBeVisible()
  await listPane.getByRole('heading', { name: '收件箱' }).click()

  // Keyboard J/K moves calmly between rows without leaving Inbox; factory question promotes question text as heading
  await page.keyboard.press('j')
  await expect.poll(questionFetches).toBe(1)
  await expect(detailPane.getByRole('heading', { name: 'Choose target branch?' })).toBeVisible()
  await expect(detailPane.locator('[data-slot="inbox-options"]')).toContainText('推荐')
  await expect(detailPane.locator('[data-slot="inbox-options"]')).toContainText('Zero extra branch')
  await expect(shortcuts.locator('kbd:visible')).toHaveText(['J', 'K', '1', '2', 'R'])
  await expectUnusedInboxKeys(detailPane, ['3', 'l'])
  const checked = detailPane.locator('[data-slot="inbox-options"] [aria-pressed="true"]')
  await expect(checked).toHaveCount(0)
  await expect(detailPane.getByRole('button', { name: '发送', exact: true })).toBeDisabled()
  await page.keyboard.press('2')
  await expect(detailPane.locator('[data-slot="inbox-options"]')).toContainText('Extra soak time')
  await expect(checked).toHaveCount(1)
  await page.keyboard.press('1')
  await expect(checked).toHaveCount(2)
  expect(answerKeys).toEqual([])
  await page.keyboard.press('2')
  await expect(checked).toHaveCount(1)
  await page.keyboard.press('k')
  await expect(detailPane.getByRole('heading', { name: 'Architecture plan ready' })).toBeVisible()

  // B2: Approve plan 503 clears cleanly when switching to another item (no cross-item error leak),
  // and returning & retrying reuses exact Idempotency-Key
  await detailPane.getByRole('button', { name: '批准方案', exact: true }).click()
  await expect(detailPane.getByRole('button', { name: '复制请求编号' })).toContainText(
    'ID: req_inbox_spec_503',
  )
  await page.keyboard.press('j')
  await expect(detailPane.getByRole('heading', { name: 'Choose target branch?' })).toBeVisible()
  await expect(detailPane.getByRole('button', { name: '复制请求编号' })).toHaveCount(0)
  await page.keyboard.press('k')
  await expect(detailPane.getByRole('heading', { name: 'Architecture plan ready' })).toBeVisible()

  // Sub-filter Picker inside Open excludes answered_question (never emitted on tab=pending)
  await listPane.getByLabel('按处理类型筛选').click()
  await expect(page.getByRole('option', { name: '已回复问题' })).toHaveCount(0)
  await page.getByRole('option', { name: '方案待审' }).click()
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(1)

  // Retry succeeds with exact same Idempotency-Key and shows brief confirmation
  await detailPane.getByRole('button', { name: '批准方案', exact: true }).click()
  await expect.poll(() => approveKeys.length).toBe(2)
  expect(approveKeys[0]).toBeTruthy()
  expect(approveKeys[1]).toBe(approveKeys[0])
  await expect(detailPane.locator('[data-slot="inbox-confirmation"]')).toContainText('已批准')

  // Reset sub-filter to All -> first remaining item (Clarification needed) is selected & answered via Send
  await listPane.getByLabel('按处理类型筛选').click()
  await page.getByRole('option', { name: '全部' }).click()
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(2)
  await expect(detailPane.getByRole('heading', { name: 'Choose target branch?' })).toBeVisible()
  const customAnswer = detailPane.locator('[data-slot="inbox-question-panel"]').getByRole('textbox')
  await customAnswer.fill('  ')
  await expect(detailPane.getByRole('button', { name: '发送', exact: true })).toBeDisabled()
  await customAnswer.fill('不要用 main，改用 release')
  await expect(detailPane.locator('[data-slot="inbox-options"] [aria-pressed="true"]')).toHaveCount(0)
  await detailPane.getByRole('button', { name: '发送', exact: true }).click()
  await expect.poll(() => answerKeys.length).toBe(1)
  expect(answerTexts).toEqual(['不要用 main，改用 release'])
  await expect(listPane.locator('[data-slot="inbox-item"]')).toHaveCount(1)
  await expect(detailPane.getByRole('heading', { name: 'Quota paused worker' })).toBeVisible()

  // Done tab shows completed item with completion timestamp & Reopen button
  await listPane.getByText('已处理', { exact: true }).click()
  await expect(detailPane.getByRole('heading', { name: 'Completed deployment plan' })).toBeVisible()
  await detailPane.getByRole('button', { name: '重新打开', exact: true }).click()
  await expect.poll(() => reopenCalls.length).toBe(1)
})

test('master-detail inbox switches all three panes to English and opens the linked thread directly', async ({
  page,
}) => {
  const { listPane, detailPane, threadPane, actions } = await mockMasterDetailInbox(page, 'resolved')
  await page.goto('/?view=settings')
  await page.getByLabel('语言', { exact: true }).click()
  await page.getByRole('option', { name: 'English' }).click()
  await page.goto('/?view=inbox')
  await expect(page.getByRole('heading', { name: 'Inbox' })).toBeVisible()
  await expect(listPane.getByText('Open', { exact: true })).toBeVisible()
  await expect(listPane.getByText('Done', { exact: true })).toBeVisible()
  await expect(detailPane.getByRole('heading', { name: 'Quota paused worker' })).toBeVisible()
  await expect(threadPane.getByRole('button', { name: 'load-test-results.csv' })).toBeVisible()
  const inboxText = await page.locator('[data-slot="inbox-layout"]').innerText()
  expect(inboxText).not.toMatch(/[\u4e00-\u9fff]/)
  await accessible(page)

  // Direct jump via threadId skips agents.findThreadIssue RPC
  await detailPane.getByRole('button', { name: 'Open thread', exact: true }).click()
  await expect(page.getByText('Verify deployment checklist and select rollout branch.')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('view')).toBe('thread:' + id)
  expect(actions).not.toContain('agents.findThreadIssue')
})

test('personal access tokens use explicit scopes, one-time display and confirmed revocation', async ({
  page,
}) => {
  await mockWorkspace(page)
  const tokenId = crypto.randomUUID()
  const synthetic = 'mkp_' + 'X'.repeat(39) + 'abcd'
  let rows: unknown[] = []
  let revokeCalls = 0
  let createCalls = 0
  let leaked = false
  page.on('console', (message) => {
    if (message.text().includes(synthetic)) leaked = true
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const request = route.request()
    const { action, args } = request.postDataJSON()
    const reply = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
    if (action === 'tokens.listAccessTokens') {
      expect(args).toEqual([workspace.id])
      return reply(rows)
    }
    if (action === 'tokens.createAccessToken') {
      createCalls++
      expect(request.headers()['idempotency-key']).toBeTruthy()
      const { expiresAt } = args[0]
      expect(args).toEqual([
        { name: 'Local tools', scopes: ['tasks:read', 'tasks:write'], expiresAt },
        workspace.id,
      ])
      expect(Date.parse(expiresAt) - Date.now()).toBeGreaterThan(29 * 86400000)
      expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(30 * 86400000)
      const row = {
        ...args[0],
        id: tokenId,
        hint: 'abcd',
        expired: false,
        legacy: false,
        lastUsedAt: null,
        createdAt: new Date().toISOString(),
        rotatedAt: null,
      }
      rows = [row]
      return reply({ ...row, token: synthetic })
    }
    if (action === 'tokens.revokeAccessToken') {
      revokeCalls++
      expect(request.headers()['idempotency-key']).toBeTruthy()
      expect(args).toEqual([{ id: tokenId }, workspace.id])
      rows = []
      return reply({ id: tokenId })
    }
    return route.fallback()
  })
  await page.goto('/settings?section=developer')
  await expect(page.getByText('还没有令牌。')).toBeVisible()
  await button(page, '新建').click()
  const dialog = page.getByRole('dialog')
  const submit = dialog.getByRole('button', { name: '新建' })
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('名称').fill('Local tools')
  const reads = dialog.getByRole('checkbox', { name: /:read$/ })
  await expect(reads).toHaveCount(7)
  await expect(dialog.getByRole('checkbox', { name: /:write$/ })).toHaveCount(6)
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(7)
  for (const box of await reads.all()) {
    await expect(box).toBeChecked()
    await box.uncheck()
  }
  await expect(submit).toBeDisabled()
  await dialog.getByLabel('tasks:read').check()
  await dialog.getByLabel('tasks:write').check()
  await submit.click()
  const secret = page.getByRole('textbox', { name: '令牌', exact: true })
  await expect(secret).toBeVisible()
  expect((await secret.inputValue()) === synthetic).toBe(true)
  await button(page, '完成').click()
  await expect(secret).toHaveCount(0)
  await button(page, '设备').click()
  await button(page, 'API').click()
  await expect(page.getByText('Local tools')).toBeVisible()
  await expect(page.getByText(/mkp_…abcd · 从未使用/)).toBeVisible()
  await expect(secret).toHaveCount(0)
  expect(
    await page
      .evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href, document.body.innerHTML]))
      .then((value) => value.includes(synthetic)),
  ).toBe(false)
  expect(leaked).toBe(false)
  await button(page, '撤销').click()
  await dialog.getByRole('button', { name: '取消' }).click()
  expect(revokeCalls).toBe(0)
  await button(page, '撤销').click()
  await dialog.getByRole('button', { name: '撤销' }).click()
  await expect(page.getByText('还没有令牌。')).toBeVisible()
  expect(createCalls).toBe(1)
  expect(revokeCalls).toBe(1)
})

test('personal access tokens reject excess permissions and clear on account change', async ({ page }) => {
  const { sockets } = await mockWorkspace(page)
  let creates = 0
  let switched = false
  const row = {
    id: crypto.randomUUID(),
    name: 'CLI',
    hint: 'abcd',
    expired: false,
    legacy: false,
    lastUsedAt: null,
    expiresAt: null,
  }
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    const reply = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
    if (action === 'tokens.listAccessTokens') {
      return reply(switched ? [] : [{ ...row, legacy: true, scopes: [] }])
    }
    if (action === 'tokens.createAccessToken') {
      const [input] = args
      expect(input.expiresAt).toBeNull()
      const scopes = ++creates === 1 ? [...input.scopes, 'tasks:write'] : input.scopes
      return reply({
        ...row,
        id: crypto.randomUUID(),
        ...input,
        scopes,
        token: 'mkp_' + 'X'.repeat(39) + 'abcd',
      })
    }
    return route.fallback()
  })
  await page.goto('/settings?section=developer')
  await expect(page.getByText(/旧版令牌，仅限旧版 API/)).toBeVisible()
  await button(page, '新建').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('名称').fill('Example')
  await dialog.getByLabel('有效期').click()
  await page.getByRole('option', { name: '永不过期' }).click()
  await expect(dialog.getByText(/直到你手动撤销/)).toBeVisible()
  const issue = dialog.getByRole('button', { name: '新建' })
  await issue.click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  const secret = page.getByRole('textbox', { name: '令牌', exact: true })
  await expect(secret).toHaveCount(0)
  await dialog.getByLabel('名称').fill('Another')
  await issue.click()
  await expect(secret).toBeVisible()
  const other = crypto.randomUUID()
  switched = true
  await page.route('**/mikka/api/workspace/switcher', (route) =>
    route.fulfill({
      json: {
        currentAccountId: other,
        workspace,
        accounts: [{ id: other, email: 'other@example.test', choices: [workspace] }],
      },
    }),
  )
  await sendLive(sockets, 'workspace_settings', workspace.id)
  await expect(dialog).toHaveCount(0)
  await expect(secret).toHaveCount(0)
  await expect(page.getByRole('button', { name: /other@example\.test/ })).toBeVisible()
  await expect(page).toHaveURL('/')
  await expect(page.locator('[data-slot="bot-header"]')).toBeVisible()
  await page
    .getByRole('navigation', { name: '工厂', exact: true })
    .getByRole('button', { name: '设置' })
    .click()
  await page
    .getByRole('complementary', { name: '设置分组' })
    .getByRole('button', { name: 'API', exact: true })
    .click()
  await expect(page.getByText('还没有令牌。')).toBeVisible()
  await expect(secret).toHaveCount(0)
  expect(creates).toBe(2)
})

test('stopping a Bot shows the saved reply and also marks empty stopped replies in history', async ({
  page,
}) => {
  await mockWorkspace(page)
  const partial = '已核对发布清单第一项'
  const reply = { from: 'coordinator', tools: [], createdAt: '2026-12-01T12:00:00Z' }
  let stopped = false
  await page.route('**/mikka/api/rpc', (route) => {
    const { action, args } = route.request().postDataJSON()
    const ok = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
    if (action === 'coordinator.stopCoordinatorTurn') {
      expect(args).toEqual([bot.id])
      stopped = true
      return ok({ stopped })
    }
    if (action === 'coordinator.coordinatorHistory') {
      expect(args).toEqual([bot.id, 1, 100])
      return ok({ sources: {}, items: [{ ...reply, position: 1, text: '', stopped: true }] })
    }
    if (action !== 'coordinator.syncCoordinatorChat') return route.fallback()
    const items = [{ ...reply, position: 2, text: partial, stopped: stopped || undefined }]
    return ok({
      chat: {
        botId: bot.id,
        items,
        expectedQuestionId: null,
        working: !stopped,
        enabled: true,
        error: null,
        sources: {},
        artifacts: {},
        historyBefore: 2,
      },
    })
  })
  await page.goto('/?view=home')
  const log = page.getByRole('region', { name: '聊天消息' })
  const markers = log.getByRole('status').filter({ hasText: '已停止' })
  await expect(log.getByText(partial)).toBeVisible()
  await expect(markers).toHaveCount(0)
  await button(page, '停止').click()
  await expect(markers).toHaveCount(1)
  await expect(log.getByText(partial)).toBeVisible()
  await button(page, '加载更早的消息').click()
  await expect(markers).toHaveCount(2)
  await expect(button(page, '复制回复')).toHaveCount(1)
})

async function reloadEarlierPage(page: Page, log: Locator, earlier: Locator) {
  await log.press('Home')
  await expect(earlier).toBeInViewport()
  const top = () => log.evaluate((node) => node.scrollTop)
  await expect.poll(top).toBe(0)
  await log.evaluate((node) => node.scrollTo({ top: 320, behavior: 'instant' }))
  await expect.poll(top).toBe(320)
  await expect(earlier).toBeInViewport()
  await page.reload()
  await expect(earlier).toBeInViewport()
  await expect.poll(async () => Math.abs((await top()) - 320)).toBeLessThanOrEqual(2)
}

test('Bot citations use current task access without rewriting links or code', async ({ page }) => {
  const { sockets } = await mockWorkspace(page)
  const task = crypto.randomUUID()
  const execution = crypto.randomUUID()
  const archived = crypto.randomUUID()
  const reference = '[[issue:' + task + ']]'
  const url = 'https://example.test/docs/' + execution
  const line = { kind: 'issueSnapshot', issueId: task, title: '不应显示的历史标题', status: 'review' }
  const reply = { tools: [], createdAt: '2026-12-01T12:00:00Z' }
  const items = [
    { ...reply, from: 'event', position: 2, text: '', line },
    {
      ...reply,
      from: 'coordinator',
      position: 3,
      text: [
        '检查 ' + reference + ' 和 [[run:' + execution + ']]，[[run:' + task + ']]',
        '[文档](' + url + ')',
        '`' + reference + '`',
        '```txt\n' + reference + '\n```',
      ].join('\n\n'),
    },
  ]
  let revoked = false
  const sources = {
    [task]: { kind: 'issue', id: task, title: '发布清单' },
    [execution]: { kind: 'run', id: execution, name: '**生产检查**' },
  }
  const history = { [archived]: { kind: 'issue', id: archived, title: '历史清单' } }
  await page.route('**/mikka/api/rpc', async (route) => {
    const { action, args } = route.request().postDataJSON()
    if (action === 'coordinator.coordinatorHistory') {
      const result = {
        sources: history,
        items: [
          { ...reply, from: 'coordinator', position: 0, text: '历史记录。'.repeat(700) },
          { ...reply, from: 'event', position: 1, text: '', line: { ...line, issueId: archived } },
        ],
      }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    }
    if (action !== 'coordinator.syncCoordinatorChat') return route.fallback()
    const state = {
      botId: bot.id,
      version: 'a'.repeat(32),
      working: false,
      expectedQuestionId: null,
      enabled: true,
      error: null,
    }
    const authorized = Object.entries({ ...sources, ...history }).filter(([id]) =>
      args[2]?.sourceIds.includes(id),
    )
    const chat = args[2]
      ? {
          ...state,
          unchanged: true,
          metadata: { artifacts: {}, sources: revoked ? {} : Object.fromEntries(authorized) },
        }
      : {
          ...state,
          items,
          historyBefore: 2,
          artifacts: {},
          sources,
          continuation: { after: 2, prefix: 'b'.repeat(32), cursor: 3 },
        }
    await route.fulfill({ json: { version: 1, ok: true, result: { chat } } })
  })
  await page.goto('/?view=home')
  const log = page.getByRole('region', { name: '聊天消息' })
  const link = log.getByRole('link', { name: '发布清单' })
  await expect(link).toHaveAttribute('href', '/?view=tasks&factory=' + bot.id + '&issue=' + task)
  await expect(log).toContainText('检查 发布清单 和 **生产检查**，线程不可用')
  await expect(log.getByRole('link', { name: '文档' })).toHaveAttribute('href', url)
  await expect(log.locator('code')).toHaveText([reference, reference])
  await expect(log).not.toContainText(execution)
  await button(page, '加载更早的消息').click()
  const older = log.getByRole('link', { name: '历史清单' })
  await expect(older).toBeVisible()
  await expect.poll(() => sockets.size).toBe(1)
  revoked = true
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'issue_document', id: archived, rev: 1 }))
  await expect(log).toContainText('检查 任务不可用 和 线程不可用，线程不可用')
  await expect(link).toHaveCount(0)
  await expect(older).toHaveCount(0)
  await expect(log).not.toContainText('不应显示的历史标题')
  revoked = false
  for (const socket of sockets) socket.send(JSON.stringify({ kind: 'issue_document', id: archived, rev: 2 }))
  await expect(older).toBeVisible()
  await expect(link).toBeVisible()
  await expect(log).toContainText('检查 发布清单 和 **生产检查**，线程不可用')
  await reloadEarlierPage(page, log, log.getByText(/^历史记录。/).first())
})

test('failed thread retry clears 执行失败 on the same thread without duplicating work items and resets stale reply/stop errors on edit', async ({
  page,
}) => {
  const { finishReply, finishRun } = await mockWorkspace(page, true, undefined, { threadStatus: 'failed' })
  await page.setViewportSize({ width: 1440, height: 900 })
  const aborted = new Set<string>()
  await page.route('**/mikka/api/rpc', (route) => {
    const { action } = route.request().postDataJSON()
    if ((action === 'agents.replyToThread' || action === 'agents.stopThread') && !aborted.has(action)) {
      aborted.add(action)
      if (action === 'agents.stopThread') finishRun()
      return route.abort('aborted')
    }
    return route.fallback()
  })
  await page.goto('/?view=thread%3A' + id)
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const failedAlert = page.getByRole('alert').filter({ hasText: '执行失败' })
  const rpcError = page.getByRole('alert').filter({ hasText: '连接失败，请重试' })
  const editor = page.getByLabel('消息', { exact: true })
  await expect(failedAlert).toBeVisible()
  await expect(nav.getByText('校对文档', { exact: true })).toHaveCount(1)

  await editor.fill('初次重试')
  await button(page, '发送').click()
  const disconnected = page.locator('[data-slot="send-failure"]')
  await expect(disconnected).toBeVisible()
  await editor.fill('继续修复并重试')
  await expect(disconnected).toHaveCount(0)
  await expect(failedAlert).toBeVisible()

  finishReply()
  await button(page, '发送').click()
  await expect(failedAlert).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: '处理中…' })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('view')).toBe('thread:' + id)
  await expect(nav.getByText('校对文档', { exact: true })).toHaveCount(1)
  await page.context().setOffline(true)
  await expect(button(page, '停止')).toBeDisabled()
  await page.context().setOffline(false)

  await button(page, '停止').click()
  await expect(rpcError).toBeVisible()
  await expect(editor).toBeEditable()
  await editor.fill('补充下一步')
  await expect(rpcError).toHaveCount(0)
})

test('personal membership notices clear a revoked team while its socket is still open', async ({ page }) => {
  const { sockets } = await mockWorkspace(page, true, undefined, { startInTeam: true })
  const channel = (socket: import('@playwright/test').WebSocketRoute) =>
    new URL(socket.url()).searchParams.get('workspace')
  let suspended = false
  const reads: string[] = []
  await page.route('**/mikka/api/workspace/switcher', (route) => {
    const current = suspended ? workspace : teamWorkspace
    reads.push(current.id)
    return route.fulfill({
      json: {
        currentAccountId: user,
        workspace: current,
        accounts: [
          {
            id: user,
            email: 'test@example.test',
            choices: suspended ? [workspace] : [teamWorkspace, workspace],
          },
          { id: 'other', email: 'other@example.test', choices: [{ ...workspace, id: directoryId }] },
        ],
      },
    })
  })
  await page.goto('/?view=new')
  const input = page.getByLabel('消息', { exact: true })
  await input.fill('团队草稿')
  await expect(button(page, '切换工作区')).toHaveAttribute('title', teamWorkspace.name)
  await expect.poll(() => [...sockets].map(channel).sort()).toEqual([workspace.id, teamWorkspace.id])
  const personal = [...sockets].find((socket) => channel(socket) === workspace.id)!
  await expect.poll(() => reads).toEqual([teamWorkspace.id, teamWorkspace.id])
  suspended = true
  personal.send(JSON.stringify({ kind: 'workspace_settings', id: workspace.id }))
  await expect(button(page, '切换工作区')).toHaveAttribute('title', workspace.name)
  await expect(input).toHaveValue('')
  await expect.poll(() => [...sockets].map(channel)).toEqual([workspace.id])
  // The old client detects revocation. The new workspace client confirms its own identity.
  expect(reads).toEqual([teamWorkspace.id, teamWorkspace.id, workspace.id, workspace.id])
})

test('live ticket 403 revocation triggers refresh([]) and clears revoked thread UI cleanly', async ({
  page,
}) => {
  const { sockets } = await mockWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/?view=thread%3A' + id)
  const nav = page.getByRole('navigation', { name: '工作区', exact: true })
  const tab = page.locator('[data-slot="workspace-tab"]').filter({ hasText: '校对文档' })
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await expect(tab).toBeVisible()
  await expect(nav.getByText('校对文档', { exact: true })).toBeVisible()
  await expect.poll(() => sockets.size).toBe(1)

  let ticket403Calls = 0
  await page.route('**/mikka/api/live/ticket**', (route) => {
    ticket403Calls++
    return route.fulfill({ status: 403, json: { error: 'workspaceAccessDenied' } })
  })
  await page.route('**/mikka/api/rpc', (route) => {
    const { action } = route.request().postDataJSON()
    if (action === 'agents.getIssueThread')
      return route.fulfill({ status: 403, json: { error: { code: 'workspaceAccessDenied' } } })
    if (action === 'task-runs.listConversations')
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
    return route.fallback()
  })

  for (const socket of sockets) socket.close()
  await expect.poll(() => ticket403Calls).toBe(1)
  await expect(page.getByText('检查文档内容')).toHaveCount(0)
  await expect(page.getByRole('alert')).toContainText('没有此工作区的访问权限')
  await expect(tab).toHaveCount(0)
  await expect(nav.getByText('校对文档', { exact: true })).toHaveCount(0)
  expect(ticket403Calls).toBe(1)
})

test.describe('Workspace shell', () => {
  test.use({ locale: 'en-US', viewport: { width: 1440, height: 900 } })

  test('a 390px directory keeps the thread title and all four pull requests accessible', async ({ page }) => {
    await mockWorkspace(page)
    const title = 'Publish release notes'
    const pulls = ['open', 'draft', 'closed', 'merged'].map((state, index) => ({
      url: 'https://github.com/example/docs/pull/' + (1001 + index) + (index === 3 ? '/' : ''),
      title: 'Release change ' + (index + 1),
      state,
    }))
    const item = {
      kind: 'run',
      id: directoryId,
      threadId: id,
      botId: bot.id,
      title,
      state: 'idle',
      pinned: true,
      unread: true,
      at: '2026-12-28T10:00:00Z',
      pulls,
    }
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'task-runs.listConversations') return route.fallback()
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [item], cursor: null } } })
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?view=threads')
    const directory = page.locator('[data-slot="directory"]')
    const row = directory.locator('[data-slot="directory-row"]')
    const heading = row.getByText(title, { exact: true })
    await expect(heading).toBeVisible()
    const bounds = await heading.boundingBox()
    expect(bounds!.width).toBeGreaterThan(110)
    await row
      .getByRole('button', { name: /Publish release notes/ })
      .first()
      .focus()
    for (const [index, pull] of pulls.entries()) {
      const label = 'PR #' + (1001 + index)
      const link = row.getByRole('link', { name: new RegExp(label + '.*' + pull.title) })
      await page.keyboard.press('Tab')
      await expect(link).toBeFocused()
      await expect(link).toHaveAttribute('href', pull.url)
      await expect(link).toBeInViewport({ ratio: 1 })
      expect((await link.boundingBox())!.y).toBeGreaterThanOrEqual(bounds!.y + bounds!.height)
      expect(
        await link.getByText(label, { exact: true }).evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true)
    }
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await directory.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await row
      .getByRole('button', { name: /Publish release notes/ })
      .first()
      .click()
    await expect(page).toHaveURL(new RegExp('view=thread%3A' + id))
  })
  test('a fresh web draft keeps Warp single-line sidebar, icon rail, Threads activity and keyboard focus across locale changes', async ({
    page,
  }) => {
    const { actions } = await mockWorkspace(page)
    const at = '2026-12-28T08:57:00.123456Z'
    await page.clock.setFixedTime(new Date('2026-12-28T09:00:10Z'))
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'task-runs.listConversations') return route.fallback()
      const items = [
        {
          kind: 'run',
          id: directoryId,
          threadId: id,
          title: 'Update & 校对',
          state: 'idle',
          at,
          taskTitle: 'Translate activity',
          unread: false,
        },
        {
          kind: 'run',
          id: crypto.randomUUID(),
          threadId: crypto.randomUUID(),
          title: 'Another',
          state: 'waiting',
          unread: true,
        },
        {
          kind: 'run',
          id: crypto.randomUUID(),
          threadId: crypto.randomUUID(),
          title: 'Running job',
          state: 'working',
          unread: false,
        },
      ]
      return route.fulfill({ json: { version: 1, ok: true, result: { items, cursor: null } } })
    })
    await page.goto('/?view=new')
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
    const strip = page.getByRole('navigation', { name: 'Workspace tabs' })
    await expect(nav.getByRole('heading', { name: 'Bots' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Switch factory: 测试工作区', exact: true })).toContainText(
      '测试工作区',
    )
    await expect(nav.getByRole('heading', { name: 'Recents' })).toBeVisible()
    const draftTab = strip.getByRole('button', { name: 'New chat', exact: true })
    await expect(strip.locator('[data-slot="workspace-tab"]')).toHaveCount(1)
    await expect(strip.getByRole('button', { name: workspace.name, exact: true })).toHaveCount(0)
    await expect(draftTab).toHaveAttribute('aria-current', 'page')
    // Strict Warp minimalist single-line sidebar rows: zero 2nd-line status text, zero timestamps, quiet right indicators only
    const doneRow = nav.getByRole('button', { name: 'Update & 校对', exact: true })
    await expect(doneRow).toHaveText('Update & 校对')
    await expect(doneRow.locator('svg')).toHaveCount(0)
    await expect(nav.locator('time')).toHaveCount(0)
    await expect(nav.getByText('Needs you')).toHaveCount(0)
    await expect(nav.getByRole('img', { name: 'Unread' })).toBeVisible()
    await expect(nav.getByRole('img', { name: 'Working' })).toBeVisible()
    await expect(page.getByRole('separator', { name: 'Resize navigation' })).toBeVisible()
    await expect(rail.getByRole('button', { name: 'Switch workspace' })).toHaveAttribute(
      'title',
      workspace.name,
    )
    await accessible(page)
    const toggle = button(page, 'Workspace navigation')
    await toggle.press('Enter')
    await expect(nav).toHaveCount(0)
    await expect(rail).toBeVisible()
    await expect(toggle).toBeFocused()
    await expect(strip).toBeVisible()
    await toggle.press('Enter')
    await expect(toggle).toBeFocused()
    await expect(strip.locator('[data-slot="workspace-tab"]')).toHaveCount(1)
    await expect(draftTab).toHaveAttribute('aria-current', 'page')
    await button(page, 'Command palette').press('Enter')
    await expect(page.getByRole('combobox', { name: 'Search commands and pages' })).toBeFocused()
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await expect(palette.getByRole('option', { name: 'New chat', exact: true })).toBeVisible()
    await expect(palette.getByRole('option', { name: /Toggle sidebar/ })).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'language', { value: 'zh-CN' })
      window.dispatchEvent(new Event('languagechange'))
    })
    await expect(page.getByRole('combobox', { name: '搜索命令与页面' })).toBeFocused()
    await expect(page.getByRole('option', { name: '切换侧边栏' })).toBeVisible()
    await page.keyboard.press('Escape')
    const cn = page.getByRole('navigation', { name: '工作区', exact: true })
    await expect(cn.getByRole('button', { name: 'Update & 校对', exact: true })).toBeVisible()
    expect(actions).not.toContain('coordinator.syncCoordinatorChat')
    // Search threads magnifying glass opens the rich Threads page with relative timestamps and focused search
    await cn.getByRole('button', { name: '搜索线程', exact: true }).click()
    const directory = page.locator('[data-slot="directory"]')
    await expect(directory.getByRole('searchbox', { name: '搜索线程' })).toBeFocused()
    await expect(directory.locator('time')).toHaveAttribute('datetime', at)
    await expect(directory.locator('time')).toHaveText('3分钟')
    await cn.getByRole('button', { name: '新建线程', exact: true }).click()
    await page.getByLabel('消息', { exact: true }).fill('草稿一')
    await cn.getByRole('button', { name: '新建线程', exact: true }).click()
    await expect(page.getByRole('navigation', { name: '工作区标签' })).toBeVisible()
  })

  test('tab navigation can return to the first draft and keep keyboard focus', async ({ page }) => {
    await mockWorkspace(page)
    await page.goto('/?view=new')
    await page
      .getByRole('navigation', { name: 'Workspace', exact: true })
      .getByRole('button', { name: 'Bot', exact: true })
      .click()
    const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    const home = tabs.getByRole('button', { name: '测试工作区', exact: true })
    const draft = tabs.getByRole('button', { name: 'New chat', exact: true })
    await home.press('Home')
    await expect(draft).toHaveAttribute('aria-current', 'page')
    await expect(draft).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(home).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(draft).toBeFocused()
    await page.keyboard.press('Delete')
    await expect(draft).toHaveCount(0)
    await expect(home).toBeFocused()
  })

  test('bare entry keeps Home Inbox scoped to Home through Factory changes and history traversal', async ({
    page,
  }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const home = rail.getByRole('button', { name: 'Home', exact: true })
    const factory = rail.getByRole('button', { name: /发布检查 Bot/ })
    const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    const inbox = tabs.getByRole('button', { name: 'Inbox', exact: true })
    await page.goto('/')
    await home.click()
    await expect(inbox).toHaveAttribute('aria-current', 'page')
    await page.goto('/')
    await expect(inbox).toHaveAttribute('aria-current', 'page')
    await factory.click()
    await expect(factory).toHaveAttribute('aria-pressed', 'true')
    await expect(inbox).toHaveCount(0)
    await home.click()
    await expect(home).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL('/?view=inbox&factory=home')
    await page.goBack()
    await expect(factory).toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(home).toHaveAttribute('aria-pressed', 'true')
    await page.goForward()
    await expect(factory).toHaveAttribute('aria-pressed', 'true')

    // On a bare Bot landing, Back must resolve the Bot before considering
    // the saved destination of the Inbox tab we are leaving.
    await page.goto('/')
    await expect(factory).toHaveAttribute('aria-pressed', 'true')
    await expect(inbox).toHaveCount(0)
    await home.click()
    await expect(home).toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(factory).toHaveAttribute('aria-pressed', 'true')
  })

  test('a task link selects the owning Factory before loading its list, including on Back', async ({
    page,
  }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const second = '00000000-0000-4000-8000-000000000077'
    const task = {
      id,
      title: 'Prepare release notes',
      revision: 1,
      status: 'todo',
      stateId: null,
      issuedIdentifier: 'QA-7',
      canSteer: true,
    }
    const requests: string[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      const send = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
      if (action === 'issues.getIssue')
        return send({
          issue: {
            ...task,
            botIds: [second],
            metadata: { assignee: null, delegate: null },
            content: { type: 'doc' },
          },
        })
      if (action === 'issues.listWorkspaceTaskPage') {
        requests.push(args[0].botId)
        return send({
          workspaceId: workspace.id,
          items: args[0].botId === second ? [task] : [],
          reset: false,
          next: null,
        })
      }
      return route.fallback()
    })
    await page.goto('/?view=tasks&factory=' + bot.id + '&issue=' + id)
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    const owner = rail.getByRole('button', { name: /发布检查 Bot/ })
    await expect(page.getByRole('dialog')).toContainText(task.title)
    await expect(owner).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL('/?view=tasks&factory=' + second + '&issue=' + id)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await rail.getByRole('button', { name: /测试工作区/ }).click()
    await expect(tabs.getByRole('button', { name: 'Tasks', exact: true })).toHaveCount(0)
    await expect(page.getByText(task.title)).toHaveCount(0)
    await page.goBack()
    await expect(owner).toHaveAttribute('aria-pressed', 'true')
    await expect(tabs.getByRole('button', { name: 'Tasks', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByRole('button', { name: /Prepare release notes/ }).first()).toBeVisible()
    expect(new Set(requests)).toEqual(new Set([second]))
  })

  test('a fresh window never revives a closed thread list and a removed Factory link remains unavailable', async ({
    page,
  }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    await page.goto('/')
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    await rail.getByRole('button', { name: /发布检查 Bot/ }).click()
    await page
      .getByRole('navigation', { name: 'Workspace', exact: true })
      .getByRole('button', { name: 'Threads', exact: true })
      .click()
    await expect(page.locator('[data-slot="directory"]')).toBeVisible()
    const target = page.url()
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'bots.listBotsForWorkspace') return route.fallback()
      return route.fulfill({ json: { version: 1, ok: true, result: [bot] } })
    })
    await page.goto('/')
    await expect(rail.getByRole('button', { name: /测试工作区/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL('/')
    await page.goto(target)
    await expect(page.getByRole('alert')).toHaveText('This factory is unavailable.')
    await expect(page).toHaveURL(target)
    await expect(page.locator('[data-slot="directory"]')).toHaveCount(0)
  })

  test('sidebar create actions always open fresh drafts and preserve existing ones', async ({ page }) => {
    await mockWorkspace(page)
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'task-runs.listConversations') return route.fallback()
      return route.fulfill({ json: { version: 1, ok: true, result: { items: [], cursor: null } } })
    })
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
    const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    const create = nav.getByRole('button', { name: 'New chat', exact: true })
    const draft = page.getByPlaceholder('Describe a task or ask a question…')
    await create.click()
    await expect(page).toHaveURL(/view=new%3A.+&factory=/)
    await expect(tabs).toBeVisible()
    await draft.fill('First draft')
    await create.click()
    await expect(draft).toHaveValue('')
    await draft.fill('Second draft')
    await create.click()
    await expect(draft).toHaveValue('')
    await draft.fill('Third draft')
    await expect(nav.getByRole('button', { name: 'Start a thread' })).toHaveCount(0)
    await create.click()
    await expect(draft).toHaveValue('')
    for (const name of ['First draft', 'Second draft', 'Third draft']) {
      await tabs.getByRole('button', { name, exact: true }).click()
      await expect(draft).toHaveValue(name)
    }
    await page.goto('/?view=threads')
    await expect(
      page.locator('[data-slot="directory"]').getByRole('button', { name: 'All', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  test('New factory retries keep the intent key until the environment changes', async ({ page }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const keys: string[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      if (request.postDataJSON().action !== 'bots.createBot') return route.fallback()
      keys.push(request.headers()['idempotency-key'])
      return route.abort()
    })
    await page.goto('/')
    await button(page, 'New factory').click()
    const dialog = page.getByRole('dialog', { name: 'New factory' })
    await dialog.getByLabel('Name').fill('Docs')
    const picker = dialog.getByRole('combobox', { name: 'Choose environment' })
    const save = dialog.getByRole('button', { name: 'Create', exact: true })
    await picker.click()
    await page.getByRole('option', { name: '生产构建环境' }).click()
    await save.click()
    await expect(dialog.getByRole('alert')).toBeVisible()
    await save.click()
    await expect.poll(() => keys.length).toBe(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).toBe(keys[0])
    await picker.click()
    await page.getByRole('option', { name: '预发构建环境' }).click()
    await expect(dialog.getByRole('alert')).toHaveCount(0)
    await save.click()
    await expect.poll(() => keys.length).toBe(3)
    expect(keys[2]).toBeTruthy()
    expect(keys[2]).not.toBe(keys[0])
  })

  test('New factory enables Create after an in-flight environments refresh settles with identical data', async ({
    page,
  }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    let envCalls = 0
    const secondRefreshStarted = deferred()
    const releaseSecondRefresh = deferred()
    const createdPayloads: unknown[] = []
    await page.route('**/mikka/api/rpc', async (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'bots.listBotEnvironments') {
        envCalls += 1
        if (envCalls === 2) {
          secondRefreshStarted.resolve()
          await releaseSecondRefresh.promise
        }
        return route.fallback()
      }
      if (action === 'bots.createBot') {
        createdPayloads.push(args)
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              id: '00000000-0000-4000-8000-000000000079',
              name: 'Docs',
              coordinator: false,
              environmentId: '00000000-0000-4000-8000-000000000090',
            },
          },
        })
      }
      return route.fallback()
    })
    await page.goto('/')
    await secondRefreshStarted.promise
    await button(page, 'New factory').click()
    const dialog = page.getByRole('dialog', { name: 'New factory' })
    await dialog.getByLabel('Name').fill('Docs')
    const secondRefreshDone = page.waitForResponse(
      (res) =>
        res.url().includes('/mikka/api/rpc') &&
        res.request().postDataJSON()?.action === 'bots.listBotEnvironments',
    )
    releaseSecondRefresh.resolve()
    await secondRefreshDone
    const picker = dialog.getByRole('combobox', { name: 'Choose environment' })
    const save = dialog.getByRole('button', { name: 'Create', exact: true })
    await picker.click()
    await page.getByRole('option', { name: '生产构建环境' }).click()
    await expect(save).toBeEnabled()
    await save.click()
    await expect.poll(() => createdPayloads.length).toBe(1)
  })

  test('a late New Bot response refreshes the rail without closing a newer dialog', async ({ page }) => {
    await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const request = deferred()
    const release = deferred()
    const created = { id: '00000000-0000-4000-8000-000000000078', name: 'Background Bot', coordinator: false }
    let completed = false
    await page.route('**/mikka/api/rpc', async (route) => {
      const { action } = route.request().postDataJSON()
      if (action === 'bots.createBot') {
        request.resolve()
        await release.promise
        completed = true
        return route.fulfill({ json: { version: 1, ok: true, result: created } })
      }
      if (action === 'bots.listBotsForWorkspace' && completed)
        return route.fulfill({ json: { version: 1, ok: true, result: [bot, created] } })
      return route.fallback()
    })
    await page.goto('/?view=new')
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const create = rail.getByRole('button', { name: 'New factory', exact: true })
    const dialog = page.getByRole('dialog', { name: 'New factory' })
    await create.click()
    await dialog.getByLabel('Name').fill(created.name)
    await dialog.getByRole('combobox', { name: 'Choose environment' }).click()
    await page.getByRole('option', { name: '生产构建环境' }).click()
    await dialog.getByRole('button', { name: 'Create', exact: true }).click()
    await request.promise
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await create.click()
    await dialog.getByLabel('Name').fill('Another bot')
    release.resolve()
    await expect(page.locator('button[aria-label="Background Bot"]')).toHaveCount(1)
    await expect(dialog.getByLabel('Name')).toHaveValue('Another bot')
    await expect(page).toHaveURL(/view=new/)
  })

  test('the narrow navigation drawer keeps rail, search threads, and page commands usable', async ({
    page,
  }) => {
    await mockWorkspace(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?view=new')
    await button(page, 'Workspace navigation').click()
    const drawer = page.getByRole('dialog', { name: 'Workspace navigation' })
    await expect(drawer.getByRole('button', { name: 'Home', exact: true })).toBeVisible()
    await drawer.getByRole('button', { name: 'Search threads', exact: true }).click()
    const search = page.locator('[data-slot="directory"]').getByRole('searchbox', { name: 'Search threads' })
    await expect(search).toBeFocused()
    await search.fill('校对')
    await expect(page.locator('[data-slot="directory"]').getByText('校对文档')).toBeVisible()
    await button(page, 'Workspace navigation').click()
    await drawer.getByRole('button', { name: 'Command palette' }).click()
    const command = page.getByRole('combobox', { name: 'Search commands and pages' })
    await expect(command).toBeFocused()
    await command.fill('Open settings')
    await command.press('Enter')
    await expect(page.getByRole('searchbox', { name: 'Search settings' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await accessible(page)
  })

  test('Option A Phase 1C-1: 44px Icon Rail, subtracted Factory/Home sidebar, Bot Chat Factory Home, Warp single-line rows, and Threads page with Pull requests tab', async ({
    page,
  }) => {
    const extraBotId = '00000000-0000-4000-8000-000000000077'
    const envId = '00000000-0000-4000-8000-000000000090'
    const { actions } = await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const directoryQueries: Record<string, unknown>[] = []
    const startPayloads: Record<string, unknown>[] = []
    const admitted = new Map<string, ReturnType<typeof eveHistory>>()
    const createdBots: { id: string; name: string; coordinator: boolean; environmentId: string }[] = []
    const pinnedThreadId = '00000000-0000-4000-8000-000000000091'
    const waitingThreadId = '00000000-0000-4000-8000-000000000092'
    const blockedThreadId = '00000000-0000-4000-8000-000000000094'
    const archivedThreadId = '00000000-0000-4000-8000-000000000093'

    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (action === 'task-runs.listConversations') {
        const query = (args[0] ?? {}) as Record<string, unknown>
        directoryQueries.push(query)
        expect(query).not.toHaveProperty('workStatus')
        if (query.archived === true) {
          return route.fulfill({
            json: {
              version: 1,
              ok: true,
              result: {
                items: [
                  {
                    kind: 'run',
                    id: archivedThreadId,
                    threadId: archivedThreadId,
                    botId: extraBotId,
                    title: 'Old migration',
                    state: 'idle',
                    unread: false,
                  },
                ],
                cursor: null,
              },
            },
          })
        }
        const allItems = [
          {
            kind: 'run',
            id: pinnedThreadId,
            threadId: pinnedThreadId,
            botId: extraBotId,
            title: 'Pinned release thread',
            state: 'working',
            workStatus: 'working',
            pinned: true,
            unread: false,
            at: '2026-12-28T08:50:00.000Z',
            pulls: [
              {
                url: 'https://github.com/aspectly-labs/Mikka-frontend/pull/65',
                title: 'Flat factory sidebar',
                state: 'open',
              },
            ],
          },
          {
            kind: 'run',
            id: waitingThreadId,
            threadId: waitingThreadId,
            botId: extraBotId,
            title: 'Queued CI job',
            state: 'working',
            workStatus: 'waiting',
            pinned: false,
            unread: false,
            at: '2026-12-28T08:40:00.000Z',
          },
          {
            kind: 'run',
            id: directoryId,
            threadId: id,
            botId: extraBotId,
            title: 'Needs spec approval',
            state: 'idle',
            workStatus: 'needs_you',
            pinned: false,
            unread: true,
            at: '2026-12-28T08:30:00.000Z',
          },
          {
            kind: 'run',
            id: blockedThreadId,
            threadId: blockedThreadId,
            botId: bot.id,
            title: 'Blocked deploy',
            state: 'waiting',
            workStatus: 'blocked',
            pinned: false,
            unread: false,
            at: '2026-12-28T08:20:00.000Z',
          },
        ]
        const scoped = allItems.filter((item) => {
          if (query.botId && item.botId !== query.botId) return false
          if (query.state && query.state !== 'all' && item.state !== query.state) return false
          if (query.pullState === 'linked') return Boolean(item.pulls?.length)
          if (query.pullState && query.pullState !== 'all')
            return Boolean(item.pulls?.some((p) => p.state === query.pullState))
          return true
        })
        return route.fulfill({ json: { version: 1, ok: true, result: { items: scoped, cursor: null } } })
      }
      if (action === 'agents.startThread') {
        startPayloads.push(args[0] as Record<string, unknown>)
        const { message, botId } = args[0]
        const threadId = crypto.randomUUID()
        admitted.set(
          threadId,
          eveHistory([eveTurn(message, 'answer', 'Ready for review.')], deepSeekModel, {
            threadId,
            botId,
          }),
        )
        return route.fulfill({ json: { version: 1, ok: true, result: { threadId, duplicate: false } } })
      }
      if (action === 'agents.getIssueThread' && admitted.has(args[1]))
        return route.fulfill({ json: { version: 1, ok: true, result: admitted.get(args[1]) } })
      if (action === 'coordinator.syncCoordinatorChat' && args[0] !== bot.id) {
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              chat: {
                botId: args[0],
                items: [],
                expectedQuestionId: null,
                working: false,
                enabled: true,
                error: null,
                sources: {},
                artifacts: {},
              },
            },
          },
        })
      }
      if (action === 'bots.createBot') {
        expect(args[0].environmentId).toBe('00000000-0000-4000-8000-000000000099')
        const created = {
          id: '00000000-0000-4000-8000-000000000078',
          name: String((args[0] as { name?: string } | undefined)?.name ?? 'Docs Factory'),
          coordinator: false,
          environmentId: args[0].environmentId,
        }
        createdBots.push(created)
        return route.fulfill({ json: { version: 1, ok: true, result: created } })
      }
      if (action === 'bots.listBotsForWorkspace' && createdBots.length) {
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: [
              { ...bot, environmentId: envId },
              { id: extraBotId, name: '发布检查 Bot', coordinator: false, environmentId: envId },
              ...createdBots,
            ],
          },
        })
      }
      return route.fallback()
    })

    // 1. Default `/` with a primary Bot lands on Bot Chat (`测试工作区`) with 44px Icon Rail & clean Factory nav
    await page.goto('/')
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
    const railBox = await rail.boundingBox()
    expect(railBox?.width).toBe(44)
    await expect(
      rail.getByRole('button', { name: '测试工作区 · 生产构建环境', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(nav.getByRole('button', { name: 'Bot', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByText('What would you like to work on today?')).toBeVisible()
    await expect.poll(() => actions.includes('coordinator.syncCoordinatorChat')).toBe(true)
    for (const label of ['Bot', 'Threads', 'Automations', 'Search threads', 'New chat']) {
      await expect(nav.getByRole('button', { name: label, exact: true })).toBeVisible()
    }
    for (const removed of [
      'New run',
      'Runs',
      'Tasks',
      'Pull requests',
      'Environments',
      'Search runs',
      'Start a run',
    ]) {
      await expect(nav.getByRole('button', { name: removed, exact: true })).toHaveCount(0)
    }

    // 2. Non-overlapping Inbox count pill + WCAG 2.5.3 Label in Name on Rail Account menu & Context switcher
    const inboxBtn = nav.getByRole('button', { name: 'Inbox · 1 pending', exact: true })
    const pill = inboxBtn.locator('[data-slot="inbox-count-pill"]')
    await expect(pill).toHaveText('1')
    const [labelBox, pillBox] = await Promise.all([
      inboxBtn.locator('span.truncate').boundingBox(),
      pill.boundingBox(),
    ])
    expect(labelBox).not.toBeNull()
    expect(pillBox).not.toBeNull()
    expect(labelBox!.x + labelBox!.width).toBeLessThanOrEqual(pillBox!.x)
    await expect(
      rail.getByRole('button', { name: 'Account menu: test@example.test', exact: true }),
    ).toBeVisible()

    // Home includes unassigned automations. Back and Forward only show the active Factory's tabs.
    await rail.getByRole('button', { name: 'Home', exact: true }).click()
    await expect(rail.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(nav.getByRole('button', { name: 'Switch factory: Home', exact: true })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Inbox · 1 pending', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(nav.getByRole('button', { name: 'Threads', exact: true })).toBeVisible()
    const workspaceTabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    await expect(workspaceTabs.getByRole('button', { name: 'Inbox', exact: true })).toBeVisible()
    await page.goBack()
    await expect(workspaceTabs.getByRole('button', { name: '测试工作区', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(workspaceTabs.getByRole('button', { name: 'Inbox', exact: true })).toHaveCount(0)
    await page.goForward()
    await expect(nav.getByRole('button', { name: 'Inbox · 1 pending', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(nav.getByRole('button', { name: 'Automations', exact: true })).toBeVisible()
    for (const absent of ['Bot', 'New chat', 'New run', 'Runs', 'Tasks', 'Pull requests', 'Environments']) {
      await expect(nav.getByRole('button', { name: absent, exact: true })).toHaveCount(0)
    }
    await expect(nav.getByRole('heading', { name: 'Pinned' })).toBeVisible()
    const blockedRow = nav.getByRole('button', { name: 'Blocked deploy', exact: true })
    await expect(blockedRow.locator('[data-slot="sidebar-row-attention"]')).toBeVisible()

    // 4. Clicking Factory square avatar selects Factory, lands on Bot Chat (`bot:<id>`), scopes threads, persists across reload (B5)
    const releaseBtn = rail.getByRole('button', { name: '发布检查 Bot · 生产构建环境', exact: true })
    await releaseBtn.click()
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(new RegExp('view=bot%3A' + extraBotId))
    await expect(nav.getByRole('button', { name: 'Bot', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(nav.getByRole('button', { name: 'Switch factory: 发布检查 Bot', exact: true })).toBeVisible()
    await expect.poll(() => directoryQueries.some((q) => q.botId === extraBotId)).toBe(true)

    // Neither Home's open tab nor another Factory's recent threads are search results.
    await button(page, 'Command palette').click()
    const palette = page.getByRole('dialog', { name: 'Command palette' })
    await expect(palette.getByRole('option', { name: /Blocked deploy/ })).toHaveCount(0)
    await palette.getByRole('combobox').fill('Inbox')
    await expect(
      palette.getByRole('option').filter({ hasText: 'Open tab' }).filter({ hasText: 'Inbox' }),
    ).toHaveCount(0)
    await palette.getByRole('option').filter({ hasText: 'Inbox' }).first().click()
    await expect(page).toHaveURL(new RegExp('view=inbox&factory=' + extraBotId))
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')

    // Strict Warp minimalist single-line rows + collapsible Pinned / Recents
    const pinnedRow = nav.getByRole('button', { name: 'Pinned release thread', exact: true })
    const quietRow = nav.getByRole('button', { name: 'Queued CI job', exact: true })
    const unreadRow = nav.getByRole('button', { name: 'Needs spec approval', exact: true })
    await expect(pinnedRow.locator('[data-slot="sidebar-row-working"]')).toBeVisible()
    await expect(unreadRow.locator('[data-slot="sidebar-row-attention"]')).toBeVisible()
    await expect(unreadRow.getByRole('img', { name: 'Needs you · Unread' })).toBeVisible()
    await expect(quietRow).toHaveText('Queued CI job')
    await expect(quietRow.locator('svg')).toHaveCount(0)
    await expect(nav.locator('time')).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Blocked deploy', exact: true })).toHaveCount(0)

    // Collapse & expand Pinned section with proper aria-expanded (V2-B3)
    const pinnedToggle = nav.getByRole('heading', { name: 'Pinned' }).getByRole('button')
    await expect(pinnedToggle).toHaveAttribute('aria-expanded', 'true')
    await pinnedToggle.click()
    await expect(pinnedToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(pinnedRow).toHaveCount(0)
    await pinnedToggle.click()
    await expect(pinnedToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(pinnedRow).toBeVisible()

    // Persists across reload with ZERO unscoped sidebar directory RPC while bots resolve (B5)
    directoryQueries.length = 0
    await page.reload()
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(pinnedRow).toBeVisible()
    const sidebarQueries = directoryQueries.filter((q) => !q.state && q.pullState !== 'open')
    expect(sidebarQueries.length).toBeGreaterThan(0)
    expect(sidebarQueries.every((q) => q.botId === extraBotId)).toBe(true)

    // 5. Canonical 6-state filter in sidebar Recents handles non-lossy Phase 1B SQL states (B1)
    await nav.getByRole('button', { name: 'Filter by status', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Waiting', exact: true }).click()
    await expect(quietRow).toBeVisible()
    await expect(unreadRow).toHaveCount(0)
    await nav.getByRole('button', { name: 'Filter by status', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Archived', exact: true }).click()
    await expect(nav.getByRole('heading', { name: 'Pinned' })).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Old migration', exact: true })).toBeVisible()
    await expect
      .poll(() => directoryQueries.some((q) => q.archived === true && q.botId === extraBotId))
      .toBe(true)
    await button(page, 'Clear').click()
    await expect(nav.getByRole('heading', { name: 'Pinned' })).toBeVisible()

    // 6. Warp-style Threads page with horizontal quick-filter pills, joined Factory scope pill, and inline PR pills (V2-B4 non-sticky focus)
    await nav.getByRole('button', { name: 'Search threads', exact: true }).click()
    const directory = page.locator('[data-slot="directory"]')
    await expect(directory.getByRole('heading', { level: 1, name: 'Threads', exact: true })).toBeVisible()
    await expect(directory.getByRole('searchbox', { name: 'Search threads' })).toBeFocused()
    await expect(directory.locator('[data-slot="directory-factory-scope"]')).toHaveText('发布检查 Bot')
    await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('3')
    await expect(directory.locator('[data-slot="directory-bot-badge"]')).toHaveCount(0)
    await expect(directory.locator('time').first()).toBeVisible()
    const pullBox = await directory.locator('[data-slot="directory-pull"]').first().boundingBox()
    const pinnedBox = await directory.locator('[data-slot="directory-pinned"]').first().boundingBox()
    const unreadBox = await directory.locator('[data-slot="directory-unread"]').first().boundingBox()
    const timeXs = await directory
      .locator('[data-slot="directory-row"] time')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().x)))
    expect(pullBox && pinnedBox && unreadBox).toBeTruthy()
    expect(pullBox!.x + pullBox!.width).toBeLessThan(pinnedBox!.x)
    expect(pinnedBox!.x + pinnedBox!.width).toBeLessThan(unreadBox!.x)
    expect(unreadBox!.x + unreadBox!.width).toBeLessThan(timeXs[0])
    expect(new Set(timeXs).size).toBe(1)
    await expect(directory.getByRole('button', { name: 'New chat', exact: true })).toHaveCount(0)
    const allPill = directory.getByRole('button', { name: 'All', exact: true })
    const needsYouPill = directory.getByRole('button', { name: 'Needs you', exact: true })
    const pullsPill = directory.getByRole('button', { name: 'Pull requests', exact: true })
    await expect(allPill).toHaveAttribute('aria-pressed', 'true')
    await expect(pullsPill).toHaveAttribute('aria-pressed', 'false')

    await needsYouPill.click()
    await expect(needsYouPill).toHaveAttribute('aria-pressed', 'true')
    await expect(allPill).toHaveAttribute('aria-pressed', 'false')
    await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('1')
    await expect(directory.locator('[data-slot="thread-status-badge"]')).toHaveText('Needs you')
    await expect(directory.getByRole('button', { name: 'Clear', exact: true })).toBeVisible()

    // Reset via toolbar Clear [x] button, then toggle Pull requests pill: filters PRs, reveals PR state sub-pills, preserves Factory scope, spawns zero extra workspace tab
    await directory.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(allPill).toHaveAttribute('aria-pressed', 'true')
    await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('3')

    await pullsPill.click()
    await expect(pullsPill).toHaveAttribute('aria-pressed', 'true')
    await expect(directory.locator('[data-slot="directory-factory-scope"]')).toHaveText('发布检查 Bot')
    await expect(workspaceTabs.getByRole('button', { name: 'Pull requests', exact: true })).toHaveCount(0)
    await expect(directory.getByRole('searchbox', { name: 'Search pull requests' })).toBeVisible()
    await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('1')
    await expect(directory.getByRole('link', { name: /PR #65.*Flat factory sidebar/ })).toBeVisible()
    await expect(directory.locator('[data-slot="pull-state-badge"]')).toHaveText('Open')
    await directory.getByRole('button', { name: 'Merged', exact: true }).click()
    await expect(directory.getByText('No linked pull requests')).toBeVisible()
    await directory.getByRole('button', { name: 'Clear filters', exact: true }).click()
    await expect(directory.getByRole('link', { name: /PR #65.*Flat factory sidebar/ })).toBeVisible()

    // Clicking All pill returns cleanly to all 3 threads
    await allPill.click()
    await expect(allPill).toHaveAttribute('aria-pressed', 'true')
    await expect(pullsPill).toHaveAttribute('aria-pressed', 'false')
    await expect(directory.locator('[data-slot="directory-count"]')).toHaveText('3')

    // Navigating away to Automations and back to Threads must NOT hijack focus onto searchbox (V2-B4)
    await nav.getByRole('button', { name: 'Automations', exact: true }).click()
    await nav.getByRole('button', { name: 'Threads', exact: true }).click()
    await expect(directory.getByRole('searchbox', { name: 'Search threads' })).not.toBeFocused()

    // Widening to All factories via joined Factory scope pill [x] reveals per-row Bot/Factory badges
    await directory.getByRole('button', { name: 'All factories', exact: true }).click()
    await expect(directory.locator('[data-slot="directory-factory-scope"]')).toHaveCount(0)
    await expect(directory.locator('[data-slot="directory-bot-badge"]').first()).toBeVisible()
    await releaseBtn.click()

    // 7. New chat inherits the current Factory and replaces the draft on admission.
    await nav.getByRole('button', { name: 'New chat', exact: true }).click()
    await expect(page.getByLabel('Choose factory', { exact: true })).toContainText('发布检查 Bot')
    await page.getByPlaceholder('Describe a task or ask a question…').fill('Ship warp rail')
    await button(page, 'Send').click()
    await expect.poll(() => startPayloads.length).toBe(1)
    expect(startPayloads[0]).toMatchObject({
      botId: extraBotId,
      environmentId: envId,
      message: 'Ship warp rail',
    })
    const response = page
      .locator('[data-slot="thread-screen"]')
      .getByText('Ready for review.', { exact: true })
    await expect(response).toBeVisible()
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await nav.getByRole('button', { name: 'New chat', exact: true }).click()
    await expect(page.getByPlaceholder('Describe a task or ask a question…')).toHaveValue('')
    await expect(page.getByRole('button', { name: 'Open created thread' })).toHaveCount(0)

    // Drafts and Bot tabs stay in their Factory even on the same device.
    await expect(workspaceTabs.getByRole('button', { name: '测试工作区', exact: true })).toHaveCount(0)
    await rail.getByRole('button', { name: '测试工作区 · 生产构建环境', exact: true }).click()
    await expect(workspaceTabs.getByRole('button', { name: 'New chat', exact: true })).toHaveCount(0)
    await nav.getByRole('button', { name: 'New chat', exact: true }).click()
    await page.getByPlaceholder('Describe a task or ask a question…').fill('Check coordinator target')
    await button(page, 'Send').click()
    await expect.poll(() => startPayloads.length).toBe(2)
    expect(startPayloads[1]).toMatchObject({
      botId: bot.id,
      environmentId: envId,
      message: 'Check coordinator target',
    })
    await expect(response).toBeVisible()
    await expect(
      rail.getByRole('button', { name: '测试工作区 · 生产构建环境', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true')
    expect(admitted.size).toBe(2)

    // 8. + New factory on Icon Rail creates a Factory and lands on its Bot Chat
    await rail.getByRole('button', { name: 'New factory', exact: true }).click()
    const createModal = page.getByRole('dialog', { name: 'New factory' })
    await createModal.getByLabel('Name').fill('Docs Factory')
    await expect(createModal.getByRole('button', { name: 'Create', exact: true })).toBeDisabled()
    await createModal.getByRole('combobox', { name: 'Choose environment' }).click()
    await page.getByRole('option', { name: '预发构建环境' }).click()
    await createModal.getByRole('button', { name: 'Create', exact: true }).click()
    await expect(createModal).toHaveCount(0)
    await expect(nav.getByRole('button', { name: 'Switch factory: Docs Factory', exact: true })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Bot', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(page.getByText('What would you like to work on today?')).toBeVisible()

    // 9. Explicit /?view=pulls, /?view=home, and /?view=bot:<id> deep links remain graceful
    await page.goto('/?view=pulls')
    await expect(directory.getByRole('heading', { level: 1, name: 'Threads', exact: true })).toBeVisible()
    await expect(directory.getByRole('button', { name: 'Pull requests', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(nav.getByRole('button', { name: 'Threads', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await page.goto('/?view=home')
    const strip = page.getByRole('navigation', { name: 'Workspace tabs' })
    await expect(strip.getByRole('button', { name: '测试工作区', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const firstFactory = rail.getByRole('button', { name: '测试工作区 · 生产构建环境', exact: true })
    await expect(firstFactory).toHaveAttribute('aria-pressed', 'true')
    await page.goto('/?view=bot%3A' + extraBotId)
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(strip.getByRole('button', { name: '发布检查 Bot', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(strip.getByRole('button', { name: '测试工作区', exact: true })).toHaveCount(0)
    await firstFactory.click()
    await expect(strip.getByRole('button', { name: '发布检查 Bot', exact: true })).toHaveCount(0)
    await expect(firstFactory).toHaveAttribute('aria-pressed', 'true')
    await page.goBack()
    await expect(releaseBtn).toHaveAttribute('aria-pressed', 'true')
    await accessible(page)
  })

  test('default / lands on Inbox in Home mode when workspace has zero Bots', async ({ page }) => {
    await mockWorkspace(page)
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'bots.listBotsForWorkspace') return route.fallback()
      return route.fulfill({ json: { version: 1, ok: true, result: [] } })
    })
    await page.goto('/')
    const rail = page.getByRole('navigation', { name: 'Factories', exact: true })
    const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
    await expect(rail.getByRole('button', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(nav.getByRole('button', { name: 'Switch factory: Home', exact: true })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Inbox · 1 pending', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(nav.getByRole('button', { name: 'Threads', exact: true })).toBeVisible()
    await expect(nav.getByRole('button', { name: 'Bot', exact: true })).toHaveCount(0)
    await accessible(page)
  })
})

test.describe('Inbox decisions', () => {
  test.use({ locale: 'en-US' })
  const now = '2026-12-29T12:00:00Z'
  const task = (suffix: string, title: string) => ({
    id: '00000000-0000-4000-8000-0000000001' + suffix,
    type: 'task',
    title,
    source: 'agent',
    runId: directoryId,
    threadId: id,
    botId: bot.id,
    factoryTaskId: '00000000-0000-4000-8000-0000000002' + suffix,
    factoryRevision: 2,
    factoryStage: 'spec',
    attentionKind: 'spec_review',
    needsYouKind: 'spec_review',
    reason: 'review',
    workStatus: 'needs_you',
    snoozedUntil: null,
    actions: ['open', 'dismiss'],
  })

  async function setup(
    page: Page,
    items: ReturnType<typeof task>[],
    onLive?: (notify: () => void, reconnect: () => Promise<void>) => void,
    workerTask?: ReturnType<typeof task>,
  ) {
    const { sockets, reconnect } = await mockWorkspace(page, true, undefined, { workerTask })
    let revision = 0
    onLive?.(() => {
      revision++
      for (const socket of sockets) socket.send(JSON.stringify({ kind: 'issue_list', id, rev: revision }))
    }, reconnect)
    await page.route('**/mikka/api/inbox**', (route) => {
      const params = new URL(route.request().url()).searchParams
      return route.fulfill({
        json: params.has('count') ? { count: items.length } : { items, nextCursor: null },
      })
    })
    await page.route('**/mikka/api/factory/tasks/*/flow', (route) => {
      const item = items.find((row) => route.request().url().includes(row.factoryTaskId))!
      return route.fulfill({
        json: {
          version: 2,
          id: item.factoryTaskId,
          issueId: item.id,
          threadId: id,
          botId: bot.id,
          revision: item.factoryRevision,
          stage: item.factoryStage,
          stages: ['triage', item.factoryStage],
          needsYou: {
            kind: item.attentionKind,
            since: now,
            ...(item === workerTask ? { runId: item.runId } : {}),
          },
          specification:
            item.attentionKind === 'spec_review'
              ? {
                  runId: item.runId,
                  digest: '8'.repeat(64),
                  title: null,
                  summary: 'Compare staging and production permissions before rollout.',
                  sections: [],
                  criteria: [],
                }
              : undefined,
          workStatus: 'needs_you',
          review: null,
          acceptance: null,
          pullRequest: null,
        },
      })
    })
    return page.locator('[data-slot="inbox-detail"]')
  }

  test('Inbox character shortcuts stay inside the focused decision or list and leave typing and menus alone', async ({
    page,
  }) => {
    const first = task('25', 'First proposal')
    const second = task('26', 'Second proposal')
    first.actions.push('snooze', 'reply')
    const detail = await setup(page, [first, second])
    const posts: unknown[] = []
    await page.route('**/mikka/api/inbox**', (route) => {
      if (route.request().method() !== 'POST') return route.fallback()
      posts.push(route.request().postDataJSON())
      return route.fulfill({ json: { changed: true } })
    })
    await page.goto('/?view=inbox')
    const list = page.locator('[data-slot="inbox-list-pane"]')
    const heading = detail.getByRole('heading', { name: first.title })
    await expect(heading).toBeVisible()
    const sidebar = page.getByRole('navigation', { name: 'Workspace', exact: true })
    const tabs = page.getByRole('navigation', { name: 'Workspace tabs' })
    for (const target of [
      sidebar.getByRole('button', { name: 'Threads', exact: true }),
      tabs.getByRole('button', { name: 'Inbox', exact: true }),
      list.getByRole('radio', { name: 'Open' }),
    ]) {
      await target.focus()
      for (const key of ['l', 'Shift+KeyL', 'j', 'r', '/']) await page.keyboard.press(key)
      await expect(target).toBeFocused()
      await expect(heading).toBeVisible()
    }
    const filter = list.getByLabel('Filter by attention type')
    await filter.click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await page.keyboard.press('l')
    await page.keyboard.press('Escape')
    await expect(filter).toBeFocused()
    await expect(page.locator('[role="listbox"]')).toBeHidden()
    const rows = list.locator('[data-slot="inbox-item"] button')
    await rows.first().focus()
    await page.keyboard.press('j')
    await expect(rows.last()).toBeFocused()
    await expect(detail.getByRole('heading', { name: second.title })).toBeVisible()
    await page.keyboard.press('k')
    await expect(rows.first()).toBeFocused()
    const reply = detail.getByRole('textbox')
    await expect(reply).toBeEnabled()
    await page.keyboard.press('r')
    await expect(reply).toBeFocused()
    await page.keyboard.type('lLjkr/12')
    await expect(reply).toHaveValue('lLjkr/12')
    await expect(heading).toBeVisible()
    expect(posts).toHaveLength(0)
    await page.keyboard.press('Escape')
    await expect(detail).toBeFocused()
    await page.keyboard.press('l')
    await expect.poll(() => posts.length).toBe(1)
    expect(posts[0]).toMatchObject({ id: first.id, action: 'snooze' })
  })

  async function mockInboxArtifacts(page: Page) {
    const state = {
      items: [
        {
          id: 'original',
          title: 'original.md',
          kind: 'markdown',
          latestVersion: 1,
          runId: directoryId,
          issueId: null,
          botId: bot.id,
          authorName: bot.name,
          issueKey: null,
          updatedAt: now,
        },
      ],
      denied: '',
      missing: '',
    }
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (!action.startsWith('artifacts.')) return route.fallback()
      if (state.denied === action)
        return route.fulfill({
          status: 403,
          headers: { 'X-Request-Id': 'req_artifact_revoked' },
          json: { error: 'workspaceAccessDenied' },
        })
      const item = state.items.find((entry) => entry.id === args[0])
      const result =
        action === 'artifacts.listRunArtifacts'
          ? state.items.filter((entry) => entry.runId === args[0])
          : !item || state.missing === action
            ? null
            : action === 'artifacts.getArtifact'
              ? { ...item, versions: [] }
              : 'Evidence for ' + item.id + ' v' + args[1]
      return route.fulfill({ json: { version: 1, ok: true, result } })
    })
    return state
  }

  test('an updated decision in the same Inbox row drops previous evidence tabs', async ({ page }) => {
    const plan = task('17', 'First handoff')
    let refresh!: () => void
    const detail = await setup(page, [plan], (notify) => {
      refresh = notify
    })
    const state = await mockInboxArtifacts(page)
    await page.goto('/?view=inbox')
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    const viewer = panel.locator('[data-slot="inbox-artifact-viewer"]')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(viewer).toContainText('Evidence for original v1')
    plan.runId = crypto.randomUUID()
    plan.title = 'New handoff'
    state.items[0] = { ...state.items[0], id: 'current', title: 'current.md', runId: plan.runId }
    refresh()
    await expect(detail.getByRole('heading', { name: plan.title })).toBeVisible()
    await expect(viewer).toHaveCount(0)
    await expect(panel.getByText('original.md')).toHaveCount(0)
    await panel.getByRole('button', { name: 'current.md', exact: true }).click()
    await expect(viewer).toContainText('Evidence for current v1')
    plan.factoryRevision++
    plan.title = 'Revised handoff'
    refresh()
    await expect(detail.getByRole('heading', { name: plan.title })).toBeVisible()
    await expect(viewer).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Close current.md' })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'current.md', exact: true })).toBeVisible()
  })

  test('the mobile Inbox drawer clears the selected evidence when the review candidate changes', async ({
    page,
  }) => {
    const item = {
      ...task('18', 'Review a change'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    const detail = await setup(page, [item], (notify) => {
      refresh = notify
    })
    let candidateId = crypto.randomUUID()
    const approval = approvalEvidence(item)
    await page.route('**/mikka/api/factory/tasks/' + item.factoryTaskId + '/approval', (route) =>
      route.fulfill({
        json: {
          ...approval,
          binding: { ...approval.binding, candidateId },
          manifest: { ...approval.manifest, candidateId },
          mergeTarget: {
            url: 'https://github.com/example/repo/pull/31',
            sha: approval.manifest.candidate.sha,
            status: 'ready',
          },
        },
      }),
    )
    await page.route('**/mikka/api/factory/tasks/' + item.factoryTaskId + '/flow', (route) =>
      route.fulfill({
        json: {
          version: 2,
          id: item.factoryTaskId,
          issueId: item.id,
          threadId: item.threadId,
          botId: bot.id,
          revision: item.factoryRevision,
          stage: 'handoff',
          stages: ['triage', 'handoff'],
          needsYou: { kind: 'pr_review', since: now },
          workStatus: 'needs_you',
          review: { candidateId, currentCandidateReviewed: true, summary: null, verdict: 'passed' },
          acceptance: null,
          pullRequest: { url: 'https://github.com/example/repo/pull/31', state: 'open' },
        },
      }),
    )
    await mockInboxArtifacts(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?view=inbox')
    await page.locator('[data-slot="inbox-list-pane"]').getByText(item.title).click()
    await expect(detail.getByRole('link', { name: 'Review on GitHub' })).toBeVisible()
    await detail.getByRole('button', { name: 'Show thread panel' }).click()
    const panel = page.getByRole('dialog').locator('[data-slot="inbox-thread-panel"]')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(panel).toContainText('Evidence for original v1')
    candidateId = crypto.randomUUID()
    refresh()
    await expect(panel.locator('[data-slot="inbox-thread-summary"]')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Close original.md' })).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'original.md', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(detail.getByRole('button', { name: 'Show thread panel' })).toBeFocused()
  })

  test('an Inbox artifact refresh keeps authorized tabs current and closes withdrawn tabs', async ({
    page,
  }) => {
    let reconnect!: () => Promise<void>
    await setup(page, [task('19', 'Evidence list')], (_, connect) => {
      reconnect = connect
    })
    const state = await mockInboxArtifacts(page)
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    await page.goto('/?view=inbox')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(panel).toContainText('Evidence for original v1')
    state.items[0].title = 'renamed.md'
    state.items[0].latestVersion = 2
    await reconnect()
    await expect(panel).toContainText('Evidence for original v2')
    await expect(panel.getByRole('button', { name: 'Close renamed.md' })).toBeVisible()
    const removed = state.items.pop()!
    await reconnect()
    await expect(panel.locator('[data-slot="inbox-thread-summary"]')).toBeVisible()
    await expect(panel).not.toContainText('renamed.md')
    state.items.push(removed)
    await reconnect()
    await panel.locator('[data-slot="inbox-artifact-chips"]').getByText('renamed.md').click()
    await expect(panel).toContainText('Evidence for original v2')
    state.denied = 'artifacts.listRunArtifacts'
    await reconnect()
    await expect(panel.getByRole('alert')).toContainText('req_artifact_revoked')
    await expect(panel).not.toContainText('renamed.md')
    await expect(panel).not.toContainText('Evidence for original')
    state.denied = ''
    await panel.getByRole('button', { name: 'Retry' }).click()
    await expect(panel.locator('[data-slot="inbox-artifact-chips"]')).toContainText('renamed.md')
  })

  test('the Inbox preview removes stale content on deleted and revoked reads and can retry', async ({
    page,
  }) => {
    let reconnect!: () => Promise<void>
    await setup(page, [task('20', 'Confirm evidence')], (_, connect) => {
      reconnect = connect
    })
    const state = await mockInboxArtifacts(page)
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    const viewer = panel.locator('[data-slot="inbox-artifact-viewer"]')
    await page.goto('/?view=inbox')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(viewer).toContainText('Evidence for original v1')
    for (const action of ['artifacts.getArtifact', 'artifacts.getArtifactText']) {
      state.denied = action
      await reconnect()
      await expect(viewer.getByRole('alert')).toContainText('req_artifact_revoked')
      await expect(viewer).not.toContainText('Evidence for original v1')
      state.denied = ''
      state.missing = action
      await viewer.getByRole('button', { name: 'Retry' }).click()
      await expect(viewer).toContainText(
        action === 'artifacts.getArtifact' ? 'Artifact not found or inaccessible.' : 'No preview available.',
      )
      await expect(viewer).not.toContainText('Evidence for original v1')
      state.missing = ''
      await viewer.getByRole('button', { name: 'Retry' }).click()
      await expect(viewer).toContainText('Evidence for original v1')
    }
  })

  test('a new Inbox row keeps the draft attached to the initially selected decision', async ({ page }) => {
    const original = task('15', 'Plan being edited')
    original.actions.push('reply')
    const items = [original]
    let refresh!: () => void
    const detail = await setup(page, items, (notify) => {
      refresh = notify
    })
    await page.goto('/?view=inbox')
    const note = detail.getByRole('textbox')
    await note.fill('Keep this note on the first plan')
    items.unshift(task('16', 'More recent decision'))
    refresh()
    await expect(
      page.locator('[data-slot="inbox-list-pane"]').getByText('More recent decision'),
    ).toBeVisible()
    await expect(detail.getByRole('heading', { name: original.title })).toBeVisible()
    await expect(note).toHaveValue('Keep this note on the first plan')
  })

  test('a hidden, unfocused or repeating Enter cannot approve a plan or send an edited note', async ({
    page,
  }) => {
    const plan = task('01', 'Audit plan')
    const detail = await setup(page, [plan])
    const writes: string[] = []
    page.on('request', (request) => {
      if (request.method() !== 'POST') return
      if (
        request.url().includes('/factory/tasks/') ||
        (request.url().endsWith('/rpc') && request.postDataJSON().action === 'agents.replyToThread')
      )
        writes.push(request.url())
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/?view=inbox')
    const list = page.locator('[data-slot="inbox-list-pane"]')
    await expect(list.getByText(plan.title)).toBeVisible()
    await page.keyboard.press('Enter')
    expect(writes).toEqual([])
    if (await list.isVisible()) await list.getByText(plan.title).click()
    const approve = detail.getByRole('button', { name: 'Approve plan' })
    await expect(approve).toBeVisible()
    const preview = detail.getByRole('region', { name: 'Plan', exact: true })
    await expect(preview).toHaveText('Compare staging and production permissions before rollout.')
    await expect(detail.getByRole('textbox')).toHaveCount(0)
    await detail.getByRole('heading', { name: plan.title }).click()
    await page.keyboard.down('Enter')
    await approve.focus()
    await page.keyboard.down('Enter')
    await page.keyboard.up('Enter')
    await page.setViewportSize({ width: 1280, height: 800 })
    plan.actions.push('reply')
    await page.reload()
    const note = detail.getByRole('textbox')
    await note.fill('Change the plan')
    await note.press('Escape')
    await page.keyboard.press('Enter')
    await expect(note).toHaveValue('Change the plan')
    await expect(preview).toBeVisible()
    await expect(approve).toHaveCount(0)
    expect(writes).toEqual([])
  })

  test('plan feedback requires a note and requests a revision of the exact draft in the same task', async ({
    page,
  }) => {
    const plan = task('32', 'Scope the permission audit')
    const detail = await setup(page, [plan])
    const writes: string[] = []
    await page.route('**/mikka/api/factory/tasks/' + plan.factoryTaskId + '/flow', async (route) => {
      const request = route.request()
      if (request.method() === 'GET') return route.fallback()
      const eventId = request.headers()['idempotency-key']
      expect(eventId).toBeTruthy()
      writes.push(eventId)
      expect(request.postDataJSON()).toEqual({
        operation: 'revise_spec',
        input: {
          binding: { taskId: plan.factoryTaskId, revision: plan.factoryRevision },
          eventId,
          runId: plan.runId,
          specificationDigest: '8'.repeat(64),
          feedback: 'Limit the audit to staging.',
        },
      })
      return route.fulfill({
        json: {
          stage: 'spec',
          binding: {
            taskId: plan.factoryTaskId,
            issueId: plan.id,
            attemptId: crypto.randomUUID(),
            candidateId: null,
            revision: plan.factoryRevision + 1,
          },
        },
      })
    })
    await page.goto('/?view=inbox')
    await detail.getByRole('button', { name: 'Request changes' }).click()
    const dialog = page.getByRole('dialog', { name: 'Request changes' })
    const send = dialog.getByRole('button', { name: 'Send feedback' })
    const note = dialog.getByRole('textbox')
    await note.fill('  ')
    await expect(send).toBeDisabled()
    expect(writes).toEqual([])
    await note.fill(' Limit the audit to staging. ')
    await send.click()
    await expect(dialog).toHaveCount(0)
    await expect(detail.getByText('Requested changes', { exact: true }).first()).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Approve plan' })).toHaveCount(0)
    expect(writes).toHaveLength(1)
  })

  test('a delayed plan result cannot replace a different decision or revive an old retry', async ({
    page,
  }) => {
    const a = task('02', 'Plan A')
    const b = task('03', 'Plan B')
    const detail = await setup(page, [a, b])
    const keys: string[] = []
    let release: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/mikka/api/factory/tasks/' + a.factoryTaskId + '/flow', async (route) => {
      const req = route.request()
      if (req.method() === 'GET') return route.fallback()
      keys.push(req.headers()['idempotency-key'])
      if (keys.length === 1)
        return route.fulfill({
          status: 503,
          headers: { 'X-Request-Id': 'req_plan_A' },
          json: { error: 'internal' },
        })
      await wait
      return route.fulfill({
        json: {
          stage: 'implement',
          binding: {
            taskId: a.factoryTaskId,
            issueId: a.id,
            attemptId: crypto.randomUUID(),
            candidateId: null,
            revision: 3,
          },
        },
      })
    })
    await page.goto('/?view=inbox')
    const approve = detail.getByRole('button', { name: 'Approve plan' })
    const list = page.locator('[data-slot="inbox-list-pane"]')
    await approve.click()
    await expect(detail.getByRole('alert')).toContainText('req_plan_A')
    await list.getByText(b.title).click()
    await expect(detail.getByRole('alert')).toHaveCount(0)
    await list.getByText(a.title).click()
    await approve.click()
    await expect.poll(() => keys.length).toBe(2)
    expect(keys[1]).toBe(keys[0])
    await list.getByText(b.title).click()
    await expect(approve).toBeEnabled()
    const settled = page.waitForResponse((response) => response.url().includes('/inbox?'))
    release!()
    await settled
    await expect(detail.getByRole('heading', { name: b.title })).toBeVisible()
    await expect(approve).toBeEnabled()
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
    await expect(detail.getByRole('alert')).toHaveCount(0)
  })

  test('an unchanged plan reopens after a successful read and needs a fresh approval click', async ({
    page,
  }) => {
    const plan = task('09', 'Revalidated plan')
    plan.actions.push('reply')
    const detail = await setup(page, [plan])
    const keys: string[] = []
    let release: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/mikka/api/factory/tasks/' + plan.factoryTaskId + '/flow', async (route) => {
      if (route.request().method() === 'GET') {
        if (keys.length) await ready
        return route.fallback()
      }
      keys.push(route.request().headers()['idempotency-key'])
      return route.fulfill({
        status: 409,
        headers: { 'X-Request-Id': 'req_conflict' },
        json: { error: 'factoryStale' },
      })
    })
    await page.goto('/?view=inbox')
    const approve = detail.getByRole('button', { name: 'Approve plan' })
    await approve.click()
    const alert = detail.getByRole('alert')
    await expect(alert).toContainText('req_conflict')
    const note = detail.getByRole('textbox')
    await note.fill('One more thing')
    await expect(approve).toHaveCount(0)
    await note.fill('')
    await expect(approve).toBeDisabled()
    await expect(alert).toContainText('req_conflict')
    const read = page.waitForRequest(
      (request) => request.method() === 'GET' && request.url().includes(plan.factoryTaskId + '/flow'),
    )
    await alert.getByRole('button', { name: 'Retry' }).click()
    await read
    await expect(approve).toBeDisabled()
    release!()
    await expect(approve).toBeEnabled()
    await expect(alert).toHaveCount(0)
    expect(keys).toHaveLength(1)
    await approve.click()
    await expect.poll(() => keys.length).toBe(2)
    expect(keys[0]).toBeTruthy()
    expect(keys[1]).not.toBe(keys[0])
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
  })

  test('a conflict recovers by reading the current handoff, never by replaying a withdrawn plan', async ({
    page,
  }) => {
    const plan = task('07', 'Revoked plan')
    const detail = await setup(page, [plan])
    let writes = 0
    await page.route('**/mikka/api/factory/tasks/' + plan.factoryTaskId + '/flow', (route) => {
      if (route.request().method() === 'GET')
        return writes ? route.fulfill({ status: 404, json: { error: 'factoryNotFound' } }) : route.fallback()
      writes++
      return route.fulfill({
        status: 409,
        headers: { 'X-Request-Id': 'req_stale_plan' },
        json: { error: 'factoryStale' },
      })
    })
    await page.goto('/?view=inbox')
    const approve = detail.getByRole('button', { name: 'Approve plan' })
    await approve.click()
    const alert = detail.getByRole('alert')
    await expect(alert).toContainText('req_stale_plan')
    await expect(approve).toBeDisabled()
    await alert.getByRole('button', { name: 'Retry' }).click()
    await expect(approve).toHaveCount(0)
    await expect(detail.locator('[data-slot="specification-preview"]')).toHaveCount(0)
    await expect(detail.getByRole('button', { name: 'Open thread', exact: true })).toBeVisible()
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
    expect(writes).toBe(1)
  })

  test('a late note failure cannot change another editor or rotate a retry on the same intent', async ({
    page,
  }) => {
    const a = task('05', 'Plan with a delayed note')
    const b = task('06', 'Plan with a new note')
    for (const item of [a, b]) item.actions.push('reply')
    const detail = await setup(page, [a, b])
    const posts: { key: string; text: string }[] = []
    let release: () => void
    const response = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/mikka/api/rpc', async (route) => {
      const req = route.request()
      const { action, args } = req.postDataJSON()
      if (action !== 'agents.replyToThread') return route.fallback()
      posts.push({ key: req.headers()['idempotency-key'], text: args[0].text })
      if (posts.length === 1) await response
      return route.fulfill({
        status: 503,
        headers: { 'X-Request-Id': 'req_late_note' },
        json: { error: 'internal' },
      })
    })
    await page.goto('/?view=inbox')
    const list = page.locator('[data-slot="inbox-list-pane"]')
    const note = detail.getByRole('textbox')
    await note.fill('For A')
    await note.press('Enter')
    await expect.poll(() => posts.length).toBe(1)
    await list.getByText(b.title).click()
    await expect(note).toHaveValue('')
    await note.fill('For B')
    const settled = page.waitForResponse((res) => res.headers()['x-request-id'] === 'req_late_note')
    release!()
    await settled
    await expect(note).toHaveValue('For B')
    await expect(detail.getByRole('alert')).toHaveCount(0)
    await list.getByText(a.title).click()
    await expect(note).toHaveValue('')
    await note.fill('For A')
    await note.press('Enter')
    await expect(detail.getByRole('alert')).toContainText('req_late_note')
    expect(posts[0].key).toBeTruthy()
    expect(posts[1]).toEqual(posts[0])
    await note.fill('Amend A')
    await note.fill('For A')
    await note.press('Enter')
    await expect.poll(() => posts.length).toBe(3)
    expect(posts[2].key).not.toEqual(posts[0].key)
  })

  function approvalEvidence(report: ReturnType<typeof task>) {
    const binding = {
      taskId: report.factoryTaskId,
      issueId: report.id,
      attemptId: crypto.randomUUID(),
      candidateId: crypto.randomUUID(),
      revision: 2,
    }
    return {
      binding,
      evidenceDigest: 'a'.repeat(64),
      evidence: [],
      manifest: {
        candidateId: binding.candidateId,
        candidate: {
          sha: 'a'.repeat(40),
          repository: 'example/repo',
          environment: 'cloud',
          scope: 'workspace',
        },
        artifacts: [],
      },
    }
  }

  test('Inbox pins a repaired acceptance report to the reviewed version and keeps other thread artifacts separate', async ({
    page,
  }) => {
    const report = {
      ...task('21', 'Review delivery'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    let reconnect!: () => Promise<void>
    const detail = await setup(page, [report], (notify, connect) => {
      refresh = notify
      reconnect = connect
    })
    const state = await mockInboxArtifacts(page)
    const evidence = approvalEvidence(report)
    const acceptance = {
      runId: crypto.randomUUID(),
      artifactId: crypto.randomUUID(),
      candidateId: evidence.binding.candidateId,
      version: 2,
      counts: {},
      media: [],
    }
    const document = {
      ...state.items[0],
      id: acceptance.artifactId,
      title: 'Newer candidate.md',
      latestVersion: 3,
      acceptanceTaskId: report.factoryTaskId,
    }
    // Repairs reuse the original producer's artifact while changing the flow's producer.
    state.items.push(document)
    await page.route('**/mikka/api/factory/tasks/' + report.factoryTaskId + '/flow', (route) =>
      route.fulfill({
        json: {
          version: 2,
          id: report.factoryTaskId,
          issueId: report.id,
          threadId: report.threadId,
          botId: bot.id,
          revision: report.factoryRevision,
          stage: report.factoryStage,
          stages: ['triage', 'handoff'],
          needsYou: { kind: report.attentionKind, since: now },
          workStatus: report.workStatus,
          review: null,
          acceptance,
          pullRequest: null,
        },
      }),
    )
    await page.route('**/mikka/api/factory/tasks/' + report.factoryTaskId + '/approval', (route) =>
      route.fulfill({
        json: {
          ...evidence,
          manifest: { ...evidence.manifest, candidate: { ...evidence.manifest.candidate, kind: 'report' } },
        },
      }),
    )
    let versions = [1, 2, 3]
    const reads: number[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (args?.[0] !== document.id) return route.fallback()
      if (action === 'artifacts.getArtifactText') reads.push(args[1])
      if (action !== 'artifacts.getArtifact') return route.fallback()
      const result = {
        ...document,
        issueId: report.id,
        versions: versions.map((version) => ({
          version,
          createdAt: now,
          authorName: bot.name,
          authorColor: null,
          authorShape: null,
        })),
      }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    })
    await page.goto('/?view=inbox')
    const accept = detail.getByRole('button', { name: 'Accept', exact: true })
    await expect(accept).toBeEnabled()
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    const viewer = panel.locator('[data-slot="inbox-artifact-viewer"]')
    const chip = panel.getByRole('button', { name: 'Acceptance report · v2', exact: true })
    await expect(chip).toBeVisible()
    await expect(panel).not.toContainText(document.title)
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(viewer).toContainText('Evidence for original v1')
    await panel.getByRole('button', { name: report.title, exact: true }).click()
    await chip.click()
    const reviewed = 'Evidence for ' + document.id + ' v2'
    await expect(viewer).toContainText(reviewed)
    await expect(viewer).not.toContainText(document.title)
    versions = [1, 3]
    await reconnect()
    await expect(viewer).toContainText('The version for review is unavailable.')
    await expect(viewer).not.toContainText(reviewed)
    versions = [1, 2, 3]
    await viewer.getByRole('button', { name: 'Retry' }).click()
    await expect(viewer).toContainText(reviewed)
    expect(new Set(reads)).toEqual(new Set([2]))
    evidence.binding.candidateId = crypto.randomUUID()
    evidence.manifest.candidateId = evidence.binding.candidateId
    refresh()
    await expect(detail.getByText('Review unavailable')).toBeVisible()
    await expect(accept).toHaveCount(0)
    await expect(viewer).toHaveCount(0)
    await expect(chip).toHaveCount(0)
    await expect(panel).not.toContainText(document.title)
    await expect(panel.getByRole('button', { name: 'original.md', exact: true })).toBeVisible()
  })

  test('retrying a failed suggestion refresh repeats that intent and clears its error', async ({ page }) => {
    await mockWorkspace(page)
    const posts: string[] = []
    await page.route('**/mikka/api/suggestions**', (route) => {
      const request = route.request()
      if (request.method() === 'GET') return route.fulfill({ json: { groups: [] } })
      posts.push(request.headers()['idempotency-key'])
      return posts.length === 1
        ? route.fulfill({
            status: 503,
            headers: { 'X-Request-Id': 'req_suggestions' },
            json: { error: 'internal' },
          })
        : route.fulfill({ status: 204 })
    })
    await page.goto('/?view=suggestions')
    await expect(page.getByText('No suggestions today')).toBeVisible()
    await button(page, 'Refresh suggestions').click()
    const error = page.getByRole('alert').filter({ hasText: 'req_suggestions' })
    await error.getByRole('button', { name: 'Retry' }).click()
    await expect(error).toHaveCount(0)
    await expect.poll(() => posts.length).toBe(2)
    expect(posts[0]).toBeTruthy()
    expect(posts[1]).toBe(posts[0])
    await expect(button(page, 'Refresh suggestions')).toBeEnabled()
  })

  test('a late acceptance cannot confirm a replacement candidate on the same revision', async ({ page }) => {
    const report = {
      ...task('24', 'Release evidence'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    const detail = await setup(page, [report], (notify) => {
      refresh = notify
    })
    await mockInboxArtifacts(page)
    const evidence = approvalEvidence(report)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const writes: string[] = []
    await page.route('**/mikka/api/factory/tasks/' + report.factoryTaskId + '/approval', async (route) => {
      const req = route.request()
      if (req.method() === 'GET')
        return route.fulfill({
          json: {
            ...evidence,
            manifest: { ...evidence.manifest, candidate: { ...evidence.manifest.candidate, kind: 'report' } },
          },
        })
      const submitted = req.postDataJSON().input.binding
      writes.push(submitted.candidateId)
      await gate
      return route.fulfill({
        json: {
          status: 'accepted',
          acceptanceId: crypto.randomUUID(),
          binding: { ...submitted, revision: submitted.revision + 1 },
        },
      })
    })
    await page.goto('/?view=inbox')
    const accept = detail.getByRole('button', { name: 'Accept', exact: true })
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(panel).toContainText('Evidence for original v1')
    await accept.click()
    await expect.poll(() => writes.slice()).toEqual([evidence.binding.candidateId])
    evidence.binding.candidateId = crypto.randomUUID()
    evidence.manifest.candidateId = evidence.binding.candidateId
    refresh()
    await expect(panel.locator('[data-slot="inbox-thread-summary"]')).toBeVisible()
    // A normal negative assertion can outwait the temporary receipt.
    const notices: string[] = []
    await page.exposeFunction('captureConfirmation', (label: string) => notices.push(label))
    await page.evaluate(() => {
      const watcher = new MutationObserver(() => {
        const receipt = document.querySelector('[data-slot="inbox-confirmation"]')
        if (!receipt) return
        watcher.disconnect()
        void (
          window as unknown as { captureConfirmation: (label: string) => Promise<void> }
        ).captureConfirmation(receipt.textContent ?? '')
      })
      watcher.observe(document.body, { subtree: true, childList: true })
    })
    const settled = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().endsWith('/approval'),
    )
    const refreshAfterReceipt = page.waitForResponse((r) => r.url().endsWith(report.factoryTaskId + '/flow'))
    release()
    await settled
    await refreshAfterReceipt
    await expect(accept).toBeEnabled()
    expect(notices).toEqual([])
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
    expect(writes).toHaveLength(1)
  })

  test('Done shows only the selected Bot answer and opens its thread on mobile', async ({ page }) => {
    const { actions } = await mockWorkspace(page)
    const receipt = (question: string, answer?: string) => ({
      id: crypto.randomUUID(),
      type: 'conversation',
      source: 'foreman',
      title: 'Build a release',
      question,
      threadId: id,
      runId: null,
      reason: null,
      snoozedUntil: null,
      actions: answer ? ['open'] : [],
      completion: { id: crypto.randomUUID(), action: 'answered', at: now, runId: null, answer },
    })
    const first = 'Mobile <first>\n' + 'a'.repeat(150)
    const items = [receipt('Which device?', first), receipt('Who uses it?', 'Maintainers'), receipt('When?')]
    await page.route('**/mikka/api/inbox**', (route) => {
      const params = new URL(route.request().url()).searchParams
      return route.fulfill({
        json: params.has('count')
          ? { count: 0 }
          : { items: params.get('tab') === 'done' ? items : [], nextCursor: null },
      })
    })
    await page.goto('/?view=inbox')
    const list = page.locator('[data-slot="inbox-list-pane"]')
    const done = page.locator('[data-slot="inbox-done"]')
    await list.getByText('Done', { exact: true }).click()
    await expect(done.locator('p')).toHaveJSProperty('textContent', first)
    await expect(done.locator('p')).toHaveAttribute('dir', 'auto')
    await expect(done.locator('p')).toHaveCSS('white-space', 'pre-wrap')
    await expect(page.getByRole('button', { name: /^(Open thread|View full thread)$/ })).toHaveCount(1)
    await expect(done.getByRole('button', { name: 'More actions' })).toHaveCount(0)
    await expect(list.getByText('Build a release')).toHaveCount(3)
    await list.getByText('Who uses it?').click()
    await expect(done.locator('p')).toHaveText('Maintainers')
    await expect(page.locator('[data-slot="inbox-detail"]').getByRole('textbox')).toHaveCount(0)
    await list.getByText('When?').click()
    await expect(done).toContainText('Answered')
    await expect(done.locator('p, button')).toHaveCount(0)

    await page.setViewportSize({ width: 390, height: 844 })
    await expect(done).toHaveCount(0)
    await list.getByText('Which device?').click()
    await expect(done.locator('p')).toHaveJSProperty('textContent', first)
    expect(await done.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(actions).not.toContain('agents.getIssueThread')
    await done.getByRole('button', { name: 'Open thread' }).click()
    await expect(page).toHaveURL(new RegExp('view=thread%3A' + id))
    await expect(page.getByText('检查文档内容')).toBeVisible()
    expect(actions).not.toContain('agents.replyToThread')
  })

  for (const latestRunId of [null, directoryId]) {
    test(`Inbox answers the exact Bot question ${latestRunId ? 'after a Worker' : 'before dispatch'}`, async ({
      page,
    }) => {
      const { sockets } = await mockWorkspace(page)
      const ask = eveTurn('Check the release.', 'question', 'Which milestone?')
      const followUp = eveTurn('Explain the changes.', 'question', 'Which audience?')
      const turns = [ask]
      const replies: Request[] = []
      const artifacts: string[] = []
      const item = {
        id: ask.id,
        type: 'conversation',
        source: 'foreman',
        threadId: id,
        botId: bot.id,
        runId: null,
        factoryTaskId: null,
        title: 'Release notes',
        question: ask.response,
        attentionKind: 'question',
        reason: 'needsReply',
        workStatus: 'needs_you',
        snoozedUntil: null,
        actions: ['open', 'reply', 'dismiss', 'snooze'],
      }
      const items = [item]
      await page.route('**/mikka/api/inbox**', (route) =>
        route.fulfill({
          json: new URL(route.request().url()).searchParams.has('count')
            ? { count: items.length }
            : { items, nextCursor: null },
        }),
      )
      await page.route('**/mikka/api/rpc', (route) => {
        const { action, args } = route.request().postDataJSON()
        const ok = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
        if (action === 'agents.getIssueThread') return ok(eveHistory(turns, deepSeekModel, { latestRunId }))
        if (action === 'artifacts.listRunArtifacts') {
          artifacts.push(args[0])
          return ok([])
        }
        if (action !== 'agents.replyToThread') return route.fallback()
        replies.push(route.request())
        items.pop()
        turns.push(eveTurn(args[0].text, 'answer', 'Ready.'))
        return ok({ sent: true, threadId: id, duplicate: false })
      })
      await page.goto('/?view=inbox')
      const detail = page.locator('[data-slot="inbox-detail"]')
      const field = detail.getByRole('textbox', { name: 'Answer question' })
      const selected = page.locator('[data-slot="inbox-item"]')
      await expect(selected).toContainText('Release notes')
      await expect(selected).toContainText(ask.response!)
      await expect(detail.getByRole('heading', { name: ask.response! })).toBeVisible()
      const hints = page.locator('[data-slot="inbox-shortcuts"] kbd:visible')
      await expect(hints).toHaveText(['L', 'R'])
      await expectUnusedInboxKeys(detail, ['1', 'j', 'k'])
      await expect(page.locator('[data-slot="inbox-layout"]')).not.toContainText('foreman')
      let active = ask
      if (latestRunId) {
        await field.fill('January')
        turns.push(followUp)
        // The selected thread refreshes before its Inbox row. The new question cannot accept the old draft.
        for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: 1 }))
        await expect(field).toHaveCount(0)
        await expect(detail.getByRole('button', { name: 'Open thread' })).toBeVisible()
        await expect(hints).toHaveText(['L'])
        await expectUnusedInboxKeys(detail, ['r', '/'])
        item.id = followUp.id
        item.question = followUp.response
        for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread_list', id, rev: 2 }))
        await expect(detail.getByRole('heading', { name: followUp.response! })).toBeVisible()
        await expect(field).toHaveValue('')
        await expect(detail).toContainText(followUp.message)
        active = followUp
      }
      const text = latestRunId ? 'Maintainers' : 'February'
      await field.fill(text)
      await field.press('Control+Enter')
      await expect(field).toHaveCount(0)
      expect(replies).toHaveLength(1)
      expect(replies[0].postDataJSON().args[0]).toEqual({
        expectedOwnerId: user,
        expectedWorkspaceId: workspace.id,
        threadId: id,
        text,
        expectedTurnId: active.id,
        ...(latestRunId ? { expectedLatestRunId: latestRunId } : {}),
        requestId: replies[0].headers()['idempotency-key'],
      })
      expect(artifacts).toEqual([])
    })
  }

  test('a live worker question replies only to that turn and refreshes a replaced target without resending', async ({
    page,
  }) => {
    const worker = {
      ...task('28', 'Which release should I use?'),
      factoryStage: 'implement',
      attentionKind: 'question',
      needsYouKind: 'question',
      reason: 'needsReply',
      actions: ['open', 'reply'],
    }
    const detail = await setup(page, [worker], undefined, worker)
    const replies: { threadId: string; expectedLatestRunId: string; text: string }[] = []
    let queries = 0
    await page.route('**/mikka/api/factory/questions**', (route) => {
      queries++
      return route.fulfill({ json: { questions: [] } })
    })
    await page.route('**/mikka/api/rpc', (route) => {
      const { action, args } = route.request().postDataJSON()
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(args[0])
      return route.fulfill({
        json: { version: 1, ok: true, result: { error: 'threadReplaced', code: 'threadReplaced' } },
      })
    })
    await page.goto('/?view=inbox')
    const form = detail.locator('[data-slot="inbox-thread-reply"]')
    await form.getByRole('textbox').fill('Use the January release')
    const send = form.getByRole('button', { name: 'Send', exact: true })
    await send.click()
    const alert = form.getByRole('alert')
    await expect(alert).toContainText('The thread has newer activity.')
    await expect(send).toBeDisabled()
    await expect(page.locator('[data-slot="inbox-shortcuts"]')).toBeHidden()
    await expectUnusedInboxKeys(detail, ['r', '/'])
    expect(replies).toEqual([
      expect.objectContaining({
        threadId: id,
        expectedLatestRunId: directoryId,
        text: 'Use the January release',
      }),
    ])
    worker.runId = crypto.randomUUID()
    await alert.getByRole('button', { name: 'Retry' }).click()
    await expect(form).toHaveCount(0)
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
    expect(replies).toHaveLength(1)
    expect(queries).toBe(0)
  })

  test('an acceptance retry is unavailable during a proof refresh and cannot switch to a new candidate', async ({
    page,
  }) => {
    const report = {
      ...task('26', 'Performance report'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    const detail = await setup(page, [report], (notify) => {
      refresh = notify
    })
    await mockInboxArtifacts(page)
    const evidence = approvalEvidence(report)
    const path = '**/mikka/api/factory/tasks/' + report.factoryTaskId + '/approval'
    let writes = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(path, async (route) => {
      if (route.request().method() === 'GET') {
        if (writes) await gate
        return route.fulfill({
          json: {
            ...evidence,
            manifest: { ...evidence.manifest, candidate: { ...evidence.manifest.candidate, kind: 'report' } },
          },
        })
      }
      writes++
      return route.fulfill({
        status: 503,
        headers: { 'X-Request-Id': 'req_retry_report' },
        json: { error: 'temporary_unavailable' },
      })
    })
    await page.goto('/?view=inbox')
    const accept = detail.getByRole('button', { name: 'Accept', exact: true })
    await accept.click()
    const alert = detail.getByRole('alert')
    await expect(alert).toContainText('req_retry_report')
    const retry = alert.getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    const reading = page.waitForRequest(
      (request) => request.method() === 'GET' && request.url().includes(report.factoryTaskId + '/approval'),
    )
    refresh()
    await reading
    await expect(accept).toBeDisabled()
    await expect(retry).toHaveCount(0)
    evidence.manifest.candidateId = crypto.randomUUID()
    release()
    await expect(detail.getByText('Review unavailable')).toBeVisible()
    await expect(accept).toHaveCount(0)
    await expect(retry).toHaveCount(0)
    expect(writes).toBe(1)
  })

  test('requesting changes stays pinned to the current Inbox candidate and replacement evidence closes the old dialog', async ({
    page,
  }) => {
    const item = {
      ...task('45', 'Review the report'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    const detail = await setup(page, [item], (notify) => {
      refresh = notify
    })
    await mockInboxArtifacts(page)
    const evidence = approvalEvidence(item)
    const writes: string[] = []
    await page.route('**/mikka/api/factory/tasks/' + item.factoryTaskId + '/approval', async (route) => {
      const req = route.request()
      if (req.method() === 'GET')
        return route.fulfill({
          json: {
            ...evidence,
            manifest: { ...evidence.manifest, candidate: { ...evidence.manifest.candidate, kind: 'report' } },
          },
        })
      const eventId = req.headers()['idempotency-key']
      writes.push(eventId)
      expect(req.postDataJSON()).toEqual({
        operation: 'reject',
        input: {
          binding: { taskId: item.factoryTaskId, revision: item.factoryRevision },
          eventId,
          candidateId: evidence.binding.candidateId,
          note: 'Add the sample size.',
        },
      })
      return route.fulfill({
        json: {
          rejectionId: eventId,
          binding: { ...evidence.binding, attemptId: crypto.randomUUID(), revision: 4, candidateId: null },
        },
      })
    })
    await page.goto('/?view=inbox')
    const reject = detail.getByRole('button', { name: 'Request changes' })
    await reject.click()
    const dialog = page.getByRole('dialog', { name: 'Request changes' })
    const input = dialog.getByRole('textbox')
    await input.fill('Comment about the old report')
    evidence.binding.candidateId = crypto.randomUUID()
    evidence.manifest.candidateId = evidence.binding.candidateId
    refresh()
    await expect(dialog).toBeHidden()
    expect(writes).toEqual([])
    await reject.click()
    await expect(input).toHaveValue('')
    const send = dialog.getByRole('button', { name: 'Send feedback' })
    await expect(send).toBeDisabled()
    await input.fill(' Add the sample size. ')
    await send.click()
    await expect(dialog).toHaveCount(0)
    await expect(detail.getByText('Requested changes', { exact: true }).first()).toBeVisible()
    await expect(detail.getByRole('button', { name: 'Accept', exact: true })).toHaveCount(0)
    expect(writes).toHaveLength(1)
  })

  test('only bound deliverable evidence permits acceptance and a merge in progress is never acceptance', async ({
    page,
  }) => {
    const report = {
      ...task('04', 'Evidence report'),
      factoryStage: 'handoff',
      attentionKind: 'pr_review',
      needsYouKind: 'pr_review',
    }
    let refresh!: () => void
    const detail = await setup(page, [report], (notify) => {
      refresh = notify
    })
    await mockInboxArtifacts(page)
    const evidence = approvalEvidence(report)
    const { binding } = evidence
    let kind: string | undefined
    const writes: string[] = []
    await page.route('**/mikka/api/factory/tasks/' + report.factoryTaskId + '/approval', async (route) => {
      const request = route.request()
      if (request.method() === 'GET')
        return route.fulfill({
          json: {
            ...evidence,
            manifest: { ...evidence.manifest, candidate: { ...evidence.manifest.candidate, kind } },
          },
        })
      writes.push(request.headers()['idempotency-key'])
      expect(request.postDataJSON()).toEqual({
        operation: 'accept',
        input: { binding, eventId: writes.at(-1) },
      })
      return route.fulfill({
        status: 202,
        json: {
          status: 'merging',
          mergeId: crypto.randomUUID(),
          pullRequestUrl: 'https://github.com/example/repo/pull/7',
        },
      })
    })
    await page.goto('/?view=inbox')
    const accept = detail.getByRole('button', { name: 'Accept', exact: true })
    await expect(detail.getByText('Review unavailable')).toBeVisible()
    await expect(accept).toHaveCount(0)
    kind = 'report'
    await page.reload()
    await expect(accept).toBeEnabled()
    const panel = page.locator('[data-slot="inbox-thread-panel"]')
    await panel.getByRole('button', { name: 'original.md', exact: true }).click()
    await expect(panel).toContainText('Evidence for original v1')
    // No candidate appears on this row's flow. Only the approval binding changes.
    binding.candidateId = crypto.randomUUID()
    evidence.manifest.candidateId = binding.candidateId
    refresh()
    await expect(panel.locator('[data-slot="inbox-thread-summary"]')).toBeVisible()
    await expect(panel.getByRole('button', { name: 'Close original.md' })).toHaveCount(0)
    await accept.click()
    await expect(detail.getByText('Awaiting confirmation')).toBeVisible()
    await expect(detail.locator('[data-slot="inbox-confirmation"]')).toHaveCount(0)
    await expect(accept).toHaveCount(0)
    expect(writes).toHaveLength(1)
  })
})

test.describe('Subscription quota recovery', () => {
  test.use({ locale: 'en-US', timezoneId: 'UTC' })

  const key = (last4: string) => ({
    keyId: crypto.randomUUID(),
    provider: 'openai',
    name: 'Studio',
    model: 'gpt-5',
    last4,
  })
  const retry = 'agents.retryQuotaPausedRun'
  const paid = 'agents.resumeQuotaPausedRunOnApiKey'
  const original = (page: Page) => button(page, 'Retry with original account')
  const confirm = (page: Page) => page.getByRole('button', { name: /^Pay with ••••.+ and continue$/ })

  async function openQuota(page: Page, keys: ReturnType<typeof key>[], first?: 'hold' | 'fail' | 'revoke') {
    const { sockets } = await mockWorkspace(page)
    const requests: Request[] = []
    const release = deferred()
    const scope = { viewerId: user, workspaceId: workspace.id, ownedByCurrentUser: true, runId: directoryId }
    const position = { id, runId: directoryId, lane: 0, seq: 1, at: '2026-12-01T00:00:00Z' }
    const next = crypto.randomUUID()
    const history = eveHistory([eveTurn('Check the release notes', 'execution')], {
      id: crypto.randomUUID(),
      modelId: 'gpt-5',
    })
    const offered = {
      subscription: 'codex',
      plan: 'Plus',
      resetsAt: keys.length ? '2026-12-02T10:00:00Z' : null,
      keys,
    }
    let resumed = false
    let appended = 0
    await page.route('**/mikka/api/rpc', async (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      const ok = (result: unknown) => route.fulfill({ json: { version: 1, ok: true, result } })
      if (action === 'agents.getIssueThread') {
        const append = !!args[2].after
        if (append) appended++
        const latestRunId = resumed ? next : directoryId
        return ok({
          ...history,
          thread: {
            ...history.thread,
            latestRunId,
            ownedByCurrentUser: scope.ownedByCurrentUser,
            factoryFlow: undefined,
            status: resumed ? 'running' : 'paused',
            quota: { paused: resumed ? null : { ...offered, runId: scope.runId } },
          },
          foreman: { ...history.foreman, target: 'worker' },
          live: { viewerId: scope.viewerId, runs: [{ id: latestRunId, workspaceId: scope.workspaceId }] },
          chunks: append
            ? []
            : [
                {
                  at: { $mikka: 'date', value: position.at },
                  chunk: { type: 'text', text: 'Reading notes' },
                },
              ],
          historyPage: { ...history.historyPage, latest: position, count: 1, append },
          promptOmitted: append,
        })
      }
      if (action !== retry && action !== paid) return route.fallback()
      requests.push(request)
      if (requests.length === 1) {
        if (first === 'hold') await release.promise
        if (first === 'fail')
          return route.fulfill({ status: 503, headers: { 'X-Request-Id': 'quota-retry' } })
        if (first === 'revoke') {
          offered.keys = keys.filter(({ keyId }) => keyId !== args[1])
          return ok({ ok: false, error: 'apiKeyNotFound' })
        }
      }
      resumed = true
      return ok({ runId: next })
    })
    await page.goto('/?view=thread%3A' + id)
    await expect(original(page)).toBeEnabled()
    const refresh = async (event: 'thread' | 'model_settings') => {
      await expect.poll(() => sockets.size).toBeGreaterThan(0)
      for (const socket of sockets)
        socket.send(JSON.stringify({ kind: event, id: event === 'thread' ? id : workspace.id }))
    }
    return {
      requests,
      release,
      scope,
      offered,
      refresh,
      async resumed() {
        await expect(original(page)).toHaveCount(0)
        await expect(button(page, 'Stop')).toBeVisible()
        expect(appended).toBeGreaterThan(0)
      },
    }
  }

  test('two identically named keys require an explicit choice and a single paid confirmation', async ({
    page,
  }) => {
    const keys = [key('1234'), key('5678')]
    const ui = await openQuota(page, keys, 'hold')
    await expect(page.getByText('Paused · Codex Plus quota exhausted')).toBeVisible()
    await expect(page.getByText(/Quota resets.*12\/2\/2026.*10:00/)).toBeVisible()
    const first = button(page, 'Studio · openai · ••••1234 · gpt-5')
    const second = button(page, 'Studio · openai · ••••5678 · gpt-5')
    await expect(first).toHaveAttribute('aria-pressed', 'false')
    await expect(second).toHaveAttribute('aria-pressed', 'false')
    await expect(confirm(page)).toHaveCount(0)
    await first.click()
    await second.press('Enter')
    await expect(first).toHaveAttribute('aria-pressed', 'false')
    await expect(second).toHaveAttribute('aria-pressed', 'true')
    await expect(confirm(page)).toHaveText('Pay with ••••5678 and continue')
    await accessible(page)
    expect(ui.requests).toHaveLength(0)
    await confirm(page).dblclick()
    await expect(confirm(page)).toBeDisabled()
    await expect(original(page)).toBeDisabled()
    await expect(first).toBeDisabled()
    ui.release.resolve()
    await ui.resumed()
    expect(ui.requests.map((r) => r.postDataJSON())).toEqual([
      { version: 1, action: paid, args: [directoryId, keys[1].keyId] },
    ])
    expect(ui.requests[0].headers()['idempotency-key']).toBeTruthy()
  })

  test('no eligible keys still permits retrying the original account with a stable request', async ({
    page,
  }) => {
    const ui = await openQuota(page, [], 'fail')
    await expect(page.getByText('Reset time unknown')).toBeVisible()
    await expect(page.getByText('Choose a paid API key')).toHaveCount(0)
    await expect(confirm(page)).toHaveCount(0)
    await original(page).click()
    await expect(page.getByText('ID: quota-retry')).toBeVisible()
    await original(page).click()
    await ui.resumed()
    const intent = ui.requests[0].headers()['idempotency-key']
    expect(intent).toBeTruthy()
    expect(ui.requests.map((r) => r.headers()['idempotency-key'])).toEqual([intent, intent])
    for (const request of ui.requests)
      expect(request.postDataJSON()).toEqual({
        version: 1,
        action: retry,
        args: [directoryId],
      })
  })

  test('a rejected key refreshes the candidates without billing a namesake', async ({ page }) => {
    const keys = [key('0001'), key('0002')]
    const ui = await openQuota(page, keys, 'revoke')
    await page.getByRole('button', { name: /••••0001/ }).click()
    await confirm(page).click()
    await expect(page.getByRole('alert')).toContainText('This API key is no longer available.')
    await expect(page.getByRole('button', { name: /••••0001/ })).toHaveCount(0)
    const remaining = page.getByRole('button', { name: /••••0002/ })
    await expect(remaining).toHaveAttribute('aria-pressed', 'false')
    await expect(confirm(page)).toHaveCount(0)
    await remaining.click()
    expect(ui.requests).toHaveLength(1)
    await confirm(page).click()
    await ui.resumed()
    expect(ui.requests.map((r) => r.postDataJSON().args)).toEqual(keys.map((k) => [directoryId, k.keyId]))
    expect(ui.requests[0].headers()['idempotency-key']).not.toBe(ui.requests[1].headers()['idempotency-key'])
  })

  test('a changed model or a new offer invalidates the paid choice even when the key remains', async ({
    page,
  }) => {
    const entry = key('1234')
    const ui = await openQuota(page, [entry])
    const choice = page.getByRole('button', { name: /^Studio · openai · ••••1234/ })
    for (const keys of [[{ ...entry, model: 'gpt-5.4' }], [entry, key('5678')], [entry]]) {
      await choice.click()
      await expect(confirm(page)).toBeEnabled()
      ui.offered.keys = keys
      await ui.refresh('model_settings')
      await expect(choice).toHaveAttribute('aria-pressed', 'false')
      await expect(confirm(page)).toHaveCount(0)
      expect(ui.requests).toHaveLength(0)
    }
  })

  test('keys sharing the same masked suffix remain distinguishable', async ({ page }) => {
    const keys = ['1', '2'].map((digit) => ({
      ...key('8888'),
      keyId: `00000000-0000-4000-8000-000${digit}12345678` as const,
    }))
    const ui = await openQuota(page, keys)
    const options = keys.map(({ keyId }) =>
      button(page, 'Studio · openai · ••••8888 · gpt-5 · ' + keyId.slice(-9)),
    )
    await expect(options[0]).toBeVisible()
    await options[1].click()
    await expect(options[0]).toHaveAttribute('aria-pressed', 'false')
    await expect(options[1]).toHaveAttribute('aria-pressed', 'true')
    await expect(confirm(page)).toHaveText('Pay with ••••8888 · 212345678 and continue')
    expect(ui.requests).toHaveLength(0)
    await confirm(page).click()
    await ui.resumed()
    expect(ui.requests.map((r) => r.postDataJSON().args)).toEqual([[directoryId, keys[1].keyId]])
  })

  test('live key rotation and lost owner, workspace or task scope invalidate prior consent', async ({
    page,
  }) => {
    const ui = await openQuota(page, [key('4321')])
    const choice = page.getByRole('button', { name: /••••4321/ })
    await choice.click()
    await expect(confirm(page)).toBeEnabled()
    ui.offered.keys = [key('4321')]
    await ui.refresh('model_settings')
    await expect(page.getByRole('alert')).toContainText('This API key is no longer available.')
    await expect(confirm(page)).toHaveCount(0)
    const valid = { ...ui.scope }
    for (const change of [
      { viewerId: crypto.randomUUID() },
      { workspaceId: teamWorkspace.id },
      { ownedByCurrentUser: false },
      { runId: crypto.randomUUID() },
    ]) {
      await choice.click()
      await expect(confirm(page)).toBeEnabled()
      Object.assign(ui.scope, change)
      await ui.refresh('thread')
      await expect(original(page)).toHaveCount(0)
      await expect(choice).toHaveCount(0)
      Object.assign(ui.scope, valid)
      await ui.refresh('thread')
      await expect(original(page)).toBeEnabled()
      await expect(choice).toHaveAttribute('aria-pressed', 'false')
      await expect(confirm(page)).toHaveCount(0)
    }
    expect(ui.requests).toHaveLength(0)
  })
})

test.describe('Paired device Eve', () => {
  test.use({ locale: 'en-US' })

  const environmentId = '00000000-0000-4000-8000-000000000090'
  const studio = { source: 'device', connectionId: crypto.randomUUID(), label: 'Studio' }
  const laptop = { source: 'device', connectionId: crypto.randomUUID(), label: 'Laptop' }
  const option = (route: typeof studio, model: string) => ({
    id: 'device:' + route.connectionId + ':' + model,
    name: model,
    provider: 'local',
    modelId: model,
    route,
    available: true,
  })
  const small = option(studio, 'Qwen-8B')
  const large = option(studio, 'Qwen-32B')
  const mobile = option(laptop, 'Qwen-8B')
  const ok = (result: unknown) => ({ json: { version: 1, ok: true, result } })

  async function pairedComposer(page: Page, offline = false) {
    const { actions, sockets } = await mockWorkspace(page, true, undefined, { withExtraBot: true })
    const hosted: Request[] = []
    const workerReads: unknown[] = []
    const foremanReads: unknown[] = []
    const preferences: Request[] = []
    const options = [small, large].map((item) => ({ ...item, available: !offline }))
    let current = options[0]
    await page.route('**/mikka/api/agents**', (route) => {
      hosted.push(route.request())
      return route.abort()
    })
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'bots.listBotsForWorkspace') return route.fulfill(ok([{ ...bot, environmentId }]))
      if (action === 'agents.getThreadModelMenu') workerReads.push(args)
      if (action === 'execution-settings.chooseBotModel') {
        preferences.push(request)
        current = [...options, mobile].find((entry) => entry.id === args[1])!
      } else if (action === 'execution-settings.getBotModelMenu') {
        foremanReads.push(args)
        expect(args.slice(0, 2)).toEqual([bot.id, workspace.id])
      } else return route.fallback()
      return route.fulfill(
        ok({
          current: { ...current, kind: 'device', chosen: true },
          groups: [
            { kind: 'device', options },
            { kind: 'device', options: [mobile] },
          ].filter((group) => !args[2] || group.options[0].route.connectionId === current.route.connectionId),
        }),
      )
    })
    const composer = page.locator('[data-slot="composer"]')
    const model = composer.getByRole('combobox', { name: 'Choose model' })
    const input = composer.getByRole('textbox', { name: 'Message', exact: true })
    async function visible(label: string) {
      await expect(model).toHaveText(label)
      await expect(composer.getByRole('combobox', { name: 'Machine' })).toHaveCount(0)
      await expect(composer.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
      await expect(composer.locator('[data-provider="codex"]')).toHaveCount(0)
      await expect(composer).not.toContainText(/Codex|Mikka Cloud/)
    }
    async function send(text: string) {
      await input.fill(text)
      await button(page, 'Send').click()
    }
    function assertDeviceOnly(workerMenu: boolean | string = false) {
      expect(hosted).toEqual([])
      expect(actions).not.toContain('model-order.getModelOrder')
      expect(actions).not.toContain('coordinator.stopCoordinatorTurn')
      expect(actions.includes('agents.getThreadModelMenu')).toBe(Boolean(workerMenu))
      if (typeof workerMenu === 'string') {
        expect(foremanReads).toContainEqual([bot.id, workspace.id, id])
        expect(workerReads.length).toBeGreaterThan(0)
        for (const args of workerReads)
          expect(args).toEqual([{ threadId: id, expectedLatestRunId: workerMenu }])
      }
      expect(actions).not.toContain('issues.createTaskOnly')
    }
    return { input, model, visible, send, preferences, assertDeviceOnly, sockets, actions }
  }

  function expectTurn(request: Request, fields: object) {
    const requestId = request.headers()['idempotency-key']
    expect(requestId).toBeTruthy()
    expect(request.headers()['x-mikka-api-version']).toBe('1')
    expect(request.postDataJSON().args).toEqual([
      { expectedOwnerId: user, expectedWorkspaceId: workspace.id, requestId, ...fields },
    ])
  }

  test('Bot draft from before a question needs confirmation after another tab changes the conversation', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    let expectedQuestionId: string | null = null
    const starts: Request[] = []
    await page.route('**/mikka/api/rpc', async (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.startThread') {
        starts.push(request)
        return route.fulfill(ok({ threadId: id, duplicate: false }))
      }
      if (action !== 'coordinator.syncCoordinatorChat') return route.fallback()
      const items = expectedQuestionId
        ? [
            {
              from: 'coordinator',
              text: 'Which platform?',
              position: 1,
              tools: [],
              createdAt: new Date().toISOString(),
            },
          ]
        : []
      return route.fulfill(
        ok({
          chat: {
            botId: bot.id,
            enabled: true,
            working: false,
            error: null,
            expectedQuestionId,
            items,
            sources: {},
            artifacts: {},
          },
        }),
      )
    })
    await page.goto('/?view=bot%3A' + bot.id)
    await ui.visible('Qwen-8B · Studio')
    await ui.input.fill('Use the preview channel')
    await expect.poll(() => ui.sockets.size).toBeGreaterThan(0)
    expectedQuestionId = crypto.randomUUID()
    for (const socket of ui.sockets) socket.send(JSON.stringify({ kind: 'bot_chat', id: bot.id, rev: 1 }))
    await expect(page.getByText('Which platform?')).toBeVisible()
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.press('Enter')
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-32B · Studio' }).click()
    await ui.visible('Qwen-32B · Studio')
    await ui.input.fill('Use the preview channel on Linux')
    await expect(button(page, 'Send')).toBeDisabled()
    expect(starts).toHaveLength(0)
    await button(page, 'Use draft here').click()
    await expect(ui.input).toHaveValue('Use the preview channel on Linux')
    expect(starts).toHaveLength(0)
    await button(page, 'Send').click()
    await expect(ui.input).toHaveValue('')
    expect(starts).toHaveLength(1)
    expectTurn(starts[0], {
      surface: 'bot',
      botId: bot.id,
      message: 'Use the preview channel on Linux',
      foremanModel: { id: large.id },
      expectedQuestionId,
    })
    ui.assertDeviceOnly()
  })

  test('Bot retains a stale hosted answer without retrying it against the next question', async ({
    page,
  }) => {
    await mockWorkspace(page)
    const first = crypto.randomUUID(),
      second = crypto.randomUUID()
    const posts: Request[] = []
    await page.route('**/mikka/api/rpc', async (route) => {
      if (route.request().postDataJSON().action !== 'coordinator.syncCoordinatorChat') return route.fallback()
      const expectedQuestionId = posts.length ? second : first
      const items = [
        {
          from: 'coordinator',
          text: posts.length ? 'Preview or stable?' : 'Which platform?',
          position: 1,
          tools: [],
          createdAt: new Date().toISOString(),
        },
      ]
      return route.fulfill(
        ok({
          chat: {
            botId: bot.id,
            enabled: true,
            working: false,
            error: null,
            expectedQuestionId,
            items,
            sources: {},
            artifacts: {},
          },
        }),
      )
    })
    await page.route('**/mikka/api/agents**', (route) => {
      posts.push(route.request())
      const code = posts.length === 1 ? 'threadReplaced' : 'gatewayBusy'
      return route.fulfill({
        status: posts.length === 1 ? 409 : 503,
        headers: { 'x-request-id': code },
        json: { ok: false, code, error: code },
      })
    })
    await page.goto('/?view=bot%3A' + bot.id)
    await expect(page.getByText('Which platform?')).toBeVisible()
    const input = page.getByRole('textbox', { name: 'Message', exact: true })
    await input.fill('Linux preview')
    await button(page, 'Send').click()
    await expect(page.getByText('Preview or stable?')).toBeVisible()
    await expect(input).toHaveValue('Linux preview')
    await expect(button(page, 'Retry')).toHaveCount(0)
    await expect(button(page, 'Send')).toBeDisabled()
    await input.press('Enter')
    await button(page, 'Use draft here').click()
    expect(posts).toHaveLength(1)
    await button(page, 'Send').click()
    await button(page, 'Retry').click()
    await expect.poll(() => posts.length).toBe(3)
    expect(posts.map((post) => post.postDataJSON().clientContext.expectedQuestionId)).toEqual([
      first,
      second,
      second,
    ])
    const ids = posts.map((post) => post.headers()['idempotency-key'])
    expect(ids[1]).not.toBe(ids[0])
    expect(ids[1]).toBe(ids[2])
  })

  function dispatchHistory(runId: string, turns: ReturnType<typeof eveTurn>[] = []) {
    const prompt = 'Check the release notes'
    const base = eveHistory(turns.length ? turns : [eveTurn(prompt, 'execution')], small, {
      latestRunId: runId,
    })
    const running = !turns.length || turns.at(-1)?.outcome === 'execution'
    return {
      ...base,
      thread: {
        ...base.thread,
        factoryFlow: undefined,
        issueId: turns.length ? null : crypto.randomUUID(),
        prompt: turns.length ? '' : prompt,
        status: running ? 'running' : base.thread.status,
      },
      foreman: {
        ...base.foreman,
        target: running ? 'worker' : 'foreman',
        ...(!turns.length && { turnId: null, turns, model: null, choice: null, effort: null }),
      },
    }
  }

  async function nativeThread(page: Page, inputRequests: { requestId: string }[], blocking = false) {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId, [eveTurn('校对文档', 'execution')])
    const thread = {
      ...view.thread,
      inputRequests,
      status: blocking ? 'waiting_input' : 'running',
      replyAvailable: !blocking,
    }
    const chunks: object[] = []
    const replies: Request[] = []
    const stops: Request[] = []
    const attempted = new Set<string>()
    let rev = 0
    const refresh = () => {
      rev++
      for (const socket of ui.sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev }))
    }
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(ok({ ...view, thread, chunks, delivery: { modes: ['queue'], queued: [] } }))
      if (action === 'agents.stopThread') {
        stops.push(request)
        thread.status = 'cancelled'
        thread.inputRequests = []
        return route.fulfill(ok({ stoppedRunIds: [runId] }))
      }
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      const { requestId } = args[0].nativeAnswer
      if (!blocking && !attempted.has(requestId)) {
        attempted.add(requestId)
        return route.fulfill({ status: 503, headers: { 'X-Request-Id': 'retry-answer' } })
      }
      thread.inputRequests = thread.inputRequests.filter((q) => q.requestId !== requestId)
      return route.fulfill(ok({ sent: true, runId, continued: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await expect.poll(() => ui.sockets.size).toBeGreaterThan(0)
    function expectAnswer(post: Request, nativeAnswer: object) {
      expect(post.headers()['idempotency-key']).toBeTruthy()
      expect(post.headers()['x-mikka-api-version']).toBe('1')
      expect(post.postDataJSON().args).toEqual([
        {
          threadId: id,
          expectedLatestRunId: runId,
          expectedOwnerId: user,
          expectedWorkspaceId: workspace.id,
          nativeAnswer,
        },
      ])
    }
    return { ...ui, thread, runId, chunks, replies, stops, refresh, expectAnswer }
  }

  test('the worker reply renders while open and finishes in place without repeating the Markdown', async ({
    page,
  }) => {
    const ui = await nativeThread(page, [])
    const id = ui.runId + ':notes'
    const publish = (...chunks: object[]) => {
      for (const chunk of chunks)
        ui.chunks.push({ at: { $mikka: 'date', value: new Date().toISOString() }, chunk })
      ui.refresh()
    }
    publish({ type: 'text-start', id }, { type: 'text-delta', id, delta: '已检查 **登录**' })
    const reply = page.getByRole('log')
    await expect(reply.getByText('已检查 登录', { exact: true })).toBeVisible()
    await expect(reply.locator('[data-streamdown="strong"]')).toHaveText('登录')
    await expect(button(page, 'Stop')).toBeEnabled()
    publish({ type: 'text-delta', id, delta: '，没有遗漏。' }, { type: 'text-end', id })
    await expect(reply.getByText('已检查 登录，没有遗漏。', { exact: true })).toBeVisible()
    await expect(reply.locator('[data-streamdown="strong"]')).toHaveText('登录')
    await expect(reply.getByText('已检查 登录', { exact: true })).toHaveCount(0)
    const toolCallId = ui.runId + ':read'
    publish({ type: 'tool-input-available', toolCallId, toolName: 'read_file' })
    const trace = reply.locator('[data-slot="tool-trace"]')
    await expect(trace).toHaveAttribute('data-state', 'running')
    publish(
      { type: 'tool-output-available', toolCallId },
      { type: 'text-delta', id: ui.runId + ':summary', delta: '测试也通过了。' },
      { type: 'text-end', id: ui.runId + ':summary' },
    )
    await expect(trace).toHaveAttribute('data-state', 'completed')
    const parts = reply
      .getByText('已检查 登录，没有遗漏。', { exact: true })
      .or(trace)
      .or(reply.getByText('测试也通过了。', { exact: true }))
    await expect(parts).toHaveCount(3)
    await expect(parts.nth(1)).toHaveAttribute('data-slot', 'tool-trace')
    await expect(parts.last()).toHaveText('测试也通过了。')
    const plan = ui.runId + ':plan'
    publish({ type: 'data-plan-delta', id: plan, delta: '建议修改文档的第二节' })
    await expect(reply.getByText('建议修改文档的第二节')).toBeVisible()
    publish(
      { type: 'text-start', id: plan },
      { type: 'text-delta', id: plan, delta: '建议修改文档的第三节。' },
      { type: 'text-end', id: plan },
    )
    await expect(reply.getByText('建议修改文档的第三节。')).toBeVisible()
    await expect(reply.getByText('建议修改文档的第二节')).toHaveCount(0)
  })

  test('Codex requests keep streaming and the ordinary draft live, answering each call by its original ids', async ({
    page,
  }) => {
    const method = 'item/tool/requestUserInput'
    const params = { threadId: 'sdk-thread', turnId: 'turn', itemId: 'item', isBlocking: false }
    const first = {
      method,
      requestId: '42',
      params: {
        ...params,
        questions: [
          {
            id: 'target',
            header: 'Release plan',
            question: 'Which audience?',
            isOther: false,
            options: [
              { label: 'Internal', description: 'Only the team' },
              { label: 'Public', description: 'All users' },
            ],
          },
          { id: 'notes', question: 'Additional notes?', options: null },
        ],
      },
    }
    const second = {
      method,
      requestId: '43',
      params: {
        ...params,
        itemId: 'next',
        questions: [
          {
            id: 'notes',
            question: 'Which locale?',
            isOther: true,
            options: [{ label: 'EN', description: 'English' }],
          },
        ],
      },
    }
    const ui = await nativeThread(page, [first])
    const forms = page.locator('[data-slot="native-question"]')
    const panel = forms.filter({ hasText: 'Release plan' })
    const answer = panel.getByRole('button', { name: 'Answer question' })
    await expect(answer).toBeDisabled()
    await expect(panel.getByText('Which audience?')).toBeVisible()
    await expect(panel.getByRole('button', { name: /Internal/ })).toHaveAttribute('aria-pressed', 'false')
    await panel.getByRole('button', { name: /Public All users/ }).press('Enter')
    await expect(answer).toBeDisabled()
    const text = '  Keep\nline breaks  '
    await panel.getByRole('textbox', { name: 'Additional notes?' }).fill(text)
    await ui.input.fill('Keep my queued draft')
    ui.thread.inputRequests.unshift(second)
    ui.chunks.push({
      at: { $mikka: 'date', value: new Date().toISOString() },
      chunk: { type: 'text-delta', id: ui.runId + ':notes', delta: 'Still working on the draft' },
    })
    ui.refresh()
    await expect(page.getByText('Still working on the draft', { exact: true })).toBeVisible()
    await expect(ui.input).toBeFocused()
    await expect(button(page, 'Queue')).toBeEnabled()
    await expect(button(page, 'Stop')).toBeEnabled()
    const locale = page.getByRole('textbox', { name: 'Which locale?' })
    await locale.fill('zh-Hant')
    await answer.click()
    await expect(panel.getByRole('alert')).toContainText('retry-answer')
    await panel.getByRole('button', { name: 'Retry' }).click()
    await expect(panel).toHaveCount(0)
    await expect(locale).toHaveValue('zh-Hant')
    await expect(ui.input).toHaveValue('Keep my queued draft')
    expect(ui.replies).toHaveLength(2)
    expect(ui.replies[1].headers()['idempotency-key']).toBe(ui.replies[0].headers()['idempotency-key'])
    for (const reply of ui.replies)
      ui.expectAnswer(reply, {
        method,
        requestId: first.requestId,
        answers: { target: { answers: ['Public'] }, notes: { answers: [text] } },
      })
    ui.thread.inputRequests = []
    ui.refresh()
    await expect(forms).toHaveCount(0)
    ui.thread.inputRequests = [second]
    ui.refresh()
    await expect(locale).toHaveValue('')
    await expect(button(page, 'Answer question')).toBeDisabled()
    await locale.fill('en-US')
    await button(page, 'Answer question').click()
    await expect(forms.getByRole('alert')).toContainText('retry-answer')
    await locale.fill('fr-CA')
    await button(page, 'Answer question').click()
    await expect(forms).toHaveCount(0)
    expect(ui.replies).toHaveLength(4)
    expect(ui.replies[3].headers()['idempotency-key']).not.toBe(ui.replies[2].headers()['idempotency-key'])
    ui.expectAnswer(ui.replies[3], {
      method,
      requestId: second.requestId,
      answers: { notes: { answers: ['fr-CA'] } },
    })
  })

  test('Claude Code keeps previews inert and returns selections under verbatim questions with Stop available', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const question = 'Which features?  (pick any)'
    const preview = '<b>Dashboard</b>\n  └─ Alerts'
    const request = {
      method: 'AskUserQuestion',
      requestId: 'tool/7',
      params: {
        questions: [
          {
            header: 'Features',
            question,
            multiSelect: true,
            options: [
              { label: 'Alerts', description: 'Notify on changes', preview },
              { label: 'History', description: 'See past changes' },
            ],
          },
          {
            header: 'Format',
            question: 'Which format?',
            multiSelect: false,
            options: [
              { label: 'Markdown', description: 'Text' },
              { label: 'HTML', description: 'Web' },
            ],
          },
        ],
      },
    }
    const ui = await nativeThread(page, [request, { ...request, requestId: 'tool/8' }], true)
    const panel = page.locator('[data-slot="native-question"]').first()
    const send = panel.getByRole('button', { name: 'Answer question' })
    await expect(button(page, 'Stop')).toBeEnabled()
    await expect(panel.getByText('Select one or more')).toBeVisible()
    await expect(panel.locator('code')).toHaveText(preview)
    await expect(panel.locator('b')).toHaveCount(0)
    await panel.getByRole('button', { name: /History/ }).click()
    await panel.getByRole('button', { name: /Alerts/ }).click()
    await expect(send).toBeDisabled()
    await panel.getByRole('button', { name: /HTML/ }).click()
    await panel.getByRole('button', { name: /Markdown/ }).click()
    await expect(panel.getByRole('button', { name: /HTML/ })).toHaveAttribute('aria-pressed', 'false')
    await send.click()
    await expect(page.locator('[data-slot="native-question"]')).toHaveCount(1)
    await expect(send).toBeDisabled()
    expect(ui.replies).toHaveLength(1)
    ui.expectAnswer(ui.replies[0], {
      method: request.method,
      requestId: request.requestId,
      answers: { [question]: 'Alerts, History', 'Which format?': 'Markdown' },
    })
    ui.thread.replyAvailable = true
    ui.refresh()
    await expect(ui.input).toBeEditable()
    await button(page, 'Stop').click()
    await expect(panel).toHaveCount(0)
    expect(ui.stops.map((r) => r.postDataJSON().args)).toEqual([
      [{ threadId: id, expectedLatestRunId: ui.runId }],
    ])
  })

  test('Worker queue supports retrying a cancellation and steering an eligible message explicitly', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const issueId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId, [eveTurn('Review the changelog', 'execution')])
    const sends: Request[] = []
    const changes: Request[] = []
    const row = (text: string, requestId: string) => ({
      id: crypto.randomUUID(),
      text,
      requestId,
      status: 'queued',
      failureCode: null,
      canSendNow: true,
    })
    const queued: ReturnType<typeof row>[] = []
    const modes = ['queue']
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, issueId },
            delivery: { modes, queued },
          }),
        )
      if (action === 'agents.replyToThread') {
        sends.push(request)
        queued.push(row(args[0].text, args[0].requestId))
        return route.fulfill(ok({ sent: true, runId, continued: false }))
      }
      if (action !== 'agents.changeQueuedThreadReply') return route.fallback()
      changes.push(request)
      if (changes.length === 1)
        return route.fulfill({ status: 503, headers: { 'x-request-id': 'queue-retry' } })
      if (args[0].action === 'cancel') {
        queued.shift()
        modes.push('steer')
        return route.fulfill(ok({ status: 'cancelled' }))
      }
      queued[0].status = 'delivering'
      return route.fulfill(ok({ status: 'sent' }))
    })
    await page.goto('/?view=thread%3A' + id)
    const queue = page.getByRole('region', { name: 'Queued steering messages' })
    const add = button(page, 'Queue')
    const cancel = button(page, 'Cancel queued message')
    const steer = button(page, 'Steer now')
    await expect(button(page, 'Stop')).toBeEnabled()
    await expect(add).toHaveText('Queue')
    await expect(button(page, 'Steer')).toHaveCount(0)
    const first = 'Check examples too'
    await ui.input.fill(first)
    await add.click()
    await expect(queue).toContainText(first)
    await expect(steer).toHaveCount(0)
    const firstId = queued[0].id
    expectTurn(sends[0], { threadId: id, expectedLatestRunId: runId, text: first, delivery: 'queue' })
    const second = 'Limit changes to docs'
    await ui.input.fill(second)
    await cancel.click()
    await expect(button(page, 'Copy request ID')).toContainText('queue-retry')
    await cancel.click()
    await expect(queue).toHaveCount(0)
    await expect(ui.input).toHaveValue(second)
    await add.click()
    await expect(queue).toContainText(second)
    await expect(steer).toBeEnabled()
    await accessible(page)
    expect(changes).toHaveLength(2)
    expectTurn(sends[1], { threadId: id, expectedLatestRunId: runId, text: second, delivery: 'queue' })
    await steer.click()
    await expect(queue).toContainText('Sending…')
    await expect(steer).toHaveCount(0)
    await expect(cancel).toHaveCount(0)
    const scope = { issueId, runId, expectedOwnerId: user, expectedWorkspaceId: workspace.id }
    const cancelled = { ...scope, messageId: firstId, action: 'cancel' }
    expect(changes.map((request) => request.postDataJSON().args)).toEqual([
      [cancelled],
      [cancelled],
      [{ ...scope, messageId: queued[0].id, action: 'sendNow' }],
    ])
    const keys = changes.map((request) => request.headers()['idempotency-key'])
    expect(keys.every(Boolean)).toBe(true)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[1])
    ui.assertDeviceOnly()
  })

  test('a dispatched Worker with no Eve history promotes a queued message into the transcript once', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const sends: Request[] = []
    const message = 'How many files changed?'
    const queued = {
      id: crypto.randomUUID(),
      text: message,
      requestId: '',
      status: 'queued',
      failureCode: null,
    }
    const answer = eveTurn(message, 'answer', 'Three files changed.')
    let promoted = false
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread') {
        if (promoted)
          return route.fulfill(
            ok({
              ...view,
              thread: { ...view.thread, status: 'succeeded' },
              foreman: {
                ...view.foreman,
                target: 'foreman',
                model: small.modelId,
                choice: { id: small.id },
                turnId: answer.id,
                turns: [answer],
              },
            }),
          )
        return route.fulfill(
          ok({ ...view, delivery: { modes: ['queue', 'steer'], queued: sends.length ? [queued] : [] } }),
        )
      }
      if (action !== 'agents.replyToThread') return route.fallback()
      sends.push(request)
      queued.requestId = args[0].requestId
      return route.fulfill(ok({ sent: true, runId, continued: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    const messages = page.getByRole('region', { name: 'Thread messages' })
    const queue = page.getByRole('region', { name: 'Queued steering messages' })
    await expect(messages.getByText(view.thread.prompt, { exact: true })).toHaveCount(1)
    await ui.input.fill(message)
    await expect(button(page, 'Queue')).toHaveAttribute('aria-keyshortcuts', 'Enter')
    await ui.input.press('Enter')
    await expect(queue).toContainText(message)
    await expect(button(page, 'Steer now')).toHaveCount(0)
    await expect(messages.getByText(message)).toHaveCount(0)
    expectTurn(sends[0], { threadId: id, expectedLatestRunId: runId, text: message, delivery: 'queue' })
    promoted = true
    await sendLive(ui.sockets, 'run', runId)
    await expect(messages.getByText(answer.response!)).toBeVisible()
    await expect(messages.getByText(message)).toHaveCount(1)
    await expect(queue).toHaveCount(0)
    await expect(button(page, 'Queue')).toHaveCount(0)
    await ui.visible('Qwen-8B · Studio')
    await expect(button(page, 'Worker model')).toHaveCount(0)
    ui.assertDeviceOnly(true)
  })

  test('Worker queue refreshes lost capabilities when a cancellation arrives too late', async ({ page }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId, [eveTurn('Update the docs', 'execution')])
    const changes: Request[] = []
    const message = {
      id: crypto.randomUUID(),
      text: 'Keep public APIs stable',
      status: 'queued',
      failureCode: null,
      requestId: crypto.randomUUID(),
      canSendNow: false,
    }
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok(changes.length ? view : { ...view, delivery: { modes: ['queue', 'steer'], queued: [message] } }),
        )
      if (action !== 'agents.changeQueuedThreadReply') return route.fallback()
      changes.push(request)
      return route.fulfill(ok({ status: 'tooLate' }))
    })
    await page.goto('/?view=thread%3A' + id)
    await expect(button(page, 'Queue')).toBeVisible()
    await expect(button(page, 'Steer now')).toHaveCount(0)
    await button(page, 'Cancel queued message').click()
    await expect(page.getByText('Too late to change this message.')).toBeVisible()
    await expect(button(page, 'Queue')).toHaveCount(0)
    await expect(button(page, 'Stop')).toBeEnabled()
    await expect(page.getByText(message.text)).toHaveCount(0)
    await expect(ui.input).toBeEditable()
    expect(changes.map((r) => r.postDataJSON().args)).toEqual([
      [
        {
          expectedOwnerId: user,
          expectedWorkspaceId: workspace.id,
          issueId: null,
          runId,
          messageId: message.id,
          action: 'cancel',
        },
      ],
    ])
  })

  test('an unconfirmed message after Stop is copy-only until the user sends a new draft', async ({
    page,
    context,
  }) => {
    const ui = await pairedComposer(page)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const turn = eveTurn('Review the release notes', 'cancelled')
    const runId = crypto.randomUUID()
    const message = {
      id: crypto.randomUUID(),
      text: 'Keep the examples',
      status: 'failed',
      failureCode: 'threadDeliveryUnavailable',
      requestId: crypto.randomUUID(),
      canSendNow: false,
    }
    const view = dispatchHistory(runId, [turn])
    const writes: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(ok({ ...view, delivery: { modes: [], queued: [message] } }))
      if (action !== 'agents.replyToThread' && action !== 'agents.changeQueuedThreadReply')
        return route.fallback()
      writes.push(request)
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    const queue = page.getByRole('region', { name: 'Queued steering messages' })
    const warning = queue.getByRole('img', { name: 'Delivery not confirmed' })
    await expect(warning).toHaveAttribute('title', 'Delivery not confirmed')
    await page.reload()
    await warning.click()
    await expect(ui.input).toHaveValue('')
    await ui.input.fill('Unrelated draft')
    await queue.getByRole('button', { name: 'Copy message' }).click()
    await expect(queue.getByRole('status')).toHaveText('Copied')
    await expect(ui.input).toHaveValue('Unrelated draft')
    await ui.input.fill('')
    await ui.input.press('ControlOrMeta+v')
    await expect(ui.input).toHaveValue(message.text)
    const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
    await nav.getByRole('button', { name: 'Threads', exact: true }).click()
    await expect(ui.input).toHaveCount(0)
    await page.goBack()
    await expect(ui.input).toHaveValue(message.text)
    const send = button(page, 'Send')
    await context.setOffline(true)
    await expect(send).toBeDisabled()
    await context.setOffline(false)
    await expect(send).toBeEnabled()
    await ui.input.focus()
    expect(writes).toHaveLength(0)
    await send.click()
    await expect(ui.input).toHaveValue('')
    expect(writes).toHaveLength(1)
    expect(writes[0].postDataJSON().action).toBe('agents.replyToThread')
    expect(writes[0].postDataJSON().args[0].text).toBe(message.text)
    expect(writes[0].headers()['idempotency-key']).not.toBe(message.requestId)
  })

  test('Work draft keeps the Foreman question across a refused send and reviews the changed turn', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const turns = [eveTurn('Prepare a release', 'question', 'Which channel?')]
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread') return route.fulfill(ok(eveHistory(turns, small)))
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      if (replies.length === 1) {
        turns.push(eveTurn('Stable', 'question', 'Which platform?'))
        return route.fulfill({
          status: 409,
          headers: { 'x-request-id': 'new-question' },
          json: { error: { code: 'threadReplaced' } },
        })
      }
      turns.push(eveTurn(request.postDataJSON().args[0].text, 'answer', 'Ready.'))
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    const text = 'Preview for Linux'
    await ui.send(text)
    await expect(page.getByText('Which platform?')).toBeVisible()
    await expect(ui.input).toHaveValue(text)
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.press('Enter')
    await button(page, 'Use draft here').click()
    expect(replies).toHaveLength(1)
    await button(page, 'Send').click()
    await expect(page.getByText('Ready.', { exact: true })).toBeVisible()
    await expect(ui.input).toHaveValue('')
    expect(replies).toHaveLength(2)
    replies.forEach((r, i) => expectTurn(r, { threadId: id, text, expectedTurnId: turns[i].id }))
    expect(replies[0].headers()['idempotency-key']).not.toBe(replies[1].headers()['idempotency-key'])
    ui.assertDeviceOnly()
  })

  test('Work draft never turns queued guidance into an answer or follows a different Worker question', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const replies: Request[] = []
    let run = crypto.randomUUID()
    let waiting = false
    let streaming = false
    const view = dispatchHistory(run)
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: {
              ...view.thread,
              latestRunId: run,
              status: streaming ? 'running' : 'preparing',
              detail: {
                ...view.thread.detail,
                name: streaming ? 'Reviewing release notes' : 'Preparing release notes',
              },
              question: !waiting ? null : replies.length ? 'resuming' : 'waiting',
            },
            delivery: { modes: ['queue', 'steer'], queued: [] },
          }),
        )
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      return route.fulfill(ok({ sent: true, runId: run, continued: true }))
    })
    await page.goto('/?view=thread%3A' + id)
    await expect(ui.input).toBeEditable()
    await ui.input.fill('Prefer the stable channel.')
    await expect(button(page, 'Queue')).toBeEnabled()
    await expect.poll(() => ui.sockets.size).toBeGreaterThan(0)
    const refresh = (rev: number) => {
      for (const socket of ui.sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev }))
    }
    streaming = true
    refresh(1)
    await expect(page.locator('[data-slot="thread-header"]')).toContainText('Reviewing release notes')
    await expect(button(page, 'Queue')).toBeEnabled()
    await expect(button(page, 'Use draft here')).toHaveCount(0)
    waiting = true
    refresh(2)
    await expect(button(page, 'Send')).toBeDisabled()
    await expect(button(page, 'Stop')).toBeEnabled()
    await button(page, 'Use draft here').click()
    await expect(button(page, 'Send')).toBeEnabled()
    run = crypto.randomUUID()
    refresh(3)
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.press('Enter')
    await expect(ui.input).toHaveValue('Prefer the stable channel.')
    await ui.input.fill('Use stable for Linux too.')
    await expect(button(page, 'Send')).toBeDisabled()
    await button(page, 'Use draft here').click()
    expect(replies).toHaveLength(0)
    await button(page, 'Send').click()
    await expect(button(page, 'Send')).toHaveCount(0)
    await expect(ui.input).toBeEditable()
    expect(replies).toHaveLength(1)
    expectTurn(replies[0], { threadId: id, expectedLatestRunId: run, text: 'Use stable for Linux too.' })
    ui.assertDeviceOnly()
  })

  test('Work draft stays attached to the original completed turn until cleared or confirmed', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const turns = [eveTurn('Prepare a release', 'answer', 'Preview ready.')]
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread') return route.fulfill(ok(eveHistory(turns, small)))
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    await ui.input.fill('Try the stable channel')
    await expect.poll(() => ui.sockets.size).toBeGreaterThan(0)
    turns.push(eveTurn('Stable', 'answer', 'Stable ready.'))
    for (const socket of ui.sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: 1 }))
    await expect(page.getByText('Stable ready.', { exact: true })).toBeVisible()
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.clear()
    await expect(button(page, 'Use draft here')).toHaveCount(0)
    const text = 'What changed?'
    await ui.send(text)
    await expect(ui.input).toHaveValue('')
    expect(replies).toHaveLength(1)
    expectTurn(replies[0], { threadId: id, text, expectedTurnId: turns[1].id })
  })

  test('a dispatched Worker question goes straight to the waiting Worker without queueing', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, question: replies.length ? 'resuming' : 'waiting' },
            delivery: { modes: ['queue', 'steer'], queued: [] },
          }),
        )
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      return route.fulfill(ok({ sent: true, runId, continued: true }))
    })
    await page.goto('/?view=thread%3A' + id)
    const text = 'Use the stable branch.'
    await expect(ui.input).toBeEditable()
    await expect(button(page, 'Queue')).toHaveCount(0)
    await expect(button(page, 'Steer')).toHaveCount(0)
    await ui.send(text)
    await expect(button(page, 'Send')).toHaveCount(0)
    await expect(ui.input).toBeEditable()
    expectTurn(replies[0], { threadId: id, expectedLatestRunId: runId, text })
    ui.assertDeviceOnly()
  })

  test('Worker with no queue capability offers only Stop for the active worker', async ({ page }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const stops: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, stopping: !!stops.length },
            delivery: { modes: stops.length ? ['queue'] : ['steer'], queued: [] },
          }),
        )
      if (action !== 'agents.stopThread') return route.fallback()
      stops.push(request)
      return route.fulfill(ok({ stoppedRunIds: [runId] }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.input.fill('Check Linux too.')
    await ui.input.press('Enter')
    await expect(button(page, 'Queue')).toHaveCount(0)
    await expect(button(page, 'Steer')).toHaveCount(0)
    await expect(button(page, 'Send')).toHaveCount(0)
    await button(page, 'Stop').click()
    await expect(page.getByText('Stopping…')).toBeVisible()
    await expect(ui.input).toHaveValue('Check Linux too.')
    await expect(button(page, 'Queue')).toHaveCount(0)
    expect(stops.map((r) => r.postDataJSON().args)).toEqual([[{ threadId: id, expectedLatestRunId: runId }]])
    ui.assertDeviceOnly()
  })

  test('first follow-up after a managed dispatch explicitly addresses Eve and can stop its first real attempt', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const replies: Request[] = []
    const stops: Request[] = []
    const first = eveTurn('What happened?')
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread') {
        const pending = !!replies.length && !stops.length
        return route.fulfill(
          ok({
            ...view,
            thread: {
              ...view.thread,
              status: pending ? 'running' : stops.length ? 'stopped' : 'succeeded',
              replyAvailable: !pending,
            },
            foreman: {
              ...view.foreman,
              target: 'foreman',
              ...(replies.length && {
                turnId: first.id,
                model: small.modelId,
                choice: { id: small.id },
                turns: [first],
              }),
            },
          }),
        )
      }
      if (action === 'agents.replyToThread') {
        replies.push(request)
        return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
      }
      if (action !== 'agents.stopThread') return route.fallback()
      stops.push(request)
      first.outcome = 'cancelled'
      first.finishedAt = new Date().toISOString()
      return route.fulfill(ok({ stoppedRunIds: [], stoppedTurnId: first.id }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    await expect(button(page, 'Stop')).toHaveCount(0)
    await ui.send(first.message)
    await button(page, 'Stop').click()
    await expect(page.locator('[data-slot="thread-interrupted"]')).toHaveText('Stopped')
    expectTurn(replies[0], {
      threadId: id,
      expectedLatestRunId: runId,
      expectedTurnId: null,
      text: first.message,
      foremanModel: { id: small.id },
    })
    expect(stops.map((r) => r.postDataJSON().args)).toEqual([[{ threadId: id, expectedTurnId: first.id }]])
    const messages = page.getByRole('region', { name: 'Thread messages' })
    await expect(messages.getByText(view.thread.prompt)).toHaveCount(1)
    await expect(messages.getByText(first.message)).toHaveCount(1)
    await expect(button(page, 'Worker model')).toHaveCount(0)
    ui.assertDeviceOnly(true)
  })

  function workerMenu() {
    const subscription = { kind: 'subscription', connectionId: crypto.randomUUID() }
    const key = { kind: 'api_key', keyId: crypto.randomUUID() }
    const current = { model: 'gpt-5.4', source: subscription, effort: 'medium' }
    const common = { model: current.model, provider: 'openai', defaultEffort: 'medium' }
    const options = [
      {
        ...common,
        source: subscription,
        label: '…' + subscription.connectionId.slice(-6),
        efforts: ['medium', 'high'],
      },
      { ...common, source: key, label: '…' + key.keyId.slice(-6), efforts: ['low', 'medium', 'high'] },
      {
        ...common,
        model: 'compact',
        source: key,
        label: '…' + key.keyId.slice(-6),
        efforts: [] as string[],
        defaultEffort: null,
      },
    ]
    return { current, options }
  }

  test('New chat distinguishes two devices offering the same model under the same name', async ({ page }) => {
    const ui = await pairedComposer(page)
    const options = ['1abcdef', '2abcdef'].map((suffix) =>
      option({ ...studio, connectionId: `00000000-0000-4000-8000-00000${suffix}` }, small.modelId),
    )
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'execution-settings.getBotModelMenu')
        return route.fallback()
      return route.fulfill(ok({ current: options[0], groups: [{ options }] }))
    })
    await page.goto('/?view=new')
    await ui.visible('Qwen-8B · Studio …1abcdef')
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-8B · Studio …2abcdef', exact: true }).click()
    await ui.visible('Qwen-8B · Studio …2abcdef')
    expect(ui.preferences).toHaveLength(0)
  })

  test('Worker model identifies matching accounts in the list, selection and popover trigger', async ({
    page,
  }) => {
    await pairedComposer(page)
    const view = dispatchHistory(crypto.randomUUID())
    const { current, options } = workerMenu()
    current.source.connectionId = '00000000-0000-4000-8000-000001abcdef'
    const key = { kind: 'api_key', keyId: '00000000-0000-4000-8000-000002abcdef' }
    const offers = options.map((item, index) => ({
      ...item,
      source: index === 0 ? current.source : key,
      label: 'Work',
    }))
    await page.route('**/mikka/api/rpc', (route) => {
      const { action } = route.request().postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, status: 'succeeded' },
            foreman: { ...view.foreman, target: 'foreman' },
          }),
        )
      if (action === 'agents.getThreadModelMenu') return route.fulfill(ok({ current, options: offers }))
      return route.fallback()
    })
    await page.goto('/?view=thread%3A' + id)
    const trigger = page.getByRole('button', { name: /^Worker model/ })
    await expect(trigger).toHaveAccessibleName('Worker model · gpt-5.4 · Work …1abcdef · Medium')
    await trigger.click()
    const panel = page.getByRole('dialog', { name: 'Worker model' })
    const picker = panel.getByRole('combobox', { name: 'Choose model' })
    await expect(picker).toHaveText('gpt-5.4 · Work …1abcdef')
    await picker.click()
    await expect(page.getByRole('option')).toHaveText([
      'gpt-5.4 · Work …1abcdef',
      'gpt-5.4 · Work …2abcdef',
      'compact · Work',
    ])
    await page.getByRole('option', { name: 'gpt-5.4 · Work …2abcdef' }).click()
    await expect(picker).toHaveText('gpt-5.4 · Work …2abcdef')
    await page.keyboard.press('Escape')
    await expect(trigger).toHaveAccessibleName('Worker model · gpt-5.4 · Work …2abcdef · Medium')
    await expect(trigger).toContainText('gpt-5.4 · Work …2abcdef')
  })

  test('Worker model and effort apply to one follow-up independently of Eve, including retries', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const menu = workerMenu()
    const offers: Request[] = []
    const replies: Request[] = []
    const turns: ReturnType<typeof eveTurn>[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, status: 'succeeded' },
            foreman: {
              ...view.foreman,
              target: 'foreman',
              ...(turns.length && {
                turns,
                turnId: turns.at(-1)!.id,
                model: large.modelId,
                choice: { id: large.id },
              }),
            },
          }),
        )
      if (action === 'agents.getThreadModelMenu') {
        offers.push(request)
        return route.fulfill(ok(menu))
      }
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      if (replies.length === 1)
        return route.fulfill({ status: 503, headers: { 'x-request-id': 'worker-choice-retry' } })
      turns.push(eveTurn(args[0].text, 'answer', 'Ready for follow-up ' + replies.length))
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-32B · Studio' }).click()
    await ui.visible('Qwen-32B · Studio')
    const trigger = page.getByRole('button', { name: /^Worker model/ })
    await expect(trigger).toHaveAccessibleName(
      'Worker model · gpt-5.4 · ' + menu.options[0].label + ' · Medium',
    )
    await trigger.press('Enter')
    const panel = page.getByRole('dialog', { name: 'Worker model' })
    await expect(panel).toContainText('Only applies if this message starts work.')
    const model = panel.getByRole('combobox', { name: 'Choose model' })
    const effort = panel.getByRole('combobox', { name: 'Reasoning effort' })
    await expect(model).toHaveText('gpt-5.4 · ' + menu.options[0].label)
    await expect(effort).toHaveText('Medium')
    await model.click()
    await page.getByRole('option', { name: 'compact · ' + menu.options[2].label }).click()
    await expect(effort).toHaveCount(0)
    await model.click()
    const selected = menu.options[1]
    await page.getByRole('option', { name: 'gpt-5.4 · ' + selected.label }).click()
    await effort.click()
    await expect(page.getByRole('option')).toHaveText(['Default effort', 'Low', 'Medium', 'High'])
    await page.getByRole('option', { name: 'High', exact: true }).click()
    await expect(effort).toHaveText('High')
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await expect(trigger).toContainText('gpt-5.4')
    await expect(trigger).toContainText('High')
    await ui.visible('Qwen-32B · Studio')
    await accessible(page)
    const text = 'Update the README.'
    await ui.send(text)
    await expect(button(page, 'Copy request ID')).toContainText('worker-choice-retry')
    await expect(ui.input).toHaveValue(text)
    await expect(trigger).toContainText('High')
    await button(page, 'Send').click()
    await expect(page.getByText('Ready for follow-up 2')).toBeVisible()
    await expect(trigger).toHaveAccessibleName(
      'Worker model · gpt-5.4 · ' + menu.options[0].label + ' · Medium',
    )
    expect(replies[0].headers()['idempotency-key']).toBe(replies[1].headers()['idempotency-key'])
    for (const reply of replies)
      expectTurn(reply, {
        threadId: id,
        expectedLatestRunId: runId,
        expectedTurnId: null,
        text,
        foremanModel: { id: large.id },
        workerModel: { model: selected.model, source: selected.source, effort: 'high' },
      })
    await ui.send('Summarize.')
    await expect(page.getByText('Ready for follow-up 3')).toBeVisible()
    expectTurn(replies[2], {
      threadId: id,
      expectedLatestRunId: runId,
      expectedTurnId: turns[0].id,
      text: 'Summarize.',
    })
    expect(offers.length).toBeGreaterThan(0)
    for (const offer of offers)
      expect(offer.postDataJSON().args).toEqual([{ threadId: id, expectedLatestRunId: runId }])
    expect(ui.preferences).toHaveLength(0)
    ui.assertDeviceOnly()
  })

  test('Worker model withdrawal preserves the draft and a new worker must receive a fresh choice', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    let runId = crypto.randomUUID()
    const last = eveTurn('What changed?', 'answer', 'The docs were updated.')
    const view = dispatchHistory(runId, [last])
    const issueId = crypto.randomUUID()
    const menu = workerMenu()
    let available = true
    const offers: string[] = []
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, issueId, latestRunId: runId },
          }),
        )
      if (action === 'agents.getThreadModelMenu') {
        offers.push(args[0].expectedLatestRunId)
        return route.fulfill(ok(available ? menu : null))
      }
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    await expect.poll(() => ui.sockets.size).toBe(1)
    const trigger = page.getByRole('button', { name: /^Worker model/ })
    const update = (kind: string, target: string, rev: number) => {
      for (const socket of ui.sockets) socket.send(JSON.stringify({ kind, id: target, rev }))
    }
    async function chooseHigh() {
      await trigger.click()
      const panel = page.getByRole('dialog', { name: 'Worker model' })
      await panel.getByRole('combobox', { name: 'Reasoning effort' }).click()
      await page.getByRole('option', { name: 'High', exact: true }).click()
      await panel.getByRole('button', { name: 'Close' }).click()
      await expect(trigger).toContainText('High')
    }
    const text = 'Check the edge cases.'
    await ui.input.fill(text)
    await chooseHigh()
    available = false
    update('model_settings', workspace.id, 1)
    await expect(trigger).toHaveCount(0)
    await expect(button(page, 'Send')).toBeDisabled()
    await expect(ui.input).toHaveValue(text)
    await button(page, 'Clear worker selection').click()
    await expect(button(page, 'Send')).toBeEnabled()
    available = true
    update('model_settings', workspace.id, 2)
    await chooseHigh()
    runId = crypto.randomUUID()
    update('thread', id, 3)
    await expect.poll(() => offers.at(-1)).toBe(runId)
    await expect(trigger).toHaveAccessibleName(
      'Worker model · gpt-5.4 · ' + menu.options[0].label + ' · Medium',
    )
    await expect(ui.input).toHaveValue(text)
    await chooseHigh()
    await expect(button(page, 'Send')).toBeDisabled()
    await button(page, 'Use draft here').click()
    expect(replies).toHaveLength(0)
    await button(page, 'Send').click()
    await expect(ui.input).toHaveValue('')
    expect(replies).toHaveLength(1)
    expectTurn(replies[0], {
      threadId: id,
      expectedLatestRunId: runId,
      expectedTurnId: last.id,
      text,
      foremanModel: { id: small.id },
      workerModel: { model: menu.current.model, source: menu.current.source, effort: 'high' },
    })
    ui.assertDeviceOnly()
  })

  test('an empty worker menu links to model settings without submitting the draft', async ({ page }) => {
    const ui = await pairedComposer(page)
    const view = dispatchHistory(crypto.randomUUID())
    await page.route('**/mikka/api/rpc', (route) => {
      const { action } = route.request().postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, issueId: null, status: 'succeeded' },
            foreman: { ...view.foreman, target: 'foreman' },
          }),
        )
      if (action === 'agents.getThreadModelMenu')
        return route.fulfill(ok({ current: workerMenu().current, options: [] }))
      return route.fallback()
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    const composer = page.locator('[data-slot="composer"]')
    await ui.input.fill('Keep my draft')
    await expect(button(page, 'Send')).toBeDisabled()
    await expect(composer.getByRole('link', { name: 'Open model settings' })).toHaveAttribute(
      'href',
      /section=models/,
    )
    await expect(ui.input).toHaveValue('Keep my draft')
  })

  test('Worker account loss never selects a namesake model on another account', async ({ page }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const { current, options } = workerMenu()
    const [original, other] = options
    let offers: typeof options = [other]
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, issueId: null, status: 'succeeded' },
            foreman: { ...view.foreman, target: 'foreman' },
          }),
        )
      if (action === 'agents.getThreadModelMenu') return route.fulfill(ok({ current, options: offers }))
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      if (replies.length <= 2) {
        offers = replies.length === 1 ? [original] : [{ ...original, efforts: ['medium'] }]
        const code = replies.length === 1 ? 'executionAccountUnavailable' : 'threadModelUnavailable'
        return route.fulfill({ status: 400, headers: { 'x-request-id': code }, json: { error: { code } } })
      }
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await ui.visible('Qwen-8B · Studio')
    const composer = page.locator('[data-slot="composer"]')
    const accountError = composer.getByText('Execution account unavailable. Reconnect or select an account.')
    const trigger = composer.getByRole('button', { name: /^Worker model/ })
    const send = button(page, 'Send')
    const text = 'Update the installation instructions.'
    await ui.input.fill(text)
    await expect(accountError).toBeVisible()
    await expect(send).toBeDisabled()
    await ui.input.press('Enter')
    expect(replies).toHaveLength(0)
    async function select(option: typeof original, effort: string) {
      await trigger.click()
      const panel = page.getByRole('dialog', { name: 'Worker model' })
      const model = panel.getByRole('combobox', { name: 'Choose model' })
      await expect(model).toHaveText('Choose model')
      await expect(panel.getByRole('combobox', { name: 'Reasoning effort' })).toHaveCount(0)
      await model.click()
      const name = option.model + ' · ' + option.label
      await expect(page.getByRole('option', { name, exact: true })).toHaveAttribute('aria-selected', 'false')
      await page.getByRole('option', { name, exact: true }).click()
      await panel.getByRole('combobox', { name: 'Reasoning effort' }).click()
      await page.getByRole('option', { name: effort, exact: true }).click()
      await panel.getByRole('button', { name: 'Close' }).click()
      await expect(trigger).toHaveAccessibleName('Worker model · ' + name + ' · ' + effort)
      await expect(ui.input).toHaveValue(text)
      await send.click()
    }
    await select(other, 'High')
    await expect(button(page, 'Copy request ID')).toContainText('executionAccountUnavailable')
    await expect(accountError).toBeVisible()
    await expect(send).toBeDisabled()
    await select(original, 'High')
    await expect(button(page, 'Copy request ID')).toContainText('threadModelUnavailable')
    await expect(
      composer.getByText('The execution model or effort is unavailable. Choose again.'),
    ).toBeVisible()
    await expect(send).toBeDisabled()
    await select(original, 'Medium')
    await expect(ui.input).toHaveValue('')
    expect(replies.map((r) => r.postDataJSON().args[0].workerModel)).toEqual([
      { model: other.model, source: other.source, effort: 'high' },
      { model: original.model, source: original.source, effort: 'high' },
      { model: original.model, source: original.source, effort: 'medium' },
    ])
    expect(new Set(replies.map((r) => r.headers()['idempotency-key'])).size).toBe(3)
    ui.assertDeviceOnly()
  })

  for (const cached of ['null', 'bound'])
    test('a cached ' + cached + ' Worker menu cannot authorize Enter while refreshing', async ({ page }) => {
      const ui = await pairedComposer(page)
      const view = dispatchHistory(crypto.randomUUID())
      const menu = workerMenu()
      const replies: Request[] = []
      const pending = deferred()
      const reading = deferred()
      let refreshing = false
      await page.route('**/mikka/api/rpc', async (route) => {
        const request = route.request()
        const { action } = request.postDataJSON()
        if (action === 'agents.getIssueThread')
          return route.fulfill(
            ok({ ...view, thread: { ...view.thread, status: 'succeeded' }, foreman: undefined }),
          )
        if (action === 'agents.getThreadModelMenu') {
          if (!refreshing) return route.fulfill(ok(cached === 'bound' ? menu : null))
          reading.resolve()
          await pending.promise
          return route.fulfill(ok({ current: menu.current, options: [menu.options[1]] }))
        }
        if (action !== 'agents.replyToThread') return route.fallback()
        replies.push(request)
        return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
      })
      await page.goto('/?view=thread%3A' + id)
      const text = 'Wait for the account check.'
      await ui.input.fill(text)
      const send = button(page, 'Send')
      await expect.poll(() => ui.sockets.size).toBe(1)
      await expect(send).toBeEnabled()
      refreshing = true
      for (const socket of ui.sockets)
        socket.send(JSON.stringify({ kind: 'model_settings', id: workspace.id, rev: 1 }))
      await reading.promise
      await expect(send).toBeDisabled()
      await ui.input.press('Enter')
      await expect(ui.input).toHaveValue(text)
      const notice = page.getByText('Execution account unavailable. Reconnect or select an account.')
      await expect(notice).toHaveCount(0)
      if (cached === 'bound') await expect(ui.model).toHaveText('gpt-5.4 · ' + menu.options[0].label)
      pending.resolve()
      await expect(notice).toBeVisible()
      await expect(send).toBeDisabled()
      await ui.input.press('Enter')
      await expect(ui.input).toHaveValue(text)
      expect(replies).toHaveLength(0)
    })

  test('a native task without a bound account requires an explicit source and keeps its native reply contract', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const runId = crypto.randomUUID()
    const view = dispatchHistory(runId)
    const { current, options } = workerMenu()
    const replies: Request[] = []
    const pending = deferred()
    const reading = deferred()
    let available = false
    await page.route('**/mikka/api/rpc', async (route) => {
      const request = route.request()
      const { action } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(
          ok({
            ...view,
            thread: { ...view.thread, status: 'succeeded' },
            foreman: undefined,
          }),
        )
      if (action === 'agents.getThreadModelMenu') {
        if (!available) {
          reading.resolve()
          await pending.promise
          return route.fulfill({ status: 400, json: { error: { code: 'unavailable' } } })
        }
        return route.fulfill(ok({ current: { ...current, source: null }, options }))
      }
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      return route.fulfill(ok({ sent: true, runId, continued: true }))
    })
    await page.goto('/?view=thread%3A' + id)
    const text = 'Fix the final paragraph.'
    await ui.input.fill(text)
    await reading.promise
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.press('Enter')
    await expect(ui.input).toHaveValue(text)
    pending.resolve()
    const retry = page.locator('[data-slot="composer"]').getByRole('button', { name: 'Retry' })
    await expect(retry).toBeVisible()
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.input.press('Enter')
    await expect(ui.input).toHaveValue(text)
    expect(replies).toHaveLength(0)
    available = true
    await retry.click()
    await expect(
      page.getByText('Execution account unavailable. Reconnect or select an account.'),
    ).toBeVisible()
    await expect(button(page, 'Worker model')).toHaveCount(0)
    await expect(button(page, 'Send')).toBeDisabled()
    await expect(ui.model).toHaveText('Choose model')
    await ui.model.click()
    await page.getByRole('option', { name: 'gpt-5.4 · ' + options[1].label }).click()
    await page.getByRole('combobox', { name: 'Reasoning effort' }).click()
    await page.getByRole('option', { name: 'Low', exact: true }).click()
    await button(page, 'Send').click()
    await expect(ui.input).toHaveValue('')
    expectTurn(replies[0], {
      threadId: id,
      expectedLatestRunId: runId,
      text,
      modelChoice: { model: options[1].model, source: options[1].source, effort: 'low' },
    })
  })

  for (const edit of ['', 'Another question']) {
    test(`Bot admission after switching tabs ${edit ? 'keeps a newer edit' : 'clears the accepted draft'}`, async ({
      page,
    }) => {
      const ui = await pairedComposer(page)
      const pending = deferred()
      const release = deferred()
      const starts: Request[] = []
      const message = 'Count the notes'
      const items: object[] = []
      await page.route('**/mikka/api/rpc', async (route) => {
        const { action, args } = route.request().postDataJSON()
        if (action === 'coordinator.syncCoordinatorChat')
          return route.fulfill(
            ok({
              chat: {
                botId: bot.id,
                enabled: true,
                expectedQuestionId: null,
                working: false,
                error: null,
                items,
                sources: {},
                artifacts: {},
              },
            }),
          )
        if (action !== 'agents.startThread') return route.fallback()
        starts.push(route.request())
        pending.resolve()
        await release.promise
        items.push({
          from: 'person',
          text: message,
          submissionId: args[0].requestId,
          position: 1,
          tools: [],
          createdAt: new Date().toISOString(),
        })
        return route.fulfill(ok({ threadId: id, duplicate: false }))
      })
      await page.goto('/?view=bot%3A' + bot.id)
      await ui.send(message)
      await pending.promise
      const nav = page.getByRole('navigation', { name: 'Workspace', exact: true })
      const home = nav.getByRole('button', { name: 'Bot', exact: true })
      await nav.getByRole('button', { name: 'Threads', exact: true }).click()
      await expect(ui.input).toHaveCount(0)
      if (edit) {
        await home.click()
        await expect(ui.input).toHaveValue(message)
        await ui.input.fill(edit)
      }
      const accepted = page.waitForResponse((response) => response.request() === starts[0])
      release.resolve()
      await (await accepted).finished()
      if (!edit) await home.click()
      await expect(page.getByRole('region', { name: 'Chat messages' }).getByText(message)).toHaveCount(1)
      await expect(ui.input).toHaveValue(edit)
      expect(starts).toHaveLength(1)
    })
  }

  for (const order of ['before', 'after', 'denied']) {
    const title =
      order === 'denied'
        ? 'Bot discards an earlier page when the overlapping live refresh denies access'
        : `Bot rechecks earlier links when a live refresh finishes ${order} the page`
    test(title, async ({ page }) => {
      const { sockets } = await pairedComposer(page)
      const issue = crypto.randomUUID()
      const doc = crypto.randomUUID()
      const revoked = crypto.randomUUID()
      const removed = crypto.randomUUID()
      const state = {
        botId: bot.id,
        enabled: true,
        expectedQuestionId: null,
        working: true,
        error: null,
        version: 'a'.repeat(32),
        deviceTurn: { threadId: id, attemptId: crypto.randomUUID() },
      }
      const reply = { from: 'coordinator', tools: [], createdAt: new Date().toISOString() }
      const artifact = (id: string, title: string) => ({ id, title, kind: 'text', latestVersion: 1 })
      const initial = {
        sources: { [revoked]: { kind: 'issue', title: 'Private task' } },
        artifacts: { [removed]: artifact(removed, 'Private document') },
      }
      const release = deferred()
      const refreshing = deferred()
      const releaseRefresh = deferred()
      let loading = false
      let renamed = false
      let denied = order === 'denied'
      await page.route('**/mikka/api/rpc', async (route) => {
        const { action, args } = route.request().postDataJSON()
        if (action === 'coordinator.coordinatorHistory') {
          loading = true
          await release.promise
          return route.fulfill(
            ok({
              sources: { ...initial.sources, [issue]: { kind: 'issue', title: 'Earlier task' } },
              artifacts: { ...initial.artifacts, [doc]: artifact(doc, 'Earlier document') },
              items: [
                {
                  ...reply,
                  position: 0,
                  from: 'event',
                  text: '',
                  line: { kind: 'issueSnapshot', issueId: issue },
                },
                { ...reply, position: 1, text: `Earlier [[issue:${revoked}]]`, artifacts: [removed, doc] },
              ],
            }),
          )
        }
        if (action !== 'coordinator.syncCoordinatorChat') return route.fallback()
        if (!args[2])
          return route.fulfill(
            ok({
              chat: {
                ...state,
                ...initial,
                historyBefore: 2,
                continuation: { after: 2, prefix: 'b'.repeat(32), cursor: 2 },
                items: [
                  { ...reply, position: 2, text: `Current [[issue:${revoked}]]`, artifacts: [removed] },
                ],
              },
            }),
          )
        let metadata: object = initial
        if (loading) {
          refreshing.resolve()
          await releaseRefresh.promise
          if (denied) return route.fulfill({ status: 403, headers: { 'x-request-id': 'bot-access-lost' } })
          const title = renamed ? 'Updated' : 'Earlier'
          metadata = {
            sources: args[2].sourceIds.includes(issue)
              ? { [issue]: { kind: 'issue', title: title + ' task' } }
              : {},
            artifacts: args[2].artifactIds.includes(doc) ? { [doc]: artifact(doc, title + ' document') } : {},
          }
        }
        return route.fulfill(ok({ chat: { ...state, unchanged: true, metadata } }))
      })
      await page.goto('/?view=bot%3A' + bot.id)
      const log = page.getByRole('region', { name: 'Chat messages' })
      await expect(log.getByText('Private task')).toBeVisible()
      await expect(log.getByText('Private document')).toBeVisible()
      await button(page, 'Load earlier messages').click()
      await expect.poll(() => loading).toBe(true)
      await sendLive(sockets, 'bot_chat', bot.id)
      await refreshing.promise
      if (order !== 'before') {
        const received = page.waitForResponse(
          (response) =>
            response.url().endsWith('/rpc') &&
            response.request().postDataJSON().action === 'coordinator.coordinatorHistory',
        )
        release.resolve()
        await (await received).finished()
        releaseRefresh.resolve()
      } else {
        releaseRefresh.resolve()
        await expect(log.getByText('Private task')).toHaveCount(0)
        release.resolve()
      }
      if (denied) {
        await expect(button(page, 'Copy request ID')).toContainText('bot-access-lost')
        await expect(log).toHaveCount(0)
        denied = false
        await button(page, 'Retry').click()
        await expect(button(page, 'Load earlier messages')).toBeEnabled()
        await expect(button(page, 'Copy request ID')).toHaveCount(0)
        await expect(log).not.toContainText('Earlier')
        return
      }
      await expect(log.getByRole('link', { name: 'Earlier task' })).toHaveAttribute(
        'href',
        '/?view=tasks&factory=' + bot.id + '&issue=' + issue,
      )
      await expect(log.getByText('Earlier document')).toBeVisible()
      await expect(log).not.toContainText('Private')
      renamed = true
      await sendLive(sockets, 'bot_chat', bot.id, 2)
      await expect(log.getByRole('link', { name: 'Updated task' })).toBeVisible()
      await expect(log.getByText('Updated document')).toBeVisible()
      await expect(log).not.toContainText('Private')
    })
  }

  test('Bot answers in place, stops its active attempt and opens only authorized dispatches', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const home = crypto.randomUUID()
    const attemptId = crypto.randomUUID()
    const childRun = crypto.randomUUID()
    const child = dispatchHistory(childRun)
    const syncing = deferred()
    const release = deferred()
    const starts: Request[] = []
    const stops: Request[] = []
    const items: object[] = []
    let working = false
    const row = (from: string, text: string, extra: object = {}) => {
      items.push({
        from,
        text,
        ...extra,
        position: items.length,
        tools: [],
        createdAt: new Date().toISOString(),
      })
    }
    await page.route('**/mikka/api/rpc', async (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.startThread') {
        starts.push(request)
        row('person', args[0].message, { submissionId: args[0].requestId })
        if (starts.length === 1) row('coordinator', 'There are two release notes.')
        else if (starts.length === 2) working = true
        else row('coordinator', '', { threads: [childRun] })
        return route.fulfill(ok({ threadId: home, duplicate: false }))
      }
      if (action === 'agents.stopThread') {
        stops.push(request)
        working = false
        row('coordinator', '', { stopped: true })
        return route.fulfill(ok({ stoppedRunIds: [], stoppedTurnId: attemptId }))
      }
      if (action === 'agents.findThreadIssue' && args[0] === childRun)
        return route.fulfill(ok({ threadId: id }))
      if (action === 'agents.getIssueThread') {
        expect(args[1]).toBe(id)
        return route.fulfill(
          ok({
            ...child,
            thread: {
              ...child.thread,
              status: 'succeeded',
              replyAvailable: true,
              prompt: 'Publish the release notes.',
            },
            foreman: {
              ...child.foreman,
              target: 'foreman',
            },
          }),
        )
      }
      if (action !== 'coordinator.syncCoordinatorChat') return route.fallback()
      if (working) {
        syncing.resolve()
        await release.promise
      }
      return route.fulfill(
        ok({
          chat: {
            botId: bot.id,
            enabled: true,
            expectedQuestionId: null,
            working,
            error: null,
            items,
            artifacts: {},
            deviceTurn: working ? { threadId: home, attemptId } : undefined,
            sources:
              starts.length < 3
                ? {}
                : { [childRun]: { kind: 'run', name: 'Publish the release notes', status: 'running' } },
          },
        }),
      )
    })
    await page.goto('/?view=bot%3A' + bot.id)
    await ui.visible('Qwen-8B · Studio')
    await expect(button(page, 'Add image')).toHaveCount(0)
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-8B · Laptop' }).click()
    await ui.visible('Qwen-8B · Laptop')
    expect(ui.preferences.map((r) => r.postDataJSON().args)).toEqual([[bot.id, mobile.id]])
    await ui.send('Count release notes.')
    await expect(page.getByText('There are two release notes.')).toBeVisible()
    const card = page.getByRole('region', { name: 'Dispatched thread' })
    await expect(card).toHaveCount(0)
    await ui.send('Check the older notes.')
    await syncing.promise
    try {
      await expect(page.getByText('Working…', { exact: true })).toBeVisible()
      await expect(ui.model).toBeDisabled()
      await ui.input.fill('Publish the release notes.')
      await ui.input.press('Enter')
      await expect(button(page, 'Stop')).toBeDisabled()
    } finally {
      release.resolve()
    }
    await expect(button(page, 'Stop')).toBeEnabled()
    await button(page, 'Stop').click()
    await expect(page.getByText('Stopped', { exact: true })).toBeVisible()
    expect(stops.map((r) => r.postDataJSON().args)).toEqual([[{ threadId: home, expectedTurnId: attemptId }]])
    await expect(ui.input).toHaveValue('Publish the release notes.')
    expect(starts).toHaveLength(2)
    await button(page, 'Send').click()
    await expect(card).toContainText('Publish the release notes')
    ui.assertDeviceOnly()
    await card.getByRole('button', { name: 'Open thread' }).click()
    await expect(page.locator('[data-slot="thread-screen"]')).toContainText('Publish the release notes.')
    await ui.visible('Qwen-8B · Laptop')
    const messages = ['Count release notes.', 'Check the older notes.', 'Publish the release notes.']
    expect(starts).toHaveLength(messages.length)
    starts.forEach((request, i) =>
      expectTurn(request, {
        surface: 'bot',
        expectedQuestionId: null,
        botId: bot.id,
        message: messages[i],
        foremanModel: { id: mobile.id },
      }),
    )
    expect(new Set(starts.map((r) => r.headers()['idempotency-key'])).size).toBe(messages.length)
    ui.assertDeviceOnly(childRun)
  })

  test('an active device turn waits for manual refresh when live updates are unavailable', async ({
    page,
  }) => {
    await page.clock.install()
    await pairedComposer(page)
    await page.route('**/mikka/api/live/ticket**', (route) =>
      route.fulfill({ json: { url: null, protocol: null, expiresAt: null } }),
    )
    const turn = eveTurn('Count the release notes.')
    let reads = 0
    await page.route('**/mikka/api/rpc', (route) => {
      if (route.request().postDataJSON().action !== 'agents.getIssueThread') return route.fallback()
      reads++
      return route.fulfill(ok(eveHistory([turn], small)))
    })
    await page.goto('/?view=thread%3A' + id)
    const status = page.getByRole('status').filter({ hasText: 'Live updates are unavailable' })
    const refresh = status.getByRole('button', { name: 'Refresh' })
    await expect(refresh).toBeVisible()
    await expect(button(page, 'Stop')).toBeEnabled()
    const initial = reads
    turn.outcome = 'answer'
    turn.response = 'There are two release notes.'
    turn.finishedAt = new Date().toISOString()
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await page.clock.fastForward(3000)
    await expect(button(page, 'Stop')).toBeEnabled()
    expect(reads).toBe(initial)
    await refresh.click()
    await expect(page.getByText(turn.response, { exact: true })).toBeVisible()
    expect(reads).toBe(initial + 1)
  })

  test('New chat and clarifying replies stay on the device and stop the current Eve turn', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const question = eveTurn('Summarize the release.', 'question', 'Which milestone?')
    const turns = [question]
    const starts: Request[] = []
    const replies: Request[] = []
    const stops: Request[] = []
    let chosen = large
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.startThread') {
        starts.push(request)
        return route.fulfill(ok({ threadId: id, duplicate: false }))
      }
      if (action === 'agents.getIssueThread') return route.fulfill(ok(eveHistory(turns, chosen)))
      if (action === 'agents.replyToThread') {
        replies.push(request)
        chosen = small
        turns.push(eveTurn(args[0].text))
        return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
      }
      if (action !== 'agents.stopThread') return route.fallback()
      stops.push(request)
      const active = turns.at(-1)!
      active.outcome = 'cancelled'
      active.finishedAt = new Date().toISOString()
      return route.fulfill(ok({ stoppedRunIds: [], stoppedTurnId: active.id }))
    })
    await page.goto('/?view=new')
    await ui.visible('Qwen-8B · Studio')
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-32B · Studio' }).click()
    await ui.visible('Qwen-32B · Studio')
    await ui.send(question.message)
    const thread = page.locator('[data-slot="thread-screen"]')
    const messages = thread.getByRole('region', { name: 'Thread messages' })
    await expect(thread.locator('[data-slot="thread-header"]')).toContainText(question.message)
    await expect(messages.getByText(question.response!, { exact: true })).toBeVisible()
    await expect(messages.getByText(question.message, { exact: true })).toHaveCount(1)
    expect(starts).toHaveLength(1)
    expectTurn(starts[0], {
      botId: bot.id,
      environmentId,
      message: question.message,
      foremanModel: { id: large.id },
    })
    await ui.visible('Qwen-32B · Studio')
    await ui.model.click()
    await page.getByRole('option', { name: 'Qwen-8B · Studio', exact: true }).click()
    await ui.send('December.')
    await expect(button(page, 'Stop')).toBeVisible()
    await ui.input.fill('What changed?')
    await ui.input.press('Enter')
    await expect(button(page, 'Send')).toHaveCount(0)
    const answer = turns.at(-1)!
    expectTurn(replies[0], {
      threadId: id,
      expectedTurnId: question.id,
      text: 'December.',
      foremanModel: { id: small.id },
    })
    // The paired device reports completion after the request was accepted, without navigation.
    answer.outcome = 'answer'
    answer.response = 'The December release shipped.'
    answer.finishedAt = new Date().toISOString()
    await sendLive(ui.sockets, 'thread', id)
    await expect(messages.getByText(answer.response, { exact: true })).toBeVisible()
    await expect(messages.getByText('December.', { exact: true })).toHaveCount(1)
    await ui.visible('Qwen-8B · Studio')
    await expect(ui.input).toHaveValue('What changed?')
    await expect(button(page, 'Send')).toBeEnabled()
    await ui.input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
    await expect(ui.input).toHaveValue('What changed?')
    expect(replies).toHaveLength(1)
    await button(page, 'Send').click()
    await expect(button(page, 'Stop')).toBeVisible()
    const active = turns.at(-1)!
    await button(page, 'Stop').click()
    await expect(thread.locator('[data-slot="thread-interrupted"]')).toHaveText('Stopped')
    await expect(ui.input).toBeEditable()
    expect(replies).toHaveLength(2)
    expectTurn(replies[1], { threadId: id, expectedTurnId: answer.id, text: 'What changed?' })
    expect(stops.map((r) => r.postDataJSON().args)).toEqual([[{ threadId: id, expectedTurnId: active.id }]])
    expect(ui.preferences).toHaveLength(0)
    ui.assertDeviceOnly()
  })

  for (const pageFirst of [true, false]) {
    test(`Eve keeps earlier messages when a concurrent reply refreshes ${pageFirst ? 'after' : 'before'} the page`, async ({
      page,
    }) => {
      const ui = await pairedComposer(page)
      const turns = Array.from({ length: 102 }, (_, index) =>
        eveTurn('Question ' + index, 'answer', 'Answer ' + index),
      )
      Object.assign(turns[0], { modelLabel: 'early-model', response: 'Early reply. '.repeat(700).trim() })
      Object.assign(turns[101], { modelLabel: 'current-model' })
      let unavailable = false
      const readReceipts: { id: string; through: string; revision: number; unread: boolean }[] = []
      let restoring = false
      const pending = deferred()
      const refreshing = deferred()
      const release = deferred()
      const releaseRefresh = deferred()
      await page.route('**/mikka/api/rpc', async (route) => {
        const request = route.request()
        const { action, args } = request.postDataJSON()
        if (action === 'agents.getIssueThread') {
          const view = eveHistory(turns.slice(-100), small)
          if (turns.length > 102) {
            refreshing.resolve()
            await releaseRefresh.promise
          }
          return route.fulfill(
            ok({
              ...view,
              readReceipts,
              foreman: { ...view.foreman, before: view.foreman.turns[0].id },
            }),
          )
        }
        if (action === 'agents.getOlderIssueThread') {
          expect(args).toEqual([null, id, { turnId: turns.at(-100)!.id }])
          if (unavailable) return route.fulfill({ status: 503 })
          if (pageFirst || restoring) {
            pending.resolve()
            await release.promise
          }
          return route.fulfill(ok({ threadId: id, turns: turns.slice(0, -100), before: null }))
        }
        if (action !== 'agents.replyToThread') return route.fallback()
        expect(args[0].expectedTurnId).toBe(turns.at(-1)!.id)
        turns.push(eveTurn(args[0].text, 'answer', 'Answer 102'))
        return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
      })
      await page.goto('/?view=thread%3A' + id)
      const messages = page.getByRole('region', { name: 'Thread messages' })
      const older = button(page, 'Load earlier messages')
      const first = messages.getByText('Question 0', { exact: true })
      const newest = messages.getByText('Answer 102', { exact: true })
      await expect(messages.getByText('Question 2', { exact: true })).toBeVisible()
      await expect(first).toHaveCount(0)
      await older.press('Enter')
      if (!pageFirst) {
        await expect(messages.getByText(/^Early reply/).first()).toBeVisible()
        await messages.hover()
        await page.mouse.wheel(0, -100_000)
        await expect.poll(() => messages.evaluate((node) => node.scrollTop)).toBe(0)
        await expect(button(page, 'Scroll to bottom')).toBeVisible()
        await expect(first).toBeInViewport()
        restoring = true
        await page.reload()
      }
      await pending.promise
      await expect(older).toBeDisabled()
      await ui.send('Question 102')
      await refreshing.promise
      if (pageFirst) {
        release.resolve()
        await expect(first).toBeVisible()
        releaseRefresh.resolve()
      } else {
        releaseRefresh.resolve()
        await expect(newest).toBeVisible()
        release.resolve()
      }
      await expect(newest).toBeVisible()
      await expect(first).toBeVisible()
      await expect(older).toHaveCount(0)
      await expect(messages.getByText(/^Question \d+$/)).toHaveText(turns.map((turn) => turn.message))
      await expect(messages.getByText(/^(Answer \d+$|Early reply)/)).toHaveText(
        turns.map((turn) => turn.response!),
      )
      await expect(messages.locator('[data-slot="message-footer"]').getByText(/-model$/)).toHaveText([
        'early-model',
        'current-model',
      ])
      await expect(newest).toBeInViewport()
      ui.assertDeviceOnly()
      if (pageFirst) {
        const reads: Request[] = []
        await page.route('**/api/conversations/read-state', (route) => {
          reads.push(route.request())
          return route.abort()
        })
        readReceipts.push({ id: directoryId, through: new Date().toISOString(), revision: 1, unread: true })
        await reloadEarlierPage(page, messages, messages.getByText(/^Early reply/).first())
        await expect(button(page, 'Scroll to bottom')).toBeVisible()
        expect(reads).toHaveLength(0)

        unavailable = true
        await page.reload()
        const error = messages.getByRole('alert')
        await expect(error).toBeInViewport()
        await page.reload()
        await expect(error).toBeInViewport()
        expect(reads).toHaveLength(0)
        unavailable = false
        await messages.press('Tab')
        await expect(older).toBeFocused()
        await page.keyboard.press('Enter')
        await expect
          .poll(() => messages.evaluate((node) => Math.abs(node.scrollTop - 320)))
          .toBeLessThanOrEqual(2)
        expect(reads).toHaveLength(0)

        unavailable = true
        await page.reload()
        await expect(error).toBeInViewport()
        await button(page, 'Scroll to bottom').click({ delay: 350 })
        await expect.poll(() => reads.length).toBe(1)
        await page.reload()
        await expect(messages.getByText('Answer 102', { exact: true })).toBeInViewport()
        await expect(error).toHaveCount(0)
      }
    })
  }

  test('after worker execution the next Eve turn can change model only on the bound device', async ({
    page,
  }) => {
    const ui = await pairedComposer(page)
    const last = eveTurn('How did the review go?', 'answer', 'Review is complete.')
    const turns = [last]
    const runId = crypto.randomUUID()
    const replies: Request[] = []
    await page.route('**/mikka/api/rpc', (route) => {
      const request = route.request()
      const { action, args } = request.postDataJSON()
      if (action === 'agents.getIssueThread')
        return route.fulfill(ok(eveHistory(turns, replies.length ? large : small, { latestRunId: runId })))
      if (action !== 'agents.replyToThread') return route.fallback()
      replies.push(request)
      turns.push(eveTurn(args[0].text, 'answer', 'Two files changed.'))
      return route.fulfill(ok({ sent: true, threadId: id, duplicate: false }))
    })
    await page.goto('/?view=thread%3A' + id)
    await expect(page.getByText('Review is complete.')).toBeVisible()
    await ui.visible('Qwen-8B · Studio')
    await ui.model.click()
    const options = page.getByRole('option')
    await expect(options).toHaveText(['Qwen-8B · Studio', 'Qwen-32B · Studio'])
    await page.getByRole('option', { name: 'Qwen-32B · Studio' }).click()
    await ui.send('What changed?')
    await expect(page.getByText('Two files changed.')).toBeVisible()
    expect(replies).toHaveLength(1)
    expectTurn(replies[0], {
      threadId: id,
      expectedTurnId: last.id,
      expectedLatestRunId: runId,
      foremanModel: { id: large.id },
      text: 'What changed?',
    })
    expect(ui.preferences).toHaveLength(0)
    ui.assertDeviceOnly(runId)
  })

  test('an offline Bot keeps the selected device visible without offering a send shortcut', async ({
    page,
  }) => {
    const ui = await pairedComposer(page, true)
    await page.goto('/?view=home')
    await ui.input.fill('Keep this draft.')
    await ui.visible('Qwen-8B · Studio')
    await expect(page.getByText(/Device unavailable/)).toHaveCount(1)
    await expect(button(page, 'Send')).toBeDisabled()
    await expect(button(page, 'Send')).not.toHaveAttribute('aria-keyshortcuts')
    const hints = page.locator('[data-slot="composer-shortcut-hint"]')
    await expect(hints).toContainText('New line')
    await expect(hints).not.toContainText('Send')
    await ui.input.press('Enter')
    await expect(ui.input).toHaveValue('Keep this draft.')
    await ui.input.press('Shift+Enter')
    await expect(ui.input).toHaveValue('Keep this draft.\n')
    expect(ui.actions).not.toContain('agents.startThread')
    ui.assertDeviceOnly()
  })

  test('an offline selection blocks sending until the user chooses an available device', async ({ page }) => {
    const ui = await pairedComposer(page, true)
    await page.goto('/?view=new')
    await ui.visible('Qwen-8B · Studio')
    await expect(page.getByText(/Device unavailable/)).toBeVisible()
    await ui.input.fill('Keep this draft.')
    await expect(button(page, 'Send')).toBeDisabled()
    await ui.model.click()
    await expect(page.getByRole('option', { name: 'Qwen-8B · Studio' })).toBeDisabled()
    await page.getByRole('option', { name: 'Qwen-8B · Laptop' }).click()
    await ui.visible('Qwen-8B · Laptop')
    await expect(ui.input).toHaveValue('Keep this draft.')
    await expect(button(page, 'Send')).toBeEnabled()
    expect(ui.preferences).toHaveLength(0)
    ui.assertDeviceOnly()
  })
})

test('switching back restores unsent text only to its original workspace without sending', async ({
  page,
}) => {
  const { actions } = await mockWorkspace(page)
  await page.goto('/?view=home')
  const input = page.getByLabel('消息', { exact: true })
  const switcher = button(page, '切换工作区')
  await input.fill('Private bot note')
  await input.blur()
  await page.keyboard.press('c')
  await expect(input).toHaveValue('')
  await input.fill('Private task note')
  const release = deferred()
  await page.route('**/mikka/api/rpc', async (route) => {
    if (route.request().postDataJSON().action === 'workspace.switchWorkspace') await release.promise
    return route.fallback()
  })
  await switcher.click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(switcher).toBeDisabled()
  await input.focus()
  await expect(input).not.toBeFocused()
  release.resolve()
  await expect(switcher).toHaveAttribute('title', teamWorkspace.name)
  await expect(page.getByText('Private task note')).toHaveCount(0)
  await expect(input).toHaveValue('')
  expect(
    await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))),
  ).toBe(true)
  await switcher.click()
  await page.getByRole('menuitem', { name: /测试工作区/ }).click()
  await expect(switcher).toHaveAttribute('title', workspace.name)
  await expect(input).toHaveValue('Private bot note')
  await button(page, 'Private task note').click()
  await expect(input).toHaveValue('Private task note')
  expect(
    await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, history.state])),
  ).not.toContain('Private')
  expect(actions.filter((action) => /startThread|replyToThread/.test(action))).toEqual([])
  await switcher.click()
  await page.getByRole('menuitem', { name: '创建工作区' }).click()
  await page.getByLabel('工作区名称').fill('新工作区')
  await button(page, '创建').click()
  await expect.poll(() => actions).toContain('workspace.createWorkspace')
})

test('switching through an onboarding-gated workspace restores plain drafts, wipes on sign-out, and blocks failed sends', async ({
  page,
}) => {
  const { actions } = await mockWorkspace(page)
  const unset = { place: 'inherit', harness: 'inherit', provider: null, model: null, effort: null }
  await page.route('**/mikka/api/factory/workers*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('workspaceId') !== teamWorkspace.id)
      return route.fallback()
    return route.fulfill({
      json: {
        workers: [
          ['triager', 'Triager', 'classifier', 'triage'],
          ['planner', 'Planner', 'analyst', 'spec'],
          ['implementer', 'Implementer', 'implementer', 'implement'],
          ['reviewer', 'Reviewer', 'reviewer', 'review'],
        ].map(([workerId, name, capabilityRole, stage]) => ({
          id: workerId,
          name,
          kind: 'builtin',
          capabilityRole,
          stageIds: [stage],
          enabled: true,
          conversationMode: workerId === 'implementer' ? 'persistent' : 'isolated',
          routing: unset,
        })),
      },
    })
  })
  const sent: Request[] = []
  await page.route('**/mikka/api/agents**', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    sent.push(route.request())
    return route.abort('internetdisconnected')
  })
  await page.goto('/?view=home')
  const input = page.getByLabel('消息', { exact: true })
  const switcher = button(page, '切换工作区')
  await input.fill('Draft before onboarding gate')
  await switcher.click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(page.getByRole('heading', { name: '设置 Worker' })).toBeVisible()
  await switcher.click()
  await page.getByRole('menuitem', { name: /测试工作区/ }).click()
  await expect(switcher).toHaveAttribute('title', workspace.name)
  await expect(input).toHaveValue('Draft before onboarding gate')
  expect(sent).toHaveLength(0)
  expect(actions.filter((action) => /startThread|replyToThread/.test(action))).toEqual([])
  await switcher.click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(page.getByRole('heading', { name: '设置 Worker' })).toBeVisible()
  await switcher.click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
  await expect(page.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  await page.getByLabel('邮箱').fill('test@example.test')
  await button(page, '继续').click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await button(page, '登录').click()
  await expect(page.getByRole('heading', { name: '设置 Worker' })).toBeVisible()
  await switcher.click()
  await page.getByRole('menuitem', { name: /测试工作区/ }).click()
  await expect(switcher).toHaveAttribute('title', workspace.name)
  await expect(input).toHaveValue('')
  await input.fill('Unsent failed turn')
  await button(page, '发送').click()
  await expect(page.locator('[data-slot="send-failure"]')).toBeVisible()
  const switchesBefore = actions.filter((action) => action === 'workspace.switchWorkspace').length
  await switcher.click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(page.getByText('请先处理当前工作区的草稿。')).toBeVisible()
  expect(actions.filter((action) => action === 'workspace.switchWorkspace')).toHaveLength(switchesBefore)
  expect(sent).toHaveLength(1)
  await expect(input).toHaveValue('Unsent failed turn')
})

test('reading a long thread resumes after Back and reload until returning to the live edge', async ({
  page,
}) => {
  const errors: Error[] = []
  page.on('pageerror', (error) => errors.push(error))
  await mockWorkspace(page, true, undefined, { prompt: 'A long passage to read. '.repeat(450) })
  await page.goto('/?view=thread%3A' + id)
  await expect(page).toHaveTitle('Mikka')
  const log = page.getByRole('region', { name: '线程消息' })
  const top = () => log.evaluate((el) => el.scrollTop)
  await expect.poll(top).toBeGreaterThan(500)
  await log.hover()
  await page.mouse.wheel(0, -10_000)
  await expect.poll(top).toBe(0)
  await page.mouse.wheel(0, 350)
  await expect.poll(async () => Math.abs((await top()) - 350)).toBeLessThanOrEqual(2)
  await page.locator('[data-slot="factory-rail"]').getByRole('button', { name: '设置' }).click()
  await expect(log).toHaveCount(0)
  await page.goBack()
  await expect.poll(async () => Math.abs((await top()) - 350)).toBeLessThanOrEqual(2)
  await page.reload()
  await expect.poll(async () => Math.abs((await top()) - 350)).toBeLessThanOrEqual(2)
  await log.focus()
  await log.press('End')
  await expect.poll(top).toBeGreaterThan(500)
  await expect
    .poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
    .toBeLessThan(2)
  await page.reload()
  await expect.poll(top).toBeGreaterThan(500)
  expect(errors).toEqual([])
})

test.describe('BotChat placeholder, kbd shortcut pills, and ModelPicker tooltip polish', () => {
  test.use({ locale: 'en-US' })

  test('aligns non-empty BotChat placeholder with Factory header while keeping @mention, ModelPicker title, and polished kbd pills', async ({
    page,
  }) => {
    await mockWorkspace(page)
    await page.route('**/mikka/api/rpc', (route) => {
      const body = route.request().postDataJSON()
      if (body?.action === 'coordinator.syncCoordinatorChat') {
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: {
              chat: {
                botId: bot.id,
                items: [
                  {
                    position: 0,
                    from: 'coordinator',
                    text: 'Ready to help.',
                    tools: [],
                    createdAt: '2026-12-30T10:00:00Z',
                  },
                ],
                expectedQuestionId: null,
                working: false,
                enabled: true,
                error: null,
                sources: {},
                artifacts: {},
              },
            },
          },
        })
      }
      return route.fallback()
    })

    await page.goto('/?view=home')
    await expect(page.locator('[data-slot="bot-header"]')).toContainText(workspace.name)

    const composer = page.locator('[data-slot="composer"]')
    const input = composer.getByRole('textbox')
    await expect(input).toHaveAttribute('placeholder', `Message ${workspace.name}`)

    // ModelPicker trigger span carries full-label tooltip and flex truncation
    const modelLabel = composer
      .getByRole('combobox', { name: 'Choose model' })
      .locator('span', { hasText: deepSeekModel.name })
    await expect(modelLabel).toHaveAttribute('title', deepSeekModel.name)
    await expect(modelLabel).toHaveClass(/min-w-0/)
    await expect(modelLabel).toHaveClass(/truncate/)

    // Shortcut hint <kbd> pills have balanced horizontal padding and hairline shadow
    const hintKbd = composer.locator('[data-slot="composer-shortcut-hint"] kbd[data-slot="kbd"]').first()
    await expect(hintKbd).toBeVisible()
    const kbdStyle = await hintKbd.evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        paddingLeft: parseFloat(style.paddingLeft),
        paddingRight: parseFloat(style.paddingRight),
        boxShadow: style.boxShadow,
      }
    })
    expect(kbdStyle.paddingLeft).toBeGreaterThanOrEqual(6)
    expect(kbdStyle.paddingRight).toBeGreaterThanOrEqual(6)
    expect(kbdStyle.boxShadow).not.toBe('none')

    // @mention still targets bot.name ('Coordinator')
    await input.fill('@Co')
    await page.getByRole('option', { name: /Coordinator/ }).click({ timeout: 4000 })
    await expect(input).toHaveValue('@Coordinator ')
  })
})
