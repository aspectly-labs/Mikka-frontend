import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test.use({ baseURL: 'http://127.0.0.1:4182' })
const user = '00000000-0000-4000-8000-000000000001'
const workspace = { id: '00000000-0000-4000-8000-000000000002', name: '测试工作区', kind: 'personal' }
const bot = { id: '00000000-0000-4000-8000-000000000003', name: 'Coordinator', coordinator: true }
const id = '00000000-0000-4000-8000-000000000004'
const directoryId = '00000000-0000-4000-8000-000000000005'
const zone = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  )
}
test('mobile guest drafts survive sign-in dismissal and composition', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/mikka/api/workspace/switcher', (route) => route.fulfill({ status: 401 }))
  await page.goto('/')
  await button(page, '分析代码').click()
  const input = page.getByLabel('消息', { exact: true })
  await expect(input).toHaveValue(/分析/)
  await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await input.press('Shift+Enter')
  await input.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByLabel('邮箱')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(input).toHaveValue(/分析/)
  await accessible(page)
  await button(page, '工作区导航').click()
  await button(page, '设置').click()
  await button(page, '深色').click()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await accessible(page)
})
test('shared workspace opens a standalone thread, reads pulls and changes settings', async ({ page }) => {
  const actions: string[] = []
  const suggestionMethods: string[] = []
  let auto = false
  const context = page.context()
  const sockets = new Set<import('@playwright/test').WebSocketRoute>()
  const gateway = 'ws://127.0.0.1:4182/mikka/v1/live/test/socket'
  let finishReply!: () => void
  const reply = new Promise<void>((resolve) => {
    finishReply = resolve
  })
  await context.routeWebSocket(gateway + '**', (socket) => {
    sockets.add(socket)
    socket.onClose(() => sockets.delete(socket))
  })
  await context.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/switcher'))
      return route.fulfill({
        json: {
          currentAccountId: user,
          workspace,
          accounts: [{ id: user, email: 'test@example.test', choices: [workspace] }],
        },
      })
    if (path.endsWith('/ticket'))
      return route.fulfill({
        json: { url: gateway, protocol: 'test', expiresAt: Date.now() + 60000 },
      })
    if (path.endsWith('/suggestions')) {
      suggestionMethods.push(request.method())
      return request.method() === 'GET'
        ? route.fulfill({ json: { groups: [] } })
        : route.fulfill({ status: 204 })
    }
    const { action, args } = request.postDataJSON()
    actions.push(action)
    if (action === 'agents.sendIssueThreadReply') {
      await reply
      return route.fulfill({
        json: { version: 1, ok: true, result: { ok: true, data: { sent: true, runId: directoryId } } },
      })
    }
    if (action === 'agents.getIssueThread') expect(args.slice(0, 2)).toEqual([null, id])
    if (action === 'agents.setThreadPullMergeWhenReady') {
      expect(args.slice(0, 2)).toEqual([null, id])
      if (auto) expect(args[2]).toEqual({ repo: 'example/docs', number: 42, enabled: false })
      else expect(args[2].headSha).toBe('a'.repeat(40))
      auto = args[2].enabled
      for (const socket of sockets) socket.send(JSON.stringify({ kind: 'thread', id, rev: auto ? 1 : 2 }))
    }
    const responses: Record<string, unknown> = {
      'preferences.reportTimeZone': zone,
      'preferences.getTimeZoneSetting': zone,
      'preferences.setTimeZone': { ...zone, source: 'manual', timeZone: args[0] },
      'bots.listBotsForWorkspace': [bot],
      'bots.listBotEnvironments': { environments: [] },
      'coordinator.syncCoordinatorChat': {
        chat: { botId: bot.id, items: [], working: false, enabled: true, error: null, artifacts: {} },
      },
      'coordinator.getBotCommands': {
        commands: [{ name: 'help', description: '帮助', _meta: { source: 'test' } }],
      },
      'execution-settings.getBotModelMenu': { current: { id: 'fixture', name: '测试模型' }, groups: [] },
      'task-runs.listConversations': {
        items: [
          {
            kind: 'run',
            title: '校对文档',
            threadId: id,
            id: directoryId,
            botId: null,
            state: 'idle',
            unread: false,
          },
        ],
        cursor: null,
      },
      'agents.getIssueThread': {
        thread: {
          id: directoryId,
          threadId: id,
          latestRunId: directoryId,
          detail: { name: '校对文档' },
          ownedByCurrentUser: true,
          status: 'succeeded',
          stopping: false,
          replyAvailable: true,
          prompt: '检查文档内容',
        },
        chunks: [],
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
    }
    return route.fulfill({ json: { version: 1, ok: true, result: responses[action] } })
  })
  await page.goto('/')
  await expect(button(page, '添加图片')).toBeVisible()
  await button(page, '命令').click()
  await expect(page.getByText('帮助')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, '校对文档').click()
  await expect(page.getByText('检查文档内容')).toBeVisible()
  await button(page, '线程上下文').click()
  await expect(page.getByRole('link', { name: '修订' })).toBeVisible()
  expect(actions).not.toContain('agents.setThreadPullMergeWhenReady')
  const second = await context.newPage()
  await second.goto(page.url())
  await button(second, '线程上下文').click()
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
  await expect.poll(() => actions).toContain('agents.sendIssueThreadReply')
  const navigation = page.getByRole('navigation', { name: '工作区', exact: true })
  await navigation.getByText('今日建议').click()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  await navigation.getByText('校对文档').click()
  await expect(editor).not.toBeEditable()
  finishReply()
  await expect(editor).toHaveValue('')
  await expect(editor).toBeEditable()
  expect(actions).toContain('preferences.reportTimeZone')
  expect(actions).not.toContain('agents.syncThreadPullMerges')
  await accessible(page)
  await navigation.getByText('今日建议').click()
  await expect(page.getByText('今天暂无建议')).toBeVisible()
  expect(suggestionMethods).toEqual(['GET', 'GET'])
  await button(page, '刷新建议').click()
  await expect.poll(() => suggestionMethods).toEqual(['GET', 'GET', 'POST', 'GET'])
  await navigation.getByText('设置').click()
  await page.getByLabel('时区', { exact: true }).click()
  await page.getByRole('option', { name: 'UTC', exact: true }).click()
  await expect.poll(() => actions).toContain('preferences.setTimeZone')
})
