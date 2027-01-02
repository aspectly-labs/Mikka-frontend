import * as z from 'zod/mini'
import { desktop } from './desktop'
import { ApiError } from './error'
import {
  classifyNdjsonLine,
  eventsFromCommit,
  parseStreamEvent,
  readNdjsonLines,
  type SessionStreamEvent,
} from './eve-protocol'
import { webTransport } from './servers'
import { readFailure } from './transport'

export type { SessionStreamEvent }

const EVE_STREAM_VERSION = '27'
const STREAM_HEADERS = { 'X-Mikka-Api-Version': '1' }
const IDLE_TIMEOUT_MS = 30_000
const RETRY_BASE_MS = 250
const RETRY_MAX_MS = 5_000
const MAX_OPEN_ATTEMPTS = 12
const MAX_DISCONNECTS = 12
const RETRYABLE_STATUSES = new Set([404, 409, 425, 500, 502, 503, 504])

export type Delivery = {
  sessionId: string
  deliveryId: string
  stream(options?: { signal?: AbortSignal }): AsyncIterable<SessionStreamEvent>
}

export type StreamOptions = {
  idleTimeoutMs?: number
  retryBaseMs?: number
  maxAttempts?: number
}

const acceptedSessionSchema = z.object({
  sessionId: z.optional(z.string()),
  deliveryId: z.string().check(z.minLength(1)),
})

export function agentUrl(botId: string, route: string, startIndex?: number) {
  const params = new URLSearchParams({ botId })
  if (startIndex !== undefined && startIndex > 0) params.set('startIndex', String(startIndex))
  return '/mikka/api/agents/eve/v1/' + route + '?' + params.toString()
}

function verifyTransport(response: Response) {
  const current = webTransport()
  if (current && !current(response)) throw new ApiError(409, 'web_connection_session_changed')
}

async function toAgentError(response: Response) {
  const { error } = await readFailure(response)
  verifyTransport(response)
  const code = error.code || 'http_error'
  const status = code === 'submissionConflict' ? 409 : error.status
  return new ApiError(
    status,
    code,
    error.requestId,
    error.serverMessage,
    error.sessionActive,
    error.sourceCode,
    error.detail,
  )
}

function isDisconnectError(error: unknown) {
  if (error instanceof DOMException) return error.name === 'AbortError'
  if (!(error instanceof Error)) return false
  const code = 'code' in error && typeof error.code === 'string' ? error.code : undefined
  if (error.name === 'AbortError' || error.message === 'terminated' || code === 'UND_ERR_SOCKET') return true
  if (
    error instanceof TypeError &&
    /^(?:failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.)$/i.test(
      error.message,
    )
  )
    return true
  return /abort|cancel|disconnect|premature close|socket|terminated/i.test(error.message)
}

function isRetryableOpenError(error: unknown) {
  if (error instanceof ApiError) {
    if (
      error.code === 'session_version_unsupported' ||
      error.code === 'session_stranded' ||
      error.code === 'web_connection_session_changed'
    )
      return false
    return RETRYABLE_STATUSES.has(error.status)
  }
  return isDisconnectError(error)
}

async function sleep(ms: number, signal?: AbortSignal) {
  if (signal?.aborted) return
  await new Promise<void>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function openStream(
  botId: string,
  sessionId: string,
  startIndex: number,
  signal: AbortSignal | undefined,
  options: StreamOptions,
) {
  const maxAttempts = options.maxAttempts ?? MAX_OPEN_ATTEMPTS
  let delay = options.retryBaseMs ?? RETRY_BASE_MS
  const url = agentUrl(botId, 'session/' + encodeURIComponent(sessionId) + '/stream', startIndex)
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    signal?.throwIfAborted()
    const attemptController = new AbortController()
    const combined = signal ? AbortSignal.any([signal, attemptController.signal]) : attemptController.signal
    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        credentials: desktop() ? 'omit' : 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: STREAM_HEADERS,
        signal: combined,
      })
    } catch (error) {
      if (signal?.aborted || !isDisconnectError(error) || attempt === maxAttempts - 1) throw error
      await sleep(delay, signal)
      delay = Math.min(delay * 2, RETRY_MAX_MS)
      continue
    }
    if (!response.ok) {
      const error = await toAgentError(response)
      if (!isRetryableOpenError(error) || attempt === maxAttempts - 1) throw error
      await sleep(delay, signal)
      delay = Math.min(delay * 2, RETRY_MAX_MS)
      continue
    }
    verifyTransport(response)
    const requestId = response.headers.get('x-request-id') ?? ''
    if (response.headers.get('x-eve-stream-version') !== EVE_STREAM_VERSION) {
      // boundary-fallback: release body stream before throwing protocol mismatch
      void response.body?.cancel().catch(() => {})
      attemptController.abort()
      throw new ApiError(502, 'unsupported_stream_version', requestId)
    }
    if (!response.body) throw new ApiError(response.status, 'empty_stream_body', requestId)
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      // boundary-fallback: stream body may already be drained or cancelled
      void response.body?.cancel().catch(() => {})
      attemptController.abort()
    }
    return { body: response.body, close }
  }
  throw new ApiError(502, 'stream_open_failed')
}

async function* followEveEvents(
  botId: string,
  sessionId: string,
  signal: AbortSignal | undefined,
  options: StreamOptions,
): AsyncGenerator<SessionStreamEvent> {
  const baseDelay = options.retryBaseMs ?? RETRY_BASE_MS
  const idleTimeoutMs = options.idleTimeoutMs ?? IDLE_TIMEOUT_MS
  let cursor = 0
  let lastAt = new Date(0).toISOString()
  let delay = baseDelay
  let disconnects = 0

  while (true) {
    let opened: Awaited<ReturnType<typeof openStream>>
    try {
      opened = await openStream(botId, sessionId, cursor, signal, options)
    } catch (error) {
      if (signal?.aborted) return
      throw error
    }
    let streamEnded = false
    let leaseEnded = false
    try {
      for await (const rawLine of readNdjsonLines(opened.body, signal, idleTimeoutMs)) {
        const record = classifyNdjsonLine(rawLine)
        if (record.kind === 'position') {
          if (record.next > cursor) cursor = record.next
          continue
        }
        if (record.kind === 'lease-ended') {
          leaseEnded = true
          continue
        }
        if (record.kind === 'stream-ended') {
          streamEnded = true
          continue
        }
        if (record.kind === 'heartbeat' || record.kind === 'unknown-transport') continue
        if (record.kind === 'v26') throw new ApiError(409, 'session_version_unsupported')
        const position = cursor
        cursor += 1
        delay = baseDelay
        disconnects = 0
        if (record.kind === 'commit') {
          lastAt = record.at
          for (const event of eventsFromCommit(record.facts, record.at, position)) yield event
        } else if (record.kind === 'progress') {
          const event = parseStreamEvent(record.progress, {
            at: lastAt,
            endOfLine: true,
            position: { line: position, index: 0 },
          })
          if (event) yield event
        }
      }
    } catch (error) {
      if (!isDisconnectError(error)) throw error
    } finally {
      opened.close()
    }
    if (streamEnded || signal?.aborted) return
    if (!leaseEnded) {
      disconnects += 1
      if (disconnects >= MAX_DISCONNECTS) throw new ApiError(502, 'stream_disconnected')
      await sleep(delay, signal)
      if (signal?.aborted) return
      delay = Math.min(delay * 2, RETRY_MAX_MS)
    }
  }
}

async function* streamDelivery(
  botId: string,
  sessionId: string,
  deliveryId: string,
  signal: AbortSignal | undefined,
  options: StreamOptions,
): AsyncGenerator<SessionStreamEvent> {
  signal?.throwIfAborted()
  let admitted = false
  let settled = false
  let lineBuffer: SessionStreamEvent[] = []
  for await (const event of followEveEvents(botId, sessionId, signal, options)) {
    signal?.throwIfAborted()
    if (!admitted) {
      if (event.type === 'session.ended') throw new ApiError(422, 'session_ended')
      if (lineBuffer[0]?.meta.position?.line !== event.meta.position?.line) lineBuffer = []
      lineBuffer.push(event)
      if (event.type !== 'delivery.admitted' || event.data.deliveryId !== deliveryId) continue
      admitted = true
    }
    const batch = lineBuffer.length > 0 ? lineBuffer : [event]
    lineBuffer = []
    for (const item of batch) {
      if (
        item.type === 'session.ended' ||
        (item.type === 'delivery.settled' && item.data.deliveryId === deliveryId)
      )
        settled = true
      yield item
      if (settled && item.meta.endOfLine !== false) return
    }
  }
  signal?.throwIfAborted()
  throw new ApiError(502, 'stream_ended_before_settlement')
}

export async function createEveSession(
  input: {
    botId: string
    message:
      | string
      | Array<{ type: 'text'; text: string } | { type: 'file'; data: string; mediaType: string }>
    clientContext: Record<string, unknown>
    headers: Record<string, string>
  },
  signal: AbortSignal,
  options: StreamOptions = {},
): Promise<Delivery> {
  const response = await fetch(agentUrl(input.botId, 'session'), {
    method: 'POST',
    credentials: desktop() ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json', ...input.headers },
    body: JSON.stringify({ message: input.message, clientContext: input.clientContext }),
    signal,
  })
  if (!response.ok) throw await toAgentError(response)
  verifyTransport(response)
  const requestId = response.headers.get('x-request-id') ?? ''
  // boundary-fallback: reverse proxy may return non-JSON body with 2xx status
  const payload = await response.json().catch(() => null)
  const parsed = acceptedSessionSchema.safeParse(payload)
  if (!parsed.success) throw new ApiError(502, 'invalid_session_response', requestId)
  const sessionId = parsed.data.sessionId?.trim() || response.headers.get('x-eve-session-id')?.trim()
  if (!sessionId) throw new ApiError(502, 'missing_session_id', requestId)
  const { deliveryId } = parsed.data
  return {
    sessionId,
    deliveryId,
    stream: (streamOpts) => streamDelivery(input.botId, sessionId, deliveryId, streamOpts?.signal, options),
  }
}
