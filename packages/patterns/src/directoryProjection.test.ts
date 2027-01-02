import { describe, expect, it } from 'vitest'
import { threadContexts } from './directoryProjection'

function shortLabels(...args: Parameters<typeof threadContexts>) {
  return [...threadContexts(...args).values()].map(({ short }) => short)
}

describe('threadContexts', () => {
  const first = { threadId: '10000000-0000-4000-8000-000000001234', title: 'Fix build', botId: 'a' }
  const second = { ...first, threadId: '20000000-0000-4000-8000-000000005678', botId: 'b' }
  const factories = [
    { id: 'a', name: 'Web' },
    { id: 'b', name: 'API' },
  ]

  it('only annotates visually identical titles and keeps raw names unchanged', () => {
    const labels = shortLabels(
      [first, { ...second, title: 'Fix  build ' }, { ...first, threadId: 'c', title: 'Deploy' }],
      factories,
    )
    expect(labels).toEqual(['Web', 'API'])
    expect(first.title).toBe('Fix build')
  })

  it('uses distinct task numbers when Factory names coincide', () => {
    expect(
      shortLabels(
        [
          { ...first, identifier: 'A-1' },
          { ...second, botId: 'a', identifier: 'A-2' },
        ],
        factories,
      ),
    ).toEqual(['A-1', 'A-2'])
  })

  it('skips context that would render with identical whitespace', () => {
    const rows = [
      { ...first, identifier: 'A-1' },
      { ...second, identifier: 'A-2' },
    ]
    expect(
      shortLabels(rows, [
        { id: 'a', name: 'Web App' },
        { id: 'b', name: 'Web  App' },
      ]),
    ).toEqual(['A-1', 'A-2'])
  })

  it('keeps the full Factory name while exposing the distinguishing text first', () => {
    const names = ['Infrastructure-frontend', 'Infrastructure-backend']
    const contexts = threadContexts(
      [first, second],
      factories.map(({ id }, index) => ({ id, name: names[index] })),
    )
    expect([...contexts.values()]).toEqual([
      { label: names[0], short: 'frontend' },
      { label: names[1], short: 'backend' },
    ])
  })

  it.each([
    ['基础设施', '甲', '乙'],
    ['Infrastructure-', 'frontend', '后端'],
    ['开发组', '前端基础设施', '后端基础设施'],
  ])('keeps the difference after %s visible on compact tabs', (prefix, a, b) => {
    const contexts = threadContexts([
      { ...first, identifier: prefix + a },
      { ...second, identifier: prefix + b },
    ])
    expect([...contexts.values()]).toEqual([
      { label: prefix + a, short: a },
      { label: prefix + b, short: b },
    ])
  })

  it('keeps a shared prefix compact when another Factory also has this title', () => {
    const names = ['Infrastructure-frontend', 'Infrastructure-backend', 'Mobile']
    const rows = [first, second, { ...first, botId: 'c', threadId: 'other' }]
    const contexts = threadContexts(
      rows,
      rows.map(({ botId }, index) => ({ id: botId, name: names[index] })),
    )
    expect([...contexts.values()].map(({ short }) => short)).toEqual(['frontend', 'backend', 'Mobile'])
  })

  it('uses the linked repository when a task number is unavailable', () => {
    const rows = [first, second].map((row, index) => ({
      ...row,
      pulls: [{ url: 'https://github.com/example/repo-' + index + '/pull/1', state: 'open' as const }],
    }))
    expect(shortLabels(rows)).toEqual(['repo-0', 'repo-1'])
  })

  it('keeps duplicate titles distinct without a Factory or when short IDs collide', () => {
    expect(shortLabels([first, second])).toEqual(['001234', '005678'])
    const sameSuffix = { ...second, threadId: second.threadId.slice(0, -6) + '001234' }
    expect(new Set(shortLabels([first, sameSuffix])).size).toBe(2)
  })
})
