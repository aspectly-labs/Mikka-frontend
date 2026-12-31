import { desktopLoginTarget } from './desktop'
import { afterEach, expect, it, vi } from 'vitest'
import {
  api,
  ApiError,
  browserLogin,
  localDeviceSetup,
  serverControls,
  openDesktopIntegration,
  serverLink,
  browserSignIn,
  watchWorkspace,
  onSessionChanged,
  onDesktopThreadClick,
  requireDesktopUpdate,
  updateDesktopTray,
} from './index'

const workspace = { id: crypto.randomUUID(), name: 'Example', kind: 'team' }
const owner = crypto.randomUUID()
const account = {
  currentAccountId: owner,
  workspace,
  accounts: [{ id: owner, email: 'test@example.test', choices: [workspace] }],
}

function install(host: unknown, protocol = 'mikka:') {
  vi.stubGlobal('location', { protocol, host: 'app' })
  vi.stubGlobal('window', { mikka: { bundled: host }, setTimeout, clearTimeout })
  return vi.stubGlobal('fetch', vi.fn()).mocked(fetch)
}
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('fails closed without a desktop preload, and ignores a bridge on ordinary web origins', async () => {
  const request = install(undefined)
  await expect(api.account()).rejects.toMatchObject({ status: 503 })
  expect(request).not.toHaveBeenCalled()
  const web = install({ session: () => null }, 'https:')
  web.mockResolvedValue(Response.json(account))
  expect(await api.account()).toEqual(account)
  expect(web).toHaveBeenCalledWith(
    '/mikka/api/workspace/switcher',
    expect.objectContaining({ credentials: 'same-origin' }),
  )
})

it('opens only the selected server’s integration settings or pending GitHub confirmation', async () => {
  const request = install({})
  const origin = 'https://team.example.test:9443'
  const openExternal = vi.fn<(url: string) => Promise<void>>().mockResolvedValue(undefined)
  vi.stubGlobal('window', { mikka: { app: { serverUrl: origin + '/mikka', openExternal } } })
  expect(serverLink('/mikka/a/ID')).toBe(origin + '/mikka/a/ID')
  expect(openExternal).not.toHaveBeenCalled()
  const intent = 'ghi_' + 'x'.repeat(43)
  await openDesktopIntegration('github', workspace.id, null)
  await openDesktopIntegration('slack', workspace.id, intent)
  await openDesktopIntegration('github', workspace.id, intent)
  await openDesktopIntegration('notion')
  expect(openExternal.mock.calls).toEqual([
    [origin + '/mikka/settings?section=integrations&app=github&workspace=' + workspace.id],
    [origin + '/mikka/settings?section=integrations&app=slack&workspace=' + workspace.id],
    [origin + '/mikka/?section=plugins&app=github&intent=' + intent],
    [origin + '/mikka/settings?section=integrations&app=notion'],
  ])
  openExternal.mockRejectedValueOnce(new Error('refused'))
  await expect(openDesktopIntegration('github', workspace.id, null)).rejects.toThrow('refused')
  expect(request).not.toHaveBeenCalled()
  vi.stubGlobal('location', { protocol: 'https:', host: 'app', origin: 'https://app' })
  expect(serverLink('/mikka/a/ID')).toBe('https://app/mikka/a/ID')
  expect(() => openDesktopIntegration('github', workspace.id, null)).toThrow(ApiError)
  expect(openExternal).toHaveBeenCalledTimes(5)
})

it('binds both daemon commands to the active server and rejects executable package settings', async () => {
  const request = install({})
  const serverUrl = 'https://team.example.test:9443/mikka'
  vi.stubGlobal('window', { mikka: { bundled: {}, app: { serverUrl } } })
  const commands = (daemonPackageName: string) => {
    request.mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { daemonPackageName } }))
    return api.daemonCommands(new AbortController().signal)
  }
  expect(await commands('@aspectlylabs/mikka')).toEqual([
    'npm install --global @aspectlylabs/mikka',
    `mikka daemon login --server '${serverUrl}'`,
    `mikka daemon --server '${serverUrl}'`,
  ])
  for (const name of ['--registry=other', 'mikka; echo unsafe', '$(unsafe)'])
    await expect(commands(name)).rejects.toThrow()
})

it('leaves the billing return URL to the selected server without disclosing login parameters', async () => {
  const request = install({})
  vi.stubGlobal('window', {
    mikka: { bundled: {}, app: { serverUrl: 'https://team.example.test:9443/mikka' } },
  })
  vi.stubGlobal('location', new URL('mikka://app/mikka/settings?intent=private&code=private#token'))
  request.mockResolvedValueOnce(Response.json({ url: 'https://billing.stripe.com/p/session' }))
  await api.billingSession(workspace.id, { action: 'portal' }, 'billing-key')
  expect(request.mock.calls[0][0]).toBe('/mikka/api/workspaces/' + workspace.id + '/billing')
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    action: 'portal',
    accountWorkspaceId: workspace.id,
  })
})

it.each([
  'https://checkout.stripe.com.example.test/pay',
  'https://billing.stripe.com/p/session',
  'http://checkout.stripe.com/pay',
])('rejects a checkout link outside the payment provider at %s', async (url) => {
  const request = install({})
  request.mockResolvedValueOnce(Response.json({ url }))
  await expect(api.billingSession(workspace.id, { action: 'topup', amount: 25 }, 'key')).rejects.toThrow()
})

it.each(['/invite/', '/mikka/invite/'])('identifies %s invitation paths on the selected server', (prefix) => {
  const token = 'a'.repeat(64)
  expect(browserLogin(prefix + token, '')).toMatchObject({
    kind: 'invite',
    path: '/invite/' + token,
    organization: false,
  })
  expect(browserLogin('https://other.example' + prefix + token, '')).toBeNull()
})

it('uses the same in-app thread target for queued and live desktop clicks and preserves pendingMenuCommand across StrictMode probe', async () => {
  const onClick = vi.fn<(visit: (href: string) => void) => () => void>().mockReturnValue(vi.fn())
  const first = 'thread:' + crypto.randomUUID()
  const next = 'thread:' + crypto.randomUUID()
  const consumePendingClick = vi.fn(async () => '/?view=' + encodeURIComponent(first))
  let pendingMenuCommand: unknown = { type: 'settings.open' }
  const menuListeners = new Set<(command: unknown) => void>()
  const stopMenuSpy = vi.fn()
  const onMenuCommand = vi.fn((listener: (command: unknown) => void) => {
    menuListeners.add(listener)
    if (pendingMenuCommand !== undefined) {
      const queued = pendingMenuCommand
      pendingMenuCommand = undefined
      listener(queued)
    }
    return () => {
      menuListeners.delete(listener)
      stopMenuSpy()
    }
  })
  vi.stubGlobal('window', {
    mikka: { app: { onMenuCommand }, notifications: { onClick, consumePendingClick } },
  })
  const open = vi.fn()
  const onCommand = vi.fn()
  vi.stubGlobal('location', { protocol: 'https:', host: 'app' })
  expect(onDesktopThreadClick(open, onCommand)).toBeUndefined()
  vi.stubGlobal('location', { protocol: 'mikka:', host: 'app' })
  // StrictMode probe mount immediately detaches before microtask; must NOT drain pendingMenuCommand.
  onDesktopThreadClick(open, onCommand)?.()
  const off = onDesktopThreadClick(open, onCommand)
  await Promise.resolve()
  await Promise.resolve()
  expect(onMenuCommand).toHaveBeenCalledTimes(1)
  expect(onCommand.mock.calls).toEqual([[{ type: 'settings.open' }]])
  const visit = onClick.mock.calls[1][0]
  visit('https://example.test/?view=' + next)
  visit('/?view=settings')
  visit('/?view=' + next)
  visit('/?view=inbox')
  visit('/?view=threads')
  visit('/?section=inbox')
  for (const listener of menuListeners) listener({ type: 'thread.new' })
  expect(open.mock.calls).toEqual([[first], [next], ['inbox'], ['threads']])
  expect(onCommand.mock.calls).toEqual([[{ type: 'settings.open' }], [{ type: 'thread.new' }]])
  expect(consumePendingClick).toHaveBeenCalledTimes(1)
  off?.()
  expect(onClick.mock.results[1].value).toHaveBeenCalled()
  expect(stopMenuSpy).toHaveBeenCalledTimes(1)
  open.mockClear()
  const stop = onDesktopThreadClick(open, onCommand)
  await Promise.resolve()
  stop?.()
  await Promise.resolve()
  expect(open).not.toHaveBeenCalled()
})

it('projects existing directory rows into the main tray without fetching or resolving legacy runs', async () => {
  const request = install({})
  const update = vi.fn()
  const rows = Array.from({ length: 7 }, () => ({
    title: 'x'.repeat(400),
    directoryId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    state: 'waiting' as const,
    workStatus: 'needs_you' as const,
    unread: false,
  }))
  const state = { waiting: 12000, rows, hasMore: false }
  expect(updateDesktopTray(state)).toBeUndefined()
  vi.stubGlobal('window', { mikka: { tray: { update } } })
  await updateDesktopTray(state)
  expect(update).toHaveBeenCalledWith({
    signedIn: true,
    waiting: 9999,
    hasMore: true,
    threads: rows
      .slice(0, 5)
      .map((row) => ({ title: 'x'.repeat(300), href: '/?view=thread%3A' + row.threadId })),
  })
  await updateDesktopTray()
  expect(update).toHaveBeenLastCalledWith({ signedIn: false, waiting: 0, threads: null, hasMore: false })
  expect(request).not.toHaveBeenCalled()
})

it('delegates authentication to main and verifies owner before using the switcher', async () => {
  const session = vi.fn().mockResolvedValue(null)
  const signInEmail = vi.fn().mockResolvedValue(null)
  const signOut = vi.fn()
  const unsubscribe = vi.fn()
  const request = install({ session, signInEmail, signOut, onSessionChanged: () => unsubscribe })
  expect(await api.account()).toBeNull()
  signInEmail.mockResolvedValueOnce({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' })
  await expect(api.authenticate('a@example.test', 'test')).rejects.toMatchObject({ status: 400 })
  session.mockResolvedValue({ user: { id: owner } })
  expect(await api.authenticate('a@example.test', 'test')).toBe(owner)
  expect(signInEmail).toHaveBeenCalledWith({ email: 'a@example.test', password: 'test' })
  await api.signOut()
  expect(signOut).toHaveBeenCalledOnce()
  onSessionChanged(vi.fn())?.()
  expect(unsubscribe).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(Response.json(account))
  expect(await api.account()).toEqual(account)
  session.mockResolvedValue({ user: { id: 'other' } })
  request.mockResolvedValueOnce(Response.json(account))
  await expect(api.account()).rejects.toMatchObject({ status: 409 })
})

it('keeps account selection and API credentials in the desktop protocol', async () => {
  const request = install({})
  request.mockResolvedValue(
    Response.json({ version: 1, ok: true, result: { ok: true, data: { workspaceId: workspace.id } } }),
  )
  const key = crypto.randomUUID()
  await api.switchWorkspace(workspace.id, owner, key)
  expect(request).toHaveBeenCalledWith(
    '/mikka/api/desktop/rpc',
    expect.objectContaining({
      credentials: 'omit',
      method: 'POST',
      headers: { 'X-Mikka-Api-Version': '1', 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({
        version: 1,
        action: 'workspace.switchWorkspace',
        args: [{ workspaceId: workspace.id, accountId: owner }],
      }),
    }),
  )
  request.mockResolvedValue(
    Response.json(
      { error: { code: 'denied' } },
      { status: 401, headers: { 'x-mikka-session-active': '1', 'x-request-id': 'ref' } },
    ),
  )
  await expect(api.bots(workspace.id)).rejects.toMatchObject({
    sessionActive: true,
    status: 401,
    requestId: 'ref',
  })
})

it('uses only the owned live handle and disposes the listener on scope change', async () => {
  vi.useFakeTimers()
  const handle = { id: 'local', expiresAt: Date.now() + 90000 }
  const stop = vi.fn()
  const live = {
    prepare: vi.fn(async () => handle),
    connect: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    send: vi.fn(async () => {}),
    onEvent: vi.fn((_listener: (event: unknown) => void) => stop),
  }
  const request = install({ live })
  const refresh = vi.fn()
  const release = watchWorkspace(workspace.id, refresh, vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  const event = live.onEvent.mock.calls[0][0]
  event({ id: 'other', type: 'open' })
  expect(refresh).not.toHaveBeenCalled()
  event({ id: 'local', type: 'open' })
  const payload = { kind: 'thread', id: crypto.randomUUID(), rev: 2 }
  event({ id: 'local', type: 'message', data: JSON.stringify(payload) })
  expect(refresh).toHaveBeenLastCalledWith([payload])
  await vi.advanceTimersByTimeAsync(30000)
  expect(live.send).toHaveBeenCalledWith('local', 'ping')
  release()
  expect(live.close).toHaveBeenCalledWith('local')
  expect(stop).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
})

it('starts reading streamed text immediately and finishes slow reads before taking the newest revision', async () => {
  vi.useFakeTimers()
  let emit: (event: unknown) => void
  install({
    live: {
      prepare: async () => ({ id: 'live', expiresAt: Date.now() + 90000 }),
      connect: async () => {},
      close: async () => {},
      send: async () => {},
      onEvent(listener: typeof emit) {
        emit = listener
        return () => {}
      },
    },
  })
  let complete!: () => void
  const initial = new Promise<void>((resolve) => {
    complete = resolve
  })
  const refresh = vi.fn(() => initial)
  const stop = watchWorkspace(workspace.id, refresh, vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  const id = crypto.randomUUID()
  const push = (rev: number) =>
    emit({ id: 'live', type: 'message', data: JSON.stringify({ kind: 'thread', id, rev }) })
  try {
    push(1)
    expect(refresh).toHaveBeenCalledWith([{ kind: 'thread', id, rev: 1 }])
    push(2)
    push(3)
    await vi.advanceTimersByTimeAsync(500)
    expect(refresh).toHaveBeenCalledTimes(1)
    complete()
    await vi.advanceTimersByTimeAsync(0)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(refresh).toHaveBeenLastCalledWith([{ kind: 'thread', id, rev: 3 }])
  } finally {
    stop()
  }
})

it('keeps the 30 second heartbeat across five minute live ticket renewals', async () => {
  vi.useFakeTimers()
  let emit: (event: unknown) => void
  let ticket = 0
  const beats: number[] = []
  const live = {
    prepare: async () => ({ id: String(++ticket), expiresAt: Date.now() + 300_000 }),
    onEvent(listener: typeof emit) {
      emit = listener
      return () => {}
    },
    connect: async (id: string) => emit({ id, type: 'open' }),
    close: vi.fn(async () => {}),
    async send(id: string) {
      expect(id).toBe(String(ticket))
      beats.push(Date.now())
      emit({ id, type: 'message', data: 'pong' })
    },
  }
  install({ live })
  const stop = watchWorkspace(workspace.id, vi.fn(), vi.fn())
  await vi.advanceTimersByTimeAsync(3_600_000)
  stop()
  expect(ticket).toBe(12)
  expect(live.close).toHaveBeenCalledTimes(12)
  // One second spent reconnecting at each renewal puts the 120th ping beyond the hour.
  expect(beats).toHaveLength(119)
  expect(beats.slice(1).every((time, i) => time - beats[i] >= 30_000)).toBe(true)
})

it('discards a prepared live handle if the owner changes before connection', async () => {
  const live = {
    prepare: vi.fn(async () => ({ id: 'old', expiresAt: Date.now() + 30000 })),
    close: vi.fn(async () => {}),
    connect: vi.fn(),
  }
  install({ live })
  const stop = watchWorkspace(workspace.id, vi.fn(), vi.fn())
  stop()
  await vi.waitFor(() => expect(live.close).toHaveBeenCalledWith('old'))
  expect(live.connect).not.toHaveBeenCalled()
})

it.each([401, 403] as const)(
  'revalidates the workspace after desktop live bridge denial (%i)',
  async (status) => {
    vi.useFakeTimers()
    const live = { prepare: vi.fn(async () => ({ status })), connect: vi.fn() }
    const request = install({ live })
    const refresh = vi.fn(),
      state = vi.fn()
    const stop = watchWorkspace(workspace.id, refresh, state)
    await vi.advanceTimersByTimeAsync(60_000)
    stop()
    expect(live.prepare).toHaveBeenCalledExactlyOnceWith(workspace.id)
    expect(live.connect).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    expect(state).toHaveBeenLastCalledWith('unavailable')
    expect(refresh).toHaveBeenCalledExactlyOnceWith([])
  },
)

it('preserves views on desktop null/transient live errors and ignores late denial after cleanup', async () => {
  vi.useFakeTimers()
  const refresh = vi.fn(),
    state = vi.fn()
  const nullLive = { prepare: vi.fn(async () => null) }
  install({ live: nullLive })
  const stopNull = watchWorkspace(workspace.id, refresh, state)
  await vi.advanceTimersByTimeAsync(60_000)
  stopNull()
  expect(state).toHaveBeenLastCalledWith('unavailable')
  expect(nullLive.prepare).toHaveBeenCalledTimes(1)

  const flakyLive = {
    prepare: vi.fn(async () => {
      throw new Error('fetch failed')
    }),
  }
  install({ live: flakyLive })
  const stopFlaky = watchWorkspace(workspace.id, refresh, state)
  await vi.advanceTimersByTimeAsync(1_000)
  stopFlaky()
  expect(state).toHaveBeenLastCalledWith('offline')
  expect(flakyLive.prepare).toHaveBeenCalledTimes(2)

  let settle!: (value: { status: 403 }) => void
  install({ live: { prepare: () => new Promise((resolve) => (settle = resolve)) } })
  state.mockClear()
  const stopDisposed = watchWorkspace(workspace.id, refresh, state)
  stopDisposed()
  settle({ status: 403 })
  await vi.advanceTimersByTimeAsync(0)
  expect(refresh).not.toHaveBeenCalled()
  expect(state).not.toHaveBeenCalledWith('unavailable')
})

it('rejects invalid, ambiguous or refused desktop returns', () => {
  const params = new URLSearchParams({
    desktop: '1',
    desktop_state: crypto.randomUUID(),
    desktop_callback: 'http://localhost:42100/auth/callback',
  })
  expect(browserLogin('/sign-in', '')).toEqual({ kind: 'login', path: '/' })
  for (const query of [
    params + '&oauth=failed',
    params + '&desktop=1',
    params + '&desktop_next=/&desktop_next=/settings',
  ]) {
    expect(browserLogin('/sign-in', query)).toEqual({ kind: 'invalid' })
  }
  for (const callback of [
    'https://example.org/auth/callback',
    'http://localhost:99999/auth/callback',
    'http://127.0.0.1:80/auth/callback',
    'http://127.0.0.1:1234/auth/callback?extra',
  ]) {
    params.set('desktop_callback', callback)
    expect(browserLogin('/sign-in', String(params))).toEqual({ kind: 'invalid' })
  }
})

it('opens registration through the main process without sending credentials to the API', async () => {
  const signIn = vi.fn(async () => {})
  const request = install({ signIn })
  await browserSignIn('sign-up', true)
  expect(signIn.mock.calls[0]).toStrictEqual([{ mode: 'sign-up', next: '/', addAccount: true }])
  await browserSignIn('sign-in', false, 'github')
  expect(signIn.mock.calls[1]).toStrictEqual([
    { mode: 'sign-in', next: '/', addAccount: false, provider: 'github' },
  ])
  await expect(api.authenticate('test@example.test', 'test', 'Name')).rejects.toMatchObject({ status: 400 })
  expect(request).not.toHaveBeenCalled()
})

it('resolves historical workspace addresses through the active session and switches by ID alone', async () => {
  const request = install(undefined, 'https:')
  const signal = new AbortController().signal
  request.mockResolvedValueOnce(
    Response.json({ version: 1, ok: true, result: { workspaceId: workspace.id, slug: 'current-name' } }),
  )
  const resolved = await api.workspaceLink('old-name', signal)
  expect(resolved).toEqual({ workspaceId: workspace.id })
  request.mockResolvedValueOnce(
    Response.json({ version: 1, ok: true, result: { ok: true, data: { workspaceId: workspace.id } } }),
  )
  await api.switchWorkspace(resolved!.workspaceId)
  expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { version: 1, action: 'desktop.workspaceLink', args: ['old-name'] },
    { version: 1, action: 'workspace.switchWorkspace', args: [workspace.id] },
  ])
  request.mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: null }))
  expect(await api.workspaceLink('removed', signal)).toBeNull()
  request.mockResolvedValueOnce(Response.json({}, { status: 401 }))
  await expect(api.workspaceLink('expired', signal)).rejects.toMatchObject({ status: 401 })
})

it('resumes signed OAuth requests only through the same-server authorize endpoint', () => {
  const request =
    '?sig=old&exp=1&client_id=client&state=abc&prompt=login&next=//invalid&ba_error=1&resource=x&resource=y'
  expect(browserLogin('/mikka/sign-in', request)).toEqual({
    kind: 'login',
    path: '/mikka/api/auth/oauth2/authorize?client_id=client&state=abc&resource=x&resource=y',
  })
  expect(browserLogin('/sign-in', request + '&client_id=other')).toEqual({ kind: 'invalid' })
  expect(browserLogin('/sign-up', request)).toEqual({ kind: 'login', path: '/' })
})

it.each(['image/png', 'image/jpeg', 'image/webp'])(
  'reads %s bytes through the bundled session',
  async (type) => {
    const request = install({})
    const controller = new AbortController()
    const bytes = new Uint8Array([0, 255, 128])
    request.mockResolvedValueOnce(new Response(bytes, { headers: { 'content-type': type } }))
    const image = await api.image(owner, 1, controller.signal)
    expect(image.type).toBe(type)
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes)
    expect(request).toHaveBeenCalledWith(
      '/mikka/api/mobile/chat/image?message=' + owner + '&index=1',
      expect.objectContaining({
        method: 'GET',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'X-Mikka-Api-Version': '1' },
      }),
    )
    controller.abort()
    expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
  },
)

it('refuses unexpected content types and preserves image error details', async () => {
  const request = install(undefined, 'https:')
  const signal = new AbortController().signal
  request.mockResolvedValueOnce(
    new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml', 'x-request-id': 'wrong-type' } }),
  )
  await expect(api.image(owner, 0, signal)).rejects.toMatchObject({ status: 502, requestId: 'wrong-type' })
  request.mockResolvedValueOnce(
    Response.json({ error: 'notFound' }, { status: 404, headers: { 'x-request-id': 'missing' } }),
  )
  await expect(api.image(owner, 0, signal)).rejects.toMatchObject({
    status: 404,
    code: 'notFound',
    requestId: 'missing',
  })
})

it.each([200, 401, 409, 426].flatMap((status) => ['rpc', 'image'].map((resource) => ({ status, resource }))))(
  'discards a $resource response completed after a workspace switch (HTTP $status)',
  async ({ status, resource }) => {
    const { request } = await import('./transport')
    let current = true
    let pending!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        pending = controller
      },
    })
    const response = new Response(body, { status })
    const check = vi.fn(() => current)
    vi.stubGlobal(Symbol.for('mikka.web.server-transport'), check)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
    const result =
      resource === 'rpc' ? request('rpc', { body: {} }) : api.image(owner, 0, new AbortController().signal)
    await vi.waitFor(() => expect(response.bodyUsed).toBe(true))
    current = false
    pending.enqueue(new TextEncoder().encode('{"ok":true}'))
    pending.close()
    await expect(result).rejects.toMatchObject({ code: 'web_connection_session_changed' })
    expect(check).toHaveBeenCalledWith(response)
  },
)

it('keeps registration proof out of password sign-in and the JSON body', async () => {
  const send = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ user: { id: owner } })))
  vi.stubGlobal('fetch', send)
  await api.authenticate('user@example.test', 'passphrase', 'Name', 'create', 'proof')
  await api.authenticate('user@example.test', 'passphrase', undefined, 'retry', 'proof')
  expect(send.mock.calls[0][1].headers['x-turnstile-token']).toBe('proof')
  expect(send.mock.calls[0][1].body).not.toContain('proof')
  expect(send.mock.calls[1][1].headers).not.toHaveProperty('x-turnstile-token')
})

it.each(['https:', 'mikka:'])('defers device setup to the Electron bridge on %s', async (protocol) => {
  const autoLocal = vi.fn(async () => null)
  install({}, protocol)
  expect(localDeviceSetup()).toBeUndefined()
  vi.stubGlobal('window', { mikka: { app: { runtime: 'electron' }, ssh: { autoLocal } } })
  await localDeviceSetup()?.()
  expect(autoLocal).toHaveBeenCalledExactlyOnceWith()
})

it.each(['', '/mikka'])('keeps API callbacks on the server from mount %s', (base) => {
  const callback = '/api/integrations/composio/callback'
  expect(browserLogin('/sign-in', '?next=' + callback, base)).toMatchObject({ path: '/mikka' + callback })
  expect(browserLogin('/sign-in', '?next=/settings', base)).toMatchObject({ path: base + '/settings' })
  expect(browserLogin('/sign-in', '?client_id=c&sig=proof', base)).toMatchObject({
    path: '/mikka/api/auth/oauth2/authorize?client_id=c',
  })
})

it.each(['', '/mikka'])('resumes only the issuing site’s Slack sign-in handoff from %s', (base) => {
  vi.stubGlobal(Symbol.for('mikka.web.server-transport'), {
    getSnapshot: () => ({ account: { server: 'https://other.example/mikka' } }),
  })
  const token = 'A_-'.repeat(14) + '0'
  const path = '/api/integrations/slack/connect?intent=' + token
  for (const next of [path, path + '&settings=connections', path + '&settings=integrations']) {
    const query = '?next=' + encodeURIComponent(next)
    expect(browserLogin('/sign-in', query, base)).toEqual({ kind: 'login', path: '/mikka' + next })
    expect(browserLogin('/sign-up', query, base)).toMatchObject({ path: base + '/' })
    expect(browserLogin('/sign-in', query + '&next=' + encodeURIComponent(next), base)).toMatchObject({
      path: base + '/',
    })
  }
  for (const next of [
    path.slice(0, -1),
    path + 'a',
    path + '&intent=' + token,
    path + '&settings=account',
    path + '&settings=connections&settings=integrations',
    path + '&next=/settings',
    path + '#other',
    '//other.example' + path,
    '/mikka' + path,
  ]) {
    expect(browserLogin('/sign-in', '?next=' + encodeURIComponent(next), base)).toMatchObject({
      path: base + '/',
    })
  }
})

it('uses discovery only for a different sign-in target, including the built-in site', async () => {
  const current = { url: 'https://cloud.example.test/mikka', cloud: true, name: null, signIn: null }
  const remote = {
    url: 'https://work.example.test:9443/mikka',
    cloud: false,
    name: 'Team',
    signIn: { google: false, github: true, email: false },
  }
  const state = vi.fn().mockResolvedValue({ current, target: current })
  const server = { state, probe: vi.fn() }
  install({ server }, 'https:')
  expect(serverControls()).toBeUndefined()
  const request = install({ server })
  expect(await desktopLoginTarget()).toEqual({ serverUrl: current.url })
  state.mockResolvedValue({ current, target: remote })
  expect(await desktopLoginTarget()).toEqual({
    serverUrl: remote.url,
    methods: { googleEnabled: false, githubEnabled: true, emailEnabled: false },
  })
  expect(server.probe).not.toHaveBeenCalled()
  state.mockResolvedValue({ current: remote, target: current })
  server.probe.mockResolvedValueOnce({ status: 'unreachable' })
  await expect(desktopLoginTarget()).rejects.toMatchObject({ status: 503 })
  server.probe.mockResolvedValueOnce({ status: 'ok', server: remote })
  await expect(desktopLoginTarget()).rejects.toMatchObject({ status: 503 })
  server.probe.mockResolvedValueOnce({
    status: 'ok',
    server: { ...current, signIn: { google: true, github: false, email: true } },
  })
  expect(await desktopLoginTarget()).toEqual({
    serverUrl: current.url,
    methods: { googleEnabled: true, githubEnabled: false, emailEnabled: true },
  })
  expect(server.probe).toHaveBeenCalledWith(current.url)
  expect(request).not.toHaveBeenCalled()
})

it('validates and forwards all DesktopMenuCommand variants and invokes app.requireUpdate only on desktop', async () => {
  const onMenuCommand = vi.fn<(run: (command: unknown) => void) => () => void>().mockReturnValue(vi.fn())
  const requireUpdate = vi.fn(async () => {})
  const notifications = {
    onClick: vi.fn().mockReturnValue(vi.fn()),
    consumePendingClick: vi.fn(async () => null),
  }
  vi.stubGlobal('location', { protocol: 'https:', host: 'app' })
  vi.stubGlobal('window', { mikka: { app: { onMenuCommand, requireUpdate }, notifications } })
  expect(requireDesktopUpdate()).toBeUndefined()
  expect(requireUpdate).not.toHaveBeenCalled()

  vi.stubGlobal('location', { protocol: 'mikka:', host: 'app' })
  await requireDesktopUpdate()
  expect(requireUpdate).toHaveBeenCalledOnce()

  const open = vi.fn()
  const onCommand = vi.fn()
  const off = onDesktopThreadClick(open, onCommand)
  await Promise.resolve()
  const emit = onMenuCommand.mock.calls[0][0]
  const validCommands = [
    { type: 'tab.new' },
    { type: 'tab.close' },
    { type: 'tab.closeOthers' },
    { type: 'tab.reopen' },
    { type: 'tab.copyUrl' },
    { type: 'tab.next' },
    { type: 'tab.previous' },
    { type: 'history.back' },
    { type: 'history.forward' },
    { type: 'settings.open' },
    { type: 'thread.new' },
    { type: 'computer.add' },
    { type: 'tab.select', index: 1 },
    { type: 'tab.select', index: 9 },
  ]
  for (const command of validCommands) emit(command)
  for (const invalid of [
    null,
    'tab.new',
    { type: 'unknown' },
    { type: 'tab.select', index: 0 },
    { type: 'tab.select', index: 10 },
    { type: 'tab.select', index: 1.5 },
  ])
    emit(invalid)
  expect(onCommand.mock.calls.map(([cmd]) => cmd)).toEqual(validCommands)
  expect(open).not.toHaveBeenCalled()
  off?.()
  emit({ type: 'tab.new' })
  expect(onCommand).toHaveBeenCalledTimes(validCommands.length)
})
