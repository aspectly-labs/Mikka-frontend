import { afterEach, expect, it, vi } from 'vitest'
import { api, onSessionChanged, selectedWebServer, serverControls, serverLink, watchWorkspace } from './index'

const url = 'https://team.example.test/org/mikka'
const site = new URL('https://site.example.test/mikka/')
const remote = { url, name: 'Team', version: '1', signIn: null }
const user = { id: 'user1', email: 'one@example.test' }
const second = { id: 'user2', email: 'two@example.test' }

function install(state: 'active' | 'expired' | 'site') {
  const snapshot = {
    account: state === 'active' ? { server: url, user } : null,
    expiredServer: state === 'expired' ? url : null,
  }
  const directory = Object.assign(() => true, {
    getSnapshot: vi.fn(() => snapshot),
    getServers: () => [{ ...remote, accounts: [{ user }, { user: second }] }],
    signOut: vi.fn(),
    signInToServer: vi.fn(),
    switchServer: vi.fn(),
    disconnectServer: vi.fn(),
    addServer: vi.fn(async () => ({ status: 'ok', server: remote })),
    subscribe: vi.fn(),
    liveAllowed: vi.fn(() => false),
  })
  vi.stubGlobal('location', site)
  vi.stubGlobal('window', { clearTimeout, setTimeout })
  vi.stubGlobal('fetch', vi.fn())
  vi.stubGlobal(Symbol.for('mikka.web.server-transport'), directory)
  return directory
}
afterEach(() => vi.unstubAllGlobals())

it('keeps the server transport subscribed in a WebView without BroadcastChannel', async () => {
  const directory = install('site')
  vi.stubGlobal('BroadcastChannel', undefined)
  vi.resetModules()
  const session = await import('./desktop')
  const listener = vi.fn()
  const stop = vi.fn()
  directory.subscribe.mockReturnValue(stop)
  const unsubscribe = session.onSessionChanged(listener)
  expect(directory.subscribe).toHaveBeenCalledWith(listener)
  expect(session.cookieSessionChanged(user.id)).toBe(user.id)
  unsubscribe?.()
  expect(stop).toHaveBeenCalledOnce()
})

it.each(['active', 'expired'] as const)(
  'keeps %s remote accounts off the site logout route',
  async (state) => {
    const directory = install(state)
    expect(selectedWebServer()).toBe(url)
    expect(serverLink('/mikka/a/ID')).toBe(url + '/a/ID')
    await api.signOut()
    expect(directory.signOut).toHaveBeenCalledOnce()
    expect(fetch).not.toHaveBeenCalled()
    expect(directory.switchServer).not.toHaveBeenCalled()
  },
)

it('only clears site data after confirmed sign-out of the same session', async () => {
  const directory = install('site')
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ target: null }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
  await expect(api.signOut()).rejects.toMatchObject({ status: 503 })
  expect(directory.switchServer).not.toHaveBeenCalled()
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ target: null }))
    .mockImplementationOnce(async () => {
      directory.getSnapshot.mockReturnValue({ account: { server: url, user }, expiredServer: null })
      return Response.json({})
    })
  await api.signOut()
  expect(directory.switchServer).not.toHaveBeenCalled()
  directory.getSnapshot.mockReturnValue({ account: null, expiredServer: null })
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({}))
  await api.signOut()
  expect(directory.switchServer).toHaveBeenCalledWith(null)
})

const oidc = { target: { protocol: 'oidc', providerId: 'enterprise-oidc' } }
it('does not log out a different account while reading the site logout route', async () => {
  const directory = install('site')
  vi.mocked(fetch).mockImplementationOnce(async () => {
    directory.getSnapshot.mockReturnValue({ account: { server: url, user }, expiredServer: null })
    return Response.json(oidc)
  })
  await expect(api.signOut()).rejects.toMatchObject({ status: 409 })
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(directory.signOut).not.toHaveBeenCalled()
  expect(directory.switchServer).not.toHaveBeenCalled()
})

it.each(['not_supported', 'unavailable'])(
  'accepts only the site sign-in page for %s logout',
  async (upstream) => {
    const directory = install('site')
    const url = site.origin + '/mikka/sign-in'
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json(oidc))
      .mockResolvedValueOnce(Response.json({ localSessionRevoked: true, upstream, url }))
    await expect(api.signOut()).resolves.toEqual({ url })
    expect(directory.switchServer).toHaveBeenCalledWith(null)
  },
)

it.each([
  { localSessionRevoked: false, upstream: 'requested', url: 'https://idp.example.test/logout' },
  { localSessionRevoked: true, upstream: 'requested', url: 'http://idp.example.test/logout' },
  { localSessionRevoked: true, upstream: 'requested', url: 'https://user@idp.example.test/logout' },
  { localSessionRevoked: true, upstream: 'unavailable', url: 'https://idp.example.test/logout' },
])('refuses invalid OIDC response without another sign-out', async (result) => {
  const directory = install('site')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(oidc)).mockResolvedValueOnce(Response.json(result))
  await expect(api.signOut()).rejects.toThrow()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(directory.switchServer).not.toHaveBeenCalled()
})

it('selects only explicit remote users and opens a new login on probe or expiry', async () => {
  const directory = install('expired')
  const controls = serverControls()!
  const listener = vi.fn()
  onSessionChanged(listener)
  expect(directory.subscribe).toHaveBeenCalledWith(listener)
  const { current } = await controls.state()
  expect(current.users).toEqual([user, second])
  expect((await controls.probe(url)).status).toBe('ok')
  await controls.select(url)
  await api.remoteLogin()
  expect(directory.signInToServer).toHaveBeenCalledTimes(2)
  expect(directory.signInToServer).toHaveBeenCalledWith(url, true)
  expect(directory.switchServer).not.toHaveBeenCalled()
  await controls.select(url, second.id)
  expect(directory.switchServer).toHaveBeenCalledWith(url, second.id)
  await controls.disconnect(url)
  expect(directory.disconnectServer).toHaveBeenCalledWith(url)
})

it('checks the ticket against the selected server before opening the socket', async () => {
  const directory = install('active')
  const target = 'wss://other.example.test/mikka/live'
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ url: target, protocol: 'test', expiresAt: Date.now() + 60000 }),
  )
  vi.stubGlobal('WebSocket', vi.fn())
  const status = vi.fn()
  const stop = watchWorkspace(crypto.randomUUID(), vi.fn(), status)
  try {
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith('unavailable'))
    expect(directory.liveAllowed).toHaveBeenCalledWith(target)
    expect(WebSocket).not.toHaveBeenCalled()
  } finally {
    stop()
  }
})

it('keeps a different user from taking the selected account during refresh', async () => {
  install('active')
  const workspace = { id: crypto.randomUUID(), name: 'Team', kind: 'team' }
  const snapshot = (who: typeof user) =>
    Response.json({ currentAccountId: who.id, workspace, accounts: [{ ...who, choices: [workspace] }] })
  vi.mocked(fetch).mockResolvedValueOnce(snapshot(second)).mockResolvedValueOnce(snapshot(user))
  await expect(api.account()).rejects.toMatchObject({ code: 'web_connection_session_changed' })
  expect((await api.account())?.currentAccountId).toBe(user.id)
})

it('pins an expired server that no longer appears in the directory without a site request', async () => {
  const directory = install('expired')
  directory.getServers = () => []
  const { current, target, servers } = await serverControls()!.state()
  expect(current).toMatchObject({ url, cloud: false, accounts: 0 })
  expect(target).toEqual(current)
  expect(servers).toContainEqual(current)
  await expect(api.account()).resolves.toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  expect(directory.switchServer).not.toHaveBeenCalled()
})

it.each([200, 401])(
  'discards a late %i after a switch to the same user on a different server path',
  async (status) => {
    const directory = install('active')
    const workspace = { id: crypto.randomUUID(), name: 'Team', kind: 'team' }
    vi.mocked(fetch).mockImplementationOnce(async () => {
      directory.getSnapshot.mockReturnValue({ account: { server: url + '-two', user }, expiredServer: null })
      return Response.json(
        { currentAccountId: user.id, workspace, accounts: [{ ...user, choices: [workspace] }] },
        { status },
      )
    })
    await expect(api.account()).rejects.toMatchObject({ status: 409, code: 'web_connection_session_changed' })
    expect(fetch).toHaveBeenCalledOnce()
  },
)

it('keeps enrollment and links on the chosen installation, including its prefix', async () => {
  install('active')
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ version: 1, ok: true, result: { daemonPackageName: 'mikka' } }),
  )
  const commands = await api.daemonCommands(new AbortController().signal)
  expect(commands.slice(1)).toEqual([
    "mikka daemon login --server '" + url + "'",
    "mikka daemon --server '" + url + "'",
  ])
  expect(serverLink('/mikka/?view=thread')).toBe(url + '/?view=thread')
  expect(serverLink('/mikka/settings')).toBe(url + '/settings')
  expect(() => serverLink('//other.example.test/mikka')).toThrow()
  expect(() => serverLink('mailto:someone@example.test')).toThrow()
})

it('binds provider confirmations to the chosen server without reusing an incoming site intent', async () => {
  const token = 'ghi_' + 'a'.repeat(43)
  install('site')
  expect(api.githubReturn('?intent=' + token).token).toBe(token)
  expect(api.slackConnectUrl('sample')).toBe(
    '/mikka/api/integrations/slack/connect?intent=sample&settings=integrations',
  )
  install('active')
  expect(api.githubReturn('?intent=' + token)).toMatchObject({ token: null, hasIntent: true })
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ token }))
    .mockResolvedValueOnce(Response.json({ token: 'bad' }))
  expect(await api.githubHandoff('connect-key')).toBe(
    url + '/api/integrations/github/connect?intent=' + token,
  )
  expect(fetch).toHaveBeenCalledWith(
    '/mikka/api/integrations/github/connect/intent',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'Idempotency-Key': 'connect-key' }),
    }),
  )
  await expect(api.githubHandoff('retry-key')).rejects.toThrow()
  expect(api.slackConnectUrl('sample')).toBe(
    url + '/api/integrations/slack/connect?intent=sample&settings=integrations',
  )
})
