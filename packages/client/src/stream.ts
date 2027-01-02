import type { ClientSession, SessionStreamEvent } from 'eve/client'
import type { StructuredMention } from './composer-shared'
import { ApiError } from './error'
import type { Message, MessagePart, ToolCall } from './contracts'
import { boundPayload, extractToolSummary } from './thread-messages'

export type StreamSnapshot = { streamId?: string; text: string; parts: MessagePart[] }
export const EMPTY_STREAM: StreamSnapshot = { text: '', parts: [] }

type ChatRow = Message | (Omit<Message, 'position' | 'createdAt'> & { position?: never })

export function pendingTurn(
  items: Message[],
  pending: Pick<Submission, 'id' | 'text' | 'image' | 'quote'>,
  stream: StreamSnapshot,
): { items: ChatRow[]; streaming: boolean } {
  const { streamId, text, parts } = stream
  const saved = streamId && items.find((item) => item.from === 'coordinator' && item.streamId === streamId)
  if (saved) {
    // Stop, corrections and redactions are authoritative. A prefix alone must not discard live parts.
    if (saved.stopped || saved.artifacts?.length || !text.startsWith(saved.text) || !text)
      return { items, streaming: false }
    return { items: items.with(items.indexOf(saved), { ...saved, text, parts }), streaming: true }
  }
  const rows: ChatRow[] = [...items]
  const echo = items.findIndex((item) => item.from === 'person' && item.submissionId === pending.id)
  if (echo < 0)
    rows.push({
      from: 'person',
      submissionId: pending.id,
      text: pending.text,
      ...(pending.quote ? { quote: pending.quote } : {}),
      tools: [],
      images: pending.image ? 1 : 0,
    })
  if (!parts.length) return { items: rows, streaming: false }
  const next = echo < 0 ? -1 : items.findIndex((item, index) => index > echo && item.from === 'person')
  rows.splice(next < 0 ? rows.length : next, 0, { from: 'coordinator', streamId, text, tools: [], parts })
  return { items: rows, streaming: true }
}

export type Submission = {
  id: string
  botId: string
  expectedModelId: string
  expectedQuestionId: string | null
  owner: string
  workspace: string
  text: string
  quote?: Message['quote']
  mentions?: StructuredMention[]
  image?: { data: string; mediaType: string }
}
type Created = Awaited<ReturnType<ClientSession['send']>>

export async function send(input: Submission, signal: AbortSignal): Promise<Created> {
  const { Client, ClientError } = await import('eve/client')
  const client = new Client({ baseUrl: '/mikka/api/agents?botId=' + encodeURIComponent(input.botId) })
  try {
    const { delivery } = await client.sessions.create({
      message: input.image
        ? [
            { type: 'text', text: input.text },
            { type: 'file', ...input.image },
          ]
        : input.text,
      clientContext: {
        expectedOwnerId: input.owner,
        expectedWorkspaceId: input.workspace,
        expectedModelId: input.expectedModelId,
        expectedQuestionId: input.expectedQuestionId,
        botId: input.botId,
        ...(input.quote ? { quote: input.quote } : {}),
        ...(input.mentions?.length ? { mentions: input.mentions } : {}),
      },
      headers: {
        'x-mikka-submission-id': input.id,
        'Idempotency-Key': input.id,
        'X-Mikka-Api-Version': '1',
      },
      signal,
    })
    return delivery
  } catch (error) {
    if (!ClientError.is(error)) throw error
    throw new ApiError(
      error.code === 'submissionConflict' ? 409 : error.status,
      error.code,
      error.headers['x-request-id'],
    )
  }
}

type TextEntry = { text: string; streaming: boolean }
type StreamOrderItem = { kind: 'text' | 'reasoning' | 'call'; id: string }

export type StreamState = {
  order: StreamOrderItem[]
  texts: Map<string, TextEntry>
  reasonings: Map<string, TextEntry>
  calls: Map<string, ToolCall>
  pendingStarts: Map<string, string>
  ignoredCalls: Set<string>
}

export function createStreamState(): StreamState {
  return {
    order: [],
    texts: new Map(),
    reasonings: new Map(),
    calls: new Map(),
    pendingStarts: new Map(),
    ignoredCalls: new Set(),
  }
}

function appendContentDelta(
  order: StreamOrderItem[],
  map: Map<string, TextEntry>,
  kind: 'text' | 'reasoning',
  partId: string,
  delta: string,
) {
  let entry = map.get(partId)
  if (entry && !entry.streaming) return false
  if (!entry) {
    entry = { text: '', streaming: true }
    map.set(partId, entry)
    order.push({ kind, id: partId })
  }
  entry.text += delta
  return true
}

function completeContent(
  order: StreamOrderItem[],
  map: Map<string, TextEntry>,
  kind: 'text' | 'reasoning',
  partId: string,
  text?: string,
) {
  let entry = map.get(partId)
  if (text === undefined) {
    if (!entry || !entry.streaming) return false
    entry.streaming = false
    return true
  }
  if (!entry) {
    entry = { text, streaming: false }
    map.set(partId, entry)
    order.push({ kind, id: partId })
  } else {
    entry.text = text
    entry.streaming = false
  }
  return true
}

export function applyStreamEvent(state: StreamState, event: SessionStreamEvent): boolean {
  if (event.type === 'content.completed') {
    const { kind, partId, value, fallbackText } = event.data
    const text =
      typeof value === 'string' ? value : typeof fallbackText === 'string' ? fallbackText : undefined
    if (kind === 'text') return completeContent(state.order, state.texts, 'text', partId, text)
    if (kind === 'reasoning') return completeContent(state.order, state.reasonings, 'reasoning', partId, text)
    return false
  }
  if (event.type === 'content.delta') {
    const { kind, partId, delta } = event.data
    if (kind === 'text' || state.texts.has(partId))
      return appendContentDelta(state.order, state.texts, 'text', partId, delta)
    if (kind === 'reasoning' || state.reasonings.has(partId))
      return appendContentDelta(state.order, state.reasonings, 'reasoning', partId, delta)
    return false
  }
  if (event.type === 'call.input') {
    const { callId, kind } = event.data
    if (kind === 'control') state.ignoredCalls.add(callId)
    else if (!state.pendingStarts.has(callId) && !state.ignoredCalls.has(callId))
      state.pendingStarts.set(callId, event.meta.at)
    return false
  }
  if (event.type === 'call.requested') {
    const { callId, capability, input, inputError } = event.data
    const startedAt = state.pendingStarts.get(callId) ?? event.meta.at
    state.pendingStarts.delete(callId)
    if (capability.hidden || capability.kind === 'control') {
      state.ignoredCalls.add(callId)
      return state.calls.delete(callId)
    }
    let call = state.calls.get(callId)
    const name = capability.label || capability.name
    if (!call) {
      call = { id: callId, name, status: 'running', startedAt }
      state.calls.set(callId, call)
      state.order.push({ kind: 'call', id: callId })
    } else {
      call.name = name
    }
    if (input !== undefined) {
      const bounded = boundPayload(input)
      if (bounded !== undefined) call.args = bounded
      call.summary ??= extractToolSummary(input)
    }
    if (inputError) {
      call.status = 'error'
      call.error = inputError.message
    }
    return true
  }
  if (event.type === 'call.progress') {
    const call = state.calls.get(event.data.callId)
    if (!call || call.completedAt) return false
    const bounded = boundPayload(event.data.output)
    if (bounded !== undefined) call.output = bounded
    return true
  }
  if (event.type === 'call.settled') {
    const { callId, outcome, output, error, reason } = event.data
    state.pendingStarts.delete(callId)
    const call = state.calls.get(callId)
    if (!call) return false
    call.status = outcome === 'completed' ? 'completed' : 'error'
    call.completedAt = event.meta.at
    if (output !== undefined) {
      const bounded = boundPayload(output)
      if (bounded !== undefined) call.output = bounded
    }
    if (error?.message) call.error = error.message
    else if (outcome !== 'completed' && reason) call.error = reason
    return true
  }
  return false
}

export function snapshotStream(state: StreamState): StreamSnapshot {
  const parts: MessagePart[] = []
  const textBlocks: string[] = []
  for (const entry of state.order) {
    if (entry.kind === 'text') {
      const item = state.texts.get(entry.id)
      if (item?.text.trim()) {
        textBlocks.push(item.text)
        parts.push({ type: 'text', text: item.text, state: item.streaming ? 'streaming' : 'done' })
      }
    } else if (entry.kind === 'reasoning') {
      const item = state.reasonings.get(entry.id)
      if (item?.text.trim()) {
        parts.push({
          type: 'reasoning',
          id: entry.id,
          text: item.text,
          state: item.streaming ? 'streaming' : 'done',
        })
      }
    } else {
      const call = state.calls.get(entry.id)
      if (!call) continue
      const copy = { ...call }
      const last = parts.at(-1)
      if (last?.type === 'data-tools') last.data.push(copy)
      else parts.push({ type: 'data-tools', data: [copy] })
    }
  }
  return { text: textBlocks.join('\n\n'), parts }
}

// Eve owns event ordering and resumption. Keep only the active delivery's visible parts.
export async function follow(
  delivery: Created,
  signal: AbortSignal,
  render: (snapshot: StreamSnapshot) => void,
) {
  const state = createStreamState()
  let turnId: string | undefined
  for await (const event of delivery.stream({ signal })) {
    signal.throwIfAborted()
    if (
      event.type === 'delivery.settled' &&
      event.data.deliveryId === delivery.deliveryId &&
      ['failed', 'refused'].includes(event.data.outcome)
    )
      throw new ApiError(422)
    if (event.type === 'delivery.consumed' && event.data.deliveryId === delivery.deliveryId)
      turnId = event.data.turnId
    if (!turnId || (event.scope?.turnId && event.scope.turnId !== turnId)) continue
    if (applyStreamEvent(state, event))
      render({ ...snapshotStream(state), streamId: `eve:${delivery.sessionId}:${turnId}` })
  }
}
