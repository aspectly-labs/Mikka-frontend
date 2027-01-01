import { expect, it, vi } from 'vitest'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { watchWorkspace } from '@mikka/client'
import { refreshWorkspaceQueries, useWorkspaceLiveSync } from './liveInvalidation'

vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useEffect: (mount: () => void) => mount(),
}))
vi.mock('@mikka/client', () => ({ watchWorkspace: vi.fn(() => vi.fn()) }))

it('rechecks membership on the personal channel and catches up devices after a reconnect', () => {
  const team = { id: crypto.randomUUID(), name: 'Team', kind: 'team' as const }
  const home = { id: crypto.randomUUID(), name: 'Personal', kind: 'personal' as const }
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const account = {
    currentAccountId: 'owner',
    workspace: team,
    accounts: [{ id: 'owner', email: 'owner@example.test', choices: [team, home] }],
  }
  const connection = vi.fn()
  useWorkspaceLiveSync('scope', account, client, connection)
  const [, , teamStatus] = vi.mocked(watchWorkspace).mock.calls.find(([id]) => id === team.id)!
  const [, dispatch, status] = vi.mocked(watchWorkspace).mock.calls.find(([id]) => id === home.id)!
  teamStatus('connected')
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

  const keys = ['chat', 'models', 'factoryWorkers', 'directory'].map((key) => ['scope', key])
  for (const key of keys) client.setQueryData(key, {})
  status('offline')
  status('connecting')
  expect(keys.every((key) => !client.getQueryState(key)?.isInvalidated)).toBe(true)
  status('connected')
  dispatch([])
  expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, true, true, false])
  expect(connection).toHaveBeenLastCalledWith('connected')
  status('unavailable')
  expect(connection).toHaveBeenLastCalledWith('unavailable')
  teamStatus('connected')
  expect(connection).toHaveBeenLastCalledWith('unavailable')
})

it.each(['threadModels', 'models', 'modelOrder', 'subscriptions', 'chat'])(
  'refreshes %s only inside the selected server, owner and workspace',
  async (source) => {
    const client = new QueryClient()
    const scope = JSON.stringify(['https://work.example.test', 'alex', 'workspace'])
    const keys = [
      scope,
      JSON.stringify(['https://other.example.test', 'alex', 'workspace']),
      JSON.stringify(['https://work.example.test', 'casey', 'workspace']),
      JSON.stringify(['https://work.example.test', 'alex', 'team']),
    ].map((owner) => [owner, source])
    for (const key of keys) client.setQueryData(key, { options: [] })
    await refreshWorkspaceQueries(client, scope, 'workspace', [{ kind: 'model_settings', id: 'team' }])
    expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([false, false, false, false])
    await refreshWorkspaceQueries(client, scope, 'workspace', [{ kind: 'model_settings', id: 'workspace' }])
    expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([true, false, false, false])
  },
)

it.each([
  ['integration_settings', ['github', 'githubIntent', 'linear']],
  ['workspace_settings', ['slack']],
] as const)(
  'refreshes the matching integrations only in the current workspace on %s',
  async (kind, expected) => {
    const client = new QueryClient()
    const keys = [
      ['scope', 'github'],
      ['scope', 'githubIntent', 'pending'],
      ['scope', 'slack'],
      ['scope', 'linear'],
      ['scope', 'directory'],
      ['scope', 'inbox'],
      ['other', 'github'],
      ['other', 'linear'],
    ]
    for (const key of keys) client.setQueryData(key, {})
    const refreshed = () => keys.filter((key) => client.getQueryState(key)?.isInvalidated)
    await refreshWorkspaceQueries(client, 'scope', 'workspace', [
      { kind, id: 'other' },
      { kind: 'device_list', id: 'workspace' },
      { kind: 'model_settings', id: 'workspace' },
    ])
    expect(refreshed()).toEqual([])
    await refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind, id: 'workspace' }])
    expect(refreshed().map(([, key]) => key)).toEqual(expected)
  },
)

it('refreshes linked Bot Chat dispatches without requiring another chat message', async () => {
  const client = new QueryClient()
  const key = ['scope', 'chat', 'bot-a']
  const other = ['scope', 'chat', 'bot-b']
  client.setQueryData(other, { sources: {}, artifacts: {} })
  for (const [kind, id] of [
    ['factory_issue', 'issue'],
    ['run', 'execution'],
    ['thread', 'thread'],
  ] as const) {
    client.setQueryData(key, {
      sources: { execution: { kind: 'run', issue: { id: 'issue' } }, thread: { kind: 'run' } },
      artifacts: {},
    })
    await refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind, id }])
    expect(client.getQueryState(key)?.isInvalidated).toBe(true)
    expect(client.getQueryState(other)?.isInvalidated).toBe(false)
  }
})

it('reads the streaming thread without repolling the sidebar and Factory panels for each chunk', async () => {
  const client = new QueryClient()
  const reads: string[] = []
  const watch = (key: string, id: string, data: object) => {
    const queryKey = ['scope', key, id]
    client.setQueryData(queryKey, data)
    return new QueryObserver(client, {
      queryKey,
      staleTime: Infinity,
      queryFn: async () => {
        reads.push(key)
        return data
      },
    }).subscribe(() => {})
  }
  const panels = ['factoryFlow', 'factoryActivity', 'factoryApproval', 'factoryQuestions']
  const stops = [
    watch('thread', 'conversation', { thread: { latestRunId: 'attempt' } }),
    watch('thread', 'other', { thread: { latestRunId: 'another' } }),
    watch('directory', 'all', { pages: [] }),
    watch('issueThreads', 'issue', {}),
    watch('taskPresentation', 'issue', {}),
    ...panels.map((key) => watch(key, 'task', {})),
  ]
  const send = (kind: string, id: string) =>
    refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind, id }])
  await send('thread', 'attempt')
  await send('thread', 'conversation')
  expect(reads.splice(0)).toEqual(['thread', 'thread'])
  await send('thread_list', 'workspace')
  expect(reads.splice(0)).toEqual(['directory', 'issueThreads'])
  await send('factory_task', 'task')
  expect(reads).toEqual(['directory', 'taskPresentation', ...panels])
  for (const stop of stops) stop()
  client.clear()
})

it('refreshes a mounted directory once per Factory batch, including tasks without issues, within the workspace', async () => {
  const client = new QueryClient()
  const key = ['scope', 'directory', { botId: 'bot-a', search: '', pullState: 'all' }]
  const other = ['other', 'directory', { botId: 'bot-a' }]
  const data = { pages: [{ items: [] }], pageParams: [null] }
  client.setQueryData(key, data)
  client.setQueryData(other, data)
  const queryFn = vi.fn(async () => data)
  const stop = new QueryObserver(client, { queryKey: key, queryFn, staleTime: Infinity }).subscribe(() => {})
  const task = { kind: 'factory_task', id: 'task' }
  const issue = { kind: 'factory_issue', id: 'issue' }
  for (const batch of [[task, issue], [task], [issue]]) {
    queryFn.mockClear()
    await refreshWorkspaceQueries(client, 'scope', 'workspace', batch)
    expect(queryFn).toHaveBeenCalledOnce()
    expect(client.getQueryState(other)?.isInvalidated).toBe(false)
  }
  queryFn.mockClear()
  await refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind: 'device_list', id: 'device' }])
  expect(queryFn).not.toHaveBeenCalled()
  stop()
  client.clear()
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

it('refreshes issue-less thread queries on matching factory_task events only', async () => {
  const client = new QueryClient()
  const key = ['scope', 'thread', 'thread-1']
  client.setQueryData(key, {
    thread: { id: 'thread-1', threadId: 'thread-1', issueId: null, factoryTaskId: 'task-1' },
  })
  const observer = client.getQueryCache().find({ queryKey: key })!
  const reset = vi.spyOn(client, 'resetQueries')
  await refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind: 'factory_task', id: 'task-other' }])
  expect(
    reset.mock.calls.some(([arg]) => typeof arg?.predicate === 'function' && arg.predicate(observer)),
  ).toBe(false)
  reset.mockClear()
  await refreshWorkspaceQueries(client, 'scope', 'workspace', [{ kind: 'factory_task', id: 'task-1' }])
  expect(
    reset.mock.calls.some(([arg]) => typeof arg?.predicate === 'function' && arg.predicate(observer)),
  ).toBe(true)
})
