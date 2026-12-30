import * as z from 'zod/mini'
import { ApiError } from './error'
import { desktop } from './desktop'
import { rest } from './transport'
import { webTransport } from './servers'

const ticket = z.object({
  url: z.nullable(z.string()),
  protocol: z.nullable(z.string()),
  expiresAt: z.nullable(z.number()),
})
const invalidation = z.strictObject({
  kind: z.string(),
  id: z.guid(),
  rev: z.optional(z.int().check(z.positive())),
})
type EventKey = z.infer<typeof invalidation>
export type Connection = 'connecting' | 'offline' | 'connected' | 'unavailable'

function parseInvalidationEvent(raw: unknown): EventKey | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null
  let payload: unknown
  try {
    payload = JSON.parse(raw)
  } catch {
    // boundary-fallback: ignore malformed non-JSON WebSocket frames from the live event stream
    return null
  }
  const parsed = invalidation.safeParse(payload)
  return parsed.success ? parsed.data : null
}

type LiveCallbacks = { open(): void; message(data: unknown): void; close(): void }
type LiveConnection = { expiresAt: number; ping(): void; close(): void }

const desktopTicket = z.nullable(
  z.union([
    z.object({ id: z.string().check(z.minLength(1)), expiresAt: z.number() }),
    z.object({ status: z.union([z.literal(401), z.literal(403)]) }),
  ]),
)

async function prepare(
  workspace: string,
  signal: AbortSignal,
  events: LiveCallbacks,
): Promise<LiveConnection | null> {
  const host = desktop()
  if (host) {
    const { live } = host
    const handle = desktopTicket.parse(await live.prepare(workspace))
    if (!handle) return null
    if ('status' in handle) throw new ApiError(handle.status, 'live_ticket_denied')
    const { id, expiresAt } = handle
    if (signal.aborted) {
      await live.close(id)
      return null
    }
    let closed = false
    const stop = live.onEvent((event) => {
      if (closed || event.id !== id) return
      if (event.type === 'open') events.open()
      else if (event.type === 'message') events.message(event.data)
      else close()
    })
    function close() {
      if (closed) return
      closed = true
      stop()
      void live.close(id).then(events.close, events.close)
    }
    void live.connect(id).catch(close)
    return {
      expiresAt,
      ping: () => {
        void live.send(id, 'ping').catch(close)
      },
      close,
    }
  }

  const value = await rest(ticket, 'live/ticket?workspace=' + encodeURIComponent(workspace), {
    signal,
    timeoutMs: 15000,
  })
  if (signal.aborted || !value.url || !value.protocol || !value.expiresAt) return null
  const directory = webTransport()
  if (directory && !directory.liveAllowed(value.url)) return null
  const url = new URL(value.url)
  if (
    url.protocol !== 'wss:' &&
    !(url.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    return null
  url.searchParams.set('revisions', '1')
  const ws = new WebSocket(url, value.protocol)
  ws.onopen = events.open
  ws.onmessage = (event) => events.message(event.data)
  ws.onclose = events.close
  ws.onerror = () => ws.close()
  return {
    expiresAt: value.expiresAt,
    ping: () => (ws.readyState === WebSocket.OPEN ? ws.send('ping') : ws.close()),
    close: () => {
      ws.onopen = ws.onmessage = null
      ws.close()
    },
  }
}

const HEARTBEAT_MS = 30_000

export function watchWorkspace(
  workspace: string,
  refresh: (events: EventKey[]) => void | Promise<unknown>,
  state: (status: Connection) => void,
) {
  let socket: LiveConnection | undefined
  let retry: number | undefined
  let flush: number | undefined
  let heartbeat: number | undefined
  // Keep the workspace heartbeat on schedule when ticket renewal replaces the socket.
  let nextPingAt = performance.now() + HEARTBEAT_MS
  let renewal: number | undefined
  let failures = 0
  let pending = new Map<string, EventKey>()
  const controller = new AbortController()
  const { signal } = controller
  const revisions = new Map<string, number>()
  function reconnect() {
    if (signal.aborted || retry !== undefined) return
    state('offline')
    retry = window.setTimeout(
      () => {
        retry = undefined
        void connect()
      },
      Math.min(30000, 1000 * 2 ** failures++),
    )
  }
  // The server already batches text. Let an in-flight read finish and
  // keep just the latest revision of each thread for the next read.
  const threads = new Map<string, EventKey>()
  let reading = false
  async function readThreads() {
    reading = true
    try {
      while (!signal.aborted && threads.size) {
        const events = [...threads.values()]
        threads.clear()
        await refresh(events)
      }
    } finally {
      reading = false
    }
  }
  function receive(raw: unknown) {
    const event = parseInvalidationEvent(raw)
    if (!event) return
    const key = event.kind + ':' + event.id
    if (event.rev) {
      if ((revisions.get(key) ?? 0) >= event.rev) return
      if (revisions.size >= 4096) revisions.clear()
      revisions.set(key, event.rev)
    }
    if (event.kind === 'thread') {
      threads.set(event.id, event)
      if (!reading) void readThreads()
      return
    }
    pending.set(key, event)
    flush ??= window.setTimeout(() => {
      flush = undefined
      const events = [...pending.values()]
      pending = new Map()
      refresh(events)
    }, 100)
  }
  async function connect() {
    if (signal.aborted) return
    try {
      state('connecting')
      let pong = true
      function ping() {
        if (!pong) return socket?.close()
        pong = false
        nextPingAt = performance.now() + HEARTBEAT_MS
        socket?.ping()
        heartbeat = window.setTimeout(ping, HEARTBEAT_MS)
      }
      const connection = await prepare(workspace, signal, {
        open() {
          failures = 0
          state('connected')
          refresh([])
          heartbeat = window.setTimeout(ping, Math.max(0, nextPingAt - performance.now()))
        },
        message(data) {
          if (data === 'pong') pong = true
          else receive(data)
        },
        close() {
          window.clearTimeout(heartbeat)
          window.clearTimeout(renewal)
          reconnect()
        },
      })
      if (signal.aborted) return connection?.close()
      if (!connection) return state('unavailable')
      socket = connection
      renewal = window.setTimeout(connection.close, Math.max(1, connection.expiresAt - Date.now()))
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        state('unavailable')
        refresh([])
        return
      }
      reconnect()
    }
  }
  void connect()
  return () => {
    controller.abort()
    window.clearTimeout(retry)
    window.clearTimeout(flush)
    window.clearTimeout(heartbeat)
    window.clearTimeout(renewal)
    socket?.close()
  }
}
