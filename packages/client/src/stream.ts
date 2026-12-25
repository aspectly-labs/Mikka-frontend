import type { ClientSession, SessionStreamEvent } from 'eve/client'
import { ApiError } from './error'
import type { Message } from './contracts'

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
  owner: string
  workspace: string
  text: string
  dispatch?: { agent: 'codex' | 'claude_code'; environmentId?: string; cloud: boolean }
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
        botId: input.botId,
        ...(input.dispatch && {
          taskCommand: {
            version: 1,
            intent: 'create_and_dispatch',
            description: input.text,
            agent: input.dispatch.agent,
            ...(input.dispatch.environmentId && { run: { environmentId: input.dispatch.environmentId } }),
          },
          ...(input.dispatch.cloud && { taskDestination: { kind: 'cloud' } }),
        }),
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
    if (ClientError.is(error)) {
      const requestId =
        'requestId' in error && typeof error.requestId === 'string'
          ? error.requestId
          : 'response' in error &&
              error.response &&
              typeof error.response === 'object' &&
              'headers' in error.response &&
              error.response.headers instanceof Headers
            ? (error.response.headers.get('x-request-id') ?? '')
            : ''
      throw new ApiError(
        error.code === 'submissionConflict' ? 409 : error.status,
        error.code ?? '',
        requestId,
      )
    }
    throw error
  }
}

// Eve owns event ordering and resumption. Keep only the active delivery's visible text.
export async function follow(delivery: Created, signal: AbortSignal, render: (text: string) => void) {
  const parts = new Map<string, string>()
  for await (const event of delivery.stream({ signal })) {
    signal.throwIfAborted()
    if (
      event.type === 'delivery.settled' &&
      event.data.deliveryId === delivery.deliveryId &&
      ['failed', 'refused'].includes(event.data.outcome)
    )
      throw new ApiError(422)
    if (appendText(parts, event)) render([...parts.values()].join('\n\n'))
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
