import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, isUpgradeRequired } from './error'
import { classifyNdjsonLine, readNdjsonLines } from './eve-protocol'
import { agentUrl, createEveSession } from './eve-stream'
import { follow, send, type StreamSnapshot, type Submission } from './stream'

const BASE_INPUT: Submission = {
  id: '00000000-0000-4000-8000-000000000101',
  botId: 'bot/alpha 1',
  expectedModelId: '00000000-0000-4000-8000-000000000202',
  expectedQuestionId: null,
  owner: 'owner-1',
  workspace: '00000000-0000-4000-8000-000000000303',
  text: 'Check status',
}

function ndjsonResponse(chunks: Uint8Array[], headers: Record<string, string> = {}) {
  let index = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(chunks[index++])
      } else {
        controller.close()
      }
    },
  })
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'x-eve-stream-version': '27',
      ...headers,
    },
  })
}

const enc = new TextEncoder()
const lineBytes = (...records: unknown[]) =>
  enc.encode(records.map((r) => JSON.stringify(r)).join('\n') + '\n')

describe('eve-stream wire protocol and NDJSON framing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('builds exact Eve v1 session and stream URLs with encoded botId and conditional startIndex', () => {
    expect(agentUrl('bot/alpha 1', 'session')).toBe('/mikka/api/agents/eve/v1/session?botId=bot%2Falpha+1')
    expect(agentUrl('bot-1', 'session/wrun_1/stream', 0)).toBe(
      '/mikka/api/agents/eve/v1/session/wrun_1/stream?botId=bot-1',
    )
    expect(agentUrl('bot-1', 'session/wrun_1/stream', 5)).toBe(
      '/mikka/api/agents/eve/v1/session/wrun_1/stream?botId=bot-1&startIndex=5',
    )
  })

  it('decodes multi-byte UTF-8 CJK characters split across chunks and handles CRLF and trailing lines', async () => {
    const raw = enc.encode('{"text":"你好世界🌍"}\r\n\r\n{"text":"第二行"}')
    // Split directly inside a 3-byte Chinese character and inside the 4-byte emoji.
    const chunks = [raw.slice(0, 11), raw.slice(11, 22), raw.slice(22, 26), raw.slice(26)]
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      },
    })
    const lines: string[] = []
    for await (const line of readNdjsonLines(body)) lines.push(line)
    expect(lines).toEqual(['{"text":"你好世界🌍"}', '{"text":"第二行"}'])
  })

  it('classifies transport, commit, progress, legacy v26, and malformed NDJSON lines', () => {
    expect(classifyNdjsonLine('{"$eve":"position","next":4}')).toEqual({ kind: 'position', next: 4 })
    expect(classifyNdjsonLine('{"$eve":"position","next":-1}')).toEqual({ kind: 'unknown-transport' })
    expect(classifyNdjsonLine('{"$eve":"heartbeat"}')).toEqual({ kind: 'heartbeat' })
    expect(classifyNdjsonLine('{"$eve":"stream.lease-ended"}')).toEqual({ kind: 'lease-ended' })
    expect(classifyNdjsonLine('{"$eve":"stream.ended"}')).toEqual({ kind: 'stream-ended' })
    expect(classifyNdjsonLine('{"$eve":"future.control"}')).toEqual({ kind: 'unknown-transport' })
    expect(classifyNdjsonLine('{"at":"2026-12-30T10:00:00Z","facts":[]}')).toEqual({
      kind: 'commit',
      at: '2026-12-30T10:00:00Z',
      facts: [],
    })
    expect(classifyNdjsonLine('{"progress":{"type":"content.delta"}}')).toEqual({
      kind: 'progress',
      progress: { type: 'content.delta' },
    })
    expect(classifyNdjsonLine('{"type":"text-delta"}')).toEqual({ kind: 'v26' })
    expect(classifyNdjsonLine('{not-json')).toEqual({ kind: 'invalid' })
  })

  it('sends Stripe contract headers, image parts, and streams admitted events end-to-end through follow()', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      if (init.method === 'POST') {
        return Response.json(
          { deliveryId: 'del-1' },
          { status: 202, headers: { 'x-eve-session-id': 'wrun_abc', 'x-request-id': 'req-1' } },
        )
      }
      return ndjsonResponse([
        lineBytes(
          { $eve: 'heartbeat' },
          {
            at: '2026-12-30T10:00:00Z',
            facts: [
              { type: 'delivery.admitted', data: { deliveryId: 'del-1' } },
              { type: 'delivery.consumed', data: { deliveryId: 'del-1', turnId: 'turn-1' } },
            ],
          },
          {
            progress: {
              type: 'content.delta',
              scope: { turnId: 'turn-1' },
              data: { partId: 'p1', kind: 'text', delta: '你好' },
            },
          },
          {
            progress: {
              type: 'content.delta',
              scope: { turnId: 'turn-1' },
              data: { partId: 'p1', kind: 'text', delta: '世界' },
            },
          },
        ),
        enc.encode('not-valid-json\n'),
        lineBytes(
          {
            at: '2026-12-30T10:00:01Z',
            facts: [
              {
                type: 'content.completed',
                scope: { turnId: 'turn-1' },
                data: { partId: 'p1', kind: 'text', value: '你好世界' },
              },
              { type: 'delivery.settled', data: { deliveryId: 'del-1', outcome: 'handled' } },
            ],
          },
          { $eve: 'stream.ended' },
        ),
      ])
    })

    const delivery = await send(
      { ...BASE_INPUT, image: { data: 'data:image/png;base64,AA==', mediaType: 'image/png' } },
      new AbortController().signal,
    )
    expect(delivery.sessionId).toBe('wrun_abc')
    expect(delivery.deliveryId).toBe('del-1')

    const snapshots: StreamSnapshot[] = []
    await follow(delivery, new AbortController().signal, (snap) => snapshots.push(snap))

    expect(calls).toHaveLength(2)
    expect(calls[0].url).toBe('/mikka/api/agents/eve/v1/session?botId=bot%2Falpha+1')
    expect(calls[0].init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-mikka-submission-id': BASE_INPUT.id,
      'Idempotency-Key': BASE_INPUT.id,
      'X-Mikka-Api-Version': '1',
    })
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      message: [
        { type: 'text', text: 'Check status' },
        { type: 'file', data: 'data:image/png;base64,AA==', mediaType: 'image/png' },
      ],
      clientContext: {
        botId: BASE_INPUT.botId,
        expectedOwnerId: BASE_INPUT.owner,
        expectedWorkspaceId: BASE_INPUT.workspace,
        expectedModelId: BASE_INPUT.expectedModelId,
        expectedQuestionId: null,
      },
    })
    expect(calls[1].url).toBe('/mikka/api/agents/eve/v1/session/wrun_abc/stream?botId=bot%2Falpha+1')
    expect(calls[1].init.headers).toEqual({ 'X-Mikka-Api-Version': '1' })
    expect(snapshots.at(-1)).toEqual({
      streamId: 'eve:wrun_abc:turn-1',
      text: '你好世界',
      parts: [{ type: 'text', text: '你好世界', state: 'done' }],
    })
  })

  it('resumes with startIndex after stream.lease-ended and transient disconnects', async () => {
    const urls: string[] = []
    let streamCalls = 0
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_r', deliveryId: 'del-r' })
      urls.push(url)
      streamCalls += 1
      if (streamCalls === 1) {
        return Response.json({ code: 'temporary_unavailable' }, { status: 503 })
      }
      if (streamCalls === 2) {
        return ndjsonResponse([
          lineBytes(
            {
              at: '2026-12-30T10:00:00Z',
              facts: [
                { type: 'delivery.admitted', data: { deliveryId: 'del-r' } },
                { type: 'delivery.consumed', data: { deliveryId: 'del-r', turnId: 't-r' } },
              ],
            },
            {
              progress: {
                type: 'content.delta',
                scope: { turnId: 't-r' },
                data: { partId: 'p1', kind: 'text', delta: 'Part 1 ' },
              },
            },
            { $eve: 'position', next: 5 },
            { $eve: 'stream.lease-ended' },
          ),
        ])
      }
      return ndjsonResponse([
        lineBytes({
          at: '2026-12-30T10:00:02Z',
          facts: [
            {
              type: 'content.completed',
              scope: { turnId: 't-r' },
              data: { partId: 'p1', kind: 'text', value: 'Part 1 Part 2' },
            },
            { type: 'delivery.settled', data: { deliveryId: 'del-r', outcome: 'handled' } },
          ],
        }),
      ])
    })

    const delivery = await createEveSession(
      { botId: 'bot-a', message: 'Hi', clientContext: {}, headers: { 'X-Mikka-Api-Version': '1' } },
      new AbortController().signal,
      { retryBaseMs: 1 },
    )
    const snapshots: StreamSnapshot[] = []
    await follow(delivery, new AbortController().signal, (snap) => snapshots.push(snap))

    expect(urls).toEqual([
      '/mikka/api/agents/eve/v1/session/wrun_r/stream?botId=bot-a',
      '/mikka/api/agents/eve/v1/session/wrun_r/stream?botId=bot-a',
      '/mikka/api/agents/eve/v1/session/wrun_r/stream?botId=bot-a&startIndex=5',
    ])
    expect(snapshots.at(-1)?.text).toBe('Part 1 Part 2')
  })

  it('fails closed on HTTP 426 without retrying and propagates X-Request-Id', async () => {
    let attempts = 0
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_u', deliveryId: 'del-u' })
      attempts += 1
      return Response.json(
        { error: { code: 'hosted_api_upgrade_required' } },
        { status: 426, headers: { 'x-request-id': 'req-426' } },
      )
    })

    const delivery = await createEveSession(
      { botId: 'bot-a', message: 'Hi', clientContext: {}, headers: { 'X-Mikka-Api-Version': '1' } },
      new AbortController().signal,
      { retryBaseMs: 1 },
    )
    let caught: unknown
    try {
      await follow(delivery, new AbortController().signal, () => {})
    } catch (error) {
      caught = error
    }
    expect(attempts).toBe(1)
    expect(isUpgradeRequired(caught)).toBe(true)
    expect(caught).toMatchObject({ status: 426, code: 'hosted_api_upgrade_required', requestId: 'req-426' })
  })

  it('rejects missing stream version header, failed delivery settlement, and legacy v26 lines', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_v', deliveryId: 'del-v' })
      return new Response(new ReadableStream({ start: (c) => c.close() }), {
        status: 200,
        headers: { 'x-request-id': 'req-ver' },
      })
    })
    const badVer = await send(BASE_INPUT, new AbortController().signal)
    await expect(follow(badVer, new AbortController().signal, () => {})).rejects.toMatchObject({
      status: 502,
      code: 'unsupported_stream_version',
      requestId: 'req-ver',
    })

    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_f', deliveryId: 'del-f' })
      return ndjsonResponse([
        lineBytes({
          at: '2026-12-30T10:00:00Z',
          facts: [
            { type: 'delivery.admitted', data: { deliveryId: 'del-f' } },
            { type: 'delivery.settled', data: { deliveryId: 'del-f', outcome: 'failed' } },
          ],
        }),
      ])
    })
    const failed = await send(BASE_INPUT, new AbortController().signal)
    await expect(follow(failed, new AbortController().signal, () => {})).rejects.toBeInstanceOf(ApiError)
    await expect(follow(failed, new AbortController().signal, () => {})).rejects.toMatchObject({
      status: 422,
    })

    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_26', deliveryId: 'del-26' })
      return ndjsonResponse([lineBytes({ type: 'text-delta', text: 'old' })])
    })
    const legacy = await send(BASE_INPUT, new AbortController().signal)
    await expect(follow(legacy, new AbortController().signal, () => {})).rejects.toMatchObject({
      status: 409,
      code: 'session_version_unsupported',
    })
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response('<html>bad gateway</html>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'x-request-id': 'req-html' },
        }),
    )
    await expect(send(BASE_INPUT, new AbortController().signal)).rejects.toMatchObject({
      status: 502,
      code: 'invalid_session_response',
      requestId: 'req-html',
    })
  })

  it('cancels the active reader cleanly when AbortSignal fires mid-stream', async () => {
    let cancelled = false
    const controller = new AbortController()
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') return Response.json({ sessionId: 'wrun_a', deliveryId: 'del-a' })
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(
            lineBytes({
              at: '2026-12-30T10:00:00Z',
              facts: [
                { type: 'delivery.admitted', data: { deliveryId: 'del-a' } },
                { type: 'delivery.consumed', data: { deliveryId: 'del-a', turnId: 't-a' } },
              ],
            }),
          )
        },
        cancel() {
          cancelled = true
        },
      })
      return new Response(body, { status: 200, headers: { 'x-eve-stream-version': '27' } })
    })

    const delivery = await send(BASE_INPUT, new AbortController().signal)
    const run = follow(delivery, controller.signal, () => {})
    await new Promise((r) => setTimeout(r, 15))
    controller.abort()
    await expect(run).rejects.toThrow()
    expect(cancelled).toBe(true)
  })
})
