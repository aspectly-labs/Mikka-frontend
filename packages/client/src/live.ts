import * as z from 'zod/mini'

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
export type EventKey = z.infer<typeof invalidation>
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

export function watchWorkspace(
  workspace: string,
  refresh: (events: EventKey[]) => void,
  state: (status: Connection) => void,
) {
  let socket: WebSocket | undefined
  let retry: number | undefined
  let flush: number | undefined
  let heartbeat: number | undefined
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
  function receive(raw: unknown) {
    const event = parseInvalidationEvent(raw)
    if (!event) return
    const key = event.kind + ':' + event.id
    if (event.rev) {
      if ((revisions.get(key) ?? 0) >= event.rev) return
      if (revisions.size >= 4096) revisions.clear()
      revisions.set(key, event.rev)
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
      const response = await fetch('/mikka/api/live/ticket?workspace=' + encodeURIComponent(workspace), {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      })
      if (response.status === 401 || response.status === 403) {
        state('unavailable')
        refresh([])
        return
      }
      if (!response.ok) throw new Error('liveTicket')
      const value = ticket.parse(await response.json())
      if (signal.aborted) return
      if (!value.url || !value.protocol || !value.expiresAt) {
        state('unavailable')
        return
      }
      const url = new URL(value.url)
      if (
        url.protocol !== 'wss:' &&
        !(url.protocol === 'ws:' && ['localhost', '127.0.0.1'].includes(url.hostname))
      ) {
        state('unavailable')
        return
      }
      url.searchParams.set('revisions', '1')
      const ws = new WebSocket(url, value.protocol)
      socket = ws
      let pong = true
      renewal = window.setTimeout(() => ws.close(), Math.max(1, value.expiresAt - Date.now()))
      ws.onopen = () => {
        failures = 0
        state('connected')
        refresh([])
        function ping() {
          if (!pong || ws.readyState !== WebSocket.OPEN) {
            ws.close()
            return
          }
          pong = false
          ws.send('ping')
          heartbeat = window.setTimeout(ping, 30000)
        }
        heartbeat = window.setTimeout(ping, 30000)
      }
      ws.onmessage = (event) => {
        if (event.data === 'pong') pong = true
        else receive(event.data)
      }
      ws.onclose = () => {
        window.clearTimeout(heartbeat)
        window.clearTimeout(renewal)
        reconnect()
      }
      ws.onerror = () => ws.close()
    } catch {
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
    if (socket) {
      socket.onclose = socket.onmessage = socket.onopen = socket.onerror = null
      socket.close()
    }
  }
}
