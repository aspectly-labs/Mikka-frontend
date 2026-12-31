import type { ClientSession, SessionStreamEvent } from 'eve/client'
import { ApiError } from './error'
import type { Message } from './contracts'
import { boundPayload, extractToolSummary, type MessagePart, type ToolCall } from './thread-messages'

export type StreamSnapshot = { text: string; parts: MessagePart[] }
export const EMPTY_STREAM: StreamSnapshot = { text: '', parts: [] }

export function pendingTurn(items: Message[], submissionId: string, reply: string) {
  const echo = items.findIndex((item) => item.from === 'person' && item.submissionId === submissionId)
  if (echo < 0) return { items, showPerson: true, reply }
  // Only the person message carries submissionId. Compare within this turn.
  for (let index = echo + 1; index < items.length; index++) {
    const item = items[index]
    if (item.from === 'person') break
    if (item.from !== 'coordinator' || !item.text) continue
    if (item.text.startsWith(reply)) return { items, showPerson: false, reply: '' }
    if (reply.startsWith(item.text)) {
      return { items: items.with(index, { ...item, text: reply }), showPerson: false, reply: '' }
    }
  }
  return { items, showPerson: false, reply }
}

export type Submission = {
  id: string
  botId: string
  expectedModelId: string
  expectedQuestionId: string | null
  owner: string
  workspace: string
  text: string
  mentions?: { kind: 'bot'; id: string; label: string; start: number; end: number }[]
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
  ignoredCalls: Set<string>
}

export function createStreamState(): StreamState {
  return {
    order: [],
    texts: new Map(),
    reasonings: new Map(),
    calls: new Map(),
    ignoredCalls: new Set(),
  }
}

function updateContent(
  order: StreamOrderItem[],
  map: Map<string, TextEntry>,
  kind: 'text' | 'reasoning',
  partId: string,
  value: string,
  replace: boolean,
) {
  let entry = map.get(partId)
  if (!entry) {
    entry = { text: '', streaming: !replace }
    map.set(partId, entry)
    order.push({ kind, id: partId })
  }
  entry.text = replace ? value : entry.text + value
  entry.streaming = !replace
  return true
}

export function applyStreamEvent(state: StreamState, event: SessionStreamEvent): boolean {
  if (event.type === 'content.completed' && typeof event.data.value === 'string') {
    const { kind, partId, value } = event.data
    if (kind === 'text') return updateContent(state.order, state.texts, 'text', partId, value, true)
    if (kind === 'reasoning')
      return updateContent(state.order, state.reasonings, 'reasoning', partId, value, true)
    return false
  }
  if (event.type === 'content.delta') {
    const { kind, partId, delta } = event.data
    if (kind === 'text' || state.texts.has(partId))
      return updateContent(state.order, state.texts, 'text', partId, delta, false)
    if (kind === 'reasoning' || state.reasonings.has(partId))
      return updateContent(state.order, state.reasonings, 'reasoning', partId, delta, false)
    return false
  }
  if (event.type === 'call.input') {
    const { callId, name, kind } = event.data
    if (kind === 'control') {
      state.ignoredCalls.add(callId)
      return false
    }
    if (!name || state.calls.has(callId) || state.ignoredCalls.has(callId)) return false
    state.calls.set(callId, { id: callId, name, status: 'running', startedAt: event.meta.at })
    state.order.push({ kind: 'call', id: callId })
    return true
  }
  if (event.type === 'call.requested') {
    const { callId, capability, input, inputError } = event.data
    if (capability.hidden || capability.kind === 'control') {
      state.ignoredCalls.add(callId)
      return state.calls.delete(callId)
    }
    let call = state.calls.get(callId)
    const name = capability.label || capability.name
    if (!call) {
      call = { id: callId, name, status: 'running', startedAt: event.meta.at }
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
  for await (const event of delivery.stream({ signal })) {
    signal.throwIfAborted()
    if (
      event.type === 'delivery.settled' &&
      event.data.deliveryId === delivery.deliveryId &&
      ['failed', 'refused'].includes(event.data.outcome)
    )
      throw new ApiError(422)
    if (applyStreamEvent(state, event)) render(snapshotStream(state))
  }
}

export function appendText(parts: Map<string, string>, event: SessionStreamEvent) {
  if (
    event.type === 'content.completed' &&
    event.data.kind === 'text' &&
    typeof event.data.value === 'string'
  ) {
    parts.set(event.data.partId, event.data.value)
    return true
  }
  if (event.type === 'content.delta') {
    const { kind, partId, delta } = event.data
    if (kind === 'text' || parts.has(partId)) {
      parts.set(partId, (parts.get(partId) ?? '') + delta)
      return true
    }
  }
  return false
}
