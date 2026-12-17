import { describe, it, expect } from 'vitest'
import { describeError, reconcile, type Chat } from './index'
import { appendText, pendingTurn } from './stream'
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
it('keeps streamed text visible through a user echo and drops it after the matching reply', () => {
  const person = { ...previous.items[0], submissionId: 'turn' }
  const assistant = { ...previous.items[1], from: 'coordinator' as const, text: 'Hello!' }
  expect(pendingTurn([], 'turn', 'Hel')).toEqual({ items: [], showPerson: true, reply: 'Hel' })
  expect(pendingTurn([person], 'turn', 'Hel')).toEqual({ items: [person], showPerson: false, reply: 'Hel' })
  expect(pendingTurn([person, assistant], 'turn', 'Hello')).toEqual({
    items: [person, assistant],
    showPerson: false,
    reply: '',
  })
  expect(pendingTurn([person, previous.items[1], assistant], 'turn', 'Hello').reply).toBe('Hello')
})
it('shows a longer live prefix in the persisted row without altering the server snapshot', () => {
  const person = { ...previous.items[0], submissionId: 'turn' }
  const partial = { ...previous.items[1], from: 'coordinator' as const, text: 'Hel', tools: ['read'] }
  const snapshot = [person, partial]
  expect(pendingTurn(snapshot, 'turn', 'Hello')).toEqual({
    items: [person, { ...partial, text: 'Hello' }],
    showPerson: false,
    reply: '',
  })
  expect(partial.text).toBe('Hel')
  expect(pendingTurn(snapshot, 'turn', 'Other')).toEqual({
    items: snapshot,
    showPerson: false,
    reply: 'Other',
  })
})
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
it('describes a schema mismatch as a service version mismatch', () => {
  let error: unknown
  try {
    switcher.parse({})
  } catch (caught) {
    error = caught
  }
  expect(describeError(error)).toBe('服务版本不匹配，请刷新页面')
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
