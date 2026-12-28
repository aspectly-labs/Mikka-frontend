import { expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { watchWorkspace } from '@mikka/client'
import { refreshWorkspaceQueries, useWorkspaceLiveSync } from './liveInvalidation'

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

it('invalidates factoryBlueprints on factory/run events and factoryWorkers on settings events', async () => {
  const workspace = crypto.randomUUID()
  const client = new QueryClient()
  client.setQueryData(['scope', 'factoryBlueprints', workspace], { version: 1 })
  client.setQueryData(['scope', 'factoryWorkers', workspace], { workers: [] })
  const invalidate = vi.spyOn(client, 'invalidateQueries')

  for (const kind of [
    'factory_task',
    'factory_issue',
    'run',
    'task_run_list',
    'issue_list',
    'pending_actions',
  ]) {
    invalidate.mockClear()
    await refreshWorkspaceQueries(client, 'scope', workspace, [{ kind, id: 'item-1' }])
    const bpInvalidated = invalidate.mock.calls.some(
      ([arg]) =>
        typeof arg?.predicate === 'function' &&
        arg.predicate(client.getQueryCache().find({ queryKey: ['scope', 'factoryBlueprints', workspace] })!),
    )
    expect(bpInvalidated, `expected factoryBlueprints invalidated on ${kind}`).toBe(true)
  }

  invalidate.mockClear()
  await refreshWorkspaceQueries(client, 'scope', workspace, [{ kind: 'workspace_settings', id: workspace }])
  const workersInvalidated = invalidate.mock.calls.some(
    ([arg]) =>
      typeof arg?.predicate === 'function' &&
      arg.predicate(client.getQueryCache().find({ queryKey: ['scope', 'factoryWorkers', workspace] })!),
  )
  expect(workersInvalidated).toBe(true)
})
