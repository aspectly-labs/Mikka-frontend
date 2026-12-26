import { afterEach, expect, it, vi } from 'vitest'
import { oauthConsent } from './oauth-consent'

const callback = 'http://127.0.0.1:45123/callback?channel=cli'
const query = new URLSearchParams({
  client_id: 'app',
  redirect_uri: callback,
  scope: 'mikka offline_access',
  response_type: 'code',
  state: 'request',
  exp: String(Math.ceil(Date.now() / 1000) + 600),
  sig: 'fixture+signature',
}).toString()
const identity = { session: { id: 'session' }, user: { id: 'user', email: 'owner@example.test' } }
const session = (result: typeof identity | null = identity) => Response.json(result)

function setup() {
  return vi
    .stubGlobal('fetch', vi.fn())
    .mocked(fetch)
    .mockResolvedValueOnce(Response.json({ client_id: 'app', client_name: 'Example' }))
}
afterEach(() => vi.unstubAllGlobals())

it.each([true, false])(
  'only sends an explicit decision for the signed request (accept=%s)',
  async (accept) => {
    const url = callback + '&state=request&' + (accept ? 'code=approval' : 'error=access_denied')
    const fetch = setup()
      .mockResolvedValueOnce(session())
      .mockResolvedValueOnce(Response.json({ redirect: true, url }))
    const consent = await oauthConsent(identity, query)
    expect(consent).toMatchObject({
      name: 'Example',
      scopes: ['mikka', 'offline_access'],
    })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0][0]).toBe('/mikka/api/auth/oauth2/public-client?client_id=app')
    expect(await consent.decide(accept)).toBe(url)
    expect(fetch.mock.calls[1][0]).toBe('/mikka/api/auth/get-session?disableCookieCache=true')
    const [path, options] = fetch.mock.calls[2]
    expect(path).toBe('/mikka/api/auth/oauth2/consent')
    expect(options?.method).toBe('POST')
    expect(JSON.parse(String(options?.body))).toEqual({ accept, oauth_query: query })
  },
)

it.each([
  null,
  { ...identity, session: { id: 'changed' } },
  { ...identity, user: { ...identity.user, id: 'other' } },
])('refuses a missing or changed session before posting a decision', async (current) => {
  const fetch = setup().mockResolvedValueOnce(session(current))
  const consent = await oauthConsent(identity, query)
  await expect(consent.decide(true)).rejects.toMatchObject({ status: 401 })
  expect(fetch).toHaveBeenCalledTimes(2)
})

it.each([
  'https://other.example/callback?channel=cli&state=request&code=x',
  callback + '&state=other&code=x',
  callback.replace('cli', 'other') + '&state=request&code=x',
  callback + '&state=request&error=access_denied',
])('refuses an unrelated authorization response %s', async (url) => {
  setup()
    .mockResolvedValueOnce(session())
    .mockResolvedValueOnce(Response.json({ redirect: true, url }))
  const consent = await oauthConsent(identity, query)
  await expect(consent.decide(true)).rejects.toMatchObject({ code: 'invalid_redirect' })
})

it('rejects ambiguous client and unsupported scopes before requesting the application metadata', async () => {
  const fetch = setup()
  await expect(oauthConsent(identity, query + '&client_id=other')).rejects.toThrow()
  await expect(oauthConsent(identity, query.replace('offline_access', 'unknown'))).rejects.toThrow()
  expect(fetch).not.toHaveBeenCalled()
})
