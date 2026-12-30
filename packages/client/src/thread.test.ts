import { afterEach, expect, it, vi } from 'vitest'
import { api } from './index'
import { detail, directory, mergeHistory, prepend, type Position } from './thread'
import { threadMessages } from './thread-messages'

const id = crypto.randomUUID()
const position: Position = { id, runId: id, seq: -1, lane: 0, at: '2026-12-01T08:00:00.123456Z' }
const chunk = { at: '2026-12-01T08:00:00.123Z', chunk: { type: 'text-delta', delta: 'ok' } }
const view = detail.parse({
  thread: {
    id,
    threadId: id,
    issueId: null,
    factoryTaskId: null,
    latestRunId: id,
    status: 'running',
    prompt: 'question',
    stopping: false,
    ownedByCurrentUser: true,
    replyAvailable: true,
    detail: {},
  },
  historyPage: { chain: id, count: 501, before: position, latest: { ...position, seq: 500 }, append: false },
  chunks: [],
  messages: [],
  chunksAppend: false,
  chunkCursor: null,
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps the dispatch prompt before the first Eve turn and requires its worker anchor', () => {
  const foreman = {
    target: 'foreman',
    machine: { kind: 'cloud' },
    turnId: null,
    model: null,
    choice: null,
    effort: null,
    turns: [],
  }
  const parsed = detail.parse({
    ...view,
    thread: { ...view.thread, issueId: crypto.randomUUID(), status: 'succeeded' },
    foreman,
  })
  expect(threadMessages(parsed).map((message) => message.text)).toEqual([view.thread.prompt])
  expect(detail.safeParse({ ...view, foreman: { ...foreman, turnId: id } }).success).toBe(false)
  expect(detail.safeParse({ ...view, foreman, thread: { ...view.thread, latestRunId: null } }).success).toBe(
    false,
  )
  const turn = { id, message: 'hello', response: null, at: position.at, finishedAt: null, outcome: null }
  expect(detail.safeParse({ ...view, foreman: { ...foreman, turns: [turn] } }).success).toBe(false)
})

it('reads the authoritative queue and drops its previous contents on an append without delivery access', () => {
  const item = {
    id,
    text: 'Check the changelog',
    status: 'queued',
    requestId: crypto.randomUUID(),
    failureCode: null,
  }
  const delivery = { modes: ['queue', 'steer', 'interrupt'], queued: [item] }
  const held = detail.parse({ ...view, delivery })
  expect(held.delivery).toEqual(delivery)
  const append = { ...view, historyPage: { ...view.historyPage, append: true } }
  expect(mergeHistory(held, append).delivery).toBeUndefined()
  for (const invalid of [{ status: 'delivered' }, { id: 'other' }, { canSendNow: 'true' }]) {
    expect(
      detail.safeParse({ ...view, delivery: { ...delivery, queued: [{ ...item, ...invalid }] } }).success,
    ).toBe(false)
  }
  expect(detail.safeParse({ ...view, delivery: { ...delivery, modes: ['sendNow'] } }).success).toBe(false)
})

it('groups deltas by AI SDK part without using another part as Markdown indentation', () => {
  const render = (...chunks: (typeof view.chunks)[number]['chunk'][]) =>
    threadMessages({ ...view, chunks: chunks.map((chunk) => ({ at: position.at, chunk })) }).at(-1)
  const empty = { type: 'text-delta', id: id + ':empty', delta: '\n\t\u00a0\u3000' }
  const result = { type: 'text', id: id + ':result', text: 'Inspected' }
  expect(render(empty, result)?.text).toBe('Inspected')
  const start = { ...empty, delta: '    ' }
  const end = { ...start, delta: 'return value' }
  expect(render(start, end)?.text).toBe('    return value')
  expect(render(start, result, end)?.parts).toEqual([
    { type: 'text', text: '    return value', state: 'streaming' },
    { type: 'text', text: 'Inspected', state: 'done' },
  ])
  expect(render(end, { type: 'text-end', id: end.id })?.parts).toBeUndefined()
  expect(render({ ...empty, id: result.id, delta: 'Insp' }, result)?.text).toBe('Inspected')
  expect(render({ ...end, id: crypto.randomUUID() + ':older' })?.parts).toBeUndefined()
})

it('renders report-only answers and deliveries at their own position in paged history', () => {
  const delivery = {
    turnRunId: id,
    state: 'ready',
    additions: 6,
    deletions: 3,
    fileCount: 8,
    files: ['notes.txt', 'docs/review.md'],
  }
  const receipt = (text: string) => ({
    at: { $mikka: 'date', value: position.at },
    chunk: { type: 'text', text, id: id + ':result' },
  })
  const render = (chunks: unknown[]) => threadMessages(detail.parse({ ...view, chunks })).slice(1)
  expect(() => render([{ ...receipt('Saved'), delivery: { ...delivery, turnRunId: '' } }])).toThrow()
  expect(render([receipt('Answer')])).toEqual([
    { id: id + ':result', from: 'coordinator', text: 'Answer', tools: [] },
  ])
  expect(render([receipt(' '), { ...receipt(''), delivery }])).toEqual([
    { id: id + ':result', from: 'coordinator', text: '', tools: [], delivery },
  ])
  expect(render([{ ...receipt('Saved'), delivery }])).toEqual([
    { id: id + ':result', from: 'coordinator', text: 'Saved', tools: [], delivery },
  ])
  expect(render([{ ...receipt(''), chunk: { type: 'text', text: '', delivery } }])).toEqual([])
  expect(render([receipt('  ')])).toEqual([])
  expect(() =>
    render([{ ...receipt('Saved'), delivery: { ...delivery, fileCount: -1, files: [] } }]),
  ).toThrow()
})

it('keeps the executor separate from the thread title, bot and optional profile name', () => {
  const info = {
    name: 'OpenAI migration',
    agentName: 'Claude Code',
    harness: 'codex',
    profile: { id: 'custom-reviewer', name: 'Reviewer' },
  }
  const page = (fields: unknown) => ({ ...view, thread: { ...view.thread, detail: fields } })
  expect(detail.parse(page(info)).thread.detail).toEqual(info)
  expect(detail.safeParse(page({ ...info, harness: 1 })).success).toBe(false)
  expect(detail.parse(page({ ...info, profile: null })).thread.detail.profile).toBeNull()
})

it('preserves the older cursor and prompt for an append, discards stale history on reset', () => {
  const delta = {
    ...view,
    thread: { ...view.thread, prompt: '' },
    promptOmitted: true,
    chunks: [chunk],
    historyPage: { ...view.historyPage, count: 502, before: null, append: true },
  }
  const next = mergeHistory(view, delta)
  expect(next.historyPage.before).toEqual(position)
  expect(next.thread.prompt).toBe('question')
  expect(next.chunks).toEqual([chunk])
  expect(mergeHistory(next, view)).toEqual(view)
  expect(() => mergeHistory(next, delta)).toThrow()
  expect(() =>
    mergeHistory(view, { ...delta, historyPage: { ...delta.historyPage, chain: 'different' } }),
  ).toThrow()
})
it('applies the last update to a held message in place and ignores unknown messages', () => {
  const held = { id, at: position.at, text: 'pending', mine: true, author: 'Alex' }
  const second = { ...held, id: crypto.randomUUID(), text: 'unchanged' }
  const update = { ...held, at: { $mikka: 'date', value: held.at } }
  const delta = detail.parse({
    ...view,
    historyPage: { ...view.historyPage, append: true },
    messageUpdates: [
      { ...update, text: 'sending' },
      { ...update, id: crypto.randomUUID(), text: 'outside the loaded page' },
      { ...update, text: 'sent' },
    ],
  })
  const next = mergeHistory({ ...view, messages: [held, second] }, delta)
  expect(next.messages).toEqual([{ ...held, text: 'sent' }, second])
})
it('prepends a fork once, only at the original cursor in the same chain', () => {
  const page = { chain: id, chunks: [chunk], messages: [], before: null }
  expect(prepend(view, page, { ...position, seq: 0 })).toBe(view)
  expect(prepend(view, { ...page, chain: 'another' }, position)).toBe(view)
  const next = prepend(view, page, position)
  expect(next.chunks).toEqual([chunk])
  expect(prepend(next, page, position)).toBe(next)
})
it('only work rows require a persistent identity, never the directory key', () => {
  const row = { id, title: 'work', state: 'idle', unread: false }
  const chat = { ...row, kind: 'chat' }
  const run = { ...row, kind: 'run' }
  expect(directory.safeParse({ items: [run], cursor: null }).success).toBe(false)
  const threadId = crypto.randomUUID()
  const { items } = directory.parse({ items: [chat, { ...run, threadId }], cursor: null })
  expect(items).toEqual([expect.objectContaining({ directoryId: id, threadId })])
})
it('keeps activity and the authorized task summary on work rows', () => {
  const row = {
    kind: 'run',
    id,
    threadId: crypto.randomUUID(),
    title: 'Review',
    state: 'working',
    unread: false,
    at: position.at,
    taskTitle: 'Release',
  }
  const { items } = directory.parse({ items: [row], cursor: null })
  expect(items[0]).toMatchObject({ at: position.at, taskTitle: 'Release', workStatus: 'working' })
  expect(directory.safeParse({ items: [{ ...row, at: 'yesterday' }], cursor: null }).success).toBe(false)
  expect(directory.safeParse({ items: [{ ...row, state: 'unknown' }], cursor: null }).success).toBe(false)
  expect(directory.safeParse({ items: [{ ...row, workStatus: 'bogus' }], cursor: null }).success).toBe(false)
})
it('parses canonical 6-state workStatus at the boundary and prefers server workStatus over legacy state', () => {
  const base = { kind: 'run', id, threadId: crypto.randomUUID(), title: 'Task', unread: false }
  const { items } = directory.parse({
    items: [
      { ...base, state: 'working' },
      { ...base, state: 'waiting' },
      { ...base, state: 'failed' },
      { ...base, state: 'idle' },
      { ...base, state: 'idle', workStatus: 'archived' },
      {
        ...base,
        state: 'working',
        workStatus: 'waiting',
        attentionKind: 'answered_question',
      },
      {
        ...base,
        state: 'idle',
        workStatus: 'needs_you',
        needsYouKind: 'spec_review',
        factoryStage: 'spec',
      },
      {
        ...base,
        state: 'waiting',
        workStatus: 'blocked',
        attentionKind: 'failed',
      },
    ],
    cursor: null,
  })
  expect(items.map((item) => item.workStatus)).toEqual([
    'working',
    'needs_you',
    'blocked',
    'done',
    'archived',
    'waiting',
    'needs_you',
    'blocked',
  ])
  expect(items[5].attentionKind).toBe('answered_question')
  expect(items[7].attentionKind).toBe('failed')
  expect(items[6]).toMatchObject({ needsYouKind: 'spec_review', factoryStage: 'spec' })
})
it('requires a bound detail for the requested thread', async () => {
  const unbound = { ...view.thread, threadId: null }
  expect(detail.safeParse({ ...view, thread: unbound }).success).toBe(false)
  vi.stubGlobal('fetch', async () => Response.json({ version: 1, ok: true, result: view }))
  await expect(api.thread(crypto.randomUUID())).rejects.toMatchObject({ code: 'threadMismatch' })
})
it('round trips the independent directory cursor through a filtered empty page', async () => {
  const cursor = { id, kind: 'run', at: position.at, pinned: false }
  const send = vi.fn(async () => Response.json({ version: 1, ok: true, result: { items: [], cursor } }))
  vi.stubGlobal('fetch', send)
  await api.directory((await api.directory(null)).cursor)
  expect(send).toHaveBeenLastCalledWith(
    '/mikka/api/rpc',
    expect.objectContaining({
      body: JSON.stringify({
        version: 1,
        action: 'task-runs.listConversations',
        args: [{ cursor: { id, kind: 'run', at: position.at, pinned: false } }],
      }),
    }),
  )
})
it('maps only archived workStatus to strict RPC archived:true while preserving explicit state forwarding', async () => {
  const botId = crypto.randomUUID()
  const threadId = crypto.randomUUID()
  const send = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({
      version: 1,
      ok: true,
      result: {
        items: [{ kind: 'run', id, threadId, title: 'Archived thread', state: 'idle', unread: false }],
        cursor: null,
      },
    }),
  )
  vi.stubGlobal('fetch', send)

  await api.directory(null, undefined, { search: 'fix', workStatus: 'needs_you', botId, pullState: 'all' })
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).args).toEqual([
    { search: 'fix', pullState: 'all', botId },
  ])

  await api.directory(null, undefined, { workStatus: 'waiting' })
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).args).toEqual([{}])

  await api.directory(null, undefined, { state: 'waiting', pullState: 'all' })
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).args).toEqual([
    { pullState: 'all', state: 'waiting' },
  ])

  const archived = await api.directory(null, undefined, { workStatus: 'archived', botId })
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).args).toEqual([{ botId, archived: true }])
  expect(archived.items[0]?.workStatus).toBe('archived')

  await api.directory(null, undefined, { workStatus: 'all', botId })
  expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).args).toEqual([{ botId }])
})
it('does not read suggestions after an unexpected refresh status', async () => {
  const send = vi.fn(async () => Response.json({ groups: [] }))
  vi.stubGlobal('fetch', send)
  await expect(api.refreshSuggestions('Asia/Shanghai', 'zh-CN')).rejects.toMatchObject({ status: 502 })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith(
    '/mikka/api/suggestions?tz=Asia%2FShanghai&locale=zh-CN',
    expect.objectContaining({ method: 'POST' }),
  )
})

it('acknowledges only the run and exact server watermark and manual-unread revision', async () => {
  const send = vi.fn(async () => Response.json({ ok: true }))
  vi.stubGlobal('fetch', send)
  const runId = crypto.randomUUID()
  for (const through of [null, '2026-12-01T08:00:00.123Z']) {
    const receipt = { id: runId, through, revision: 7, unread: true }
    expect(detail.parse({ ...view, readReceipts: [receipt] }).readReceipts).toEqual([receipt])
    await api.readThread(receipt, new AbortController().signal)
    expect(send).toHaveBeenLastCalledWith(
      '/mikka/api/conversations/read-state',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ action: 'read', runId, through, revision: 7 }),
        headers: expect.objectContaining({ 'Idempotency-Key': expect.any(String) }),
      }),
    )
    expect(detail.safeParse({ ...view, readReceipts: [{ ...receipt, revision: -1 }] }).success).toBe(false)
  }
})

it('reads the live status and the stop request from the same thread detail', () => {
  const latestRunId = crypto.randomUUID()
  const stopRequestedAt = { $mikka: 'date', value: '2026-12-17T01:00:00.000Z' }
  const thread = { ...view.thread, latestRunId, status: 'running', stopping: true, stopRequestedAt }
  expect(detail.parse({ ...view, thread }).thread).toMatchObject({
    latestRunId,
    status: 'running',
    stopping: true,
    stopRequestedAt: stopRequestedAt.value,
  })
  expect(detail.safeParse({ ...view, thread: { ...thread, stopRequestedAt: true } }).success).toBe(false)
})

it.each([
  ['waiting', 'stopped'],
  ['resuming', 'stopped'],
  ['waiting', 'cancelled'],
  ['resuming', 'queued'],
  [null, 'cancelled'],
])('preserves question %s with the latest continuation status %s', (question, status) => {
  const latestRunId = crypto.randomUUID()
  const thread = { ...view.thread, status, latestRunId, question }
  expect(detail.parse({ ...view, thread }).thread).toMatchObject({ status, question })
})

it('parses optional error, retryAvailable, and canonical runFailureSchema failureDetails on thread detail', () => {
  const parsed = detail.parse({
    ...view,
    thread: {
      ...view.thread,
      status: 'failed',
      retryAvailable: true,
      error: 'Provider timeout',
      failureDetails: {
        schemaVersion: 1,
        code: 'provider_timeout',
        detail: 'headers_timeout',
        category: 'timeout',
        provider: 'anthropic',
        status: 504,
        providerMessage: 'Upstream gateway timed out',
        causes: [{ name: 'TimeoutError', code: 'ETIMEDOUT' }],
        recovery: 'retry',
        runId: id,
        occurredAt: position.at,
        appVersion: '1.0.0',
      },
    },
  }).thread
  expect(parsed).toMatchObject({
    status: 'failed',
    retryAvailable: true,
    error: 'Provider timeout',
    failureDetails: {
      code: 'provider_timeout',
      detail: 'headers_timeout',
      providerMessage: 'Upstream gateway timed out',
    },
  })
  expect(
    detail.parse({
      ...view,
      thread: { ...view.thread, status: 'stopped', error: null, failureDetails: null },
    }).thread,
  ).toMatchObject({ status: 'stopped', error: null, failureDetails: null })
  expect(
    detail.safeParse({
      ...view,
      thread: { ...view.thread, failureDetails: { providerMessage: 123 } },
    }).success,
  ).toBe(false)
})
