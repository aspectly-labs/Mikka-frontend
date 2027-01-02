import { i18n } from '@mikka/i18n'
import type { Environment } from '@mikka/client'
import { QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: (ns: Parameters<typeof i18n.getFixedT>[1]) => ({
    t: i18n.getFixedT(i18n.language, ns),
    i18n,
  }),
}))

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === 'function' ? (initial as () => T)() : initial,
      vi.fn(),
    ],
  }
})

const harness = vi.hoisted(() => ({
  client: null as QueryClient | null,
  lastOptions: null as QueryObserverOptions | null,
  lastObserver: null as QueryObserver | null,
  envFetch: vi.fn<() => Promise<{ environments: Environment[] }>>(),
}))

vi.mock('@mikka/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@mikka/client')>()
  return {
    ...actual,
    api: {
      ...actual.api,
      environments: () => harness.envFetch(),
    },
  }
})

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: (options: QueryObserverOptions) => {
      harness.lastOptions = options
      const observer = new actual.QueryObserver(harness.client!, options)
      harness.lastObserver = observer
      return observer.trackResult(observer.getCurrentResult())
    },
    useMutation: () => ({
      isPending: false,
      error: null,
      mutate: vi.fn(),
      reset: vi.fn(),
    }),
  }
})

import { CreateResource } from './CreateResource'
import { environmentsQuery } from './useWorkspaceData'

const ENV_PROD: Environment = {
  id: '00000000-0000-4000-8000-000000000090',
  name: '生产构建环境',
  repositoryKeys: ['aspectly-labs/Mikka-frontend'],
}

const ENV_STAGING: Environment = {
  id: '00000000-0000-4000-8000-000000000099',
  name: '预发构建环境',
  repositoryKeys: ['aspectly-labs/Mikka-frontend'],
}

describe('CreateResource self-owned environments query', () => {
  it('owns an independent QueryObserver on the shared cache so settling an in-flight refresh notifies CreateResource without duplicate mount fetches', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    harness.client = client
    const payload = { environments: [ENV_PROD, ENV_STAGING] }
    let resolveRefetch: ((value: typeof payload) => void) | undefined
    let calls = 0
    harness.envFetch.mockImplementation(() => {
      calls += 1
      if (calls === 1) return Promise.resolve(payload)
      return new Promise<typeof payload>((resolve) => {
        resolveRefetch = resolve
      })
    })

    // Parent Workspace observer reads only error/data/refetch (never isFetching) before modal opens.
    const parent = new QueryObserver(client, environmentsQuery('scope', 'ws-1'))
    const stopParent = parent.subscribe(() => {})
    const parentResult = parent.trackResult(parent.getCurrentResult())
    void parentResult.error
    void parentResult.data
    void parentResult.refetch
    await parent.refetch()
    expect(calls).toBe(1)

    // In-flight background invalidation begins before New factory opens.
    const background = client.invalidateQueries({ queryKey: ['scope', 'environments'] })
    expect(calls).toBe(2)

    CreateResource({
      kind: 'bot',
      scope: 'scope',
      workspace: 'ws-1',
      close: vi.fn(),
      created: vi.fn(),
      done: vi.fn(),
    })

    expect(harness.lastOptions?.queryKey).toEqual(['scope', 'environments'])
    expect(harness.lastOptions?.enabled).toBe(true)
    expect(harness.lastOptions?.refetchOnMount).toBe(false)
    // Mounting CreateResource reuses the active in-flight query without firing a 3rd RPC.
    expect(calls).toBe(2)

    const modalObserver = harness.lastObserver!
    const fetchingEvents: boolean[] = []
    const stopModal = modalObserver.subscribe((result) => {
      fetchingEvents.push(result.isFetching)
    })
    expect(modalObserver.getCurrentResult().isFetching).toBe(true)

    resolveRefetch?.({ environments: [ENV_PROD, ENV_STAGING] })
    await background

    expect(modalObserver.getCurrentResult().isFetching).toBe(false)
    expect(fetchingEvents).toContain(false)

    stopModal()
    stopParent()
    client.clear()
  })

  it('disables environments query when creating a standalone workspace environment', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    harness.client = client
    harness.envFetch.mockClear()

    CreateResource({
      kind: 'environment',
      scope: 'scope',
      workspace: 'ws-1',
      close: vi.fn(),
      created: vi.fn(),
      done: vi.fn(),
    })

    expect(harness.lastOptions?.enabled).toBe(false)
    expect(harness.envFetch).not.toHaveBeenCalled()
    client.clear()
  })
})
