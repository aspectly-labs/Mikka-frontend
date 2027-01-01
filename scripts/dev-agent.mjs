import { execFile, fork } from 'node:child_process'
import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from '@playwright/test'

const origin = 'http://127.0.0.1:5180'
const backend = resolve(process.env.MIKKA_BACKEND_DIR || '../Mikka')
const check = process.argv[2] === '--check'
const stop = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop.abort())

// Neither Vite nor Chromium needs the backend runner's database or signing keys.
const childEnv = Object.fromEntries(
  ['PATH', 'HOME', 'TMPDIR', 'LANG', 'DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR']
    .filter((key) => process.env[key])
    .map((key) => [key, process.env[key]]),
)

function testModule(name) {
  return import(pathToFileURL(join(backend, 'scripts/test-accounts', name)))
}

async function leaseAccounts(environment) {
  const { acquireTestAccounts } = await testModule('session.mjs')
  const options = {
    environment,
    runId: randomUUID(),
    workerId: 'frontend',
    requestId: randomUUID(),
    stateDirectory: join(backend, '.cache/e2e/test-accounts', environment.instanceId),
  }
  try {
    return await acquireTestAccounts(options)
  } catch (error) {
    if (error.code !== 'POOL_EXHAUSTED' || !environment.capabilities.provision) throw error
    // dev:local grants credits and records a time zone even on a read-only visit.
    // Replace one quarantined pair at a time, within the backend's local limit.
    const cli = (...args) =>
      promisify(execFile)(process.execPath, ['scripts/test-accounts/cli.mjs', ...args], {
        cwd: backend,
        signal: stop.signal,
      })
    const { pairs } = JSON.parse((await cli('inspect')).stdout)
    if (pairs.length >= 32 || !pairs.every((pair) => pair.state === 'quarantined')) throw error
    await cli('prepare', '--pairs', String(pairs.length + 1))
    return acquireTestAccounts(options)
  }
}

async function verifyAppearance(page, base, workspace) {
  const endpoint = origin + '/mikka/api/settings/personal?workspaceId=' + workspace
  const settings = async (method, trigger) => {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url() === endpoint && r.request().method() === method),
      trigger(),
    ])
    assert.equal(response.status(), 200)
    const headers = response.request().headers()
    assert.equal(headers['x-mikka-api-version'], '1')
    if (method === 'PATCH') assert.ok(headers['idempotency-key'])
    const data = await response.json()
    assert.equal(data.workspaceId, workspace)
    return data.values.appearanceColorScheme
  }
  const previous = await settings('GET', () => page.goto(origin + base + 'settings?section=appearance'))
  const dark = previous.value !== 'dark'
  const expected = { value: dark ? 'dark' : 'light', source: 'personal' }
  const button = page.getByRole('button', { name: dark ? '深色' : '浅色', exact: true })
  assert.deepEqual(await settings('PATCH', () => button.click()), expected)
  assert.deepEqual(await settings('GET', () => page.reload()), expected)
  await page.getByRole('button', { name: dark ? '深色' : '浅色', exact: true, pressed: true }).waitFor()
}

async function openWorkspace(browser, accounts, base) {
  const context = await browser.newContext({
    storageState: accounts.owner.storageStatePath,
    locale: check ? 'zh-CN' : undefined,
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const setup = page.locator('[data-slot="worker-setup"]')
  const workspaceNav = page.getByRole('navigation', { name: '工作区', exact: true })
  async function verify(navigate) {
    const [response] = await Promise.all([
      page.waitForResponse(origin + '/mikka/api/workspace/switcher'),
      navigate(),
    ])
    const account = await response.json()
    if (!response.ok() || account.currentAccountId !== accounts.owner.userId || !account.workspace?.id)
      throw new Error('Unexpected workspace identity')
    await workspaceNav.or(setup).waitFor({ timeout: 30000 })
    await accounts.assertActive()
    return { workspace: account.workspace.id, onboarding: await setup.isVisible() }
  }
  const [zone, entry] = await Promise.all([
    check &&
      Promise.race([
        page.waitForResponse(
          (r) =>
            r.url() === origin + '/mikka/api/rpc' &&
            r.request().postDataJSON().action === 'preferences.reportTimeZone',
        ),
        setup.waitFor().then(() => null),
      ]),
    verify(() => page.goto(new URL(base, origin).href)),
  ])
  if (check) {
    if (!entry.onboarding) {
      stage = 'verify time zone RPC'
      assert.equal(zone.status(), 200)
      assert.ok(zone.request().headers()['idempotency-key'])
      assert.equal((await zone.json()).result.detected, zone.request().postDataJSON().args[0])
    }
    stage = 'verify workspace identity after refresh'
    assert.deepEqual(await verify(() => page.reload()), entry)
    if (entry.onboarding) {
      stage = 'verify required worker setup'
      assert.equal(zone, null)
      assert.equal(await workspaceNav.count(), 0)
      assert.equal(await setup.getByRole('listitem').count(), 3)
      console.log('Worker onboarding protected the workspace across reload.')
    } else {
      stage = 'write personal appearance and verify the persisted value on reload'
      await verifyAppearance(page, base, entry.workspace)
      console.log('Workspace time zone and persisted appearance passed.')
    }
    await accounts.assertActive()
    stage = 'verify sign-out'
    await page.getByRole('button', { name: entry.onboarding ? '切换工作区' : '账号菜单' }).click()
    await page.getByRole('menuitem', { name: '退出登录' }).click()
    await page.getByRole('heading', { name: '登录 Mikka' }).waitFor({ timeout: 15000 })
    await page.reload()
    await page.getByRole('heading', { name: '登录 Mikka' }).waitFor({ timeout: 15000 })
    return
  }
  console.log('Mikka is signed in. Close the window or press Ctrl+C to release the test accounts.')
  await new Promise((done) => {
    page.once('close', done)
    stop.signal.addEventListener('abort', done, { once: true })
    if (page.isClosed() || stop.signal.aborted) done()
  })
}

let stage = 'configure local test accounts and backend origin (see CONTRIBUTING.md)'
async function run() {
  const target = new URL(process.env.MIKKA_API_ORIGIN)
  if (
    process.env.MIKKA_LOCAL_TEST_ACCOUNTS !== '1' ||
    process.env.BETTER_AUTH_URL !== origin ||
    target.protocol !== 'http:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) ||
    !target.port ||
    target.port === '5180' ||
    target.origin !== process.env.MIKKA_API_ORIGIN
  )
    throw new Error('Local environment required')

  stage = 'load the Mikka test account runner'
  const { loadEnvironment } = await testModule('environment.mjs')
  const environment = await loadEnvironment()
  if (environment.kind !== 'isolated-ci' || environment.origin !== origin)
    throw new Error('Isolated loopback environment required')

  stage = 'start Vite on 127.0.0.1:5180'
  const server = fork(new URL('../apps/web/agent-server.mjs', import.meta.url), {
    cwd: new URL('../apps/web/', import.meta.url),
    env: {
      ...childEnv,
      MIKKA_API_ORIGIN: target.origin,
      MIKKA_PREVIEW_ORIGIN: '',
      MIKKA_WEB_BASE: process.env.MIKKA_WEB_BASE,
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  const stopped = once(server, 'exit')
  let failed = false
  function fail() {
    failed = true
    stop.abort()
  }
  server.once('exit', fail)
  try {
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(30000)])
    const [base] = await once(server, 'message', { signal })
    stage = 'launch Chromium (pnpm exec playwright install chromium)'
    const browser = await chromium.launch({
      headless: check,
      env: childEnv,
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    })
    const close = () => void browser.close()
    stop.signal.addEventListener('abort', close, { once: true })
    let accounts
    try {
      stop.signal.throwIfAborted()
      stage = 'verify the deployment and lease test accounts'
      accounts = await leaseAccounts(environment)
      accounts.onLeaseLost(fail)
      stage = 'open the authenticated workspace'
      await accounts.assertActive()
      await openWorkspace(browser, accounts, base)
      if (failed) throw new Error('Lost server or lease')
      stage = 'close the browser and release the test accounts'
    } finally {
      stop.signal.removeEventListener('abort', close)
      try {
        await browser.close()
      } finally {
        if (accounts) {
          const result = await accounts.release({ outcome: 'dirty' })
          assert.equal(result.state, 'quarantined')
          console.log('Test sessions revoked. The pool quarantined the used account pair.')
        }
      }
    }
  } finally {
    server.off('exit', fail)
    if (server.connected) server.disconnect()
    await stopped
  }
  if (check) console.log('Account identity, sign-out and lease release passed.')
}

run().catch((error) => {
  const code = /^[A-Z_]{3,64}$/.test(error?.code) ? ' (' + error.code + ')' : ''
  console.error('Could not ' + stage + code)
  process.exitCode = 1
})
