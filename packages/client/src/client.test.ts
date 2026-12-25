import { afterEach, describe, it, expect, vi } from 'vitest'
import { api, ApiError, describeError, isUpgradeRequired, reconcile, type Chat } from './index'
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

describe('Stripe client contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends X-Mikka-Api-Version on reads and Idempotency-Key reused across mutating retries', async () => {
    const calls: { url: string; headers: Record<string, string> }[] = []
    const threadId = crypto.randomUUID()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
        return Response.json({ version: 1, ok: true, result: { threadId, duplicate: false } })
      }),
    )
    const intentKey = crypto.randomUUID()
    const payload = {
      requestId: intentKey,
      expectedOwnerId: 'owner-1',
      expectedWorkspaceId: crypto.randomUUID(),
      message: 'fix bug',
    }
    await api.startThread(payload)
    await api.startThread(payload)
    expect(calls).toHaveLength(2)
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe(intentKey)
    expect(calls[1].headers['Idempotency-Key']).toBe(intentKey)

    const nextIntentKey = crypto.randomUUID()
    await api.startThread({ ...payload, requestId: nextIntentKey, message: 'edited bug' })
    expect(calls[2].headers['Idempotency-Key']).toBe(nextIntentKey)
    expect(calls[2].headers['Idempotency-Key']).not.toBe(intentKey)
  })

  it('extracts X-Request-Id onto ApiError for HTTP and RPC application failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'threadModelUnavailable' } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_test_123' },
          }),
      ),
    )
    let caught: unknown
    try {
      await api.setZone('UTC', 'idem-zone-1')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 400, code: 'threadModelUnavailable', requestId: 'req_test_123' })

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ version: 1, ok: true, result: { error: 'workspaceAccessDenied' } }), {
            status: 200,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_rpc_456' },
          }),
      ),
    )
    caught = undefined
    try {
      await api.setConversationOrganization(crypto.randomUUID(), 'pinned', true, 'idem-pin-1')
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({ status: 403, code: 'workspaceAccessDenied', requestId: 'req_rpc_456' })
  })

  it('detects HTTP 426 and upgrade-required error codes and fails closed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: 'hosted_api_upgrade_required' } }), {
            status: 426,
            headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'req_upgrade_426' },
          }),
      ),
    )
    let caught: unknown
    try {
      await api.account()
    } catch (error) {
      caught = error
    }
    expect(isUpgradeRequired(caught)).toBe(true)
    expect(caught).toMatchObject({
      status: 426,
      code: 'hosted_api_upgrade_required',
      requestId: 'req_upgrade_426',
    })
    expect(describeError(caught)).toBe('请刷新页面以更新客户端')
    expect(isUpgradeRequired(new ApiError(400, 'update_required'))).toBe(true)
    expect(isUpgradeRequired(new ApiError(500, 'internal'))).toBe(false)
  })

  it('parses structured Stripe RPC error envelopes and strictly validates organization responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              version: 1,
              ok: true,
              result: { error: { code: 'update_required', requestId: 'req_body_426' } },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      ),
    )
    let caught: unknown
    try {
      await api.setConversationOrganization(crypto.randomUUID(), 'pinned', true, 'idem-pin-2')
    } catch (error) {
      caught = error
    }
    expect(isUpgradeRequired(caught)).toBe(true)
    expect(caught).toMatchObject({ status: 426, code: 'update_required', requestId: 'req_body_426' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ version: 1, ok: true, result: { invalid: true } })),
    )
    await expect(
      api.setConversationOrganization(crypto.randomUUID(), 'pinned', true, 'idem-pin-3'),
    ).rejects.toThrow()

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ version: 1, ok: true, result: { archived: false, pinned: true } })),
    )
    await expect(
      api.setConversationOrganization(crypto.randomUUID(), 'pinned', true, 'idem-pin-4'),
    ).resolves.toEqual({ archived: false, pinned: true })
  })
})
