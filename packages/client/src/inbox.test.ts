import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './index'

const WS_ID = '00000000-0000-4000-8000-000000000002'
const ITEM_ID = '00000000-0000-4000-8000-000000000010'
const RUN_ID = '00000000-0000-4000-8000-000000000011'
const THREAD_ID = '00000000-0000-4000-8000-000000000012'
const BOT_ID = '00000000-0000-4000-8000-000000000013'
const FACTORY_TASK_ID = '00000000-0000-4000-8000-000000000014'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('inboxApi schema & strict query contract', () => {
  it('parses both legacy items and Phase 1B hydrated items while sending only strict query params', async () => {
    const requests: { url: string; headers: Record<string, string> }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, headers: (init?.headers ?? {}) as Record<string, string> })
        return Response.json({
          items: [
            {
              id: ITEM_ID,
              type: 'conversation',
              title: 'Legacy item',
              source: 'agent',
              runId: RUN_ID,
              reason: 'needsReply',
              snoozedUntil: null,
              actions: ['open', 'reply', 'snooze', 'dismiss'],
            },
            {
              id: FACTORY_TASK_ID,
              type: 'task',
              title: 'Hydrated spec review',
              source: 'factory',
              runId: RUN_ID,
              threadId: THREAD_ID,
              botId: BOT_ID,
              factoryTaskId: FACTORY_TASK_ID,
              factoryRevision: 3,
              factoryStage: 'spec',
              needsYouKind: 'spec_review',
              occurredAt: '2026-12-28T10:00:00Z',
              reason: 'review',
              snoozedUntil: null,
              actions: ['open', 'snooze', 'dismiss'],
            },
            {
              id: THREAD_ID,
              type: 'task',
              title: 'Answered question',
              source: 'factory',
              runId: null,
              threadId: null,
              botId: null,
              factoryTaskId: null,
              factoryRevision: null,
              factoryStage: null,
              attentionKind: 'answered_question',
              needsYouKind: null,
              reason: null,
              snoozedUntil: null,
              actions: ['dismiss'],
            },
          ],
          nextCursor: 'cursor-2',
        })
      }),
    )

    const result = await api.inbox(WS_ID, 'pending', 'cursor-1')
    expect(result.nextCursor).toBe('cursor-2')
    expect(result.items).toHaveLength(3)
    expect(result.items[0].threadId).toBeUndefined()
    expect(result.items[1]).toMatchObject({
      threadId: THREAD_ID,
      botId: BOT_ID,
      factoryTaskId: FACTORY_TASK_ID,
      factoryRevision: 3,
      factoryStage: 'spec',
      needsYouKind: 'spec_review',
      occurredAt: '2026-12-28T10:00:00Z',
    })
    expect(result.items[2]).toMatchObject({
      threadId: null,
      attentionKind: 'answered_question',
      needsYouKind: null,
    })

    expect(requests).toHaveLength(1)
    const parsed = new URL(requests[0].url, 'http://localhost')
    expect(parsed.pathname).toBe('/mikka/api/inbox')
    expect([...parsed.searchParams.keys()].sort()).toEqual(['cursor', 'tab', 'workspaceId'])
    expect(parsed.searchParams.get('workspaceId')).toBe(WS_ID)
    expect(parsed.searchParams.get('tab')).toBe('pending')
    expect(parsed.searchParams.get('cursor')).toBe('cursor-1')
    expect(requests[0].headers['X-Mikka-Api-Version']).toBe('1')
  })

  it('rejects malformed Phase 1B optional fields at the client boundary', async () => {
    const base = {
      id: ITEM_ID,
      type: 'task',
      title: 'Bad item',
      source: 'factory',
      runId: null,
      reason: null,
      snoozedUntil: null,
      actions: ['open'],
    }
    for (const bad of [
      { ...base, threadId: 'not-a-uuid' },
      { ...base, attentionKind: 'unknown_kind' },
      { ...base, needsYouKind: 'unknown_kind' },
      { ...base, needsYouKind: 'answered_question' },
      { ...base, factoryStage: 'nonexistent' },
      { ...base, factoryRevision: 1.5 },
      { ...base, factoryRevision: 0 },
      { ...base, factoryRevision: -2 },
    ]) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ items: [bad], nextCursor: null })),
      )
      await expect(api.inbox(WS_ID, 'pending', null)).rejects.toThrow()
    }
  })

  it('distinguishes no-op receipts from confirmed updates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ changed: false })),
    )
    await expect(
      api.actOnInbox(WS_ID, { id: ITEM_ID, type: 'task', action: 'dismiss' }, 'idem-noop'),
    ).resolves.toBe(false)
  })

  it('sends Stripe Idempotency-Key and X-Mikka-Api-Version on inbox commands and suggestion accept', async () => {
    const calls: { url: string; headers: Record<string, string>; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({
          url,
          headers: (init?.headers ?? {}) as Record<string, string>,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        })
        if (url.endsWith('/rpc')) return Response.json({ version: 1, ok: true, result: { queued: true } })
        return Response.json({ changed: true })
      }),
    )

    await api.actOnInbox(WS_ID, { id: ITEM_ID, type: 'task', action: 'dismiss' }, 'idem-dismiss-1')
    await api.actOnInbox(WS_ID, { id: ITEM_ID, type: 'suggestion', action: 'accept' }, 'idem-accept-1')

    expect(calls).toHaveLength(2)
    expect(calls[0]).toMatchObject({
      url: '/mikka/api/inbox',
      body: { workspaceId: WS_ID, id: ITEM_ID, type: 'task', action: 'dismiss' },
    })
    expect(calls[0].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[0].headers['Idempotency-Key']).toBe('idem-dismiss-1')
    expect(calls[1].headers['X-Mikka-Api-Version']).toBe('1')
    expect(calls[1].headers['Idempotency-Key']).toBe('idem-accept-1')
  })
})

it('retains the original completion action and run independently of current Inbox work', async () => {
  const completion = {
    id: crypto.randomUUID(),
    action: 'dismissed',
    at: '2026-12-29T10:00:00Z',
    runId: RUN_ID,
  }
  const current = {
    id: ITEM_ID,
    type: 'task',
    title: 'Review',
    source: 'agent',
    workStatus: 'done',
    runId: crypto.randomUUID(),
    reason: 'review',
    actions: ['reopen'],
    threadId: THREAD_ID,
    snoozedUntil: null,
    completion,
  }
  vi.stubGlobal('fetch', async () => Response.json({ items: [current], nextCursor: null }))
  const result = await api.inbox(WS_ID, 'done', null)
  expect(result.items[0]).toMatchObject(current)
  completion.action = 'invalid'
  await expect(api.inbox(WS_ID, 'done', null)).rejects.toThrow()
})
