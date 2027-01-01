import { expect, test, type Page, type Route } from '@playwright/test'
import { createWave2FixtureState, deepSeekModel } from './fixtures'

const web = process.env.E2E_WEB_URL ?? process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182'
test.use({ baseURL: web, locale: 'zh-CN' })

const person = { id: crypto.randomUUID(), name: '个人空间', kind: 'personal' }
const team = { id: crypto.randomUUID(), name: '研发工作区', kind: 'team' }
const owner = crypto.randomUUID()
const nextOwner = crypto.randomUUID()
const nextWorkspace = { id: crypto.randomUUID(), name: '新账号空间', kind: 'personal' }
const threadId = crypto.randomUUID()
const directoryId = crypto.randomUUID()
const bot = { id: crypto.randomUUID(), name: '产品开发', coordinator: true as const }
const switcher = (page: Page) => page.getByRole('button', { name: '切换工作区' })
const composer = (page: Page) => page.getByLabel('消息', { exact: true })

// Each installation has its own session. Only the same-site windows share it.
async function installSession(...pages: Page[]) {
  let user: string | undefined = owner
  let workspace = person
  const fixture = createWave2FixtureState({
    userId: owner,
    personalWorkspace: person,
    teamWorkspace: team,
    coordinatorBot: bot,
    getCurrentWorkspace: () => workspace,
  })
  const handle = async (route: Route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path.endsWith('/desktop/config'))
      return route.fulfill({ json: { emailEnabled: true, googleEnabled: false, githubEnabled: false } })
    if (path.endsWith('/auth/sign-in/email')) {
      user = nextOwner
      workspace = nextWorkspace
      return route.fulfill({ json: { user: { id: user } } })
    }
    if (!user) return route.fulfill({ status: 401 })
    if (path.endsWith('/enterprise/logout-target')) return route.fulfill({ json: { target: null } })
    if (path.endsWith('/auth/sign-out')) {
      user = undefined
      return route.fulfill({ json: { success: true } })
    }
    if (path.endsWith('/switcher'))
      return route.fulfill({
        json: {
          currentAccountId: user,
          workspace,
          accounts: [
            {
              id: user,
              email: user === owner ? 'test@example.test' : 'new@example.test',
              choices: user === owner ? [person, team] : [nextWorkspace],
            },
          ],
        },
      })
    if (await fixture.handleRest(route, path)) return
    if (!path.endsWith('/rpc')) return route.fulfill({ status: 404 })
    const { action, args } = request.postDataJSON()
    if (action === 'workspace.switchWorkspace') workspace = team
    const defaults: Record<string, unknown> = {
      'workspace.switchWorkspace': { ok: true, data: { workspaceId: workspace.id } },
      'preferences.reportTimeZone': { timeZone: 'UTC', detected: 'UTC', source: 'auto' },
      'task-runs.listConversations': { items: [], cursor: null },
      'agents.findThreadIssue': { issueId: null, threadId },
      'agents.getIssueThread': {
        thread: {
          id: directoryId,
          threadId,
          issueId: null,
          factoryTaskId: null,
          latestRunId: directoryId,
          detail: { name: '旧账号线程', botId: bot.id },
          ownedByCurrentUser: true,
          status: 'succeeded',
          stopping: false,
          replyAvailable: true,
          prompt: '检查旧账号的文档',
        },
        chunks: [],
        chunksAppend: false,
        chunkCursor: null,
        messages: [],
        historyPage: { count: 0, latest: null, before: null, append: false, chain: threadId },
      },
      'agents.getThreadModelMenu': null,
      'agents.getThreadChanges': { state: 'none' },
      'agents.getThreadGitStatus': null,
      'agents.getThreadMachineDetail': null,
      'agents.listThreadPulls': [],
      'artifacts.listRunArtifacts': [],
      'execution-settings.getBotModelMenu': { current: deepSeekModel, groups: [] },
    }
    const result = fixture.handleRpc(request, action, args)?.result ?? defaults[action]
    if (result === undefined) return route.fulfill({ status: 404 })
    return route.fulfill({ json: { version: 1, ok: true, result } })
  }
  for (const page of pages) await page.route('**/mikka/api/**', handle)
}

async function openWindows(page: Page) {
  const other = await page.context().newPage()
  await installSession(page, other)
  await page.goto('/?view=inbox')
  await expect(switcher(page)).toHaveAttribute('title', person.name)

  return other
}

test('switching workspaces keeps the account language without opening sign-in', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.text().includes('Cannot update a component')) errors.push(message.text())
  })
  page.on('request', (request) => {
    if (request.url().endsWith('/desktop/config')) errors.push(request.url())
  })
  await installSession(page)
  await page.goto('/?view=settings')
  await page.getByLabel('语言', { exact: true }).click()
  await page.getByRole('option', { name: 'English', exact: true }).click()
  const button = page.getByRole('button', { name: 'Switch workspace' })
  await expect(button).toBeVisible()
  const changes = await page.evaluateHandle(() => {
    const root = document.documentElement
    const languages: string[] = []
    new MutationObserver(() => languages.push(root.lang)).observe(root, {
      attributes: true,
      attributeFilter: ['lang'],
    })
    return languages
  })
  await button.click()
  await page.getByRole('menuitem', { name: /研发工作区/ }).click()
  await expect(button).toHaveAttribute('title', team.name)
  expect.soft(errors).toEqual([])
  expect(await changes.jsonValue()).not.toContain('zh-CN')
})

test('switching a workspace retires a second window before its new account reply', async ({ page }) => {
  const other = await openWindows(page)
  await other.goto('/?view=new')
  await composer(other).fill('未发出的个人草稿')
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  await other.route('**/mikka/api/workspace/switcher', async (route) => {
    await promise
    await route.fallback()
  })
  try {
    await switcher(page).click()
    await page.getByRole('menuitem', { name: /研发工作区/ }).click()
    await expect(switcher(page)).toHaveAttribute('title', team.name)
    await expect(composer(other)).toHaveCount(0)
    await expect(switcher(other)).toHaveCount(0)
  } finally {
    release()
  }
  await expect(switcher(other)).toHaveAttribute('title', team.name)
  await expect(other).toHaveURL(web + '/')
})

test('sign-out and sign-in propagate to a second cookie window without waiting for focus', async ({
  page,
}) => {
  const other = await openWindows(page)
  await other.goto('/?view=thread%3A' + threadId)
  const remote = await page.context().newPage()
  await installSession(remote)
  await remote.addInitScript((id) => {
    const snapshot = { version: 1, account: { server: location.origin + '/self/mikka', user: { id } } }
    const events = new EventTarget()
    const directory = Object.assign(() => true, {
      getSnapshot: () => snapshot,
      siteLinkKind: () => null,
      getServers: () => [],
      liveAllowed: () => false,
      subscribe(listener: () => void) {
        events.addEventListener('change', listener)
        return () => events.removeEventListener('change', listener)
      },
    })
    Reflect.set(window, Symbol.for('mikka.web.server-transport'), directory)
    const send = window.fetch
    window.fetch = (path, options) =>
      typeof path === 'string' && path.startsWith('/mikka/api/')
        ? send('/self' + path, { ...options, credentials: 'omit' })
        : send(path, options)
  }, owner)
  await remote.goto('/?view=new')
  await composer(remote).fill('自托管草稿')
  await expect(other.getByText('检查旧账号的文档')).toBeVisible()
  await page.getByRole('button', { name: /^账号菜单:/ }).click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
  for (const window of [page, other]) {
    await expect(window).toHaveURL(web + '/')
    await expect(window.getByRole('heading', { name: '登录 Mikka' })).toBeVisible()
  }
  await expect(composer(remote)).toHaveValue('自托管草稿')
  await page.getByLabel('邮箱').fill('new@example.test')
  await page.getByRole('button', { name: '继续' }).click()
  await page.getByLabel('密码').fill(crypto.randomUUID())
  await page.getByRole('button', { name: '登录', exact: true }).click()
  for (const window of [page, other]) {
    await expect(switcher(window)).toHaveAttribute('title', nextWorkspace.name)
    await expect(window).toHaveURL(web + '/')
    await expect(window.getByText('检查旧账号的文档')).toHaveCount(0)
  }
  await expect(composer(remote)).toHaveValue('自托管草稿')
})
