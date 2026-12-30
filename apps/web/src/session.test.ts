import { afterEach, expect, it, vi } from 'vitest'
import { ApiError } from '@mikka/client'
import { createSessionBoundary, createSessionClient } from './session'

afterEach(() => vi.unstubAllGlobals())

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
