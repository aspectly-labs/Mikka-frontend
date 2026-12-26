import { test, expect } from '@playwright/test'

test.use({ baseURL: 'http://127.0.0.1:4182' })

for (const action of ['允许', '拒绝', '会话变更']) {
  test('OAuth consent requires an explicit choice in the same session · ' + action, async ({ page }) => {
    const callback = 'http://127.0.0.1:4182/client/callback'
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: 'example',
      redirect_uri: callback,
      scope: 'mikka offline_access',
      state: 'fixture',
      sig: 'fixture+signature',
      exp: String(Math.ceil(Date.now() / 1000) + 600),
    })
    const decisions: unknown[] = []
    let session = 'original'
    const accept = action === '允许'
    const target = callback + '?state=fixture&' + (accept ? 'code=approved' : 'error=access_denied')
    await page.route(callback + '**', (route) => route.fulfill({ body: 'Returned' }))
    await page.route('**/mikka/api/**', (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.pathname === '/mikka/api/rpc' && request.postDataJSON().action === 'desktop.session')
        return route.fulfill({
          json: {
            version: 1,
            ok: true,
            result: { user: { id: 'owner', email: 'owner@example.test' }, session: { id: session } },
          },
        })
      if (
        url.pathname === '/mikka/api/auth/oauth2/public-client' &&
        url.searchParams.get('client_id') === 'example'
      )
        return route.fulfill({ json: { client_id: 'example', client_name: '<b>Example Client</b>' } })
      if (url.pathname === '/mikka/api/auth/oauth2/consent' && request.method() === 'POST') {
        decisions.push(request.postDataJSON())
        return route.fulfill({ json: { redirect: true, url: target } })
      }
      throw new Error('Unexpected OAuth request to ' + url.pathname)
    })
    await page.goto('/oauth/consent?' + query)
    await expect(page.getByText('<b>Example Client</b>', { exact: true })).toBeVisible()
    await expect(page.getByText('owner@example.test', { exact: true })).toBeVisible()
    await expect(page.getByText(/离线/)).toBeVisible()
    await expect(page.getByText(/MCP/).first()).toBeVisible()
    await expect(page.getByText(new URL(callback).origin, { exact: true })).toBeVisible()
    expect(decisions).toEqual([])
    if (action === '会话变更') session = 'different'
    await page.getByRole('button', { name: action === '拒绝' ? '拒绝' : '允许', exact: true }).click()
    if (action === '会话变更') {
      await expect(page.getByRole('alert')).toBeVisible()
      expect(decisions).toEqual([])
      expect(new URL(page.url()).pathname).toBe('/oauth/consent')
    } else {
      await expect(page).toHaveURL(target)
      expect(decisions).toEqual([{ accept, oauth_query: query.toString() }])
    }
  })
}
