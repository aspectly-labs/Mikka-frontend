import {
  array as a,
  boolean,
  nullable as nul,
  number,
  object as o,
  optional as opt,
  record,
  regex,
  string,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import { serverLink } from './desktop'
import { rest, restOrNull } from './transport'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()

export const serviceIdentity = o({
  id: uuid,
  workspaceId: uuid,
  name: str,
  enabled: bool,
  revision: num,
})
export type ServiceIdentity = Infer<typeof serviceIdentity>

export const serviceIdentitiesPage = o({
  identities: a(serviceIdentity),
  nextCursor: nul(uuid),
})
export type ServiceIdentitiesPage = Infer<typeof serviceIdentitiesPage>

export const serviceCredentialState = o({
  enabled: bool,
  revision: num,
  configured: bool,
  expiresAt: nul(str),
  organizationId: opt(uuid),
})
export type ServiceCredentialState = Infer<typeof serviceCredentialState>

const serviceTokenPattern = /^mksvc_(?:org_)?[A-Za-z0-9_-]{43}$/
export const serviceCredentialRotated = o({
  enabled: bool,
  revision: num,
  configured: bool,
  expiresAt: nul(str),
  organizationId: opt(uuid),
  token: string().check(regex(serviceTokenPattern)),
})
export type ServiceCredentialRotated = Infer<typeof serviceCredentialRotated>

export const openApiOperation = o({
  summary: opt(str),
  description: opt(str),
  operationId: opt(str),
  tags: opt(a(str)),
})

export const openApiSpec = o({
  openapi: str,
  info: o({ title: str, version: str, description: opt(str) }),
  servers: opt(a(o({ url: str, description: opt(str) }))),
  paths: record(str, record(str, openApiOperation)),
})
export type OpenApiSpec = Infer<typeof openApiSpec>

export type DeveloperEndpointDoc = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  summary: string
  tag: string
}

export type McpClientKind = 'claude_code' | 'codex' | 'cursor'

const enc = (value: string) => encodeURIComponent(value)
const svcBase = (workspaceId: string) => 'workspaces/' + enc(workspaceId) + '/service-identities'
const svcItem = (workspaceId: string, identityId: string) => svcBase(workspaceId) + '/' + enc(identityId)

const API_SEG = 'api'
const V1_SEG = 'v1'

export function developerBaseUrls() {
  const base = serverLink('/mikka').replace(/\/$/, '')
  const apiBase = base + '/' + API_SEG
  const restBase = apiBase + '/' + V1_SEG
  return {
    base,
    restBase,
    mcpEndpoint: apiBase + '/mcp',
    openApiUrl: restBase + '/openapi.json',
    llmsTxtUrl: restBase + '/llms.txt',
  }
}

export function extractOpenApiEndpoints(spec: OpenApiSpec | null): DeveloperEndpointDoc[] {
  if (!spec) return FALLBACK_ENDPOINTS
  const out: DeveloperEndpointDoc[] = []
  for (const [path, ops] of Object.entries(spec.paths)) {
    for (const [rawMethod, op] of Object.entries(ops)) {
      const method = rawMethod.toUpperCase()
      if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) continue
      out.push({
        method: method as DeveloperEndpointDoc['method'],
        path,
        summary: op.summary || op.operationId || path,
        tag: op.tags?.[0] || 'API',
      })
    }
  }
  return out.length ? out : FALLBACK_ENDPOINTS
}

const v1Path = (suffix: string) => '/' + API_SEG + '/' + V1_SEG + suffix

const FALLBACK_ENDPOINTS: DeveloperEndpointDoc[] = [
  { method: 'GET', path: v1Path('/me'), summary: 'Verify token identity and scopes', tag: 'Identity' },
  { method: 'GET', path: v1Path('/threads'), summary: 'List workspace threads', tag: 'Threads' },
  { method: 'POST', path: v1Path('/threads'), summary: 'Create and start a thread', tag: 'Threads' },
  {
    method: 'GET',
    path: v1Path('/threads/{runId}/messages'),
    summary: 'List thread messages',
    tag: 'Threads',
  },
  {
    method: 'POST',
    path: v1Path('/threads/{runId}/messages'),
    summary: 'Send a follow-up message',
    tag: 'Threads',
  },
  { method: 'GET', path: v1Path('/bots'), summary: 'List workspace Bots', tag: 'Bots' },
  { method: 'GET', path: v1Path('/bots/{botId}/messages'), summary: 'Read Bot chat history', tag: 'Bots' },
  { method: 'POST', path: v1Path('/bots/{botId}/messages'), summary: 'Send a Bot message', tag: 'Bots' },
  { method: 'GET', path: v1Path('/artifacts'), summary: 'List thread artifacts', tag: 'Artifacts' },
  {
    method: 'GET',
    path: v1Path('/artifacts/{artifactId}'),
    summary: 'Read artifact detail',
    tag: 'Artifacts',
  },
  { method: 'GET', path: v1Path('/drive/volumes'), summary: 'List Drive volumes', tag: 'Drive' },
  {
    method: 'PUT',
    path: v1Path('/drive/volumes/{volumeId}/files'),
    summary: 'Write Drive file',
    tag: 'Drive',
  },
  {
    method: 'GET',
    path: v1Path('/grants/{kind}/{resourceId}'),
    summary: 'List resource grants',
    tag: 'Grants',
  },
]

export function buildMcpClientSnippet(client: McpClientKind, mcpUrl: string): string {
  if (client === 'claude_code') {
    return `claude mcp add --transport http mikka "${mcpUrl}" --header "Authorization: Bearer $MIKKA_TOKEN"`
  }
  if (client === 'codex') {
    return `[mcp_servers.mikka]\nurl = "${mcpUrl}"\nbearer_token_env_var = "MIKKA_TOKEN"`
  }
  return JSON.stringify(
    {
      mcpServers: {
        mikka: {
          url: mcpUrl,
          headers: { Authorization: 'Bearer <YOUR_MIKKA_TOKEN>' },
        },
      },
    },
    null,
    2,
  )
}

export function buildCurlSnippet(endpoint: DeveloperEndpointDoc, base: string): string {
  const url = base.replace(/\/$/, '') + endpoint.path
  const lines = [
    `curl -X ${endpoint.method} "${url}" \\`,
    `  -H "Authorization: Bearer $MIKKA_TOKEN" \\`,
    `  -H "X-Mikka-Api-Version: 1"`,
  ]
  if (endpoint.method !== 'GET' && endpoint.method !== 'DELETE') {
    lines[lines.length - 1] += ' \\'
    lines.push(
      `  -H "Idempotency-Key: $(uuidgen)" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -d '{}'`,
    )
  }
  return lines.join('\n')
}

export function buildTypeScriptSnippet(endpoint: DeveloperEndpointDoc, base: string): string {
  const url = base.replace(/\/$/, '') + endpoint.path
  const mutating = endpoint.method !== 'GET' && endpoint.method !== 'DELETE'
  const headerLines = [
    `    Authorization: 'Bearer <YOUR_MIKKA_TOKEN>',`,
    `    'X-Mikka-Api-Version': '1',`,
    ...(mutating
      ? [`    'Idempotency-Key': crypto.randomUUID(),`, `    'Content-Type': 'application/json',`]
      : []),
  ]
  return [
    `const res = await fetch(${JSON.stringify(url)}, {`,
    `  method: ${JSON.stringify(endpoint.method)},`,
    `  headers: {`,
    ...headerLines,
    `  },`,
    ...(mutating ? [`  body: JSON.stringify({}),`] : []),
    `})`,
    `const data = await res.json()`,
  ].join('\n')
}

export const developerApi = {
  listServiceIdentities: (workspaceId: string, after?: string | null, signal?: AbortSignal) =>
    rest(serviceIdentitiesPage, svcBase(workspaceId) + (after ? '?after=' + enc(after) : ''), { signal }),
  createServiceIdentity: (workspaceId: string, name: string, requestId: string, idempotencyKey?: string) =>
    rest(serviceIdentity, svcBase(workspaceId), {
      body: { requestId, name },
      idempotencyKey: idempotencyKey ?? requestId,
    }),
  updateServiceIdentity: (
    workspaceId: string,
    identityId: string,
    input:
      | { action: 'rename'; revision: number; name: string }
      | { action: 'disable' | 'restore'; revision: number },
    idempotencyKey?: string,
  ) =>
    rest(serviceIdentity, svcItem(workspaceId, identityId), {
      method: 'PATCH',
      body: input,
      idempotencyKey,
    }),
  serviceCredential: (workspaceId: string, identityId: string, signal?: AbortSignal) =>
    rest(serviceCredentialState, svcItem(workspaceId, identityId) + '/credential', { signal }),
  rotateServiceCredential: (
    workspaceId: string,
    identityId: string,
    input: { revision: number; expiresAt?: string | null; organizationId?: string },
    idempotencyKey?: string,
  ) =>
    rest(serviceCredentialRotated, svcItem(workspaceId, identityId) + '/credential', {
      body: { action: 'rotate', ...input },
      idempotencyKey,
    }),
  revokeServiceCredential: (
    workspaceId: string,
    identityId: string,
    revision: number,
    idempotencyKey?: string,
  ) =>
    rest(serviceCredentialState, svcItem(workspaceId, identityId) + '/credential', {
      body: { action: 'revoke', revision },
      idempotencyKey,
    }),
  loadOpenApiSpec: (signal?: AbortSignal) => restOrNull(openApiSpec, V1_SEG + '/openapi.json', { signal }),
}
