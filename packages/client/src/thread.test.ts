import { afterEach, expect, it, vi } from 'vitest'
import { api, nativeAnswer } from './index'
import { detail, directory, mergeHistory, prepend, type Position } from './thread'
import { threadMessages } from './thread-messages'
import { olderTurns } from './thread-foreman'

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

it.each([null, crypto.randomUUID()])(
  'tracks an active Foreman turn separately from Worker %s',
  (latestRunId) => {
    const turn = { id, message: 'Check', response: null, at: position.at, outcome: null, finishedAt: null }
    const active = detail.parse({
      ...view,
      thread: { ...view.thread, latestRunId, prompt: '' },
      foreman: { target: 'foreman', turnId: id, model: null, turns: [turn] },
      chunks: [
        {
          at: { $mikka: 'date', value: position.at },
          chunk: { type: 'reasoning-delta', id: id + ':reasoning', delta: 'Checking' },
        },
        {
          at: { $mikka: 'date', value: position.at },
          chunk: { type: 'text-delta', id: id + ':text', delta: 'Partial' },
        },
      ],
    })
    const parts = threadMessages(active).at(-1)?.parts
    expect(parts).toMatchObject([
      { type: 'reasoning', state: 'streaming' },
      { type: 'text', state: 'streaming' },
    ])
    const stopped = threadMessages({ ...active, thread: { ...active.thread, stopping: true } })
    expect(stopped.at(-1)?.parts).toMatchObject([{ state: 'done' }, { state: 'done' }])
  },
)

it('keeps one link after a follow-up starts a new task, separate from later output', () => {
  const childThreadId = crypto.randomUUID()
  const turn = {
    id,
    message: 'Add chat login',
    response: null,
    childThreadId,
    at: position.at,
    finishedAt: position.at,
    outcome: 'execution',
  }
  const parsed = detail.parse({
    ...view,
    foreman: { target: 'foreman', turnId: id, model: null, turns: [turn] },
    chunks: [{ ...chunk, at: { $mikka: 'date', value: '2026-12-01T08:01:00Z' } }],
  })
  const rows = threadMessages(parsed)
  expect(rows.every((row) => !row.quoteSourceRunId)).toBe(true)
  expect(rows.map((row) => row.text)).toEqual(['question', turn.message, '', 'ok'])
  expect(rows.filter((row) => row.childThreadId).map((row) => row.childThreadId)).toEqual([childThreadId])
})

it('only exposes a quote source for stored owner messages, even when row IDs coincide', () => {
  const sourceRunId = crypto.randomUUID()
  const message = {
    id,
    sourceRunId,
    mine: true,
    text: 'Follow-up',
    author: 'Alex',
    at: { $mikka: 'date', value: position.at },
  }
  const parsed = detail.parse({
    ...view,
    messages: [
      message,
      { ...message, id: crypto.randomUUID(), mine: false },
      { ...message, id: crypto.randomUUID(), systemEvent: {} },
      { ...message, id: crypto.randomUUID(), sourceRunId: null },
      { ...message, id: crypto.randomUUID(), sourceRunId: undefined },
    ],
  })
  expect(threadMessages(parsed).map((row) => row.quoteSourceRunId)).toEqual([
    undefined,
    sourceRunId,
    undefined,
    undefined,
    undefined,
    undefined,
  ])
})

it('projects branchAnchor for foreman turns, owner worker messages, and uncopied worker runs while omitting system/copied/initial rows', () => {
  const foremanTurnId = crypto.randomUUID()
  const foremanWorkId = crypto.randomUUID()
  const childThreadId = crypto.randomUUID()
  const workerRunId = crypto.randomUUID()
  const copiedRunId = crypto.randomUUID()
  const ownerMessageId = crypto.randomUUID()
  const otherMessageId = crypto.randomUUID()
  const systemMessageId = crypto.randomUUID()
  const deliveryRunId = crypto.randomUUID()

  const parsed = detail.parse({
    ...view,
    foreman: {
      target: 'foreman',
      turnId: foremanWorkId,
      model: null,
      turns: [
        {
          id: foremanTurnId,
          message: 'Compare options',
          response: 'Option A vs B',
          outcome: 'answer',
          at: '2026-12-01T08:00:01Z',
          finishedAt: '2026-12-01T08:00:02Z',
        },
        {
          id: foremanWorkId,
          message: 'Ship Option A',
          response: null,
          childThreadId,
          outcome: 'execution',
          at: '2026-12-01T08:00:03Z',
          finishedAt: '2026-12-01T08:00:04Z',
        },
      ],
    },
    messages: [
      {
        id: ownerMessageId,
        sourceRunId: workerRunId,
        mine: true,
        text: 'Try approach two',
        author: 'Alex',
        at: { $mikka: 'date', value: '2026-12-01T08:00:05Z' },
      },
      {
        id: 'not-a-uuid',
        sourceRunId: workerRunId,
        mine: true,
        text: 'Synthetic local message',
        author: 'Alex',
        at: { $mikka: 'date', value: '2026-12-01T08:00:06Z' },
      },
      {
        id: '11111111-1111-0000-0000-111111111111',
        sourceRunId: workerRunId,
        mine: true,
        text: 'Non-RFC-9562 message',
        author: 'Alex',
        at: { $mikka: 'date', value: '2026-12-01T08:00:06.500Z' },
      },
      {
        id: otherMessageId,
        sourceRunId: workerRunId,
        mine: false,
        text: 'Teammate note',
        author: 'Sam',
        at: { $mikka: 'date', value: '2026-12-01T08:00:07Z' },
      },
      {
        id: systemMessageId,
        sourceRunId: workerRunId,
        mine: true,
        systemEvent: { kind: 'info' },
        text: 'System notice',
        author: 'Alex',
        at: { $mikka: 'date', value: '2026-12-01T08:00:08Z' },
      },
    ],
    chunks: [
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:09Z' },
        copied: true,
        chunk: { type: 'text', id: copiedRunId + ':0', text: 'Copied history' },
      },
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:10Z' },
        chunk: { type: 'text', id: workerRunId + ':0', text: 'Worker reply' },
      },
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:11Z' },
        delivery: {
          turnRunId: deliveryRunId,
          state: 'ready',
          fileCount: 1,
          files: ['src/app.ts'],
          additions: 2,
          deletions: 1,
        },
        chunk: { type: 'text', text: 'Delivered diff summary' },
      },
    ],
  })

  expect(threadMessages(parsed).map((row) => [row.text, row.branchAnchor])).toEqual([
    ['question', undefined],
    ['Compare options', { kind: 'foreman_turn', attemptId: foremanTurnId }],
    ['Option A vs B', { kind: 'foreman_turn', attemptId: foremanTurnId }],
    ['Ship Option A', { kind: 'foreman_turn', attemptId: foremanWorkId }],
    ['', undefined],
    ['Try approach two', { kind: 'worker_message', messageId: ownerMessageId }],
    ['Synthetic local message', undefined],
    ['Non-RFC-9562 message', undefined],
    ['Sam · Teammate note', undefined],
    ['System notice', undefined],
    ['Copied history', undefined],
    ['Worker reply', { kind: 'worker_run', runId: workerRunId }],
    ['Delivered diff summary', { kind: 'worker_run', runId: deliveryRunId }],
  ])

  const deliveryOnly = detail.parse({
    ...view,
    chunks: [
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:11Z' },
        delivery: {
          turnRunId: deliveryRunId,
          state: 'ready',
          fileCount: 1,
          files: ['src/app.ts'],
          additions: 2,
          deletions: 1,
        },
        chunk: { type: 'text', text: 'Delivered without chunk id' },
      },
    ],
  })
  expect(threadMessages(deliveryOnly).at(-1)?.branchAnchor).toEqual({
    kind: 'worker_run',
    runId: deliveryRunId,
  })
})

it('takes the latest quota and live owner from each history response without retaining revoked keys', () => {
  const key = { keyId: crypto.randomUUID(), provider: 'openai', name: null, last4: '4321', model: 'gpt-5' }
  const paused = { runId: id, subscription: 'codex', plan: null, resetsAt: position.at, keys: [key] }
  const live = { viewerId: 'owner', runs: [{ id, workspaceId: crypto.randomUUID() }] }
  const parse = (pause: unknown, append = false) =>
    detail.parse({
      ...view,
      thread: { ...view.thread, status: 'paused', quota: { paused: pause } },
      live,
      historyPage: { ...view.historyPage, append },
    })
  const initial = parse(paused)
  expect(initial.live).toEqual(live)
  expect(initial.thread.quota?.paused).toEqual(paused)
  expect(mergeHistory(initial, parse({ ...paused, keys: [] }, true)).thread.quota?.paused?.keys).toEqual([])
  expect(mergeHistory(initial, parse(null, true)).thread.quota?.paused).toBeNull()
  expect(
    mergeHistory(initial, { ...view, historyPage: { ...view.historyPage, append: true } }).thread.quota,
  ).toBeUndefined()
  for (const keys of [[{ ...key, keyId: '' }], [{ ...key, last4: 'long-value' }], [key, key]]) {
    expect(() => parse({ ...paused, keys })).toThrow()
  }
})

it('keeps native request fields and original answer keys, then drops answered requests on append', () => {
  const options = [
    { label: '  Basic ', description: '', preview: '<button>OK</button>' },
    { label: 'Plus', description: 'New features' },
  ]
  const field = { header: 'Release', question: 'Which build?', options }
  const codex = {
    method: 'item/tool/requestUserInput',
    requestId: 'rpc/12',
    params: {
      threadId: 'sdk-thread',
      turnId: 'turn',
      itemId: 'item',
      isBlocking: false,
      questions: [
        { ...field, id: 'choice', isOther: false },
        { id: '__proto__', question: 'Notes?', options: null },
      ],
    },
  }
  const claude = {
    method: 'AskUserQuestion',
    requestId: 'tool/12',
    params: { questions: [{ ...field, multiSelect: true }], metadata: { source: 'plan' } },
  }
  const read = (inputRequests: unknown[], append = false) =>
    detail.parse({
      ...view,
      thread: { ...view.thread, inputRequests },
      historyPage: { ...view.historyPage, append },
    })
  const held = read([codex, claude])
  const requests = held.thread.inputRequests!
  expect(requests).toEqual([codex, claude])
  const picked = options.map((o) => o.label)
  const response = nativeAnswer(requests[0], [[picked[0]], ['  exact  ']])
  expect(response).toEqual({
    method: codex.method,
    requestId: codex.requestId,
    answers: { choice: { answers: ['  Basic '] }, ['__proto__']: { answers: ['  exact  '] } },
  })
  expect(nativeAnswer(requests[1], [picked])).toEqual({
    method: claude.method,
    requestId: claude.requestId,
    answers: { [field.question]: '  Basic , Plus' },
  })
  const next = mergeHistory(held, read([claude], true))
  expect(next.thread.inputRequests).toEqual([claude])
  expect(
    mergeHistory(next, { ...view, historyPage: { ...view.historyPage, append: true } }).thread.inputRequests,
  ).toBeUndefined()
  const [first] = codex.params.questions
  const extended = Array.from({ length: 4 }, (_, i) => ({ id: String(i), question: 'x'.repeat(5000) }))
  expect(
    read([{ ...codex, params: { ...codex.params, questions: extended } }]).thread.inputRequests?.[0].params
      .questions,
  ).toEqual(extended)
  expect(() => read([{ ...codex, params: { ...codex.params, isBlocking: 'false' } }])).toThrow()
  for (const questions of [[first, first], [{ ...first, isSecret: true }]])
    expect(() => read([{ ...codex, params: { ...codex.params, questions } }])).toThrow()
  expect(() =>
    read([{ ...claude, params: { questions: [...claude.params.questions, ...claude.params.questions] } }]),
  ).toThrow()
})

it('keeps the dispatch prompt before the first Eve turn and requires its worker anchor', () => {
  const foreman = {
    target: 'foreman',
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

it('only accepts a complete subscription entry paired with a binding UUID', () => {
  const turns = [{ id, message: 'hello', response: null, at: position.at, finishedAt: null, outcome: null }]
  const foreman = { target: 'foreman', turnId: id, model: 'gpt-5', turns }
  const choice = { id, entryId: 'subscription:' + crypto.randomUUID() + ':gpt-5' }
  const parse = (choice: unknown) => detail.safeParse({ ...view, foreman: { ...foreman, choice } })
  expect(parse(choice).data?.foreman?.choice).toEqual(choice)
  expect(parse({ ...choice, entryId: 'subscription:unknown:gpt-5' }).success).toBe(false)
  expect(parse({ ...choice, id: 'credits:openai/gpt-5' }).success).toBe(false)
})

it('reads the authoritative queue and drops its previous contents on an append without delivery access', () => {
  const item = {
    id,
    text: 'Check the changelog',
    status: 'queued',
    requestId: crypto.randomUUID(),
    failureCode: null,
  }
  const movable = { ...item, moveUpToken: null, moveDownToken: crypto.randomUUID() }
  const ordered = { modes: ['queue'], queued: [movable] }
  expect(detail.parse({ ...view, delivery: ordered }).delivery).toEqual(ordered)
  const delivery = { modes: ['queue', 'steer'], queued: [item] }
  const held = detail.parse({ ...view, delivery })
  expect(held.delivery).toEqual(delivery)
  const append = { ...view, historyPage: { ...view.historyPage, append: true } }
  expect(mergeHistory(held, append).delivery).toBeUndefined()
  for (const invalid of [
    { status: 'delivered' },
    { id: 'other' },
    { canSendNow: 'true' },
    { moveDownToken: 'bad' },
  ]) {
    expect(
      detail.safeParse({ ...view, delivery: { ...delivery, queued: [{ ...item, ...invalid }] } }).success,
    ).toBe(false)
  }
  for (const mode of ['sendNow', 'interrupt']) {
    expect(detail.safeParse({ ...view, delivery: { ...delivery, modes: [mode] } }).success).toBe(false)
  }
})

it('groups deltas by AI SDK part without using another part as Markdown indentation', () => {
  const render = (...chunks: (typeof view.chunks)[number]['chunk'][]) =>
    threadMessages({ ...view, chunks: chunks.map((chunk) => ({ at: position.at, chunk })) }).at(-1)
  const proposal = { type: 'data-plan-delta', id: id + ':plan', delta: 'Draft' }
  expect(render(proposal, { ...proposal, delta: ' fragment' })?.parts).toEqual([
    { type: 'text', text: 'Draft fragment', state: 'streaming' },
  ])
  expect(
    render(
      proposal,
      { type: 'text-delta', id: proposal.id, delta: 'Revised' },
      { type: 'text-end', id: proposal.id },
    )?.text,
  ).toBe('Revised')
  expect(render(proposal, { type: 'text-end', id: proposal.id })?.text).not.toContain('Draft')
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
  expect(render(end, { type: 'text-end', id: end.id })?.parts).toEqual([
    { type: 'text', text: end.delta, state: 'done' },
  ])
  expect(render({ ...empty, id: result.id, delta: 'Insp' }, result)?.text).toBe('Inspected')
  expect(render({ ...end, id: crypto.randomUUID() + ':older' })?.parts).toEqual([
    { type: 'text', text: end.delta, state: 'done' },
  ])
})

it('keeps unfinalized data-plan-delta visible when run leaves running and suppresses it once finalized', () => {
  const proposal = { type: 'data-plan-delta', id: id + ':plan', delta: 'Draft plan' }
  const cases = [
    { status: 'stopped', stopping: false },
    { status: 'paused', stopping: false },
    { status: 'waiting_input', stopping: false },
    { status: 'running', stopping: true },
  ] as const

  for (const state of cases) {
    const nonLive = { ...view, thread: { ...view.thread, ...state } }
    const kept = threadMessages({
      ...nonLive,
      chunks: [
        { at: position.at, chunk: proposal },
        { at: position.at, chunk: { ...proposal, delta: ' v2' } },
      ],
    }).at(-1)
    expect(kept?.parts).toEqual([{ type: 'text', text: 'Draft plan v2', state: 'done' }])
    expect(kept?.text).toBe('Draft plan v2')

    const withText = threadMessages({
      ...nonLive,
      chunks: [
        { at: position.at, chunk: proposal },
        { at: position.at, chunk: { type: 'text', id: proposal.id, text: 'Final plan' } },
      ],
    }).at(-1)
    expect(withText?.text).toBe('Final plan')
    expect(withText?.parts).toEqual([{ type: 'text', text: 'Final plan', state: 'done' }])

    const withEnd = threadMessages({
      ...nonLive,
      chunks: [
        { at: position.at, chunk: proposal },
        { at: position.at, chunk: { type: 'text-end', id: proposal.id } },
      ],
    }).at(-1)
    expect(withEnd?.text).not.toContain('Draft plan')
  }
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
  const anchor = { kind: 'worker_run', runId: id }
  expect(render([receipt('Answer')])).toEqual([
    {
      id: id + ':result',
      from: 'coordinator',
      text: 'Answer',
      tools: [],
      branchAnchor: anchor,
      parts: [{ type: 'text', text: 'Answer', state: 'done' }],
    },
  ])
  expect(render([receipt(' '), { ...receipt(''), delivery }])).toEqual([
    {
      id: id + ':result',
      from: 'coordinator',
      text: '',
      tools: [],
      branchAnchor: anchor,
      parts: [],
      delivery,
    },
  ])
  expect(render([{ ...receipt('Saved'), delivery }])).toEqual([
    {
      id: id + ':result',
      from: 'coordinator',
      text: 'Saved',
      tools: [],
      branchAnchor: anchor,
      parts: [{ type: 'text', text: 'Saved', state: 'done' }],
      delivery,
    },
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
const turn = (index: number) => ({
  id: crypto.randomUUID(),
  message: 'Question ' + index,
  response: 'Answer ' + index,
  at: new Date(Date.UTC(2026, 11, 1, 8, index)).toISOString(),
  finishedAt: new Date(Date.UTC(2026, 11, 1, 8, index, 1)).toISOString(),
  outcome: 'answer' as const,
})

it('uses only the originating response model, even when a fork remaps copied chunks to a new run', () => {
  const next = crypto.randomUUID()
  const reply = (run: string, text: string, copied?: true) => ({
    at: { $mikka: 'date', value: chunk.at },
    copied,
    chunk: { type: 'text', id: run + ':' + text, text },
  })
  const attempts = [
    { runId: id, modelLabel: 'A' },
    { runId: next, modelLabel: 'B' },
  ]
  const page = detail.parse({
    ...view,
    thread: { ...view.thread, latestRunId: next, attempts },
    chunks: [reply(id, 'old'), reply(next, 'copy', true), reply(next, 'new'), reply('unknown', 'other')],
  })
  expect(threadMessages(page).map((row) => [row.text, row.modelLabel])).toEqual([
    ['question', undefined],
    ['old', 'A'],
    ['copy', undefined],
    ['new', 'B'],
    ['other', undefined],
  ])
})

it('keeps model labels with their original Foreman replies across pagination and model changes', () => {
  const first = { ...turn(1), modelLabel: 'Early' }
  const last = { ...turn(2), modelLabel: 'Later' }
  const page = recent([last])
  const history = olderTurns.parse({ threadId: id, turns: [first], before: null })
  expect(threadMessages(prepend(page, history, last.id)).map((row) => row.modelLabel)).toEqual([
    undefined,
    undefined,
    'Early',
    undefined,
    'Later',
  ])
})

function recent(turns: ReturnType<typeof turn>[], before: string | null = turns[0].id) {
  const foreman = { target: 'foreman', model: 'test', turns, before, turnId: turns.at(-1)!.id }
  return detail.parse({ ...view, foreman })
}

it('validates the opening Eve cursor and page size on both detail and older responses', () => {
  const first = turn(1)
  const page = { threadId: id, turns: [first], before: first.id }
  expect(olderTurns.parse(page)).toEqual(page)
  expect(olderTurns.safeParse({ ...page, before: undefined }).success).toBe(false)
  expect(olderTurns.safeParse({ ...page, threadId: 'another' }).success).toBe(false)
  for (const invalid of [
    { before: 'invalid' },
    { before: id },
    { turns: [] },
    { turns: [first, ...Array.from({ length: 100 }, (_, i) => turn(i + 2))] },
    { turns: [{ ...first, outcome: 'unknown' }] },
  ]) {
    const input = recent([first])
    expect(olderTurns.safeParse({ ...page, ...invalid }).success).toBe(false)
    expect(detail.safeParse({ ...input, foreman: { ...input.foreman, ...invalid } }).success).toBe(false)
  }
})

it('requests Eve by turn identity and keeps worker history on its own positional contract', async () => {
  const opening = turn(1)
  const result = { threadId: id, turns: [turn(0)], before: null }
  const worker = { chain: id, chunks: [], messages: [], before: null }
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const before = JSON.parse(String(init.body)).args[2]
    return Response.json({ version: 1, ok: true, result: before.turnId ? result : worker })
  })
  vi.stubGlobal('fetch', send)
  await expect(api.olderThread(id, opening.id)).resolves.toEqual(result)
  await expect(api.olderThread(id, position)).resolves.toEqual(worker)
  const payloads = send.mock.calls.map(([, init]) => JSON.parse(String(init.body)))
  expect(payloads).toEqual(
    [{ turnId: opening.id }, position].map((before) => ({
      version: 1,
      action: 'agents.getOlderIssueThread',
      args: [null, id, before],
    })),
  )
  vi.stubGlobal('fetch', async () => Response.json({ version: 1, ok: true, result: worker }))
  await expect(api.olderThread(id, opening.id)).rejects.toThrow()
})

it('advances only the requested Eve cursor, tolerates overlap, and rejects late or foreign pages', () => {
  const [a, b, c, d] = [turn(0), turn(1), turn(2), turn(3)]
  const initial = recent([c, d])
  const page = { threadId: id, turns: [b, { ...c, response: 'stale' }], before: b.id }
  expect(prepend(initial, page, b.id)).toBe(initial)
  expect(prepend(initial, { ...page, threadId: crypto.randomUUID() }, c.id)).toBe(initial)
  expect(prepend(initial, page, position)).toBe(initial)
  const expanded = prepend(initial, page, c.id)
  expect(expanded.foreman).toEqual({ ...initial.foreman, before: b.id, turns: [b, c, d] })
  expect(expanded.historyPage).toBe(initial.historyPage)
  expect(prepend(expanded, page, c.id)).toBe(expanded)
  const worker = prepend(expanded, { chain: id, before: null, chunks: [chunk], messages: [] }, position)
  expect(worker.historyPage.before).toBeNull()
  expect(worker.foreman).toBe(expanded.foreman)
  const final = prepend(worker, { threadId: id, before: null, turns: [a] }, b.id)
  expect(final.foreman?.turns).toEqual([a, b, c, d])
  expect(final.foreman?.before).toBeNull()
  expect(threadMessages(final).map((row) => row.text)).toEqual([
    view.thread.prompt,
    a.message,
    'ok',
    a.response,
    b.message,
    b.response,
    c.message,
    c.response,
    d.message,
    d.response,
  ])
})

it('keeps the loaded Eve prefix only across an overlapping window in the same thread', () => {
  const [a, b, c, d, e] = [turn(0), turn(1), turn(2), turn(3), turn(4)]
  const expanded = prepend(recent([b, c]), { threadId: id, before: null, turns: [a] }, b.id)
  const updated = { ...c, response: 'Latest answer' }
  const latest = recent([updated, d])
  for (const append of [true, false]) {
    const refreshed = mergeHistory(expanded, { ...latest, historyPage: { ...latest.historyPage, append } })
    expect(refreshed.foreman).toEqual({ ...latest.foreman, before: null, turns: [a, b, updated, d] })
  }
  const foreign = { ...latest, thread: { ...latest.thread, threadId: crypto.randomUUID() } }
  for (const page of [foreign, recent([d, e]), recent([c, d], null), view])
    expect(mergeHistory(expanded, page)).toEqual(page)
})

it('retains earlier Eve turns through a worker history conflict and requires a full worker reset', async () => {
  const [a, b, c, d] = [turn(0), turn(1), turn(2), turn(3)]
  const expanded = prepend(recent([b, c]), { threadId: id, before: null, turns: [a] }, b.id)
  const latest = recent([c, d])
  const reset = { ...latest, historyPage: { ...latest.historyPage, chain: crypto.randomUUID() } }
  const stale = { ...reset, historyPage: { ...reset.historyPage, append: true } }
  const send = vi.fn(async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body))
    return Response.json({ version: 1, ok: true, result: request.args[2].after ? stale : reset })
  })
  vi.stubGlobal('fetch', send)
  const refreshed = await api.thread(id, expanded)
  expect(send).toHaveBeenCalledTimes(2)
  expect(refreshed.historyPage).toEqual(reset.historyPage)
  expect(refreshed.foreman?.turns).toEqual([a, b, c, d])
  vi.stubGlobal('fetch', async () => Response.json({ version: 1, ok: true, result: stale }))
  await expect(api.thread(id, expanded)).rejects.toMatchObject({ status: 409 })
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
      category: 'timeout',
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

it('parses detail.plan and detail.runtimeCommands at the boundary and clears plan when an append omits it', () => {
  const plan = [
    { id: '1', text: 'Inspect schema', status: 'completed' as const },
    { id: '2', text: 'Wire checklist', status: 'in_progress' as const },
    { id: '3', text: 'Run vitest', status: 'pending' as const },
  ]
  const runtimeCommands = {
    harness: 'claude_code',
    commands: [
      { name: 'compact', description: 'Compact context', _meta: { source: 'claude-code' } },
      { name: 'review', description: 'Review diff', input: { hint: '[scope]' }, _meta: { source: 'skill' } },
    ],
    terminalSlashCommands: ['/compact'],
  }
  const initial = detail.parse({ ...view, plan, runtimeCommands })
  expect(initial.plan).toEqual(plan)
  expect(initial.runtimeCommands).toEqual(runtimeCommands)

  const settled = mergeHistory(
    initial,
    detail.parse({ ...view, historyPage: { ...view.historyPage, append: true }, runtimeCommands: null }),
  )
  expect(settled.plan).toBeUndefined()
  expect(settled.runtimeCommands).toBeNull()

  expect(detail.safeParse({ ...view, plan: [{ id: '1', text: 'Bad', status: 'done' }] }).success).toBe(false)
  expect(detail.safeParse({ ...view, runtimeCommands: { harness: 'codex', commands: [{}] } }).success).toBe(
    false,
  )
})

it('updates live tool output on preliminary chunks without completing or letting late preliminary chunks overwrite final output', () => {
  const runId = id
  const callId = runId + ':cmd-1'
  const streaming = detail.parse({
    ...view,
    chunks: [
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:01Z' },
        chunk: {
          type: 'tool-input-available',
          toolCallId: callId,
          toolName: 'bash',
          input: { command: 'pnpm test' },
        },
      },
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:02Z' },
        chunk: {
          type: 'tool-output-available',
          toolCallId: callId,
          preliminary: true,
          output: { exitCode: 1, output: 'running 1/3...' },
        },
      },
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:03Z' },
        chunk: {
          type: 'tool-output-available',
          toolCallId: callId,
          preliminary: true,
          output: { exitCode: null, output: 'running 2/3...' },
        },
      },
    ],
  })
  const runningTools = threadMessages(streaming).find((m) => m.from === 'coordinator')?.parts?.[0]
  expect(runningTools).toEqual({
    type: 'data-tools',
    data: [
      {
        id: callId,
        name: 'bash',
        startedAt: '2026-12-01T08:00:01Z',
        status: 'running',
        args: { command: 'pnpm test' },
        summary: 'pnpm test',
        output: { exitCode: null, output: 'running 2/3...' },
      },
    ],
  })

  const completed = detail.parse({
    ...streaming,
    chunks: [
      ...streaming.chunks.map((c) => ({ ...c, at: { $mikka: 'date', value: c.at } })),
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:05Z' },
        chunk: {
          type: 'tool-output-available',
          toolCallId: callId,
          output: { exitCode: 1, output: 'final failure output' },
        },
      },
      {
        at: { $mikka: 'date', value: '2026-12-01T08:00:06Z' },
        chunk: {
          type: 'tool-output-available',
          toolCallId: callId,
          preliminary: true,
          output: { exitCode: null, output: 'stale preliminary tail' },
        },
      },
    ],
  })
  const finishedTools = threadMessages(completed).find((m) => m.from === 'coordinator')?.parts?.[0]
  expect(finishedTools).toEqual({
    type: 'data-tools',
    data: [
      {
        id: callId,
        name: 'bash',
        startedAt: '2026-12-01T08:00:01Z',
        completedAt: '2026-12-01T08:00:05Z',
        status: 'error',
        args: { command: 'pnpm test' },
        summary: 'pnpm test',
        output: { exitCode: 1, output: 'final failure output' },
      },
    ],
  })
})
