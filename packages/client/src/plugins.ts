import {
  array as a,
  boolean,
  enum as en,
  literal as lit,
  nullable as nul,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  record,
  string,
  union,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import { mcpServer } from './settings'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()

export const composioConnectKind = en(['managed', 'credentials', 'none', 'oauthSetupRequired', 'unsupported'])
export type ComposioConnectKind = Infer<typeof composioConnectKind>

export const composioCredentialScheme = en(['API_KEY', 'BEARER_TOKEN', 'BASIC'])
export type ComposioCredentialScheme = Infer<typeof composioCredentialScheme>

export const composioCategory = o({ id: str, name: str })
export type ComposioCategory = Infer<typeof composioCategory>

export const composioStoreApp = o({
  id: str,
  name: str,
  description: str,
  iconUrl: nul(str),
  categories: a(composioCategory),
  createdAt: nul(str),
  connect: composioConnectKind,
})
export type ComposioStoreApp = Infer<typeof composioStoreApp>

export const composioCatalog = o({
  configured: bool,
  apps: a(composioStoreApp),
  popular: a(str),
  latest: a(str),
  categories: a(o({ id: str, name: str, apps: a(str) })),
})
export type ComposioCatalog = Infer<typeof composioCatalog>

export const composioAppTool = o({ slug: str, name: str, description: str })
export type ComposioAppTool = Infer<typeof composioAppTool>

export const composioCredentialField = o({
  name: str,
  label: str,
  description: str,
  secret: bool,
  required: bool,
  defaultValue: nul(str),
})
export type ComposioCredentialField = Infer<typeof composioCredentialField>

export const composioCredentialForm = o({
  scheme: composioCredentialScheme,
  fields: a(composioCredentialField),
})
export type ComposioCredentialForm = Infer<typeof composioCredentialForm>

export const composioAppDetail = o({
  id: str,
  name: str,
  description: str,
  iconUrl: nul(str),
  categories: a(composioCategory),
  website: nul(str),
  version: nul(str),
  auth: o({
    kind: composioConnectKind,
    forms: a(composioCredentialForm),
    guideUrl: nul(str),
  }),
  tools: o({ write: a(composioAppTool), read: a(composioAppTool) }),
})
export type ComposioAppDetail = Infer<typeof composioAppDetail>

export const composioAccount = o({
  id: str,
  toolkit: str,
  status: str,
  enabled: bool,
  alias: nul(str),
  createdAt: str,
  email: nul(str),
  isDefault: bool,
})
export type ComposioAccount = Infer<typeof composioAccount>

export const composioAccounts = o({
  configured: bool,
  callbackVerifierConfigured: bool,
  webhookConfigured: bool,
  accounts: a(composioAccount),
})
export type ComposioAccounts = Infer<typeof composioAccounts>

export const composioConnectResult = o({ redirectUrl: str })
export const composioCredentialsResult = o({ accountId: str })
export const composioIntentResult = o({ token: str })

export function isTrustedComposioRedirectUrl(raw: string): boolean {
  const url = URL.parse(raw)
  return Boolean(
    url &&
    url.protocol === 'https:' &&
    url.hostname === 'connect.composio.dev' &&
    !url.username &&
    !url.password,
  )
}

export function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false
  const url = URL.parse(raw)
  return Boolean(url && url.protocol === 'https:' && !url.username && !url.password)
}

export const telegramStatus = o({
  configured: bool,
  botUsername: nul(str),
  connected: bool,
  telegramUserName: nul(str),
  linkedAt: nul(str),
})
export type TelegramStatus = Infer<typeof telegramStatus>

export const telegramConnectLink = o({ link: str, expiresAt: str })
export type TelegramConnectLink = Infer<typeof telegramConnectLink>

export function isTrustedTelegramLink(raw: string): boolean {
  const url = URL.parse(raw)
  return Boolean(
    url && url.protocol === 'https:' && url.hostname === 't.me' && !url.username && !url.password,
  )
}

export const mcpConnectionStatus = en(['connected', 'needs_connect', 'check_failed', 'disabled'])
export type McpConnectionStatus = Infer<typeof mcpConnectionStatus>

export const mcpToolView = o({ name: str, enabled: bool, description: str, available: bool })
export type McpToolView = Infer<typeof mcpToolView>

export const mcpDeviceCheck = o({
  id: str,
  deviceId: uuid,
  expiresAt: str,
  status: en(['pending', 'expired']),
})
export type McpDeviceCheck = Infer<typeof mcpDeviceCheck>

export const mcpConnectionDetails = o({
  id: uuid,
  status: mcpConnectionStatus,
  lastCheckedAt: nul(str),
  failureReason: nul(str),
  authorizationUrl: nul(str),
  tools: a(mcpToolView),
  environmentIds: a(uuid),
  deviceCheck: nul(mcpDeviceCheck),
})
export type McpConnectionDetails = Infer<typeof mcpConnectionDetails>

export const mcpOAuthStartResult = union([o({ authorizationUrl: str }), mcpConnectionDetails])
export type McpOAuthStartResult = Infer<typeof mcpOAuthStartResult>

export const mcpCatalogRemote = o({ index: num, url: str, transport: en(['http', 'sse']) })
export type McpCatalogRemote = Infer<typeof mcpCatalogRemote>

export const mcpCatalogEntry = o({
  name: str,
  description: str,
  version: str,
  remotes: a(mcpCatalogRemote),
})
export type McpCatalogEntry = Infer<typeof mcpCatalogEntry>

export const mcpCatalogResponse = o({ entries: a(mcpCatalogEntry), nextCursor: nul(str) })
export type McpCatalogResponse = Infer<typeof mcpCatalogResponse>

export const workspaceMcpServerFull = o({
  id: uuid,
  workspaceId: uuid,
  serverKey: str,
  name: str,
  url: str,
  transport: en(['http', 'sse']),
  environmentId: nul(uuid),
  connectionMode: en(['shared', 'member']),
  authKind: en(['none', 'header', 'oauth']),
  enabled: bool,
  revision: num,
  createdBy: opt(nul(str)),
  createdAt: opt(str),
  updatedAt: opt(str),
  group: opt(en(['organization', 'member'])),
  connected: bool,
  toolCount: num,
  shadowedByPersonal: opt(bool),
})
export type WorkspaceMcpServerFull = Infer<typeof workspaceMcpServerFull>

export const workspaceMcpListFull = o({
  workspaceId: uuid,
  workspaceKind: en(['personal', 'team']),
  canAdd: bool,
  servers: a(workspaceMcpServerFull),
  count: num,
})
export type WorkspaceMcpListFull = Infer<typeof workspaceMcpListFull>

export const workspaceMcpServerDetail = o({
  id: uuid,
  workspaceId: uuid,
  serverKey: str,
  name: str,
  url: str,
  transport: en(['http', 'sse']),
  environmentId: nul(uuid),
  connectionMode: en(['shared', 'member']),
  authKind: en(['none', 'header', 'oauth']),
  enabled: bool,
  revision: num,
  createdBy: opt(nul(str)),
  createdAt: opt(str),
  updatedAt: opt(str),
  group: opt(en(['organization', 'member'])),
  connected: bool,
  toolCount: num,
  shadowedByPersonal: opt(bool),
  status: mcpConnectionStatus,
  lastCheckedAt: nul(str),
  failureReason: nul(str),
  authorizationUrl: nul(str),
  tools: a(mcpToolView),
  connections: a(o({ userId: str, name: nsh(str) })),
})
export type WorkspaceMcpServerDetail = Infer<typeof workspaceMcpServerDetail>

export const workspaceMcpWrap = o({ server: workspaceMcpServerDetail })
export const personalMcpWrap = o({ server: mcpServer })
export const telegramDisconnected = o({ success: lit(true) })

export type McpAuthHeader = {
  name: 'Authorization' | 'X-API-Key' | 'API-Key' | 'X-Auth-Token'
  value: string
}

export type CreatePersonalMcpInput =
  | {
      name: string
      url: string
      transport: 'http' | 'sse'
      enabled?: boolean
      auth?: McpAuthHeader
      headers?: Record<string, string>
    }
  | {
      name: string
      transport: 'stdio'
      command: string
      args?: string[]
      cwd?: string
      env?: Record<string, string>
      enabled?: boolean
    }

export type UpdatePersonalMcpInput = {
  id: string
  name?: string
  enabled?: boolean
  auth?: McpAuthHeader | null
  headers?: Record<string, string> | null
  env?: Record<string, string>
}

export type CreateWorkspaceMcpInput = {
  name: string
  url: string
  transport: 'http' | 'sse'
  serverKey?: string
  environmentId?: string | null
  enabled?: boolean
  auth?: McpAuthHeader
  headers?: Record<string, string>
}

export type UpdateWorkspaceMcpInput = {
  name?: string
  url?: string
  transport?: 'http' | 'sse'
  serverKey?: string
  environmentId?: string | null
  enabled?: boolean
  auth?: McpAuthHeader | null
  headers?: Record<string, string> | null
  connectionMode?: 'shared' | 'member'
  expectedRevision?: number
}

export type ComposioAccountPatch =
  | { accountId: string; enabled: boolean }
  | { accountId: string; alias: string }
  | { accountId: string; default: true }

export type ParseMcpServersResult =
  | { ok: true; servers: CreatePersonalMcpInput[] }
  | { ok: false; reason: 'invalid_json' | 'empty' | 'too_many' | 'invalid_entry'; entry?: string }

const HEADER_NAME_RE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
const BLOCKED_HEADER_RE =
  /^(?:host|cookie|set-cookie|connection|content-length|transfer-encoding|proxy-.*|x-forwarded-.*)$/i
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
const CONTROL_RE = /[\r\n\0]/

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v)

function readStringMap(
  raw: unknown,
  keyCheck: (k: string) => boolean,
  valCheck: (v: string) => boolean,
): Record<string, string> | null {
  if (raw === undefined) return {}
  if (!isPlainRecord(raw)) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string' || !keyCheck(k) || !valCheck(v)) return null
    out[k] = v
  }
  return out
}

function parseImportedEntry(rawName: string, raw: unknown): CreatePersonalMcpInput | null {
  const name = rawName.trim().slice(0, 80)
  if (!name || !isPlainRecord(raw)) return null
  const urlVal =
    typeof raw.url === 'string'
      ? raw.url.trim()
      : typeof raw.serverUrl === 'string'
        ? raw.serverUrl.trim()
        : ''
  if (urlVal) {
    const parsed = URL.parse(urlVal)
    if (
      !parsed ||
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    )
      return null
    const headers = readStringMap(
      raw.headers,
      (k) => HEADER_NAME_RE.test(k) && !BLOCKED_HEADER_RE.test(k),
      (v) => v.length >= 1 && v.length <= 4096 && !CONTROL_RE.test(v),
    )
    if (!headers) return null
    const kind = raw.transport ?? raw.type
    const transport: 'http' | 'sse' =
      kind === 'sse' || (kind === undefined && parsed.pathname.toLowerCase().endsWith('/sse'))
        ? 'sse'
        : 'http'
    return {
      name,
      url: urlVal,
      transport,
      enabled: raw.disabled === true ? false : true,
      ...(Object.keys(headers).length ? { headers } : {}),
    }
  }
  if (typeof raw.command === 'string') {
    const command = raw.command.trim()
    if (!command || command.length > 4096 || CONTROL_RE.test(command)) return null
    if (raw.args !== undefined && (!Array.isArray(raw.args) || raw.args.length > 128)) return null
    const args = (raw.args ?? []).map((item) => (typeof item === 'string' ? item : null))
    if (args.some((item) => item === null || item.length > 4096 || item.includes('\0'))) return null
    const cwd = typeof raw.cwd === 'string' ? raw.cwd.trim() : undefined
    if (cwd !== undefined && (!cwd || cwd.length > 4096 || CONTROL_RE.test(cwd))) return null
    const env = readStringMap(
      raw.env,
      (k) => ENV_NAME_RE.test(k),
      (v) => v.length <= 16384 && !v.includes('\0'),
    )
    if (!env) return null
    return {
      name,
      transport: 'stdio',
      command,
      args: args as string[],
      ...(cwd ? { cwd } : {}),
      ...(Object.keys(env).length ? { env } : {}),
      enabled: raw.disabled === true ? false : true,
    }
  }
  return null
}

/** Parses Claude Desktop / Cursor style `mcpServers` JSON into validated Mikka MCP inputs. */
export function parseMcpServersJson(rawText: string): ParseMcpServersResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    // boundary-fallback: untrusted user JSON text in Import MCP form
    return { ok: false, reason: 'invalid_json' }
  }
  if (!isPlainRecord(parsed)) return { ok: false, reason: 'invalid_json' }
  const map = isPlainRecord(parsed.mcpServers) ? parsed.mcpServers : parsed
  const entries = Object.entries(map)
  if (entries.length === 0) return { ok: false, reason: 'empty' }
  if (entries.length > 20) return { ok: false, reason: 'too_many' }
  const servers: CreatePersonalMcpInput[] = []
  for (const [name, entry] of entries) {
    const server = parseImportedEntry(name, entry)
    if (!server) return { ok: false, reason: 'invalid_entry', entry: name }
    servers.push(server)
  }
  return { ok: true, servers }
}

export const mcpHeadersMapRecord = record(str, str)
