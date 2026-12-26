import { expect, test, type Page } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4182' })

const code = 'ABCD-EFGH'

async function device(page: Page) {
  const state = { session: 'original', reviews: 0, decisions: [] as string[], unexpected: [] as string[] }
  await page.route('**/mikka/api/**', (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === '/mikka/api/rpc' && req.postDataJSON().action === 'desktop.session') {
      const result = { user: { id: 'owner', email: 'owner@example.test' }, session: { id: state.session } }
      return route.fulfill({ json: { version: 1, ok: true, result } })
    }
    if (req.method() === 'GET' && url.pathname === '/mikka/api/auth/device') {
      expect(url.search).toBe('?user_code=' + code)
      state.reviews++
      return route.fulfill({
        json: {
          user_code: code,
          client_id: 'mikka-daemon',
          status: 'pending',
          device_name: 'build-box',
          device_platform: 'linux',
          device_arch: 'arm64',
          client_version: '0.9.1',
          expires_at: null,
        },
      })
    }
    if (
      req.method() === 'POST' &&
      ['/mikka/api/auth/device/approve', '/mikka/api/auth/device/deny'].includes(url.pathname)
    ) {
      expect(req.postDataJSON()).toEqual({ userCode: code })
      state.decisions.push(url.pathname)
      return route.fulfill({ json: { success: true } })
    }
    state.unexpected.push(url.pathname)
    return route.fulfill({ status: 404 })
  })
  return state
}

test('a link requires an explicit review, terminal match and separate approval', async ({ page }) => {
  const state = await device(page)
  await page.goto('/device?user_code=' + code)
  await expect(page.getByText('owner@example.test')).toBeVisible()
  await expect(page.getByText(code)).toBeVisible()
  expect(state.reviews).toBe(0)
  await page.getByRole('button', { name: '核对设备' }).click()
  await expect(page.getByText('build-box · Linux · daemon 0.9.1')).toBeVisible()
  expect(state.reviews).toBe(1)
  const allow = page.getByRole('button', { name: '允许' })
  await expect(allow).toBeDisabled()
  await page.getByRole('checkbox', { name: '终端里显示的也是这个验证码' }).check()
  await expect(allow).toBeEnabled()
  expect(state.decisions).toEqual([])
  await allow.click()
  await expect(page.getByRole('heading', { name: '已批准' })).toBeVisible()
  expect(state.decisions).toEqual(['/mikka/api/auth/device/approve'])
  expect(state.unexpected).toEqual([])
})

test('a linked device can be rejected without confirming a match', async ({ page }) => {
  const state = await device(page)
  await page.goto('/device?user_code=' + code)
  await page.getByRole('button', { name: '核对设备' }).click()
  await page.getByRole('button', { name: '拒绝' }).click()
  await expect(page.getByRole('heading', { name: '已拒绝' })).toBeVisible()
  expect(state.decisions).toEqual(['/mikka/api/auth/device/deny'])
  expect(state.unexpected).toEqual([])
})

test('a typed code cannot authorize after a browser session change', async ({ page }) => {
  const state = await device(page)
  await page.goto('/device')
  await page.getByRole('textbox', { name: '终端验证码' }).fill(code)
  await page.getByRole('button', { name: '继续' }).click()
  const allow = page.getByRole('button', { name: '允许' })
  await expect(allow).toBeEnabled()
  expect(state.decisions).toEqual([])
  state.session = 'replaced'
  await allow.click()
  await expect(page.getByRole('alert')).toContainText('请刷新页面')
  expect(state.decisions).toEqual([])
  expect(state.unexpected).toEqual([])
})
