import { describe, expect, it } from 'vitest'
import { threadContexts } from './directoryProjection'

describe('threadContexts', () => {
  const first = { threadId: '10000000-0000-4000-8000-000000001234', title: 'Fix build', botId: 'a' }
  const second = { ...first, threadId: '20000000-0000-4000-8000-000000005678', botId: 'b' }
  const factories = [
    { id: 'a', name: 'Web' },
    { id: 'b', name: 'API' },
  ]

  it('only annotates visually identical titles and keeps raw names unchanged', () => {
    const contexts = threadContexts(
      [first, { ...second, title: 'Fix  build ' }, { ...first, threadId: 'c', title: 'Deploy' }],
      factories,
    )
    expect([...contexts.values()]).toEqual(['Web', 'API'])
    expect(first.title).toBe('Fix build')
  })

  it('uses distinct task numbers when Factory names coincide', () => {
    expect([
      ...threadContexts(
        [
          { ...first, identifier: 'A-1' },
          { ...second, botId: 'a', identifier: 'A-2' },
        ],
        factories,
      ).values(),
    ]).toEqual(['A-1', 'A-2'])
  })

  it('uses the linked repository when a task number is unavailable', () => {
    const rows = [first, second].map((row, index) => ({
      ...row,
      pulls: [{ url: 'https://github.com/example/repo-' + index + '/pull/1', state: 'open' as const }],
    }))
    expect([...threadContexts(rows).values()]).toEqual(['repo-0', 'repo-1'])
  })

  it('keeps duplicate titles distinct without a Factory or when short IDs collide', () => {
    expect([...threadContexts([first, second]).values()]).toEqual(['001234', '005678'])
    const sameSuffix = { ...second, threadId: second.threadId.slice(0, -6) + '001234' }
    expect(new Set(threadContexts([first, sameSuffix]).values()).size).toBe(2)
  })
})
