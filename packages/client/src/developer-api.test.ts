import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './error'
import {
  buildCurlSnippet,
  buildMcpClientSnippet,
  buildTypeScriptSnippet,
  developerApi,
  extractOpenApiEndpoints,
} from './developer-api'

const originalFetch = globalThis.fetch
const okJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_dev' },
  })

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('developerApi', () => {
  const wsId = '00000000-0000-4000-8000-000000000031'
  const id = '00000000-0000-4000-8000-000000000032'
  const reqId = '00000000-0000-4000-8000-000000000033'
  const validToken = 'mksvc_' + 'A'.repeat(43)

  it('supports Service Identity CRUD, rotate one-time token validation, and revoke', async () => {
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/service-identities') && method === 'GET')
        return okJson({
          identities: [{ id, workspaceId: wsId, name: 'CI Bot', enabled: true, revision: 1 }],
          nextCursor: null,
        })
      if (url.endsWith('/service-identities') && method === 'POST')
        return okJson({ id, workspaceId: wsId, name: 'CI Bot', enabled: true, revision: 1 })
      if (url.endsWith('/service-identities/' + id) && method === 'PATCH')
        return okJson({ id, workspaceId: wsId, name: 'CI Renamed', enabled: true, revision: 2 })
      if (url.endsWith('/credential') && method === 'POST') {
        const body = JSON.parse(String(init?.body)) as { action: string }
        if (body.action === 'rotate')
          return okJson({ enabled: true, revision: 3, configured: true, expiresAt: null, token: validToken })
        return okJson({ enabled: true, revision: 4, configured: false, expiresAt: null })
      }
      return okJson({ error: 'unexpected' }, 500)
    })

    const list = await developerApi.listServiceIdentities(wsId)
    expect(list.identities[0].name).toBe('CI Bot')
    const created = await developerApi.createServiceIdentity(wsId, 'CI Bot', reqId)
    expect(created.id).toBe(id)
    const renamed = await developerApi.updateServiceIdentity(wsId, id, {
      action: 'rename',
      revision: 1,
      name: 'CI Renamed',
    })
    expect(renamed.revision).toBe(2)
    const rotated = await developerApi.rotateServiceCredential(wsId, id, { revision: 2 }, 'k-rot')
    expect(rotated.token).toBe(validToken)
    const revoked = await developerApi.revokeServiceCredential(wsId, id, 3, 'k-rev')
    expect(revoked.configured).toBe(false)
  })

  it('returns null on 404 for OpenAPI spec and rethrows 500 server failures', async () => {
    globalThis.fetch = vi.fn(async () => okJson({ error: 'not_found' }, 404))
    await expect(developerApi.loadOpenApiSpec()).resolves.toBeNull()

    globalThis.fetch = vi.fn(async () => okJson({ error: 'boom' }, 500))
    await expect(developerApi.loadOpenApiSpec()).rejects.toBeInstanceOf(ApiError)
  })

  it('builds MCP client configs and curl / TypeScript snippets from OpenAPI endpoints', () => {
    const threadsPath = ['', 'api', 'v1', 'threads'].join('/')
    const mcpUrl = 'https://app.mikka.ai/mikka/' + ['api', 'mcp'].join('/')
    const endpoints = extractOpenApiEndpoints({
      openapi: '3.1.0',
      info: { title: 'Mikka API', version: '1.0.0' },
      paths: {
        [threadsPath]: {
          get: { summary: 'List threads', tags: ['Threads'] },
          post: { summary: 'Start thread', tags: ['Threads'] },
        },
      },
    })
    expect(endpoints).toHaveLength(2)
    expect(buildCurlSnippet(endpoints[1], 'https://app.mikka.ai/mikka')).toContain('Idempotency-Key')
    expect(buildTypeScriptSnippet(endpoints[0], 'https://app.mikka.ai/mikka')).toContain(
      'X-Mikka-Api-Version',
    )
    expect(buildMcpClientSnippet('claude_code', mcpUrl)).toContain('claude mcp add')
    expect(buildMcpClientSnippet('codex', mcpUrl)).toContain('[mcp_servers.mikka]')
    expect(buildMcpClientSnippet('cursor', mcpUrl)).toContain('"mcpServers"')
  })
})
