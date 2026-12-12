import { describe, it, expect } from 'vitest'
import { reconcile, type Chat } from './index'
import { appendText } from './stream'
import { switcher } from './contracts'

const previous: Chat = {
  botId: 'a',
  working: true,
  enabled: true,
  error: null,
  artifacts: {},
  continuation: { after: 1, prefix: 'abc', cursor: 2 },
  items: [1, 2].map((position) => ({
    position,
    text: String(position),
    from: 'person' as const,
    tools: [],
    createdAt: '',
  })),
}
describe('durable history', () => {
  const tail = { ...previous, after: 1, baseCursor: 2, items: [{ ...previous.items[1], text: 'updated' }] }
  it('replaces the overlapping suffix without duplicating the last item', () => {
    expect(reconcile(previous, tail).items.map((item) => item.text)).toEqual(['1', 'updated'])
  })
  it('rejects a different bot or mismatched cursor', () => {
    expect(() => reconcile(previous, { ...tail, botId: 'b' })).toThrow()
    expect(() => reconcile(previous, { ...tail, baseCursor: 1 })).toThrow()
  })
  it('uses the complete server snapshot on invalidation', () => {
    expect(reconcile(previous, { ...previous, items: [] }).items).toEqual([])
  })
  it('drops withdrawn artifact metadata on an authoritative refresh', () => {
    const withArtifact = {
      ...previous,
      artifacts: { a: { id: 'a', title: 'report', kind: 'text', latestVersion: 1 } },
    }
    expect(reconcile(withArtifact, { ...tail, metadataRefresh: true }).artifacts).toEqual({})
  })
})
it('requires the logged-in identity to own the first workspace entry', () => {
  const workspace = { id: crypto.randomUUID(), name: 'Demo', kind: 'personal' }
  expect(
    switcher.safeParse({
      workspace,
      currentAccountId: 'a',
      accounts: [{ id: 'b', email: 'test@example.test', choices: [workspace] }],
    }).success,
  ).toBe(false)
})
it('keeps reasoning private and replaces text deltas with final content', () => {
  const parts = new Map<string, string>()
  const meta = { position: { line: 0, index: 0 }, at: '' }
  appendText(parts, {
    meta,
    type: 'content.delta',
    data: { partId: 'r', kind: 'reasoning', delta: 'private' },
  })
  appendText(parts, { meta, type: 'content.delta', data: { partId: 'r', delta: 'thought' } })
  appendText(parts, { meta, type: 'content.delta', data: { partId: 'p', kind: 'text', delta: 'Hello' } })
  appendText(parts, {
    meta,
    type: 'content.completed',
    data: { partId: 'p', kind: 'text', value: 'Hello!', phase: 'reply' },
  })
  expect([...parts.values()]).toEqual(['Hello!'])
})
