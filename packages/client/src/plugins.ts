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
  string,
  strictObject,
  record,
  maxLength,
  regex,
  union,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import { isSafeHttpsUrl } from './plugins-shared'
import { mcpServer } from './settings'

export { isSafeHttpsUrl }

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
  deviceCheck: nul(mcpDeviceCheck),
})
export type McpConnectionDetails = Infer<typeof mcpConnectionDetails>

export const mcpOAuthStartResult = union([mcpConnectionDetails, o({ authorizationUrl: str })])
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

const workspaceMcpServerFields = {
  id: uuid,
  workspaceId: uuid,
  serverKey: str,
  name: str,
  url: str,
  transport: en(['http', 'sse']),
  connectionMode: en(['shared', 'member']),
  authKind: en(['none', 'header', 'oauth']),
  enabled: bool,
  revision: num,
  createdBy: opt(nul(str)),
  createdAt: opt(str),
  updatedAt: opt(str),
  group: en(['organization', 'member']),
  connected: bool,
  toolCount: num,
  shadowedByPersonal: bool,
}

export const workspaceMcpServerFull = o(workspaceMcpServerFields)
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
  ...workspaceMcpServerFields,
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
  enabled?: boolean
  auth?: McpAuthHeader
  headers?: Record<string, string>
}

export type UpdateWorkspaceMcpInput = {
  name?: string
  url?: string
  transport?: 'http' | 'sse'
  serverKey?: string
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

export const mcpImportSummary = o({
  dryRun: lit(false),
  imported: a(o({ name: str })),
  skipped: a(o({ name: str, reason: lit('alreadyExists') })),
  rejected: a(o({ name: str, reason: str })),
})
export type McpImportSummary = Infer<typeof mcpImportSummary>

export type ParseMcpServersResult =
  | { ok: true; servers: CreatePersonalMcpInput[] }
  | {
      ok: false
      reason: 'invalid_json' | 'empty' | 'too_many' | 'too_large' | 'invalid_entry' | 'local_only'
      entry?: string
    }

const transport = en(['http', 'sse', 'streamable-http'])
const enabledFields = { enabled: opt(bool), disabled: opt(bool) }
const remoteEntry = strictObject({
  ...enabledFields,
  url: opt(string().check(maxLength(2048))),
  serverUrl: opt(string().check(maxLength(2048))),
  type: opt(transport),
  transport: opt(transport),
  headers: opt(
    record(
      string().check(
        maxLength(128),
        regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/),
        regex(
          /^(?!(?:host|cookie|set-cookie|connection|content-length|transfer-encoding|proxy-.*|x-forwarded-.*)$)/i,
        ),
      ),
      string().check(maxLength(4096), regex(/^[^\r\n\0]+$/)),
    ),
  ),
})
const localEntry = strictObject({
  ...enabledFields,
  type: opt(lit('stdio')),
  transport: opt(lit('stdio')),
  command: string().check(maxLength(512), regex(/^[^\r\n\0]+$/)),
  args: opt(a(string().check(maxLength(1024), regex(/^[^\0]*$/))).check(maxLength(64))),
  cwd: opt(string().check(maxLength(1024), regex(/^[^\r\n\0]+$/))),
  env: opt(
    record(
      string().check(regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/)),
      string().check(maxLength(4096), regex(/^[^\0]*$/)),
    ),
  ),
})
const importedEntry = union([remoteEntry, localEntry])

function parseImportedEntry(name: string, raw: unknown): CreatePersonalMcpInput | null {
  const result = importedEntry.safeParse(raw)
  if (!result.success) return null
  const entry = result.data
  const enabled = entry.enabled ?? !entry.disabled
  if ('command' in entry) {
    const command = entry.command.trim()
    if (!command || entry.cwd?.trim() === '') return null
    return { name, transport: 'stdio', command, args: entry.args, cwd: entry.cwd, env: entry.env, enabled }
  }
  const url = (entry.url ?? entry.serverUrl)?.trim()
  if (!url || (entry.url && entry.serverUrl)) return null
  const parsed = URL.parse(url)
  if (
    !parsed ||
    parsed.protocol !== 'https:' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  )
    return null
  const kind = entry.transport ?? entry.type
  const transport =
    kind === 'sse' || (kind === undefined && parsed.pathname.toLowerCase().endsWith('/sse')) ? 'sse' : 'http'
  return { name, url, transport, headers: entry.headers, enabled }
}

export function mcpImportBody(servers: CreatePersonalMcpInput[]) {
  return { mcpServers: Object.fromEntries(servers.map(({ name, ...entry }) => [name, entry])) }
}

export function parseMcpServersJson(
  rawText: string,
  scope: 'personal' | 'workspace' = 'personal',
): ParseMcpServersResult {
  const bytes = new TextEncoder()
  if (bytes.encode(rawText).length > 64_000) return { ok: false, reason: 'too_large' }
  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    // boundary-fallback: untrusted user JSON text in Import MCP form
    return { ok: false, reason: 'invalid_json' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { ok: false, reason: 'invalid_json' }
  const map = 'mcpServers' in parsed ? parsed.mcpServers : parsed
  if (!map || typeof map !== 'object' || Array.isArray(map)) return { ok: false, reason: 'invalid_json' }
  const entries = Object.entries(map)
  if (entries.length === 0) return { ok: false, reason: 'empty' }
  if (entries.length > 50) return { ok: false, reason: 'too_many' }
  const servers: CreatePersonalMcpInput[] = []
  const names = new Set(['__proto__', 'constructor', 'prototype'])
  for (const [key, entry] of entries) {
    const name = key.trim()
    if (!name || name.length > 80 || names.has(name)) return { ok: false, reason: 'invalid_json' }
    names.add(name)
    const server = parseImportedEntry(name, entry)
    if (!server) return { ok: false, reason: 'invalid_entry', entry: name }
    if (scope === 'workspace' && server.transport === 'stdio')
      return { ok: false, reason: 'local_only', entry: name }
    servers.push(server)
  }
  if (bytes.encode(JSON.stringify(mcpImportBody(servers))).length > 64_000)
    return { ok: false, reason: 'too_large' }
  return { ok: true, servers }
}
