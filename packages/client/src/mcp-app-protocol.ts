import * as z from 'zod/mini'

export const MCP_APP_PROTOCOL_VERSION = '2026-01-26'
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app'
export const MCP_APP_MAX_MESSAGE_BYTES = 262_144
export const MCP_APP_INIT_TIMEOUT_MS = 10_000
export const MCP_APP_MIN_HEIGHT = 48
export const MCP_APP_MAX_HEIGHT = 720

export const MCP_RPC_INVALID_REQUEST = -32600
export const MCP_RPC_METHOD_NOT_FOUND = -32601
export const MCP_RPC_INVALID_PARAMS = -32602

export type McpAppCspConfig = {
  connectDomains?: string[]
  resourceDomains?: string[]
}

export type McpAppDescriptor = {
  resourceUri: string
  mimeType: typeof MCP_APP_MIME_TYPE
  html?: string
  toolInput?: Record<string, unknown>
  toolResult?: unknown
  csp?: McpAppCspConfig
}

export type McpAppHostContext = {
  theme: 'light' | 'dark'
  locale: string
  displayMode: 'inline'
  containerDimensions: { maxHeight: number }
  styles: { variables: Record<string, string> }
}

export type McpAppHostCapabilities = {
  openLinks?: Record<string, never>
  toolsCall?: boolean
  uiMessage?: boolean
  updateModelContext?: boolean
}

export type JsonRpcId = string | number

export type McpAppInboundMessage =
  | { kind: 'request'; id: JsonRpcId; method: 'ui/initialize'; params?: Record<string, unknown> }
  | { kind: 'request'; id: JsonRpcId; method: 'ui/open-link'; url: string }
  | {
      kind: 'request'
      id: JsonRpcId
      method: 'tools/call' | 'ui/message' | 'ui/update-model-context'
      params?: Record<string, unknown>
    }
  | { kind: 'unknown_request'; id: JsonRpcId; method: string; params?: Record<string, unknown> }
  | { kind: 'notification'; method: 'ui/notifications/initialized' }
  | { kind: 'notification'; method: 'ui/notifications/size-changed'; height: number }
  | { kind: 'unknown_notification'; method: string; params?: Record<string, unknown> }

const encoder = new TextEncoder()

function hasControlOrSpace(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || /\s/.test(value[i])) return true
  }
  return false
}

export function isValidUiResourceUri(uri: string): boolean {
  const trimmed = uri.trim()
  if (!trimmed.startsWith('ui://') || hasControlOrSpace(trimmed)) return false
  const parsed = URL.parse(trimmed)
  return Boolean(parsed && parsed.protocol === 'ui:' && (parsed.host || parsed.pathname.length > 1))
}

export function isSafeHttpsOrigin(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.includes('*') || hasControlOrSpace(trimmed)) return false
  const parsed = URL.parse(trimmed)
  if (!parsed || parsed.protocol !== 'https:' || parsed.origin === 'null') return false
  let end = trimmed.length
  while (end > 0 && trimmed[end - 1] === '/') end--
  return parsed.origin === trimmed.slice(0, end)
}

export function sanitizeCspDomains(domains?: readonly string[]): string[] {
  if (!domains?.length) return []
  const seen = new Set<string>()
  for (const raw of domains) {
    if (!isSafeHttpsOrigin(raw)) continue
    const parsed = URL.parse(raw.trim())
    if (parsed) seen.add(parsed.origin)
  }
  return [...seen]
}

export function buildMcpAppCsp(csp?: McpAppCspConfig): string {
  const connect = sanitizeCspDomains(csp?.connectDomains)
  const resources = sanitizeCspDomains(csp?.resourceDomains)
  const extra = resources.length ? ' ' + resources.join(' ') : ''
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    `style-src 'unsafe-inline'${extra}`,
    `img-src data: blob:${extra}`,
    `font-src data:${extra}`,
    `connect-src ${connect.length ? connect.join(' ') : "'none'"}`,
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "media-src 'none'",
  ].join('; ')
}

export function clampMcpAppHeight(height: unknown): number {
  if (typeof height !== 'number' || !Number.isFinite(height)) return MCP_APP_MIN_HEIGHT
  return Math.min(MCP_APP_MAX_HEIGHT, Math.max(MCP_APP_MIN_HEIGHT, Math.round(height)))
}

const cspSchema = z.object({
  connectDomains: z.optional(z.array(z.string())),
  resourceDomains: z.optional(z.array(z.string())),
})

const descriptorSchema = z.object({
  resourceUri: z.string().check(z.refine(isValidUiResourceUri)),
  mimeType: z.optional(z.literal(MCP_APP_MIME_TYPE)),
  html: z.optional(z.string()),
  toolInput: z.optional(z.record(z.string(), z.unknown())),
  toolResult: z.optional(z.unknown()),
  csp: z.optional(cspSchema),
})

const metaEnvelopeSchema = z.object({
  _meta: z.object({
    ui: z.object({
      resourceUri: z.string().check(z.refine(isValidUiResourceUri)),
      mimeType: z.optional(z.literal(MCP_APP_MIME_TYPE)),
      html: z.optional(z.string()),
      csp: z.optional(cspSchema),
    }),
  }),
  toolInput: z.optional(z.record(z.string(), z.unknown())),
  toolResult: z.optional(z.unknown()),
})

function normalizeCsp(csp?: McpAppCspConfig): McpAppCspConfig | undefined {
  if (!csp) return undefined
  const connectDomains = sanitizeCspDomains(csp.connectDomains)
  const resourceDomains = sanitizeCspDomains(csp.resourceDomains)
  if (!connectDomains.length && !resourceDomains.length) return undefined
  return {
    ...(connectDomains.length ? { connectDomains } : {}),
    ...(resourceDomains.length ? { resourceDomains } : {}),
  }
}

export function parseMcpAppDescriptor(raw: unknown): McpAppDescriptor | null {
  const direct = descriptorSchema.safeParse(raw)
  if (direct.success) {
    const value = direct.data
    return {
      resourceUri: value.resourceUri.trim(),
      mimeType: MCP_APP_MIME_TYPE,
      ...(value.html !== undefined ? { html: value.html } : {}),
      ...(value.toolInput !== undefined ? { toolInput: value.toolInput } : {}),
      ...(value.toolResult !== undefined ? { toolResult: value.toolResult } : {}),
      ...(value.csp ? { csp: normalizeCsp(value.csp) } : {}),
    }
  }
  const enveloped = metaEnvelopeSchema.safeParse(raw)
  if (!enveloped.success) return null
  const ui = enveloped.data._meta.ui
  return {
    resourceUri: ui.resourceUri.trim(),
    mimeType: MCP_APP_MIME_TYPE,
    ...(ui.html !== undefined ? { html: ui.html } : {}),
    ...(enveloped.data.toolInput !== undefined ? { toolInput: enveloped.data.toolInput } : {}),
    ...(enveloped.data.toolResult !== undefined ? { toolResult: enveloped.data.toolResult } : {}),
    ...(ui.csp ? { csp: normalizeCsp(ui.csp) } : {}),
  }
}

const rpcIdSchema = z.union([z.string().check(z.minLength(1)), z.number().check(z.refine(Number.isFinite))])
const rpcEnvelopeSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.optional(rpcIdSchema),
  method: z.string().check(z.minLength(1), z.maxLength(120)),
  params: z.optional(z.record(z.string(), z.unknown())),
})

function fitsMessageLimit(raw: unknown): boolean {
  try {
    const serialized = JSON.stringify(raw)
    return (
      typeof serialized === 'string' && encoder.encode(serialized).byteLength <= MCP_APP_MAX_MESSAGE_BYTES
    )
  } catch {
    // boundary-fallback: untrusted postMessage payloads may contain non-serializable values or BigInt
    return false
  }
}

export function parseMcpAppInboundMessage(raw: unknown): McpAppInboundMessage | null {
  if (!raw || typeof raw !== 'object' || !fitsMessageLimit(raw)) return null
  const parsed = rpcEnvelopeSchema.safeParse(raw)
  if (!parsed.success) return null
  const { id, method, params } = parsed.data
  if (id === undefined) {
    if (method === 'ui/notifications/initialized') return { kind: 'notification', method }
    if (method === 'ui/notifications/size-changed') {
      return { kind: 'notification', method, height: clampMcpAppHeight(params?.height) }
    }
    return { kind: 'unknown_notification', method, params }
  }
  if (method === 'ui/initialize') return { kind: 'request', id, method, params }
  if (method === 'ui/open-link') {
    const url = typeof params?.url === 'string' ? params.url.trim() : ''
    return { kind: 'request', id, method, url }
  }
  if (method === 'tools/call' || method === 'ui/message' || method === 'ui/update-model-context') {
    return { kind: 'request', id, method, params }
  }
  return { kind: 'unknown_request', id, method, params }
}

export function createInitializeResult(
  id: JsonRpcId,
  hostContext: McpAppHostContext,
  capabilities?: Partial<McpAppHostCapabilities>,
) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result: {
      protocolVersion: MCP_APP_PROTOCOL_VERSION,
      hostInfo: { name: 'Mikka', version: '1' },
      hostCapabilities: {
        openLinks: {},
        toolsCall: Boolean(capabilities?.toolsCall),
        uiMessage: Boolean(capabilities?.uiMessage),
        updateModelContext: Boolean(capabilities?.updateModelContext),
      },
      hostContext,
    },
  }
}

export function createJsonRpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: '2.0' as const, id, result }
}

export function createJsonRpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: '2.0' as const, id, error: { code, message } }
}

export function createHostNotification(
  method:
    | 'ui/notifications/tool-input'
    | 'ui/notifications/tool-result'
    | 'ui/notifications/host-context-changed'
    | 'ui/resource-teardown',
  params?: Record<string, unknown>,
) {
  return params ? { jsonrpc: '2.0' as const, method, params } : { jsonrpc: '2.0' as const, method }
}
