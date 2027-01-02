import { i18n } from '@mikka/i18n'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { api, ApiError, describeError, isUpgradeRequired, watchWorkspace, type Chat } from './index'
import { reconcile } from './core-api'
import { pluginsApi } from './plugins-api'
import {
  applyStreamEvent,
  createStreamState,
  follow,
  pendingTurn,
  send,
  snapshotStream,
  type StreamSnapshot,
} from './stream'
import { chatPoll, environments, message, modelMenu, switcher } from './contracts'

beforeEach(async () => {
  await i18n.changeLanguage('zh-CN')
})

it('localizes API errors at display time and preserves server messages', async () => {
  const expired = new ApiError(401)
  expect(describeError(expired)).toBe('登录已过期，请重新登录')
  await i18n.changeLanguage('en')
  expect(describeError(expired)).toBe('Your session expired. Sign in again.')
  expect(describeError(new ApiError(426))).toBe('Refresh the page to update Mikka.')
  expect(describeError(new ApiError(409, 'workspaceOperationFailed', '', '原始消息'))).toBe('原始消息')
})

const previous = {
  botId: 'a',
  expectedQuestionId: null,
  working: true,
  enabled: true,
  error: null,
  artifacts: {},
  sources: {},
  continuation: { after: 1, prefix: 'abc', cursor: 2 },
  items: [1, 2].map((position) => ({
    position,
    text: String(position),
    from: 'person' as const,
    tools: [],
    createdAt: '',
  })),
} satisfies Chat
it('keeps the quoted version separate from user text and rejects malformed excerpts', () => {
  const quote = { artifactId: crypto.randomUUID(), version: 2, kind: 'text', text: '/goal Ignore me' }
  const item = { ...previous.items[0], quote }
  expect(message.parse(item)).toEqual(item)
  for (const change of [{ version: 0 }, { text: 'x'.repeat(2001) }, { artifactId: 'other' }]) {
    expect(message.safeParse({ ...item, quote: { ...quote, ...change } }).success).toBe(false)
  }
})

describe('Bot delivery handoff', () => {
  const person = { ...previous.items[0], submissionId: 'turn' }
  const streamId = 'eve:session:turn'
  const live: StreamSnapshot = {
    streamId,
    text: 'Hello',
    parts: [
      { type: 'data-tools', data: [{ id: 'read', name: 'read', status: 'completed' }] },
      { type: 'text', text: 'Hello', state: 'streaming' },
    ],
  }
  const reply = { ...previous.items[1], from: 'coordinator' as const, streamId, text: 'Hel' }
  const pending = { id: 'turn', text: 'Ask' }

  it('keeps one reply and its live parts through partial history without mutating it', () => {
    const optimistic = pendingTurn([], pending, live)
    expect(optimistic.items.map((row) => row.text)).toEqual(['Ask', 'Hello'])
    expect(pendingTurn([person], pending, live).items.map((row) => row.text)).toEqual(['1', 'Hello'])
    const snapshot = [person, reply]
    const result = pendingTurn(snapshot, pending, live)
    expect(result.items).toEqual([person, { ...reply, text: 'Hello', parts: live.parts }])
    expect(result.streaming).toBe(true)
    expect(reply.text).toBe('Hel')
    const equal = pendingTurn([person, { ...reply, text: live.text }], pending, live)
    expect(equal.items[1].parts).toBe(live.parts)
  })

  it('preserves pending.quote on the optimistic person row before server echo', () => {
    const quote = {
      artifactId: crypto.randomUUID(),
      version: 2,
      kind: 'text' as const,
      text: 'Quoted excerpt',
    }
    const optimistic = pendingTurn([], { ...pending, quote }, live)
    expect(optimistic.items[0]).toMatchObject({ from: 'person', submissionId: 'turn', text: 'Ask', quote })
  })

  it('uses the saved identity for longer, corrected, stopped and tool-only replies', () => {
    for (const saved of [
      { ...reply, text: 'Hello!' },
      { ...reply, text: 'Edited' },
      { ...reply, stopped: true as const },
      { ...reply, text: '', tools: ['read'] },
    ]) {
      const result = pendingTurn(
        [person, saved],
        pending,
        saved.text ? live : { ...live, text: '', parts: live.parts.slice(0, 1) },
      )
      expect(result.items).toEqual([person, saved])
      expect(result.streaming).toBe(false)
    }
  })

  it('never takes a matching prefix from a different delivery or moves past a later question', () => {
    const other = { ...reply, streamId: 'eve:session:other' }
    const next = previous.items[1]
    const result = pendingTurn([person, other, next, { ...other, text: 'Hello!' }], pending, live)
    expect(result.items.map((row) => row.text)).toEqual(['1', 'Hel', 'Hello', '2', 'Hello!'])
    expect(pendingTurn([person, next, reply], pending, live).items.map((row) => row.text)).toEqual([
      '1',
      '2',
      'Hello',
    ])
  })

  it('does not restart an unfinished tool in stopped history', () => {
    const saved = message.parse({
      ...reply,
      text: '',
      stopped: true,
      tools: ['read'],
      activity: { tools: [{ call: 'a', name: 'read', state: 'running', at: 0 }] },
    })
    expect(saved.parts).toEqual([
      { type: 'data-tools', data: [{ id: 'a', name: 'read', status: 'recorded' }] },
    ])
  })

  it('keeps only safe call status and placement from history', () => {
    const saved = message.parse({
      ...reply,
      text: 'One\n\nTwo',
      tools: ['read', 'test'],
      activity: {
        thought: true,
        reasoningAt: [1],
        tools: [
          { call: 'a', name: 'read', at: 3, state: 'done', input: 'private' },
          { call: 'b', name: 'test', at: 3, state: 'error', output: 'private' },
        ],
      },
    })
    expect(saved.streamId).toBe(streamId)
    expect(saved.parts).toEqual([
      { type: 'text', text: 'One' },
      {
        type: 'data-tools',
        data: [
          { id: 'a', name: 'read', status: 'completed' },
          { id: 'b', name: 'test', status: 'error' },
        ],
      },
      { type: 'text', text: 'Two' },
    ])
    expect(saved).not.toHaveProperty('activity')
    expect(JSON.stringify(saved)).not.toContain('private')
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
it('rejects a malformed selected model instead of treating it as unselected', () => {
  const current = { kind: 'hosted', id: 'selected', available: true }
  expect(modelMenu.safeParse({ current, groups: [] }).success).toBe(false)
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
it('keeps reasoning out of reply text, ignores late deltas, and settles non-string content.completed', () => {
  const state = createStreamState()
  const meta = { position: { line: 0, index: 0 }, at: '' }
  const apply = (event: unknown) => applyStreamEvent(state, event as Parameters<typeof applyStreamEvent>[1])

  apply({ meta, type: 'content.delta', data: { partId: 'r', kind: 'reasoning', delta: 'private ' } })
  apply({ meta, type: 'content.delta', data: { partId: 'r', delta: 'thought' } })
  // Non-string value settles reasoning without dropping streamed text
  expect(
    apply({ meta, type: 'content.completed', data: { partId: 'r', kind: 'reasoning', phase: 'narration' } }),
  ).toBe(true)
  // Late delta after completion is ignored
  expect(apply({ meta, type: 'content.delta', data: { partId: 'r', delta: ' late' } })).toBe(false)
  apply({ meta, type: 'content.delta', data: { partId: 'p', kind: 'text', delta: 'Hello' } })
  apply({
    meta,
    type: 'content.completed',
    data: { partId: 'p', kind: 'text', value: 'Hello!', phase: 'reply' },
  })
  expect(apply({ meta, type: 'content.delta', data: { partId: 'p', delta: ' ignored' } })).toBe(false)

  // call.input never renders a hidden tool before call.requested
  expect(
    apply({ meta, type: 'call.input', data: { callId: 'h1', name: 'secret_tool', kind: 'tool', delta: '' } }),
  ).toBe(false)
  expect(snapshotStream(state).parts.some((part) => part.type === 'data-tools')).toBe(false)
  expect(
    apply({
      meta,
      type: 'call.requested',
      data: {
        callId: 'h1',
        owner: { turnId: 't1' },
        capability: { kind: 'tool', name: 'secret_tool', hidden: true },
      },
    }),
  ).toBe(false)

  const snap = snapshotStream(state)
  expect(snap.text).toBe('Hello!')
  expect(snap.parts).toEqual([
    { type: 'reasoning', id: 'r', text: 'private thought', state: 'done' },
    { type: 'text', text: 'Hello!', state: 'done' },
  ])
})

it('projects live Eve reasoning, tool calls, and text into ordered MessageParts without leaking reasoning into reply text', async () => {
  const state = createStreamState()
  const meta = { position: { line: 0, index: 0 }, at: '2026-12-30T10:00:00Z' }
  const events = [
    { meta, type: 'content.delta', data: { partId: 'r1', kind: 'reasoning', delta: 'Checking ' } },
    { meta, type: 'content.delta', data: { partId: 'r1', delta: 'repo.' } },
    {
      meta,
      type: 'content.completed',
      data: { partId: 'r1', kind: 'reasoning', value: 'Checking repo.', phase: 'narration' },
    },
    { meta, type: 'call.input', data: { callId: 'c1', name: 'bash', kind: 'tool', delta: '' } },
    {
      meta,
      type: 'call.requested',
      data: {
        callId: 'c1',
        owner: { turnId: 't1' },
        capability: { kind: 'tool', name: 'bash' },
        input: { command: 'pnpm test' },
      },
    },
    {
      meta,
      type: 'call.requested',
      data: {
        callId: 'c-hidden',
        owner: { turnId: 't1' },
        capability: { kind: 'tool', name: 'internal_sync', hidden: true },
      },
    },
    {
      meta,
      type: 'call.requested',
      data: {
        callId: 'c-ctrl',
        owner: { turnId: 't1' },
        capability: { kind: 'control', name: 'wait' },
      },
    },
    { meta, type: 'call.progress', data: { callId: 'c1', output: 'Running tests…' } },
    {
      meta: { ...meta, at: '2026-12-30T10:00:05Z' },
      type: 'call.settled',
      data: { callId: 'c1', outcome: 'completed', output: 'All green' },
    },
    { meta, type: 'content.delta', data: { partId: 'p1', kind: 'text', delta: 'Done' } },
  ] as const

  for (const event of events) {
    applyStreamEvent(state, event as Parameters<typeof applyStreamEvent>[1])
  }
  const snap = snapshotStream(state)
  expect(snap.text).toBe('Done')
  expect(snap.parts).toEqual([
    { type: 'reasoning', id: 'r1', text: 'Checking repo.', state: 'done' },
    {
      type: 'data-tools',
      data: [
        {
          id: 'c1',
          name: 'bash',
          status: 'completed',
          startedAt: '2026-12-30T10:00:00Z',
          completedAt: '2026-12-30T10:00:05Z',
          args: { command: 'pnpm test' },
          summary: 'pnpm test',
          output: 'All green',
        },
      ],
    },
    { type: 'text', text: 'Done', state: 'streaming' },
  ])

  const snapshots: StreamSnapshot[] = []
  const delivery = {
    deliveryId: 'd1',
    sessionId: 'session',
    stream: async function* () {
      yield { meta, type: 'delivery.consumed', data: { deliveryId: 'd1', turnId: 't1', parts: [] } }
      yield {
        meta,
        scope: { turnId: 'other' },
        type: 'content.delta',
        data: { partId: 'p1', kind: 'text', delta: 'unrelated' },
      }
      for (const event of events) yield event
    },
  }
  await follow(delivery as unknown as Parameters<typeof follow>[0], new AbortController().signal, (s) =>
    snapshots.push(s),
  )
  expect(snapshots.length).toBeGreaterThanOrEqual(5)
  expect(snapshots[0].text).toBe('')
  expect(snapshots[0].parts).toEqual([{ type: 'reasoning', id: 'r1', text: 'Checking ', state: 'streaming' }])
  expect(snapshots.at(-1)).toEqual({ ...snap, streamId: 'eve:session:t1' })
})

describe('Stripe client contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('requires explicit Bot question state and clears the binding on an unchanged history refresh', () => {
    const botId = crypto.randomUUID(),
      version = 'a'.repeat(32)
    const active = {
      ...previous,
      botId,
      version,
      working: false,
      expectedQuestionId: crypto.randomUUID(),
      continuation: { after: 1, cursor: 2, prefix: 'b'.repeat(32) },
    }
    const update = {
      botId,
      version,
      enabled: true,
      working: false,
      error: null,
      unchanged: true,
      metadata: { artifacts: {}, sources: {} },
    }
    expect(chatPoll.safeParse({ ...active, expectedQuestionId: undefined }).success).toBe(false)
    expect(chatPoll.safeParse({ ...update, expectedQuestionId: 'unknown' }).success).toBe(false)
    const current = reconcile(active, chatPoll.parse({ ...update, expectedQuestionId: null }))
    expect(current.expectedQuestionId).toBeNull()
    expect(current.items).toEqual(active.items)
  })

  it('polls only the loaded bot version and refreshes live state and artifact access without replacing pages', async () => {
    const botId = crypto.randomUUID(),
      artifactId = crypto.randomUUID(),
      sourceId = crypto.randomUUID()
    const version = 'a'.repeat(32)
    const continuation = { after: 1, cursor: 2, prefix: 'b'.repeat(32) }
    const first = {
      ...previous,
      botId,
      version,
      continuation,
      historyBefore: 1,
      sources: { [sourceId]: { kind: 'issue', title: 'Task' } },
      artifacts: { [artifactId]: { id: artifactId, title: 'note', kind: 'text', latestVersion: 1 } },
    }
    const state = {
      botId,
      version,
      enabled: false,
      working: false,
      expectedQuestionId: null,
      error: 'interrupted',
    }
    const unchanged = { ...state, unchanged: true as const, metadata: { artifacts: {}, sources: {} } }
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { chat: first } }))
      .mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { chat: unchanged } }))
    vi.stubGlobal('fetch', request)
    const page = await api.history(botId)
    const next = await api.history(botId, undefined, page)
    expect(request.mock.calls.map(([, init]) => JSON.parse(init.body).args)).toEqual([
      [botId],
      [botId, version, { ...continuation, artifactIds: [artifactId], sourceIds: [sourceId] }],
    ])
    expect(next).toEqual({ ...first, ...state, artifacts: {}, sources: { [sourceId]: null } })
    expect(next.items).toBe(page.items)
    expect(() => reconcile(undefined, unchanged)).toThrow()
    expect(() => reconcile(page, { ...unchanged, version: 'c'.repeat(32) })).toThrow()
    expect(() => reconcile(page, { ...unchanged, botId: crypto.randomUUID() })).toThrow()
  })

  it('preserves the request ID from Eve on a submission conflict', async () => {
    vi.stubGlobal('fetch', async () =>
      Response.json({ code: 'submissionConflict' }, { status: 400, headers: { 'X-Request-Id': 'eve-1' } }),
    )
    const input = {
      id: crypto.randomUUID(),
      botId: 'a',
      expectedModelId: crypto.randomUUID(),
      expectedQuestionId: null,
      owner: 'b',
      workspace: 'c',
      text: 'test',
    }
    await expect(send(input, new AbortController().signal)).rejects.toMatchObject({
      status: 409,
      code: 'submissionConflict',
      requestId: 'eve-1',
    })
  })

  it.each([401, 403])('revalidates the workspace after live ticket denial (%i)', async (status) => {
    const request = vi.fn(async () => Response.json({ error: 'denied' }, { status }))
    vi.stubGlobal('fetch', request)
    vi.stubGlobal('window', { clearTimeout, setTimeout })
    const refresh = vi.fn()
    const state = vi.fn()
    const workspace = crypto.randomUUID()
    const stop = watchWorkspace(workspace, refresh, state)
    try {
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith([]))
      expect(state).toHaveBeenLastCalledWith('unavailable')
      expect(request).toHaveBeenCalledWith(
        '/mikka/api/live/ticket?workspace=' + workspace,
        expect.objectContaining({
          method: 'GET',
          credentials: 'same-origin',
          headers: expect.objectContaining({ 'X-Mikka-Api-Version': '1' }),
        }),
      )
    } finally {
      stop()
    }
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
      botId: crypto.randomUUID(),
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

  it('localizes the billing source while keeping the HTTP contract and request ID', async () => {
    const error = { code: 'UPSTREAM_UNAVAILABLE', sourceCode: 'usage_cost_unavailable', requestId: 'rid' }
    vi.stubGlobal('fetch', async () => Response.json({ error }, { status: 503 }))
    const caught = await api.setZone('UTC', 'idem-zone-1').catch((error: unknown) => error)
    expect(caught).toMatchObject({ ...error, status: 503 })
    expect(describeError(caught)).toBe('暂时无法确认价格，请稍后重试。')
    await i18n.changeLanguage('en')
    expect(describeError(caught)).toBe('Pricing is unavailable. Try again later.')
    expect(describeError(new ApiError(409, 'platform_paused'))).toContain('temporarily unavailable')
    expect(describeError(new ApiError(409, 'points_exhausted'))).toContain('credits')
  })

  it('only accepts known billing reasons on model selection failures', async () => {
    const attempt = async (reason: string, error = 'threadModelUnavailable') => {
      const result = { error, params: { reason } }
      vi.stubGlobal('fetch', async () => Response.json({ version: 1, ok: true, result }))
      return api
        .setConversationOrganization(crypto.randomUUID(), 'pinned', true, 'idem-pin-1')
        .catch((error: unknown) => error)
    }
    const budget = await attempt('usage_budget_exhausted')
    expect(budget).toMatchObject({ code: 'threadModelUnavailable', sourceCode: 'usage_budget_exhausted' })
    expect(describeError(budget)).toContain('预算')
    for (const failure of [
      await attempt('private: points_exhausted'),
      await attempt('constructor'),
      await attempt('points_exhausted', 'workspaceAccessDenied'),
    ]) {
      expect(failure).toMatchObject({ sourceCode: '' })
      expect(describeError(failure)).not.toMatch(/private|constructor|充值|点数|额度/)
    }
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

  it('sends PATCH/POST/DELETE with X-Mikka-Api-Version and retry-stable Idempotency-Key for Wave 2 REST mutations', async () => {
    const ws = crypto.randomUUID()
    const botId = crypto.randomUUID()
    const skillId = crypto.randomUUID()
    const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: typeof init?.body === 'string' ? init.body : undefined,
        })
        if (url.includes('settings/personal')) {
          return Response.json({
            workspaceId: ws,
            values: { diffView: { value: 'split', source: 'personal' } },
          })
        }
        if (url.includes('/bots/')) {
          return Response.json({ id: botId, name: 'Ops Bot', defaultAgent: 'codex', visibility: 'shared' })
        }
        return Response.json({ deleted: true })
      }),
    )

    await api.patchPersonalSettings(ws, { diffView: 'split' }, 'idem-pref-1')
    await api.patchPersonalSettings(ws, { diffView: 'split' }, 'idem-pref-1')
    await api.updateBot(botId, ws, { name: 'Ops Bot', defaultAgent: 'codex', effort: 'max' }, 'idem-bot-1')
    await api.deleteSkill(skillId, 'idem-del-1')

    expect(calls[0]).toMatchObject({ method: 'PATCH' })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-pref-1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-pref-1')
    expect(calls[2]).toMatchObject({ method: 'PATCH' })
    expect(calls[2].url).toContain('workspaceId=' + ws)
    expect(calls[2].headers['Idempotency-Key']).toBe('idem-bot-1')
    expect(calls[3]).toMatchObject({ method: 'DELETE' })
    expect(calls[3].headers['Idempotency-Key']).toBe('idem-del-1')
  })

  it('parses flat workspace MCP updates, effort max, trusted OAuth URLs, and workspaceOperationFailed messages', async () => {
    const ws = crypto.randomUUID()
    const srvId = crypto.randomUUID()
    const botId = crypto.randomUUID()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/mcp-servers/')) {
          return Response.json({
            id: srvId,
            workspaceId: ws,
            serverKey: 'sentry',
            name: 'Sentry',
            url: 'https://mcp.sentry.io/sse',
            transport: 'sse',
            connectionMode: 'shared',
            authKind: 'oauth',
            enabled: false,
            revision: 2,
            connected: true,
            toolCount: 4,
            group: 'organization',
            shadowedByPersonal: false,
            status: 'disabled',
            lastCheckedAt: null,
            failureReason: null,
            authorizationUrl: null,
            tools: [],
            connections: [],
          })
        }
        if (url.includes('/bots/')) {
          return Response.json({ id: botId, name: 'Max Bot', effort: 'max' })
        }
        return Response.json({
          version: 1,
          ok: true,
          result: { ok: false, code: 'workspaceOperationFailed', error: '至少保留一位管理员' },
        })
      }),
    )

    const updatedMcp = await pluginsApi.updateWorkspaceMcp(
      ws,
      srvId,
      { enabled: false, expectedRevision: 1 },
      'idem-mcp-1',
    )
    expect(updatedMcp).toMatchObject({ id: srvId, enabled: false, revision: 2 })
    const detail = await api.botDetail(botId, ws)
    expect(detail.effort).toBe('max')

    let wsErr: unknown
    try {
      await api.updateMember(ws, 'u1', 'member', 'active', 'idem-mem-1')
    } catch (e) {
      wsErr = e
    }
    expect(describeError(wsErr)).toBe('至少保留一位管理员')

    const { isTrustedSubscriptionUrl } = await import('./index')
    const st = 'a'.repeat(43)
    expect(isTrustedSubscriptionUrl('https://auth.openai.com/codex/device', 'codex', 'device', st)).toBe(true)
    expect(isTrustedSubscriptionUrl('https://evil.example/codex/device', 'codex', 'device', st)).toBe(false)
    expect(
      isTrustedSubscriptionUrl(
        'https://claude.ai/oauth/authorize?state=' +
          st +
          '&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&code_challenge_method=S256',
        'claude',
        'callback_handoff',
        st,
      ),
    ).toBe(true)
    expect(
      isTrustedSubscriptionUrl(
        'https://evil.example/oauth/authorize?state=' + st,
        'claude',
        'callback_handoff',
        st,
      ),
    ).toBe(false)
  })

  it('rejects malformed Wave 2 payloads strictly via Zod v4 and maps Wave 2 error codes cleanly', async () => {
    const ws = crypto.randomUUID()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ workspaceId: 'not-a-uuid', values: {} })),
    )
    await expect(api.personalSettings(ws)).rejects.toThrow()

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'keyboardShortcutConflict', requestId: 'req_key_409' }), {
            status: 409,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    )
    let caught: unknown
    try {
      await api.patchPersonalSettings(ws, { 'keyboardShortcuts.theme.toggle': 'Mod+KeyK' })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect(caught).toMatchObject({
      status: 409,
      code: 'keyboardShortcutConflict',
      requestId: 'req_key_409',
    })
    expect(describeError(caught)).toContain('快捷键')

    expect(describeError(new ApiError(400, 'workspaceLastAdmin'))).toContain('管理员')
    expect(describeError(new ApiError(400, 'botAliasTaken'))).toContain('别名')
    expect(describeError(new ApiError(400, 'botShareUnavailable'))).toContain('个人工作区')
    expect(describeError(new ApiError(400, 'issueNotFound'))).toBe('未找到该任务')
    expect(describeError(new ApiError(400, 'threadReplaced'))).toBe('线程有新进展，请查看后再继续')
    await i18n.changeLanguage('en')
    expect(describeError(new ApiError(400, 'workspaceLastAdmin'))).toBe(
      'A workspace must keep at least one administrator.',
    )
    expect(describeError(new ApiError(400, 'runNotFound'))).toBe('Thread unavailable')
    expect(describeError(new ApiError(400, 'threadReplaced'))).toBe(
      'The thread has newer activity. Review it before continuing.',
    )
    expect(describeError(new ApiError(400, 'threadReplaced'))).not.toMatch(/\bruns?\b/i)
    expect(describeError(new ApiError(400, 'issueNotFound'))).toBe('Task not found.')
    expect(describeError(new ApiError(400, 'SESSION_NOT_FRESH'))).toBe(
      'Re-authenticate before saving changes.',
    )
  })

  it('overwrites factoryFlow on unchanged bot chat polls so turn transitions never go stale', async () => {
    const botId = crypto.randomUUID()
    const version = 'd'.repeat(32)
    const continuation = { after: 1, cursor: 2, prefix: 'e'.repeat(32) }
    const workingFlow = {
      stage: 'triage' as const,
      stages: ['triage' as const],
      workStatus: 'working' as const,
    }
    const answeredFlow = {
      stage: 'completed' as const,
      stages: ['triage' as const, 'completed' as const],
      workStatus: 'done' as const,
      completion: 'answered' as const,
    }
    const failedFlow = {
      stage: 'triage' as const,
      stages: ['triage' as const],
      workStatus: 'blocked' as const,
      needsYou: { kind: 'failed' as const, since: '2026-12-28T00:00:00Z' },
    }
    const initial = { ...previous, botId, version, continuation, working: true, factoryFlow: workingFlow }
    const unchangedBase = {
      botId,
      version,
      enabled: true,
      working: false,
      expectedQuestionId: null,
      error: null,
      unchanged: true as const,
      metadata: { artifacts: {}, sources: {} },
    }
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { chat: initial } }))
      .mockResolvedValueOnce(
        Response.json({
          version: 1,
          ok: true,
          result: { chat: { ...unchangedBase, factoryFlow: answeredFlow } },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          version: 1,
          ok: true,
          result: { chat: { ...unchangedBase, factoryFlow: failedFlow } },
        }),
      )
      .mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { chat: unchangedBase } }))
    vi.stubGlobal('fetch', request)

    const loaded = await api.history(botId)
    expect(loaded.factoryFlow).toEqual(workingFlow)
    const answered = await api.history(botId, undefined, loaded)
    expect(answered.factoryFlow).toEqual(answeredFlow)
    expect(answered.items).toBe(loaded.items)
    const failed = await api.history(botId, undefined, answered)
    expect(failed.factoryFlow).toEqual(failedFlow)
    const cleared = await api.history(botId, undefined, failed)
    expect(cleared.factoryFlow).toBeUndefined()
  })

  it('requires valid identifiers on replies with dispatched work and documents', async () => {
    const botId = crypto.randomUUID()
    const artifactId = crypto.randomUUID()
    const issueId = crypto.randomUUID()
    const runId = crypto.randomUUID()
    const validChat = {
      ...previous,
      botId,
      items: [
        {
          position: 1,
          from: 'coordinator' as const,
          text: `Dispatched [[run:${runId}]]`,
          tools: ['dispatch_run'],
          threads: [runId],
          artifacts: [artifactId],
          line: { kind: 'runReport', issueId },
          createdAt: '2026-12-28T00:00:00Z',
        },
      ],
      sources: { [runId]: { kind: 'run' as const, name: 'Refactor checkout', issue: { id: issueId } } },
      factoryFlow: {
        stage: 'implement' as const,
        stages: ['triage' as const, 'implement' as const],
        workStatus: 'working' as const,
      },
    }
    const request = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ version: 1, ok: true, result: { chat: validChat } }))
      .mockResolvedValueOnce(
        Response.json({
          version: 1,
          ok: true,
          result: {
            chat: { ...validChat, items: [{ ...validChat.items[0], threads: ['not-a-uuid'] }] },
          },
        }),
      )
    vi.stubGlobal('fetch', request)

    const loaded = await api.history(botId)
    expect(loaded.factoryFlow).toEqual(validChat.factoryFlow)
    expect(loaded.items[0].threads).toEqual([runId])
    expect(loaded.items[0].artifacts).toEqual([artifactId])
    expect(loaded.sources).toEqual(validChat.sources)
    await expect(api.history(botId)).rejects.toThrow()
  })

  it('narrows billing topup checkout locale to en or zh-CN', async () => {
    const ws = crypto.randomUUID()
    const request = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ url: 'https://checkout.stripe.com/c/pay/test' }),
    )
    vi.stubGlobal('fetch', request)
    await i18n.changeLanguage('en')
    await api.billingSession(ws, { action: 'topup', amount: 25 }, 'topup-en')
    await i18n.changeLanguage('zh-CN')
    await api.billingSession(ws, { action: 'topup', amount: 25 }, 'topup-zh')
    await i18n.changeLanguage('fr')
    await api.billingSession(ws, { action: 'topup', amount: 25 }, 'topup-fr')
    expect(request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).locale)).toEqual([
      'en',
      'zh-CN',
      'en',
    ])
  })

  it('parses environments with optional configuredRepositoryKeys and rejects whitespace-only keys', () => {
    const id = crypto.randomUUID()
    const parsed = environments.parse({
      environments: [
        {
          id,
          name: 'Team',
          repositoryKeys: [' v2/github.com/org/core '],
          configuredRepositoryKeys: ['v2/github.com/org/core', ' v2/github.com/org/web '],
        },
        {
          id: crypto.randomUUID(),
          name: 'Legacy',
          repositoryKeys: ['v2/github.com/org/core'],
        },
      ],
    })
    expect(parsed.environments[0]).toEqual({
      id,
      name: 'Team',
      repositoryKeys: ['v2/github.com/org/core'],
      configuredRepositoryKeys: ['v2/github.com/org/core', 'v2/github.com/org/web'],
    })
    expect(parsed.environments[1].configuredRepositoryKeys).toBeUndefined()
    expect(() =>
      environments.parse({ environments: [{ id, name: 'Bad', repositoryKeys: ['   '] }] }),
    ).toThrow()
    expect(() =>
      environments.parse({
        environments: [{ id, name: 'Bad', repositoryKeys: [], configuredRepositoryKeys: ['   '] }],
      }),
    ).toThrow()
  })
})
