import { expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { watchWorkspace } from '@mikka/client'
import { useWorkspaceLiveSync } from './liveInvalidation'

vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useEffect: (mount: () => void) => mount(),
}))
vi.mock('@mikka/client', () => ({ watchWorkspace: vi.fn(() => vi.fn()) }))

it('only rechecks membership for a personal settings notice or a personal channel handshake', () => {
  const team = { id: crypto.randomUUID(), name: 'Team', kind: 'team' as const }
  const home = { id: crypto.randomUUID(), name: 'Personal', kind: 'personal' as const }
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const account = {
    currentAccountId: 'owner',
    workspace: team,
    accounts: [{ id: 'owner', email: 'owner@example.test', choices: [team, home] }],
  }
  useWorkspaceLiveSync('scope', account, client, vi.fn())
  const [, dispatch, status] = vi.mocked(watchWorkspace).mock.calls.find(([id]) => id === home.id)!
  status('connecting')
  expect(invalidate).not.toHaveBeenCalled()
  status('connected')
  dispatch([])
  expect(invalidate.mock.calls).toEqual([[{ queryKey: ['account'] }]])
  invalidate.mockClear()

  dispatch([
    { kind: 'workspace_settings', id: team.id },
    { kind: 'thread_list', id: home.id },
  ])
  expect(invalidate).not.toHaveBeenCalled()

  dispatch([{ kind: 'workspace_settings', id: home.id }])
  expect(invalidate.mock.calls).toEqual([[{ queryKey: ['account'] }]])
})
