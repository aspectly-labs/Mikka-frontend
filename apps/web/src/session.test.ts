import { expect, it } from 'vitest'
import { ApiError } from '@mikka/client'
import { createSessionClient } from './session'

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
