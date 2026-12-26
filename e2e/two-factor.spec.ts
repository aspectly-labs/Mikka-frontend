import { expect, test } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4182' })

for (const method of ['totp', 'backup-code']) {
  test('login waits for ' + method + ' and the confirmed browser identity', async ({ page }) => {
    const user = { id: crypto.randomUUID(), email: 'member@example.test' }
    const initial = '/sign-in?next=%2Fsettings'
    const code = method === 'totp' ? '001234' : 'Ab3De-Fg4Hi'
    const unexpected: string[] = []
    const sessions: boolean[] = []
    let verified = false
    await page.route('**/settings', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<main>Settings</main>' }),
    )
    await page.route('**/mikka/api/**', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const path = request.method() + ' ' + url.pathname
      if (path === 'GET /mikka/api/auth/get-session') {
        expect(url.searchParams.get('disableCookieCache')).toBe('true')
        sessions.push(verified)
        return route.fulfill({ json: verified ? { user, session: { id: 'confirmed' } } : null })
      }
      if (path === 'GET /mikka/api/desktop/config')
        return route.fulfill({ json: { emailEnabled: true, githubEnabled: false, googleEnabled: false } })
      if (path === 'POST /mikka/api/auth/sign-in/email') {
        expect(sessions).toContain(false)
        expect(request.postDataJSON().email).toBe(user.email)
        return route.fulfill({ json: { twoFactorRedirect: true, twoFactorMethods: ['totp'] } })
      }
      if (path === 'POST /mikka/api/auth/two-factor/verify-totp' && request.postDataJSON().code === '000000')
        return route.fulfill({ status: 401, json: { code: 'INVALID_CODE' } })
      if (path === 'POST /mikka/api/auth/two-factor/verify-' + method) {
        expect(request.postDataJSON()).toEqual({ code })
        verified = true
        return route.fulfill({ json: { user, token: 'unused' } })
      }
      unexpected.push(path)
      return route.abort()
    })

    await page.goto(initial)
    await page.getByLabel('邮箱').fill(user.email)
    await page.getByRole('button', { name: '继续', exact: true }).click()
    await page.getByLabel('密码', { exact: true }).fill(crypto.randomUUID())
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByRole('heading', { name: '双重验证' })).toBeVisible()
    const submit = page.getByRole('button', { name: '验证并登录' })
    const authenticator = page.getByLabel('验证器中的 6 位验证码')
    await authenticator.fill('000000')
    await submit.click()
    await expect(page.getByRole('alert')).toContainText('验证码无效')
    await expect(page).toHaveURL(/\/sign-in\?/)
    await expect(authenticator).toHaveValue('')
    expect(verified).toBe(false)
    if (method === 'backup-code') {
      await page.getByRole('button', { name: '使用备用码' }).click()
      await page.getByLabel('一次性备用码').fill(code)
    } else await authenticator.fill(code)
    await submit.click()
    await expect(page).toHaveURL('/settings')
    expect(sessions.at(-1)).toBe(true)
    expect(unexpected).toEqual([])
  })
}
