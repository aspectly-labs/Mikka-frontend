import { afterEach, expect, it, vi } from 'vitest'
import { QueryObserver, type QueryFunctionContext } from '@tanstack/react-query'
import { api, ApiError } from '@mikka/client'
import { createSessionBoundary, createSessionClient, createSessionHistory } from './session'

afterEach(() => vi.unstubAllGlobals())

it('retires both directions across reloads without blocking new entries in reused history slots', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  const first = createSessionHistory(() => 'router-key')
  first.remember('back')
  first.remember('forward')
  const refreshed = createSessionHistory(() => 'router-key')
  expect(refreshed.expired('back')).toBeFalsy()
  refreshed.retire()
  const next = createSessionHistory(() => 'router-key')
  expect(next.expired('back')).toBe(true)
  expect(next.expired('forward')).toBe(true)
  expect(next.expired('new')).toBeFalsy()
  next.remember('new')
  expect(createSessionHistory(() => 'router-key').expired('new')).toBeFalsy()
})

it('checks a restored route against the first confirmed scope before exposing the thread', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  const previous = createSessionHistory(() => 'router-key')
  const changed = vi.fn()
  const scope = JSON.stringify(['https://team.test/a', 'alice', 'engineering'])
  const signal = new AbortController().signal
  await previous.enter(scope, signal, changed)
  previous.remember('router-key')
  expect(JSON.stringify([...data])).not.toMatch(/team\.test|alice|engineering/)
  await createSessionHistory(() => 'router-key').enter(scope, signal, changed)
  const restored = createSessionHistory(() => 'router-key')
  await expect(restored.enter('cancelled', AbortSignal.abort(), changed)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(changed).not.toHaveBeenCalled()
  await restored.enter(scope.replace('/a', '/b'), signal, changed)
  expect(changed).toHaveBeenCalledOnce()
})

it('keeps a fresh link and a confirmed workspace change while retiring earlier entries', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  const signal = new AbortController().signal
  const change = vi.fn()
  const previous = createSessionHistory(() => 'previous')
  previous.remember('previous')
  await previous.enter('a', signal, change)
  let key = 'link'
  const next = createSessionHistory(() => key)
  next.remember(key)
  await next.enter('b', signal, change)
  expect(next.expired('previous')).toBe(true)
  expect(next.expired('link')).toBeFalsy()
  key = 'confirmed'
  next.remember(key)
  await next.enter('c', signal, change)
  expect(next.expired('link')).toBe(true)
  expect(next.expired('confirmed')).toBeFalsy()
  expect(change).not.toHaveBeenCalled()
})

it('recognizes old router keys across an upgrade instead of replaying them as new links', async () => {
  const entries = [
    [0, { key: 'thread' }],
    [1, { key: 'prior', retired: true }],
  ]
  const slot = JSON.stringify(['prior scope', entries])
  vi.stubGlobal('sessionStorage', { getItem: () => slot, setItem: vi.fn() })
  const history = createSessionHistory(() => 'thread')
  const change = vi.fn()
  expect(history.expired('prior')).toBe(true)
  await history.enter('second', new AbortController().signal, change)
  expect(change).toHaveBeenCalledOnce()
})

it('does not promote an older visit while a new workspace is still being verified', async () => {
  const slot = JSON.stringify(['first', [['private', false]]])
  vi.stubGlobal('sessionStorage', { getItem: () => slot, setItem: vi.fn() })
  let key = 'new'
  const history = createSessionHistory(() => key)
  history.remember(key)
  const pending = history.enter('second', new AbortController().signal, history.retire)
  key = 'private'
  await pending
  expect(history.expired('private')).toBe(true)
  expect(history.expired('new')).toBe(true)
})

it('still retires in-memory entries when the browser blocks storage', () => {
  const blocked = () => {
    throw new DOMException('Storage blocked', 'SecurityError')
  }
  vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked })
  const history = createSessionHistory(() => 'router-key')
  history.remember('private')
  history.retire()
  expect(history.expired('private')).toBe(true)
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((accept, refuse) => {
    resolve = accept
    reject = refuse
  })
  return { promise, resolve, reject }
}

const account = { currentAccountId: 'first', workspace: { id: 'local' } }
const key = ['scope', 'thread', 'draft']

it('keeps a stale conversation idle on focus and refreshes it on invalidation', async () => {
  const client = createSessionClient()
  const read = vi.fn(async () => 'history')
  const observer = new QueryObserver(client, { queryKey: key, queryFn: read })
  const unsubscribe = observer.subscribe(vi.fn())
  await observer.refetch({ cancelRefetch: false })
  expect(observer.getCurrentResult().isStale).toBe(true)
  client.getQueryCache().onFocus()
  expect(read).toHaveBeenCalledOnce()
  await client.invalidateQueries({ queryKey: key })
  expect(read).toHaveBeenCalledTimes(2)
  unsubscribe()
})

it.each([
  ['thread 401', 'home'],
  ['account 401', 'home'],
  ['same workspace', 'private'],
  ['confirmed link', 'link'],
])('opens the correct destination after %s', async (step, destination) => {
  const first = { id: crypto.randomUUID(), name: 'First', kind: 'team' }
  const second = { ...first, id: crypto.randomUUID(), name: 'Second' }
  let active = first
  let expired = false
  const request = vi.fn(async () =>
    expired
      ? new Response(null, { status: 401 })
      : Response.json({
          currentAccountId: 'owner',
          workspace: active,
          accounts: [
            {
              id: 'owner',
              email: 'owner@example.test',
              choices: active === first ? [first, second] : [second],
            },
          ],
        }),
  )
  vi.stubGlobal('fetch', request)
  let route = 'private'
  const visits = createSessionHistory(() => route)
  const home = vi.fn(async () => {
    visits.retire()
    route = 'home'
  })
  const session = createSessionBoundary(home)
  const client = session.getSnapshot().client
  visits.remember('previous')
  visits.remember(route)
  const options = {
    queryKey: ['account'],
    staleTime: Infinity,
    queryFn: async ({ signal }: QueryFunctionContext) => {
      const current = await api.account(signal)
      if (current) await visits.enter(current.workspace.id, signal, session.change)
      signal.throwIfAborted()
      return current
    },
  }
  await client.fetchQuery(options)
  const observer = new QueryObserver(client, options)
  const unsubscribe = observer.subscribe(vi.fn())
  client.setQueryData(key, 'private draft')
  if (step === 'confirmed link') {
    route = 'link'
    visits.remember(route)
    request.mockResolvedValueOnce(
      Response.json({ version: 1, ok: true, result: { ok: true, data: { workspaceId: second.id } } }),
    )
    await api.switchWorkspace(second.id)
  } else {
    expired = true
    if (step === 'account 401') await observer.refetch()
    else
      await expect(
        client.fetchQuery({
          queryKey: ['thread'],
          queryFn: ({ signal }) => api.thread('private', undefined, signal),
        }),
      ).rejects.toMatchObject({ status: 401 })
    expect(client.getQueryData(['account'])).toBeNull()
    expect(client.getQueryData(key)).toBeUndefined()
    expired = false
  }
  // Both signedIn and a confirmed WorkspaceLink clear and reset the account query.
  await client.cancelQueries()
  client.setQueryData(['account'], null)
  if (step !== 'same workspace') active = second
  await client.resetQueries({ queryKey: ['account'] })
  unsubscribe()
  expect(route).toBe(destination)
  expect(home).toHaveBeenCalledTimes(destination === 'home' ? 1 : 0)
  expect(session.getSnapshot().client === client).toBe(destination !== 'home')
  expect(client.getQueryData(key)).toBeUndefined()
  if (destination !== 'home') expect(client.getQueryData(['account'])).toMatchObject({ workspace: active })
  expect(Boolean(visits.expired('private'))).toBe(active === second)
  expect(Boolean(visits.expired('previous'))).toBe(active === second)
  expect(visits.expired(route)).toBeFalsy()
})

it('rotates the cookie session after a 401 and a different login without a transport event', async () => {
  const home = deferred<void>()
  const navigate = vi.fn(() => home.promise)
  const boundary = createSessionBoundary(navigate)
  const first = boundary.getSnapshot().client
  first.setQueryData(['account'], null)
  first.setQueryData(['account'], account)
  expect(navigate).not.toHaveBeenCalled()
  first.setQueryData(key, 'private')
  const late = deferred<void>()
  const pending = first
    .getMutationCache()
    .build(first, {
      mutationFn: () => late.promise,
      onSuccess: () => {
        first.setQueryData(key, 'old response')
      },
    })
    .execute(undefined)
  await expect(
    first.fetchQuery({
      queryKey: ['private'],
      queryFn: async () => {
        throw new ApiError(401)
      },
    }),
  ).rejects.toThrow()
  expect(first.getQueryData(key)).toBeUndefined()
  expect(first.getQueryData(['account'])).toBeNull()
  first.setQueryData(['account'], null)
  first.setQueryData(['account'], { ...account, currentAccountId: 'second' })
  expect(navigate).toHaveBeenCalledOnce()
  expect(boundary.getSnapshot()).toMatchObject({ revision: 1, switching: true })
  home.resolve()
  await home.promise
  late.resolve()
  await pending
  const current = boundary.getSnapshot()
  expect(current.client).not.toBe(first)
  expect(current.client.getQueryData(key)).toBeUndefined()
})

it('keeps anonymous deep links, returning owners and deliberate workspace links in the same session', () => {
  const navigate = vi.fn()
  const client = createSessionClient(navigate)
  for (const workspace of ['local', 'local', 'team']) {
    client.setQueryData(['account'], null)
    client.setQueryData(['account'], { ...account, workspace: { id: workspace } })
  }
  expect(navigate).not.toHaveBeenCalled()
  client.setQueryData(['account'], { ...account, workspace: { id: 'other' } })
  expect(navigate).toHaveBeenCalledOnce()
})

it.each([null, { ...account, currentAccountId: 'second' }, { ...account, workspace: { id: 'other' } }])(
  'discards cached data when a refetch changes session to %j',
  async (next) => {
    const client = createSessionClient()
    client.setQueryData(['account'], account)
    client.setQueryData(key, 'private')
    client.getMutationCache().build(client, { mutationKey: key })
    await client.fetchQuery({ queryKey: ['account'], queryFn: async () => ({ ...account }) })
    expect(client.getQueryData(key)).toBe('private')
    await client.fetchQuery({ queryKey: ['account'], queryFn: async () => next })
    expect(client.getQueryData(['account'])).toEqual(next)
    expect(client.getQueryData(key)).toBeUndefined()
    expect(client.getMutationCache().getAll()).toHaveLength(0)
  },
)
it('also clears the active session on an unauthorized workspace response', async () => {
  const client = createSessionClient()
  client.setQueryData(['account'], account)
  client.setQueryData(key, 'private')
  await expect(
    client.fetchQuery({
      queryKey: key,
      queryFn: async () => {
        throw new ApiError(401)
      },
    }),
  ).rejects.toThrow()
  expect(client.getQueryData(['account'])).toBeNull()
  expect(client.getQueryData(key)).toBeUndefined()
})

it('rechecks the installation when an account refresh beats its session notification', async () => {
  let server = 'https://mikka.example.test/one/mikka'
  vi.stubGlobal(Symbol.for('mikka.web.server-transport'), {
    getSnapshot: () => ({ account: { server, user: { id: account.currentAccountId } } }),
  })
  const reset = vi.fn()
  const client = createSessionClient(reset)
  client.setQueryData(['account'], account)
  client.setQueryData(key, 'private')
  server = 'https://mikka.example.test/two/mikka'
  await client.fetchQuery({ queryKey: ['account'], queryFn: async () => account })
  expect(client.getQueryData(key)).toBeUndefined()
  expect(reset).toHaveBeenCalledOnce()
})

it('retires in-flight reads and late writes before routing a same-ID account on another server', async () => {
  let notify!: () => void
  const release = vi.fn()
  let version = 1
  vi.stubGlobal(Symbol.for('mikka.web.server-transport'), {
    getSnapshot: () => ({
      version,
      account: { server: 'https://mikka.example.test/' + version, user: { id: account.currentAccountId } },
    }),
    subscribe(listener: () => void) {
      notify = () => {
        version++
        listener()
      }
      return release
    },
  })
  const first = deferred<void>()
  const second = deferred<void>()
  const home = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const boundary = createSessionBoundary(home)
  const unsubscribe = boundary.subscribe(vi.fn())
  const original = boundary.getSnapshot().client
  original.setQueryData(['account'], account)
  original.setQueryData(key, 'private')
  const read = deferred<string>()
  let request!: AbortSignal
  const pending = original.fetchQuery({
    queryKey: ['pending'],
    queryFn: ({ signal }) => {
      request = signal
      return read.promise
    },
  })
  notify()
  expect(request.aborted).toBe(true)
  expect(original.getQueryCache().getAll()).toHaveLength(0)
  expect(boundary.getSnapshot().switching).toBe(true)
  notify()
  first.resolve()
  await first.promise
  expect(boundary.getSnapshot().switching).toBe(true)
  second.resolve()
  await second.promise
  const current = boundary.getSnapshot()
  expect(current.switching).toBe(false)
  expect(current.client).not.toBe(original)
  current.client.setQueryData(['account'], account)
  original.setQueryData(key, 'stale mutation callback')
  original.setQueryData(['account'], { ...account, currentAccountId: 'outdated' })
  expect(boundary.getSnapshot()).toBe(current)
  read.resolve('stale response')
  await expect(pending).rejects.toThrow()
  expect(current.client.getQueryData(key)).toBeUndefined()
  expect(current.client.getQueryData(['pending'])).toBeUndefined()
  expect(current.client.getQueryData(['account'])).toEqual(account)
  unsubscribe()
  expect(release).toHaveBeenCalledOnce()
})

it('ignores a rejected mutation belonging to an already-signed-out account', async () => {
  const client = createSessionClient()
  client.setQueryData(['account'], account)
  const delayed = deferred<void>()
  const mutation = client.getMutationCache().build(client, { mutationFn: () => delayed.promise })
  const pending = mutation.execute(undefined)
  client.setQueryData(['account'], null)
  const next = { ...account, currentAccountId: 'second' }
  client.setQueryData(['account'], next)
  delayed.reject(new ApiError(401))
  await expect(pending).rejects.toThrow()
  expect(client.getQueryData(['account'])).toEqual(next)
})
