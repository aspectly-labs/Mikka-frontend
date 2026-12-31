import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './error'
import { pluginsApi } from './plugins-api'

const originalFetch = globalThis.fetch
const okJson = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_1' },
  })
const rpcOk = (result: unknown) => okJson({ version: 1, ok: true, result })

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('pluginsApi', () => {
  it('fetches Composio catalog, validates redirect URL, submits credentials, and handles 204 mutations', async () => {
    const calls: { url: string; method: string; key: string | null; version: string | null }[] = []
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const headers = new Headers(init?.headers)
      calls.push({
        url,
        method: init?.method ?? 'GET',
        key: headers.get('idempotency-key'),
        version: headers.get('x-mikka-api-version'),
      })
      if (url.endsWith('/integrations/composio/catalog'))
        return okJson({ configured: true, apps: [], popular: [], latest: [], categories: [] })
      if (url.endsWith('/integrations/composio') && init?.method === 'POST')
        return okJson({ redirectUrl: 'https://connect.composio.dev/link/abc' })
      if (url.endsWith('/integrations/composio/credentials')) return okJson({ accountId: 'acc_1' }, 201)
      if (url.endsWith('/integrations/composio') && (init?.method === 'PATCH' || init?.method === 'DELETE'))
        return new Response(null, { status: 204, headers: { 'x-request-id': 'req_204' } })
      return okJson({ error: 'notFound' }, 404)
    })

    const cat = await pluginsApi.composioCatalog()
    expect(cat.configured).toBe(true)
    const link = await pluginsApi.connectComposio({ toolkit: 'notion', returnTo: '/settings' }, 'idem-1')
    expect(link.redirectUrl).toContain('connect.composio.dev')
    const creds = await pluginsApi.connectComposioCredentials(
      { toolkit: 'stripe', scheme: 'API_KEY', fields: { api_key: 'sk_test' } },
      'idem-2',
    )
    expect(creds.accountId).toBe('acc_1')
    await pluginsApi.updateComposioAccount({ accountId: 'acc_1', enabled: false }, 'idem-3')
    await pluginsApi.disconnectComposioAccount('acc_1', 'idem-4')

    expect(calls.every((c) => c.version === '1')).toBe(true)
    expect(calls[1].key).toBe('idem-1')
    expect(calls[3].method).toBe('PATCH')
    expect(calls[4].method).toBe('DELETE')
  })

  it('rejects untrusted Composio redirect URLs and Telegram links', async () => {
    globalThis.fetch = vi.fn(async (input) => {
      if (String(input).endsWith('/rpc'))
        return rpcOk({ link: 'https://evil.example/bot', expiresAt: '2026-12-31T00:00:00Z' })
      return okJson({ redirectUrl: 'https://evil.example/oauth' })
    })
    await expect(pluginsApi.connectComposio({ toolkit: 'notion' })).rejects.toBeInstanceOf(ApiError)
    await expect(pluginsApi.createTelegramConnectLink()).rejects.toBeInstanceOf(ApiError)
  })

  it('invokes Telegram RPCs and Personal/Workspace MCP detail, check, tool, and catalog endpoints', async () => {
    const id = '00000000-0000-4000-8000-000000000021'
    const wsId = '00000000-0000-4000-8000-000000000022'
    const devId = '00000000-0000-4000-8000-000000000023'
    const detail = {
      id,
      status: 'connected',
      lastCheckedAt: null,
      failureReason: null,
      authorizationUrl: null,
      tools: [{ name: 'read_file', enabled: true, description: 'Reads file', available: true }],
      environmentIds: [],
      deviceCheck: null,
    }
    const wsDetail = {
      ...detail,
      workspaceId: wsId,
      serverKey: 'sentry',
      name: 'Sentry',
      url: 'https://mcp.sentry.io/sse',
      transport: 'sse',
      environmentId: null,
      connectionMode: 'shared',
      authKind: 'oauth',
      enabled: true,
      revision: 2,
      group: 'organization',
      connected: true,
      toolCount: 1,
      shadowedByPersonal: false,
      connections: [],
    }
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input)
      if (url.endsWith('/rpc')) {
        const body = JSON.parse(String(init?.body)) as { action: string }
        if (body.action === 'telegram.getTelegramIntegrationStatus')
          return rpcOk({
            configured: true,
            botUsername: 'mikka_bot',
            connected: false,
            telegramUserName: null,
            linkedAt: null,
          })
        if (body.action === 'telegram.createTelegramConnectLink')
          return rpcOk({ link: 'https://t.me/mikka_bot?start=tok', expiresAt: '2026-12-31T00:00:00Z' })
        if (body.action === 'telegram.disconnectTelegram') return rpcOk({ success: true })
      }
      if (url.includes('/integrations/mcp/' + id + '/check')) return okJson(detail)
      if (url.includes('/integrations/mcp/' + id + '/tools/read_file')) return okJson(detail)
      if (url.includes('/integrations/mcp/catalog'))
        return okJson({
          entries: [{ name: 'github/mcp', description: 'GitHub', version: '1.0.0', remotes: [] }],
          nextCursor: null,
        })
      if (url.includes('/workspaces/' + wsId + '/mcp-servers/' + id + '/tools/read_file'))
        return okJson(wsDetail)
      if (url.includes('/workspaces/' + wsId + '/mcp-servers/' + id) && init?.method === 'DELETE')
        return okJson({ deleted: true })
      return okJson({ error: 'unexpected' }, 500)
    })

    const tg = await pluginsApi.telegramStatus()
    expect(tg.botUsername).toBe('mikka_bot')
    const link = await pluginsApi.createTelegramConnectLink('k1')
    expect(link.link).toBe('https://t.me/mikka_bot?start=tok')
    await expect(pluginsApi.disconnectTelegram('k2')).resolves.toEqual({ success: true })
    await expect(pluginsApi.checkMcp(id, devId, 'k3')).resolves.toMatchObject({ id, status: 'connected' })
    await expect(pluginsApi.setMcpTool(id, 'read_file', false, true, 'k4')).resolves.toMatchObject({ id })
    await expect(pluginsApi.mcpCatalog('github')).resolves.toMatchObject({ nextCursor: null })
    await expect(
      pluginsApi.setWorkspaceMcpTool(wsId, id, 'read_file', false, true, 'k5'),
    ).resolves.toMatchObject({
      serverKey: 'sentry',
    })
    await expect(pluginsApi.deleteWorkspaceMcp(wsId, id, 'k6')).resolves.toEqual({ deleted: true })
  })
})
