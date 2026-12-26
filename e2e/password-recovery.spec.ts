import { expect, test } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4182' })

test('recovery uses only the public auth endpoints and never logs in automatically', async ({ page }) => {
  const requests: unknown[] = []
  await page.route('**/mikka/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    requests.push([path, request.postDataJSON()])
    return path.endsWith('/request-password-reset')
      ? route.fulfill({ status: 202, json: { status: true, delivery: 'unconfirmed' } })
      : route.fulfill({ json: { status: true } })
  })

  await page.goto('/forgot-password')
  await page.getByLabel('邮箱').fill('user@example.test')
  await page.getByRole('button', { name: '申请重置链接' }).click()
  await expect(page.getByRole('status')).toContainText('请求已处理')
  await page.goto('/reset-password?token=sample')
  await expect(page.getByRole('heading', { name: '重置密码' })).toBeVisible()
  await expect(page).toHaveURL(/\/reset-password$/)
  await page.getByLabel(/^新密码/).fill('new password')
  await page.getByLabel('确认新密码').fill('other password')
  await page.getByRole('button', { name: '保存新密码' }).click()
  await expect(page.getByRole('alert')).toContainText('不一致')
  await page.getByLabel('确认新密码').fill('new password')
  await page.getByRole('button', { name: '保存新密码' }).click()
  await expect(page.getByRole('status')).toContainText('重新登录')
  await expect(page.getByRole('link', { name: '返回登录' })).toHaveAttribute('href', '/sign-in')
  expect(requests).toEqual([
    ['/mikka/api/auth/request-password-reset', { email: 'user@example.test' }],
    ['/mikka/api/auth/reset-password', { token: 'sample', newPassword: 'new password' }],
  ])
})

test('invalid or ambiguous links show no password form', async ({ page }) => {
  const requests: string[] = []
  await page.route('**/mikka/api/**', (route) => {
    requests.push(route.request().url())
    return route.abort()
  })
  for (const search of ['?error=INVALID_TOKEN', '?token=a&token=b', '?token=a&error=INVALID_TOKEN']) {
    await page.goto('/reset-password' + search)
    await expect(page.getByRole('alert')).toContainText('链接无效或已过期')
    await expect(page).toHaveURL(/\/reset-password$/)
    await expect(page.locator('input')).toHaveCount(0)
    await expect(page.getByRole('link', { name: '重新申请重置链接' })).toBeVisible()
  }
  await page.goto('/verify-email?error=INVALID_TOKEN')
  await expect(page.getByRole('alert')).toContainText('邮箱验证链接无效或已过期')
  await expect(page.getByRole('link', { name: '找回密码' })).toHaveAttribute('href', '/forgot-password')
  await expect(page.getByRole('link', { name: '返回登录' })).toHaveAttribute('href', '/sign-in')
  expect(requests).toEqual([])
})
