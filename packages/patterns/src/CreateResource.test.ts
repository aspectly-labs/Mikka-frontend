import { i18n } from '@mikka/i18n'
import type { Environment } from '@mikka/client'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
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

vi.mock('@tanstack/react-query', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useMutation: () => ({
      isPending: false,
      error: null,
      mutate: vi.fn(),
      reset: vi.fn(),
    }),
  }
})

import { CreateResource } from './controls'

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

describe('CreateResource query tracking', () => {
  it.each(['bot', 'environment'] as const)(
    'tracks environments.isFetching on mount for %s so settling a background refresh notifies subscribers',
    async (kind) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const payload = { environments: [ENV_PROD, ENV_STAGING] }
      let resolveRefetch: ((value: typeof payload) => void) | undefined
      let calls = 0
      const observer = new QueryObserver(client, {
        queryKey: ['scope', 'environments'],
        queryFn: () => {
          calls += 1
          if (calls === 1) return Promise.resolve(payload)
          return new Promise<typeof payload>((resolve) => {
            resolveRefetch = resolve
          })
        },
      })
      const fetchingEvents: boolean[] = []
      const stop = observer.subscribe((result) => {
        fetchingEvents.push(result.isFetching)
      })
      // Mimic Workspace only reading error/data/refetch before opening CreateResource.
      const initial = observer.trackResult(observer.getCurrentResult())
      void initial.error
      void initial.data
      void initial.refetch
      await observer.refetch()
      fetchingEvents.length = 0
      const background = client.invalidateQueries({ queryKey: ['scope', 'environments'] })
      expect(observer.getCurrentResult().isFetching).toBe(true)
      const tracked = observer.trackResult(observer.getCurrentResult())
      CreateResource({
        kind,
        workspace: 'ws-1',
        environments: tracked,
        close: vi.fn(),
        created: vi.fn(),
        done: vi.fn(),
      })
      resolveRefetch?.({ environments: [ENV_PROD, ENV_STAGING] })
      await background
      expect(observer.getCurrentResult().isFetching).toBe(false)
      expect(fetchingEvents).toContain(false)
      stop()
      client.clear()
    },
  )
})
