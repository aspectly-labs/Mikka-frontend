import type { TextUIPart } from 'ai'
import type { Message, MessagePart, ToolCall, ReasoningPart } from './contracts'
import type { Detail, ReportedDelivery } from './thread'
import { extractCardEnvelope, type CardEnvelope } from './thread-card-envelope'

export type { CardEnvelope }

export type ThreadBranchAnchor =
  | { kind: 'foreman_turn'; attemptId: string }
  | { kind: 'worker_message'; messageId: string }
  | { kind: 'worker_run'; runId: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isUuid = (value?: string): value is string => Boolean(value && UUID_RE.test(value))

type Item = Pick<Message, 'from' | 'text' | 'tools' | 'id' | 'modelLabel'> & {
  delivery?: ReportedDelivery
  documents?: Detail['chunks'][number]['documents']
  parts?: MessagePart[]
  quoteSourceRunId?: string
  branchAnchor?: ThreadBranchAnchor
  foreman?: boolean
  childThreadId?: string
}

function upsertCard(row: Item, card: CardEnvelope) {
  const parts = (row.parts ??= [])
  const i = parts.findIndex((p) => p.type === 'data-card' && p.data.id === card.id)
  const next: MessagePart = { type: 'data-card', id: card.id, data: card }
  if (i >= 0) parts[i] = next
  else parts.push(next)
}

const SUMMARY_KEYS = [
  'command',
  'cmd',
  'file_path',
  'path',
  'notebook_path',
  'file',
  'pattern',
  'url',
  'query',
  'title',
  'description',
] as const
const SUMMARY_MAX = 160
const PAYLOAD_MAX = 4096
const ERROR_MAX = 2048

function clipText(value: string, limit: number) {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return undefined
  return clean.length > limit ? clean.slice(0, limit - 1) + '…' : clean
}

export function extractToolSummary(input: unknown): string | undefined {
  if (typeof input === 'string') return clipText(input, SUMMARY_MAX)
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined
  const record = input as Record<string, unknown>
  for (const key of SUMMARY_KEYS) {
    const candidate = record[key]
    if (typeof candidate === 'string') {
      const clipped = clipText(candidate, SUMMARY_MAX)
      if (clipped) return clipped
    }
  }
  if (Array.isArray(record.files)) {
    const files = record.files.filter((entry): entry is string => typeof entry === 'string' && !!entry.trim())
    if (files.length)
      return clipText(files.length > 1 ? `${files[0]} (+${files.length - 1})` : files[0], SUMMARY_MAX)
  }
  return undefined
}

export function boundPayload(value: unknown, limit = PAYLOAD_MAX): unknown {
  if (value === undefined || value === null) return undefined
  if (typeof value === 'string') return value.length > limit ? value.slice(0, limit) + '…' : value
  const serialized = JSON.stringify(value)
  if (serialized === undefined) return undefined
  return serialized.length <= limit ? value : serialized.slice(0, limit) + '…'
}

function nonZeroExitCode(output: unknown) {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return false
  const code = (output as Record<string, unknown>).exitCode
  return typeof code === 'number' && Number.isFinite(code) && code !== 0
}

// The backend already masks sensitive fields before emitting chunk history.
// Bound serialized payloads and keep the host-scoped call id as the join key.
function collectCall(calls: Map<string, ToolCall>, event: Detail['chunks'][number], liveRun?: string) {
  const { type, toolName, toolCallId, preliminary, input, output, errorText, toolDurationMs } = event.chunk
  const complete = type === 'tool-output-available' && !preliminary
  const failed =
    type === 'tool-output-error' ||
    type === 'tool-input-error' ||
    type === 'tool-output-denied' ||
    (complete && nonZeroExitCode(output))
  const existing = toolCallId ? calls.get(toolCallId) : undefined
  let call = existing
  if (
    !call &&
    toolName?.trim() &&
    ['tool-input-start', 'tool-input-available', 'tool-input-error'].includes(type)
  ) {
    const id = toolCallId || 'recorded-' + calls.size
    const live = liveRun && toolCallId?.startsWith(liveRun + ':')
    call = { id, name: toolName.trim(), startedAt: event.at, status: live ? 'running' : 'recorded' }
    calls.set(id, call)
  }
  if (!call) return undefined
  if (input !== undefined) {
    const bounded = boundPayload(input)
    if (bounded !== undefined) call.args = bounded
    call.summary ??= extractToolSummary(input)
  }
  if (output !== undefined && !(preliminary && call.completedAt)) {
    const bounded = boundPayload(output)
    if (bounded !== undefined) call.output = bounded
  }
  if (errorText) call.error = boundPayload(errorText, ERROR_MAX) as string
  if (typeof toolDurationMs === 'number' && Number.isFinite(toolDurationMs) && toolDurationMs >= 0) {
    call.durationMs = toolDurationMs
  }
  if ((failed || complete) && !call.completedAt) {
    call.status = failed ? 'error' : 'completed'
    call.completedAt = event.at
  }
  return existing ? undefined : call
}

function runOf(id?: string) {
  const colon = id?.indexOf(':')
  return colon && colon > 0 ? id?.slice(0, colon) : undefined
}

function foremanMessages(view: Detail) {
  const turns: { at: string; row: Item }[] = []
  for (const turn of view.foreman?.turns ?? []) {
    const branchAnchor: ThreadBranchAnchor | undefined = isUuid(turn.id)
      ? { kind: 'foreman_turn', attemptId: turn.id }
      : undefined
    turns.push({
      at: turn.at,
      row: { id: turn.id, from: 'person', text: turn.message, tools: [], branchAnchor },
    })
    if (turn.outcome === 'execution' && turn.childThreadId && turn.finishedAt) {
      turns.push({
        at: turn.finishedAt,
        row: {
          id: turn.id + ':work',
          childThreadId: turn.childThreadId,
          foreman: true,
          from: 'coordinator',
          text: '',
          tools: [],
        },
      })
    } else if (turn.response && turn.finishedAt)
      turns.push({
        at: turn.finishedAt,
        row: {
          id: turn.id + ':reply',
          foreman: true,
          from: 'coordinator',
          text: turn.response,
          tools: [],
          modelLabel: turn.modelLabel,
          branchAnchor,
        },
      })
  }
  return turns
}

type FoldState = {
  blocks: Map<Item, Map<string | undefined, TextUIPart>>
  reasoningBlocks: Map<Item, Map<string | undefined, ReasoningPart>>
  textByKey: Map<string, TextUIPart[]>
  reasoningByKey: Map<string, ReasoningPart[]>
}

function createFoldState(): FoldState {
  return {
    blocks: new Map(),
    reasoningBlocks: new Map(),
    textByKey: new Map(),
    reasoningByKey: new Map(),
  }
}

function scopeKey(copied: boolean | undefined, id: string | undefined) {
  return id ? (copied ? 'copy:' : '') + id : undefined
}

function trackKeyedPart<T extends { state?: 'streaming' | 'done' }>(
  index: Map<string, T[]>,
  key: string | undefined,
  part: T,
) {
  if (!key) return
  const list = index.get(key)
  if (list) {
    for (const prior of list) prior.state = 'done'
    list.push(part)
  } else {
    index.set(key, [part])
  }
}

function appendStreamBlock<T extends TextUIPart | ReasoningPart>(
  rowBlocks: Map<Item, Map<string | undefined, T>>,
  keyIndex: Map<string, T[]>,
  row: Item,
  event: Detail['chunks'][number],
  kind: 'text' | 'reasoning',
  liveRun?: string,
) {
  const { type, id, text, delta } = event.chunk
  const parts = rowBlocks.get(row) ?? new Map<string | undefined, T>()
  rowBlocks.set(row, parts)
  const partId = type === kind && !id ? '#' + parts.size : id
  let part = parts.get(partId)
  if (!part) {
    part = (
      kind === 'reasoning'
        ? { type: 'reasoning', text: '', ...(id ? { id } : {}) }
        : { type: 'text', text: '' }
    ) as T
    parts.set(partId, part)
    trackKeyedPart(keyIndex, scopeKey(event.copied, partId), part)
    ;(row.parts ??= []).push(part)
  }
  const isDelta =
    kind === 'text'
      ? type === 'text-delta' || type === 'data-plan-delta'
      : type === 'reasoning-start' || type === 'reasoning-delta'
  const streaming = isDelta && !event.copied && liveRun && id?.startsWith(liveRun + ':')
  part.text = type === kind && id && text ? text : part.text + (delta ?? text ?? '')
  part.state = streaming ? 'streaming' : 'done'
}

const appendTextBlock = (state: FoldState, row: Item, event: Detail['chunks'][number], liveRun?: string) =>
  appendStreamBlock(state.blocks, state.textByKey, row, event, 'text', liveRun)

const appendReasoningBlock = (
  state: FoldState,
  row: Item,
  event: Detail['chunks'][number],
  liveRun?: string,
) => appendStreamBlock(state.reasoningBlocks, state.reasoningByKey, row, event, 'reasoning', liveRun)

function appendToolCall(row: Item, call: ToolCall) {
  row.tools.push(call.name)
  // Only adjacent calls share a disclosure. Their results update existing cards without moving them.
  const parts = (row.parts ??= [])
  const group = parts.at(-1)
  if (group?.type === 'data-tools') group.data.push(call)
  else parts.push({ type: 'data-tools', data: [call] })
}

function extractChunkContent(event: Detail['chunks'][number], finalized: ReadonlySet<string>) {
  const { type, delta, text, id } = event.chunk
  const draft = type === 'data-plan-delta' && !event.copied && Boolean(id && !finalized.has(id))
  const content = type === 'text-delta' || draft ? delta : type === 'text' ? text : undefined
  const reasoning =
    type === 'reasoning-delta'
      ? delta
      : type === 'reasoning'
        ? text
        : type === 'reasoning-start'
          ? ''
          : undefined
  return { content, reasoning }
}

function applyEndMarker(state: FoldState, event: Detail['chunks'][number]) {
  const key = scopeKey(event.copied, event.chunk.id)
  if (!key) return
  if (event.chunk.type === 'text-end') {
    for (const part of state.textByKey.get(key) ?? []) part.state = 'done'
  } else if (event.chunk.type === 'reasoning-end') {
    for (const part of state.reasoningByKey.get(key) ?? []) part.state = 'done'
  }
}

function finalizeRowParts(row: Item, textParts?: Map<string | undefined, TextUIPart>) {
  if (row.parts) {
    row.parts = row.parts.filter((part) =>
      part.type === 'data-tools' || part.type === 'data-card' ? true : Boolean(part.text.trim()),
    )
  }
  if (textParts) {
    row.text = [...textParts.values()]
      .map((part) => part.text)
      .filter((value) => value.trim())
      .join('\n\n')
  }
}

// A proposed plan can differ from the finished item. Resolve after
// merging pages, even when the final text arrived in a later fetch.
function collectFinalizedIds(chunks: Detail['chunks']) {
  const finalized = new Set<string>()
  for (const { chunk, copied } of chunks) {
    if (
      !copied &&
      chunk.id &&
      (chunk.type === 'text' || chunk.type === 'text-delta' || chunk.type === 'text-end')
    )
      finalized.add(chunk.id)
  }
  return finalized
}

export function projectRunParts(
  view: Detail,
  runId: string,
): { parts: MessagePart[]; text: string; tools: string[] } {
  const prefix = runId + ':'
  const liveRun =
    !view.thread.stopping && view.thread.status === 'running' && view.thread.latestRunId === runId
      ? runId
      : undefined
  const scoped = view.chunks
    .filter(
      (event) =>
        !event.copied && (event.chunk.id?.startsWith(prefix) || event.chunk.toolCallId?.startsWith(prefix)),
    )
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const finalized = collectFinalizedIds(scoped)
  const calls = new Map<string, ToolCall>()
  const state = createFoldState()
  const row: Item = { id: runId, from: 'coordinator', text: '', tools: [] }
  for (const event of scoped) {
    const call = event.chunk.type.startsWith('tool-') ? collectCall(calls, event, liveRun) : undefined
    const card = extractCardEnvelope(event.chunk)
    const { content, reasoning } = extractChunkContent(event, finalized)
    applyEndMarker(state, event)
    if (call) appendToolCall(row, call)
    if (card) upsertCard(row, card)
    if (reasoning !== undefined) appendReasoningBlock(state, row, event, liveRun)
    if (content) appendTextBlock(state, row, event, liveRun)
  }
  finalizeRowParts(row, state.blocks.get(row))
  return { parts: row.parts ?? [], text: row.text, tools: row.tools }
}

export function threadMessages(view: Detail) {
  const models = new Map(view.thread.attempts?.map((attempt) => [attempt.runId, attempt.modelLabel]))
  // A fork keeps the original content under the child run's namespace.
  // Its calls, text streams and model attribution must stay separate.
  const calls = new Map<string, ToolCall>()
  const copies = new Map<string, ToolCall>()
  let copied: boolean | undefined
  const activeId = view.foreman?.target === 'foreman' ? view.foreman.turnId : view.thread.latestRunId
  const liveRun =
    !view.thread.stopping && view.thread.status === 'running' ? (activeId ?? undefined) : undefined
  const rows: Item[] = []
  const state = createFoldState()
  if (view.thread.prompt)
    rows.push({ id: view.thread.threadId, from: 'person', text: view.thread.prompt, tools: [] })
  const turns = foremanMessages(view)
  const finalized = collectFinalizedIds(view.chunks)
  const events = [...turns, ...view.messages, ...view.chunks].sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  )
  for (const event of events) {
    if ('row' in event) {
      rows.push(event.row)
      continue
    }
    if ('mine' in event) {
      rows.push({
        id: event.id,
        quoteSourceRunId: event.mine && !event.systemEvent ? (event.sourceRunId ?? undefined) : undefined,
        branchAnchor:
          event.mine && !event.systemEvent && isUuid(event.id)
            ? { kind: 'worker_message', messageId: event.id }
            : undefined,
        from: event.mine ? 'person' : 'event',
        text: event.mine ? event.text : event.author + ' · ' + event.text,
        tools: [],
      })
      continue
    }
    const call = event.chunk.type.startsWith('tool-')
      ? event.copied
        ? collectCall(copies, event)
        : collectCall(calls, event, liveRun)
      : undefined
    const card = extractCardEnvelope(event.chunk)
    const { content, reasoning } = extractChunkContent(event, finalized)
    applyEndMarker(state, event)
    if (call || card || content || reasoning !== undefined || event.delivery || event.documents?.length) {
      // A CLI can announce text, run tools and then submit a result. They
      // share a reply until a person, another run or a final receipt intervenes.
      let last = rows.at(-1)
      const id = event.chunk.id ?? call?.id
      const run = runOf(id) ?? event.delivery?.turnRunId
      const prior = runOf(last?.id)
      if (
        last?.from !== 'coordinator' ||
        last.foreman ||
        copied !== event.copied ||
        last.delivery ||
        last.documents ||
        (run && prior && run !== prior)
      ) {
        copied = event.copied
        last = {
          id,
          from: 'coordinator',
          text: '',
          tools: [],
          modelLabel: !copied && run ? models.get(run) : undefined,
          branchAnchor: !copied && isUuid(run) ? { kind: 'worker_run', runId: run } : undefined,
        }
        rows.push(last)
      }
      if (call) appendToolCall(last, call)
      if (card) upsertCard(last, card)
      if (reasoning !== undefined) appendReasoningBlock(state, last, event, liveRun)
      if (content) appendTextBlock(state, last, event, liveRun)
      if (event.delivery) {
        last.delivery = event.delivery
        if (!copied && !last.branchAnchor && isUuid(event.delivery.turnRunId)) {
          last.branchAnchor = { kind: 'worker_run', runId: event.delivery.turnRunId }
        }
      }
      if (event.documents?.length) last.documents = event.documents
    }
  }
  for (const row of rows) finalizeRowParts(row, state.blocks.get(row))
  return rows.filter(
    (row) =>
      row.from !== 'coordinator' ||
      row.text.trim() ||
      row.tools.length ||
      row.parts?.length ||
      row.delivery ||
      row.documents ||
      row.childThreadId,
  )
}
