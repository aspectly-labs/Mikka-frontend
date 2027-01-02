import * as z from 'zod/mini'

const IDLE_TIMEOUT_MS = 30_000

export type EventMeta = {
  at: string
  endOfLine?: boolean
  position?: { line: number; index: number }
}

export type EventScope = { turnId?: string }

export type SessionStreamEvent =
  | { type: 'delivery.admitted'; data: { deliveryId: string }; scope?: EventScope; meta: EventMeta }
  | {
      type: 'delivery.consumed'
      data: { deliveryId: string; turnId: string }
      scope?: EventScope
      meta: EventMeta
    }
  | {
      type: 'delivery.settled'
      data: { deliveryId: string; outcome: string; reason?: string }
      scope?: EventScope
      meta: EventMeta
    }
  | { type: 'session.ended'; data?: { outcome?: string }; scope?: EventScope; meta: EventMeta }
  | {
      type: 'content.delta'
      data: { partId: string; kind?: string; delta: string }
      scope?: EventScope
      meta: EventMeta
    }
  | {
      type: 'content.completed'
      data: { partId: string; kind: string; value?: unknown; fallbackText?: string }
      scope?: EventScope
      meta: EventMeta
    }
  | { type: 'call.input'; data: { callId: string; kind?: string }; scope?: EventScope; meta: EventMeta }
  | {
      type: 'call.requested'
      data: {
        callId: string
        capability: { kind: string; name: string; label?: string; hidden?: boolean }
        input?: unknown
        inputError?: { message: string }
      }
      scope?: EventScope
      meta: EventMeta
    }
  | { type: 'call.progress'; data: { callId: string; output?: unknown }; scope?: EventScope; meta: EventMeta }
  | {
      type: 'call.settled'
      data: {
        callId: string
        outcome: string
        output?: unknown
        error?: { message?: string }
        reason?: string
      }
      scope?: EventScope
      meta: EventMeta
    }
  | { type: 'other'; scope?: EventScope; meta: EventMeta }

const scopeSchema = z.optional(z.object({ turnId: z.optional(z.string()) }))
const rawEventSchema = z.object({
  type: z.string(),
  data: z.optional(z.unknown()),
  scope: scopeSchema,
})

const eventDataSchemas = {
  'delivery.admitted': z.object({ deliveryId: z.string() }),
  'delivery.consumed': z.object({ deliveryId: z.string(), turnId: z.string() }),
  'delivery.settled': z.object({
    deliveryId: z.string(),
    outcome: z.string(),
    reason: z.optional(z.string()),
  }),
  'content.delta': z.object({ partId: z.string(), kind: z.optional(z.string()), delta: z.string() }),
  'content.completed': z.object({
    partId: z.string(),
    kind: z.string(),
    value: z.optional(z.unknown()),
    fallbackText: z.optional(z.string()),
  }),
  'call.input': z.object({ callId: z.string(), kind: z.optional(z.string()) }),
  'call.requested': z.object({
    callId: z.string(),
    capability: z.object({
      kind: z.string(),
      name: z.string(),
      label: z.optional(z.string()),
      hidden: z.optional(z.boolean()),
    }),
    input: z.optional(z.unknown()),
    inputError: z.optional(z.object({ message: z.string() })),
  }),
  'call.progress': z.object({ callId: z.string(), output: z.optional(z.unknown()) }),
  'call.settled': z.object({
    callId: z.string(),
    outcome: z.string(),
    output: z.optional(z.unknown()),
    error: z.optional(z.object({ message: z.optional(z.string()) })),
    reason: z.optional(z.string()),
  }),
} as const

const sessionEndedDataSchema = z.optional(z.object({ outcome: z.optional(z.string()) }))
const transportLineSchema = z.object({ $eve: z.string(), next: z.optional(z.number()) })
const commitLineSchema = z.object({ at: z.string(), facts: z.array(z.unknown()) })
const progressLineSchema = z.object({ progress: z.record(z.string(), z.unknown()) })
const v26LineSchema = z.object({ type: z.string() })

export type ClassifiedLine =
  | { kind: 'position'; next: number }
  | { kind: 'heartbeat' }
  | { kind: 'lease-ended' }
  | { kind: 'stream-ended' }
  | { kind: 'unknown-transport' }
  | { kind: 'commit'; at: string; facts: unknown[] }
  | { kind: 'progress'; progress: Record<string, unknown> }
  | { kind: 'v26' }
  | { kind: 'invalid' }

export function classifyNdjsonLine(raw: string): ClassifiedLine {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // boundary-fallback: malformed NDJSON line skips cleanly without breaking the stream
    return { kind: 'invalid' }
  }
  const transport = transportLineSchema.safeParse(parsed)
  if (transport.success) {
    const { $eve, next } = transport.data
    if ($eve === 'position' && next !== undefined && Number.isSafeInteger(next) && next >= 0)
      return { kind: 'position', next }
    if ($eve === 'heartbeat') return { kind: 'heartbeat' }
    if ($eve === 'stream.lease-ended') return { kind: 'lease-ended' }
    if ($eve === 'stream.ended') return { kind: 'stream-ended' }
    return { kind: 'unknown-transport' }
  }
  const commit = commitLineSchema.safeParse(parsed)
  if (commit.success) return { kind: 'commit', at: commit.data.at, facts: commit.data.facts }
  const progress = progressLineSchema.safeParse(parsed)
  if (progress.success) return { kind: 'progress', progress: progress.data.progress }
  if (v26LineSchema.safeParse(parsed).success) return { kind: 'v26' }
  return { kind: 'invalid' }
}

export function parseStreamEvent(raw: unknown, meta: EventMeta): SessionStreamEvent | null {
  const envelope = rawEventSchema.safeParse(raw)
  if (!envelope.success) return null
  const { type, data, scope } = envelope.data
  if (type === 'session.ended') {
    const ended = sessionEndedDataSchema.safeParse(data)
    return { type: 'session.ended', data: ended.success ? ended.data : undefined, scope, meta }
  }
  if (type in eventDataSchemas) {
    const key = type as keyof typeof eventDataSchemas
    const checked = eventDataSchemas[key].safeParse(data)
    if (checked.success) return { type: key, data: checked.data, scope, meta } as SessionStreamEvent
    return null
  }
  return { type: 'other', scope, meta }
}

export function eventsFromCommit(facts: unknown[], at: string, line: number): SessionStreamEvent[] {
  const out: SessionStreamEvent[] = []
  facts.forEach((raw, index) => {
    const parsed = parseStreamEvent(raw, { at, endOfLine: false, position: { line, index } })
    if (parsed) out.push(parsed)
  })
  const last = out.at(-1)
  if (last) out[out.length - 1] = { ...last, meta: { ...last.meta, endOfLine: true } }
  return out
}

async function readChunkWithIdle(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  idleTimeoutMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new DOMException('Session stream was idle.', 'AbortError')),
          idleTimeoutMs,
        )
      }),
    ])
  } catch (error) {
    if (error instanceof TypeError) throw new Error('Session stream disconnected.', { cause: error })
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export async function* readNdjsonLines(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
  idleTimeoutMs = IDLE_TIMEOUT_MS,
): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let done = false
  const onAbort = () => {
    // boundary-fallback: reader may already be closed when abort fires
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    while (true) {
      signal?.throwIfAborted()
      const chunk = await readChunkWithIdle(reader, idleTimeoutMs)
      signal?.throwIfAborted()
      if (chunk.done) {
        done = true
        buffer += decoder.decode()
        break
      }
      if (chunk.value) buffer += decoder.decode(chunk.value, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line.length > 0) yield line
        newline = buffer.indexOf('\n')
      }
    }
    const tail = buffer.trim()
    if (tail.length > 0) yield tail
  } finally {
    signal?.removeEventListener('abort', onAbort)
    // boundary-fallback: reader may already be closed or errored on teardown
    if (!done) void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
