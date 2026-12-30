import { expect, test, type Page } from '@playwright/test'
import { createWave2FixtureState, deepSeekModel } from './fixtures'

const web = process.env.E2E_WEB_URL ?? process.env.PLAYWRIGHT_WEB_URL ?? 'http://127.0.0.1:4182'
test.use({ baseURL: web, locale: 'en-US', colorScheme: 'light' })

const owner = '00000000-0000-4000-8000-000000000001'
const workspaceId = '00000000-0000-4000-8000-000000000002'
const bot = { id: '00000000-0000-4000-8000-000000000003', name: 'Coordinator', coordinator: true as const }
const message = '00000000-0000-4000-8000-000000000004'
const one = web + '/one/mikka'
const two = web + '/two/mikka'
const scope = (server: string) => JSON.stringify([server, owner, workspaceId])

async function connect(
  page: Page,
  { secondReady, images = 0 }: { secondReady?: Promise<void>; images?: number } = {},
) {
  // Only the directory knows the selected installation. Both installations
  // return the same primary keys and use different paths on one origin.
  await page.addInitScript(
    ({ owner, one, two }) => {
      const users = [one, two].map((server, i) => ({
        server,
        user: { id: owner, email: (i ? 'two' : 'one') + '@example.test' },
      }))
      const listeners = new Set<() => void>()
      let account: (typeof users)[number] | null =
        users[sessionStorage.getItem('fixture:next-server') === two ? 1 : 0]
      let expiredServer: string | null = null
      let version = 1
      function select(next: typeof account) {
        expiredServer = next ? null : account!.server
        account = next
        version++
        for (const notify of listeners) notify()
      }
      const directory = Object.assign(() => true, {
        getSnapshot: () => ({ version, account, expiredServer }),
        getServers: () =>
          users
            .filter(({ server }) => server !== expiredServer)
            .map((item) => ({
              url: item.server,
              name: item.user.email,
              accounts: [item],
              version: '1',
              signIn: null,
            })),
        subscribe(listener: () => void) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        siteLinkKind: (url: URL) => (url.pathname === '/w/other' ? 'authentication' : null),
        liveAllowed: () => false,
        async switchServer(url: string, id: string) {
          const target = users.find((item) => item.server === url && item.user.id === id)
          if (!target) throw new Error('Unexpected server selection')
          select(target)
        },
        async signOut() {
          select(null)
        },
      })
      Reflect.set(window, Symbol.for('mikka.web.server-transport'), directory)
      const send = window.fetch
      window.fetch = (path, options) => {
        if (typeof path !== 'string' || !path.startsWith('/mikka/api/')) return send(path, options)
        return send(account ? account.server + path.slice('/mikka'.length) : path, options)
      }
    },
    { owner, one, two },
  )

  const traffic: string[] = []
  const profiles = [one, two].map((url, i) => {
    const workspace = {
      id: workspaceId,
      name: i ? 'Second installation' : 'First installation',
      kind: 'personal',
    }
    const fixture = createWave2FixtureState({
      userId: owner,
      personalWorkspace: workspace,
      teamWorkspace: workspace,
      coordinatorBot: bot,
      getCurrentWorkspace: () => workspace,
    })
    const prefs = fixture.getPersonalValues()
    prefs.appearanceColorScheme = { value: i ? 'light' : 'dark', source: 'personal' }
    prefs.chatFont = { value: i ? 'readable' : 'sans', source: 'personal' }
    return { url, workspace, fixture, email: (i ? 'two' : 'one') + '@example.test' }
  })
  await page.route('**/mikka/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    traffic.push(path)
    const profile = profiles.find(({ url }) => request.url().startsWith(url + '/api/'))
    if (!profile) return route.fulfill({ status: 403 })
    const { url, workspace, fixture, email } = profile
    if (path.endsWith('/switcher')) {
      if (url === two) await secondReady
      return route.fulfill({
        json: { currentAccountId: owner, workspace, accounts: [{ id: owner, email, choices: [workspace] }] },
      })
    }
    if (await fixture.handleRest(route, path)) return
    if (!path.endsWith('/rpc')) return route.fulfill({ status: 503 })
    const { action, args } = request.postDataJSON()
    const defaults: Record<string, unknown> = {
      'preferences.reportTimeZone': { timeZone: 'UTC', detected: 'UTC', source: 'auto' },
      'task-runs.listConversations': { items: [], cursor: null },
      'coordinator.syncCoordinatorChat': {
        chat: {
          botId: bot.id,
          items: images
            ? [
                {
                  id: message,
                  from: 'person',
                  text: workspace.name,
                  position: 1,
                  createdAt: '2026-12-30T08:00:00Z',
                  tools: [],
                  images,
                },
              ]
            : [],
          expectedQuestionId: null,
          working: false,
          enabled: true,
          error: null,
          sources: {},
          artifacts: {},
        },
      },
      'coordinator.getBotCommands': { commands: [] },
      'execution-settings.getBotModelMenu': { current: deepSeekModel, groups: [] },
    }
    const result = fixture.handleRpc(request, action, args)?.result ?? defaults[action]
    if (result === undefined) return route.fulfill({ status: 404 })
    return route.fulfill({ json: { version: 1, ok: true, result } })
  })
  return traffic
}

test('a delayed same-ID server switch clears private settings, language, tabs and the old route', async ({
  page,
}) => {
  let release!: () => void
  const traffic = await connect(page, {
    secondReady: new Promise<void>((resolve) => {
      release = resolve
    }),
  })
  const html = page.locator('html')
  await page.goto('/?view=settings')
  await page.getByLabel('Language', { exact: true }).click()
  await page.getByRole('option', { name: '简体中文' }).click()
  await page.reload()
  await expect(html).toHaveAttribute('lang', 'zh-CN')
  await expect(html).toHaveAttribute('data-chat-font', 'sans')
  await expect(html).toHaveClass(/dark/)
  await page.getByRole('button', { name: '账号资料', exact: true }).click()
  await expect(page).toHaveURL(/section=account/)
  // Back can land on an entry from before the current document was loaded.
  await page.reload()
  await page.getByRole('button', { name: '更改服务器' }).click()
  await page.getByRole('button', { name: 'two@example.test' }).click()
  await expect.poll(() => traffic.includes('/two/mikka/api/workspace/switcher')).toBe(true)
  await expect(html).toHaveAttribute('lang', 'en')
  await expect(html).not.toHaveClass(/dark/)
  await expect(html).not.toHaveAttribute('data-chat-font', 'sans')
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  await expect(page.getByText('one@example.test')).toHaveCount(0)
  expect(traffic.filter((path) => path.startsWith('/two/')).every((path) => path.endsWith('/switcher'))).toBe(
    true,
  )
  release()
  await expect(html).toHaveAttribute('data-chat-font', 'readable')
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toBeVisible()
  expect(page.url()).not.toContain('section=account')
  await expect(page.locator('[data-slot="workspace-tab"]')).toHaveCount(1)
  await expect(page.getByRole('navigation', { name: 'Workspace tabs' })).not.toContainText('Settings')
  expect(
    await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [scope(one), scope(two)]),
  ).toEqual([null, null])
  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(html).toHaveAttribute('data-chat-font', 'readable')
  expect(traffic.some((path) => path.startsWith('/mikka/'))).toBe(false)
})

async function visitFirstThread(page: Page) {
  const threadId = '00000000-0000-4000-8000-000000000005'
  await connect(page)
  const readers = new Set<string>()
  page.on('request', (request) => {
    if (!request.url().includes('/mikka/api/')) return
    if (request.url().includes(threadId) || request.postData()?.includes(threadId)) {
      readers.add(new URL(request.url()).pathname.split('/')[1])
    }
  })
  await page.goto('/?view=thread%3A' + threadId)
  await expect.poll(() => readers.has('one')).toBe(true)
  return readers
}

test('a new link opens on the selected server without reviving the previous document on Back', async ({
  page,
}) => {
  const readers = await visitFirstThread(page)
  await page.evaluate((server) => sessionStorage.setItem('fixture:next-server', server), two)
  await page.goto('/settings?section=appearance')
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  await expect(page).toHaveURL(/section=appearance/)
  await expect(page.getByRole('complementary', { name: 'Settings groups' })).toBeVisible()
  await page.goBack()
  expect(await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.name)).toContain(
    'view=thread',
  )
  // The old document is retired. A fresh window starts without either account’s previous tabs.
  await expect(page.getByRole('button', { name: 'Account menu: two@example.test' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  await expect(page).toHaveURL('/')
  expect(readers).toEqual(new Set(['one']))
})

test('a frozen document rechecks the active server before it can expose the previous account', async ({
  page,
}) => {
  const readers = await visitFirstThread(page)
  await page.evaluate((server) => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    sessionStorage.setItem('fixture:next-server', server)
  }, two)
  await expect(page.locator('#root')).toBeHidden()
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(page.getByRole('button', { name: 'Account menu: two@example.test' })).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(readers).toEqual(new Set(['one']))
})

test('reloading an open thread with a different signed-in server never replays its URL', async ({ page }) => {
  const readers = await visitFirstThread(page)
  await page.evaluate((server) => sessionStorage.setItem('fixture:next-server', server), two)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  await expect(page).toHaveURL('/')
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toBeVisible()
  expect(readers).toEqual(new Set(['one']))
})

test('Back after reloading settings never sends the previous installation’s thread to the next one', async ({
  page,
}) => {
  const readers = await visitFirstThread(page)
  await page.locator('[data-slot="factory-rail"]').getByRole('button', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/view=settings/)
  await page.reload()
  await page.getByRole('button', { name: 'Account', exact: true }).click()
  await page.getByRole('button', { name: 'Change server' }).click()
  await page.getByRole('button', { name: 'two@example.test' }).click()
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-chat-font', 'readable')
  for (let i = 0; i < 2; i++) {
    await page.goBack()
    await expect(page).toHaveURL('/')
    await expect(html).toHaveAttribute('data-chat-font', 'readable')
  }
  expect(readers).toEqual(new Set(['one']))
})

test('a signed-out server stays pinned even after its directory entry is removed', async ({ page }) => {
  const traffic = await connect(page)
  await page.goto('/settings?section=account')
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign in with your browser' })).toBeVisible()
  await expect(page.getByText(one, { exact: true })).toBeVisible()
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  await expect(page.locator('html')).not.toHaveClass(/dark/)
  await page.getByRole('button', { name: 'Change server' }).click()
  await page.getByRole('button', { name: 'two@example.test' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  expect(traffic.some((path) => path.startsWith('/mikka/'))).toBe(false)
})

test('a rejected profile request closes the active workspace without opening the site', async ({ page }) => {
  const traffic = await connect(page)
  let expire!: () => void
  const response = new Promise<void>((resolve) => {
    expire = resolve
  })
  await page.route('**/one/mikka/api/settings/personal**', async (route) => {
    await response
    await route.fulfill({ status: 401 })
  })
  await page.goto('/settings?section=account')
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
  expire()
  await expect(page.getByRole('button', { name: 'Sign in with your browser' })).toBeVisible()
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0)
  expect(traffic.every((path) => path.startsWith('/one/mikka/'))).toBe(true)
})

test('an unavailable server never falls back to the site or reads private settings', async ({ page }) => {
  const traffic = await connect(page)
  await page.route('**/one/mikka/api/workspace/switcher', (route) => route.fulfill({ status: 503 }))
  await page.goto('/?view=settings')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0)
  expect(traffic).toEqual([])
})

test('a site-only link cannot select the site, reload repeatedly or open its workspace on another server', async ({
  page,
}) => {
  let documents = 0
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents++
  })
  const traffic = await connect(page)
  await page.goto('/w/other')
  await expect(page.locator('[data-slot="workspace-tab-bar"]')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
  expect(documents).toBe(1)
  expect(traffic.every((path) => path.startsWith('/one/mikka/'))).toBe(true)
})

const imagePath = '/api/mobile/chat/image?message=' + message + '&index='
const photo = {
  contentType: 'image/png',
  body: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  ),
}

test('Bot history images use only the selected server and retire their previews on a same-ID switch', async ({
  page,
}) => {
  const traffic = await connect(page, { images: 2 })
  const requests: string[] = []
  let release!: () => void
  const delayed = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/mikka/api/mobile/chat/image?**', async (route) => {
    const request = route.request()
    requests.push(request.url())
    if (request.url() === one + imagePath + 1) {
      await delayed
      return route.fulfill({ status: 426 })
    }
    return route.fulfill(photo)
  })
  await page.goto('/?view=bot%3A' + bot.id)
  const first = page.getByRole('img', { name: 'Image 1' })
  await expect.poll(() => requests.slice().sort()).toEqual([one + imagePath + 0, one + imagePath + 1])
  await expect(first).toHaveJSProperty('naturalWidth', 1)
  const preview = await first.getAttribute('src')
  expect(preview).toMatch(/^blob:/)
  // Switch directly through the directory while the first Bot is still mounted.
  const aborted = page.waitForEvent('requestfailed', (request) => request.url() === one + imagePath + 1)
  await page.evaluate(
    ([server, id]) => Reflect.get(window, Symbol.for('mikka.web.server-transport')).switchServer(server, id),
    [two, owner],
  )
  await expect(page.locator('html')).toHaveAttribute('data-chat-font', 'readable')
  expect(
    await page.evaluate(
      (url) =>
        fetch(url).then(
          () => true,
          () => false,
        ),
      preview!,
    ),
  ).toBe(false)
  release()
  await aborted
  await expect(page.getByRole('log')).toContainText('Second installation')
  await expect(first).toHaveJSProperty('naturalWidth', 1)
  await expect(first).not.toHaveAttribute('src', preview!)
  await expect(page.getByRole('img', { name: 'Image 2' })).toHaveJSProperty('naturalWidth', 1)
  expect(requests.slice(2).sort()).toEqual([two + imagePath + 0, two + imagePath + 1])
  expect(traffic.some((path) => path.startsWith('/mikka/'))).toBe(false)
})

test('a denied Bot history image exposes its request ID and retries on the same server', async ({ page }) => {
  const traffic = await connect(page, { images: 1 })
  let requests = 0
  await page.route(one + imagePath + 0, (route) => {
    requests++
    return route.fulfill(
      requests === 1 ? { status: 403, headers: { 'X-Request-Id': 'image-denied' } } : photo,
    )
  })
  await page.goto('/?view=bot%3A' + bot.id)
  const error = page.getByRole('log').getByRole('alert')
  await expect(error.getByRole('button', { name: 'Copy request ID' })).toBeVisible()
  await error.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('img', { name: 'Image 1' })).toHaveJSProperty('naturalWidth', 1)
  expect(requests).toBe(2)
  expect(traffic.every((path) => path.startsWith('/one/mikka/'))).toBe(true)
})

for (const status of [401, 426]) {
  test('Bot history images honor the active session response ' + status, async ({ page }) => {
    await connect(page, { images: 1 })
    await page.route(one + imagePath + 0, (route) => route.fulfill({ status }))
    await page.goto('/?view=bot%3A' + bot.id)
    const name = status === 401 ? 'Sign in with your browser' : 'Refresh page'
    await expect(page.getByRole('button', { name })).toBeVisible()
    await expect(page.locator('[data-slot="workspace-tab-bar"]')).toHaveCount(0)
  })
}
