import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '@mikka/client'
import { createSessionBoundary, createSessionClient, createSessionHistory } from './session'

afterEach(() => vi.unstubAllGlobals())

it('retires both directions across reloads without blocking new entries in reused history slots', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  const first = createSessionHistory()
  first.remember(1, 'back')
  first.remember(3, 'forward')
  const refreshed = createSessionHistory()
  expect(refreshed.expired(1, 'back')).toBeFalsy()
  refreshed.retire()
  const next = createSessionHistory()
  expect(next.expired(1, 'back')).toBe(true)
  expect(next.expired(3, 'forward')).toBe(true)
  expect(next.expired(3, 'new')).toBeFalsy()
  next.remember(3, 'new')
  expect(createSessionHistory().expired(3, 'new')).toBeFalsy()
})

it('checks a restored route against the first confirmed scope before exposing the thread', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: data.get.bind(data), setItem: data.set.bind(data) })
  const previous = createSessionHistory()
  const changed = vi.fn()
  const scope = JSON.stringify(['https://team.test/a', 'alice', 'engineering'])
  const signal = new AbortController().signal
  await previous.enter(scope, signal, changed)
  previous.remember(1, 'router-key')
  expect(JSON.stringify([...data])).not.toMatch(/team\.test|alice|engineering/)
  await createSessionHistory().enter(scope, signal, changed)
  const restored = createSessionHistory()
  await expect(restored.enter('cancelled', AbortSignal.abort(), changed)).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(changed).not.toHaveBeenCalled()
  await restored.enter(scope.replace('/a', '/b'), signal, changed)
  expect(changed).toHaveBeenCalledOnce()
})

it('still retires in-memory entries when the browser blocks storage', () => {
  const blocked = () => {
    throw new DOMException('Storage blocked', 'SecurityError')
  }
  vi.stubGlobal('sessionStorage', { getItem: blocked, setItem: blocked })
  const history = createSessionHistory()
  history.remember(1, 'private')
  history.retire()
  expect(history.expired(1, 'private')).toBe(true)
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
