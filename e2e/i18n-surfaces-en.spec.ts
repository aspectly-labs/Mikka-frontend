import { expect, test, type Page } from '@playwright/test'
import { claudeRoute, createWave2FixtureState } from './fixtures'

test.use({ baseURL: 'http://127.0.0.1:4182', locale: 'en-US' })

const HAN_RE = /[\u4e00-\u9fff]/

async function expectNoHanIn(page: Page, selector: string, ignoredSubstrings: string[] = []) {
  const leaks = await page.evaluate(
    ({ sel, ignored }) => {
      const root = document.querySelector(sel)
      if (!root) return [`MISSING:${sel}`]
      const clean = (s: string) => ignored.reduce((acc, item) => acc.split(item).join(''), s)
      const found: string[] = []
      const text = clean((root as HTMLElement).innerText ?? '')
      for (const line of text.split('\n')) {
        if (/[\u4e00-\u9fff]/.test(line)) found.push('TEXT: ' + line.trim())
      }
      for (const el of root.querySelectorAll('[aria-label],[placeholder],[title]')) {
        for (const attr of ['aria-label', 'placeholder', 'title']) {
          const val = clean(el.getAttribute(attr) ?? '')
          if (/[\u4e00-\u9fff]/.test(val)) found.push(`${attr}: ${val}`)
        }
      }
      return found
    },
    { sel: selector, ignored: ignoredSubstrings },
  )
  expect(leaks, `Unexpected CJK leaks in ${selector}`).toEqual([])
}

async function mockEnglishWorkspace(page: Page) {
  const userId = '00000000-0000-4000-8000-000000000001'
  const personal = { id: '00000000-0000-4000-8000-000000000002', name: 'Personal Space', kind: 'personal' }
  const team = { id: '00000000-0000-4000-8000-000000000006', name: 'Engineering Team', kind: 'team' }
  const bot = { id: '00000000-0000-4000-8000-000000000003', name: 'Coordinator', factoryName: null, coordinator: true as const }
  const env = {
    id: '00000000-0000-4000-8000-000000000090',
    name: 'Production Build',
    repositoryKeys: ['v2/github.com/aspectly-labs/Mikka-frontend'],
  }
  const taskId = '00000000-0000-4000-8000-000000000041'
  const autoId = '00000000-0000-4000-8000-000000000061'
  const stateId = '00000000-0000-4000-8000-000000000031'
  const deviceId = '00000000-0000-4000-8000-000000000071'
  const zone = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }
  const fixture = createWave2FixtureState({
    userId,
    personalWorkspace: personal,
    teamWorkspace: team,
    coordinatorBot: bot,
    environment: env,
    getCurrentWorkspace: () => team,
  })
  await page.route('**/mikka/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    if (path.endsWith('/workspace/switcher')) {
      return route.fulfill({
        json: {
          currentAccountId: userId,
          workspace: team,
          accounts: [{ id: userId, email: 'owner@example.test', choices: [team, personal] }],
        },
      })
    }
    if (path.endsWith('/live/ticket')) {
      return route.fulfill({
        json: { url: 'ws://127.0.0.1:1/ws', protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    }
    if (await fixture.handleRest(route, path)) return
    if (req.method() === 'POST' && path.endsWith('/rpc')) {
      const { action, args } = req.postDataJSON() as { action: string; args: unknown[] }
      const handled = fixture.handleRpc(req, action, args)
      if (handled) {
        return route.fulfill({
          headers: { 'X-Request-Id': 'req_en_e2e' },
          json: { version: 1, ok: true, result: handled.result },
        })
      }
      const responses: Record<string, unknown> = {
        'issue-states.getIssueStates': {
          states: [{ id: stateId, name: 'Todo', category: 'todo', isDefault: true }],
        },
        'issues.listWorkspaceTaskPage': {
          workspaceId: team.id,
          reset: false,
          next: null,
          items: [
            {
              id: taskId,
              title: 'Ship English localization',
              status: 'todo',
              stateId,
              issuedIdentifier: 'DEV-42',
              priority: 'urgent',
              revision: 1,
              canSteer: true,
            },
          ],
        },
        'automations.listAutomations': {
          schedules: [
            {
              id: autoId,
              version: 1,
              owner_id: userId,
              status: 'active',
              next_at: null,
              last_run_at: null,
              definition: {
                title: 'Nightly Regression',
                timezone: 'UTC',
                timing: { kind: 'manual' },
                task: { kind: 'dispatch_task', botId: null, prompt: 'Run test suite', agent: 'codex' },
              },
            },
          ],
          nextCursor: null,
        },
        'task-runs.listConversations': { items: [], cursor: null },
        'agents.listDevices': [
          {
            id: deviceId,
            name: 'Build Mac',
            enabled: true,
            harnesses: [{ harness: 'codex', installed: true }],
          },
        ],
        'model-order.getModelOrder': {
          preferredHarness: 'codex',
          defaultEffort: 'medium',
          location: 'cloud',
          cloudReady: true,
          threadDevices: [{ id: deviceId, name: 'Build Mac', harnesses: ['codex'] }],
          entries: [{ id: 'cloud', model: 'cloud-model', ...claudeRoute, block: null }],
          cloudModels: { cloud: 'ready' },
          candidates: [{ model: 'cloud-model', name: 'Cloud Model', ...claudeRoute }],
        },
        'agents.listAgents': [{ id: bot.id, name: 'Device Codex', deviceId, harness: 'codex' }],
        'preferences.reportTimeZone': zone,
        'preferences.getTimeZoneSetting': zone,
        'coordinator.syncCoordinatorChat': {
          chat: {
            botId: bot.id,
            items: [],
            working: false,
            enabled: true,
            error: null,
            sources: {},
            artifacts: {},
          },
        },
        'coordinator.getBotCommands': { commands: [] },
        'execution-settings.getBotModelMenu': {
          current: { id: 'default', name: 'Default', modelId: 'default', provider: 'custom' },
          groups: [],
        },
      }
      return route.fulfill({ json: { version: 1, ok: true, result: responses[action] ?? {} } })
    }
    return route.fulfill({ json: {} })
  })
}

test('Planning, Directory, and Settings L3 surfaces render cleanly in English with zero CJK leaks', async ({
  page,
}) => {
  await mockEnglishWorkspace(page)

  await page.goto('/?view=tasks')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('Search task title or ID')).toBeVisible()
  await expect(page.getByText('Urgent', { exact: true })).toBeVisible()
  await expectNoHanIn(page, '[data-slot="tasks-page"]')

  await page.getByRole('button', { name: 'New task', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeVisible()
  await expectNoHanIn(page, '[role="dialog"]')
  await page.getByRole('button', { name: 'Close', exact: true }).click()

  await page.goto('/?view=automations')
  await expect(page.getByRole('heading', { name: 'Automations', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Automation', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Trigger', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Last thread', exact: true })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Enabled', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Manual', exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Never', exact: true })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Enable Nightly Regression', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  )
  await expectNoHanIn(page, '[data-slot="automations-page"]')

  // Fixture records in createWave2FixtureState contain sample Chinese bot/env/skill descriptions/names.
  const fixtureSampleData = [
    '预发构建环境',
    '默认工作区协调助手',
    '优先汇总 PR 与关键阻塞项',
    '发布检查与回归验证',
    '工作区默认只读文档检索服务',
    '个人代码分析服务',
    '提交前检查',
    '执行类型检查与测试',
    '发布检查清单',
    '核对变更说明与回归结果',
    '仅读取公开仓库',
    '林青',
  ]

  await page.goto('/?view=environments')
  await expect(page.getByRole('heading', { name: 'Workspace environments', exact: true })).toBeVisible()
  await expect(page.getByText('1 linked repo').first()).toBeVisible()
  await expectNoHanIn(page, '[data-slot="environment-list"]', fixtureSampleData)

  await page.goto('/?view=threads')
  await expect(page.getByRole('searchbox', { name: 'Search threads', exact: true })).toBeVisible()
  await expectNoHanIn(page, '[data-slot="directory"]')

  await page.goto('/?view=pulls')
  await expect(page.getByRole('searchbox', { name: 'Search pull requests', exact: true })).toBeVisible()
  await expect(page.getByText('No linked pull requests')).toBeVisible()
  await expectNoHanIn(page, '[data-slot="directory"]')

  await page.goto('/?view=settings')
  const search = page.getByRole('searchbox', { name: 'Search settings' })
  await search.fill('语言')
  await expect(page.getByRole('button', { name: 'General', exact: true })).toBeVisible()
  await search.fill('')

  for (const section of [
    'Models and subscriptions',
    'Integrations',
    'API',
    'Billing and usage',
    'Cloud environments',
    'Devices',
    'Bots',
    'Skills and MCP',
    'Workspace general',
    'Members and roles',
  ]) {
    await page.getByRole('button', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, level: 1, exact: true })).toBeVisible()
    await expectNoHanIn(page, '.settings-shell', fixtureSampleData)
  }
})

test('Standalone device authorization, OAuth consent, and shared thread render in English with zero CJK leaks', async ({
  page,
}) => {
  await page.route('**/mikka/api/**', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/mikka/api/auth/get-session') {
      return route.fulfill({
        json: { user: { id: 'owner', email: 'owner@example.test' }, session: { id: 's1' } },
      })
    }
    if (url.pathname === '/mikka/api/auth/oauth2/public-client') {
      return route.fulfill({ json: { client_id: 'example', client_name: 'Example App' } })
    }
    if (url.pathname.startsWith('/mikka/api/threads/shared/')) {
      return route.fulfill({
        json: {
          thread: {
            title: 'Release Checklist',
            messages: [
              { id: crypto.randomUUID(), createdAt: '2026-12-28T10:00:00Z', origin: 'owner', text: 'Ready' },
            ],
            lastReply: 'All green',
            lastReplyAt: '2026-12-28T10:01:00Z',
          },
        },
      })
    }
    return route.fulfill({ status: 404 })
  })

  await page.goto('/device?user_code=ABCD-EFGH')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByText('ABCD-EFGH')).toBeVisible()
  expect(await page.locator('body').innerText()).not.toMatch(HAN_RE)

  const query = new URLSearchParams({
    response_type: 'code',
    client_id: 'example',
    redirect_uri: 'http://127.0.0.1:4182/cb',
    scope: 'mikka offline_access',
    state: 'ok',
    sig: 'sig',
    exp: String(Math.ceil(Date.now() / 1000) + 600),
  })
  await page.goto('/oauth/consent?' + query)
  await expect(page.getByText('Example App', { exact: true })).toBeVisible()
  expect(await page.locator('body').innerText()).not.toMatch(HAN_RE)

  await page.goto('/threads/shared/mkt_' + 'x'.repeat(32))
  await expect(page.getByRole('heading', { name: 'Release Checklist' })).toBeVisible()
  expect(await page.locator('body').innerText()).not.toMatch(HAN_RE)
})
