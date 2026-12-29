import { test, expect } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4182' })

for (const status of [401, 403, 404, 410])
  test('a thread share and its revocation never initialize a workspace · ' + status, async ({ page }) => {
    const path = '/threads/shared/mkt_' + 'x'.repeat(32)
    const requests = new Set<string>()
    let revoked = false
    await page.route('**/mikka/api/**', (route) => {
      const url = new URL(route.request().url())
      requests.add(route.request().method() + ' ' + url.pathname)
      if (revoked) return route.fulfill({ status, json: { error: 'shareNotFound' } })
      const createdAt = new Date().toISOString()
      return route.fulfill({
        json: {
          thread: {
            title: 'Review',
            messages: [
              {
                id: crypto.randomUUID(),
                createdAt,
                origin: 'owner',
                text: 'Check the release <img src="private">',
              },
            ],
            lastReply: '**Done**',
            lastReplyAt: createdAt,
          },
        },
      })
    })
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible()
    await expect(page.getByText('Check the release <img src="private">')).toBeVisible()
    const reply = page.getByRole('article').getByText('Done', { exact: true })
    await expect(reply).toBeVisible()
    await expect(reply).toHaveCSS('font-weight', '600')
    await expect(page.getByText('最近回复摘录')).toBeVisible()
    await expect(page.locator('img, textarea, form, input')).toHaveCount(0)

    revoked = true
    await page.reload()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('heading')).toHaveCount(0)
    expect([...requests]).toEqual(['GET /mikka/api' + path])
  })
