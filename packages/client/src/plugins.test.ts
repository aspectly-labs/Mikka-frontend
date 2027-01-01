import { describe, expect, it } from 'vitest'
import {
  composioAppDetail,
  composioCatalog,
  isSafeHttpsUrl,
  isTrustedComposioRedirectUrl,
  isTrustedTelegramLink,
  mcpConnectionDetails,
  mcpImportBody,
  mcpImportSummary,
  mcpOAuthStartResult,
  parseMcpServersJson,
  workspaceMcpServerDetail,
  workspaceMcpServerFull,
} from './plugins'

describe('plugins schemas & URL guards', () => {
  it('validates Composio redirect, Telegram links, and safe HTTPS URLs', () => {
    expect(isTrustedComposioRedirectUrl('https://connect.composio.dev/link/ln_123')).toBe(true)
    expect(isTrustedComposioRedirectUrl('https://evil.example/link')).toBe(false)
    expect(isTrustedComposioRedirectUrl('http://connect.composio.dev/link')).toBe(false)
    expect(isTrustedTelegramLink('https://t.me/mikka_bot?start=abc')).toBe(true)
    expect(isTrustedTelegramLink('https://example.com/start')).toBe(false)
    expect(isSafeHttpsUrl('https://notion.so')).toBe(true)
    expect(isSafeHttpsUrl('http://notion.so')).toBe(false)
    expect(isSafeHttpsUrl('https://user:pass@notion.so')).toBe(false)
    expect(isSafeHttpsUrl(null)).toBe(false)
  })

  it('parses Composio catalog and app detail payloads', () => {
    const cat = composioCatalog.parse({
      configured: true,
      apps: [
        {
          id: 'notion',
          name: 'Notion',
          description: 'Docs and wikis',
          iconUrl: 'https://cdn.composio.dev/notion.svg',
          categories: [{ id: 'productivity', name: 'Productivity' }],
          createdAt: '2026-10-01T00:00:00.000Z',
          connect: 'managed',
        },
      ],
      popular: ['notion'],
      latest: ['notion'],
      categories: [{ id: 'productivity', name: 'Productivity', apps: ['notion'] }],
    })
    expect(cat.apps[0].id).toBe('notion')

    const detail = composioAppDetail.parse({
      id: 'stripe',
      name: 'Stripe',
      description: 'Payments',
      iconUrl: null,
      categories: [],
      website: 'https://stripe.com',
      version: '2026-10',
      auth: {
        kind: 'credentials',
        forms: [
          {
            scheme: 'API_KEY',
            fields: [
              {
                name: 'api_key',
                label: 'API Key',
                description: 'Secret key',
                secret: true,
                required: true,
                defaultValue: null,
              },
            ],
          },
        ],
        guideUrl: 'https://docs.stripe.com',
      },
      tools: {
        read: [{ slug: 'STRIPE_LIST_CUSTOMERS', name: 'List customers', description: 'Reads customers' }],
        write: [{ slug: 'STRIPE_CREATE_INVOICE', name: 'Create invoice', description: 'Creates invoice' }],
      },
    })
    expect(detail.auth.forms[0].scheme).toBe('API_KEY')
    expect(detail.tools.read).toHaveLength(1)
  })

  it('parses Personal and Workspace MCP detail contracts and preserves union detail shape', () => {
    const id = '00000000-0000-4000-8000-000000000011'
    const wsId = '00000000-0000-4000-8000-000000000012'
    const devId = '00000000-0000-4000-8000-000000000013'
    const personal = mcpConnectionDetails.parse({
      id,
      status: 'connected',
      lastCheckedAt: '2026-12-30T10:00:00.000Z',
      failureReason: null,
      authorizationUrl: null,
      tools: [{ name: 'search_docs', enabled: true, description: 'Search docs', available: true }],
      deviceCheck: { id: 'chk_1', deviceId: devId, expiresAt: '2026-12-30T10:05:00.000Z', status: 'pending' },
    })
    expect(personal.deviceCheck?.status).toBe('pending')

    const oauthFull = mcpOAuthStartResult.parse({
      ...personal,
      status: 'needs_connect',
      authorizationUrl: 'https://oauth.example.com/authorize',
    })
    expect('status' in oauthFull && oauthFull.id).toBe(id)
    expect(mcpOAuthStartResult.parse({ authorizationUrl: 'https://oauth.example.com/authorize' })).toEqual({
      authorizationUrl: 'https://oauth.example.com/authorize',
    })

    const ws = workspaceMcpServerDetail.parse({
      id,
      workspaceId: wsId,
      serverKey: 'sentry',
      name: 'Sentry',
      url: 'https://mcp.sentry.io/sse',
      transport: 'sse',
      connectionMode: 'member',
      authKind: 'oauth',
      enabled: true,
      revision: 3,
      group: 'member',
      connected: true,
      toolCount: 1,
      shadowedByPersonal: true,
      status: 'connected',
      lastCheckedAt: null,
      failureReason: null,
      authorizationUrl: null,
      tools: [{ name: 'list_issues', enabled: false, description: 'Issues', available: true }],
      connections: [{ userId: 'u1', name: 'Alex' }],
    })
    expect(ws.shadowedByPersonal).toBe(true)
    expect(ws.connections[0].name).toBe('Alex')
    expect(
      workspaceMcpServerFull.safeParse({
        id,
        workspaceId: wsId,
        serverKey: 'sentry',
        name: 'Sentry',
        url: 'https://mcp.sentry.io/sse',
        transport: 'sse',
        connectionMode: 'shared',
        authKind: 'oauth',
        enabled: true,
        revision: 1,
        connected: true,
        toolCount: 0,
      }).success,
    ).toBe(false)
  })
})

describe('parseMcpServersJson', () => {
  it('parses remote HTTP/SSE and local STDIO servers under mcpServers wrapper', () => {
    const res = parseMcpServersJson(
      JSON.stringify({
        mcpServers: {
          docs: {
            url: 'https://mcp.context7.com/mcp',
            headers: { 'X-API-Key': 'tok_123' },
          },
          events: {
            url: 'https://mcp.example.com/sse',
          },
          filesystem: {
            command: 'npx',
            args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
            env: { NODE_ENV: 'production' },
          },
        },
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.servers).toHaveLength(3)
    expect(res.servers[0]).toEqual({
      name: 'docs',
      url: 'https://mcp.context7.com/mcp',
      transport: 'http',
      enabled: true,
      headers: { 'X-API-Key': 'tok_123' },
    })
    expect(res.servers[1]).toMatchObject({ name: 'events', transport: 'sse' })
    expect(res.servers[2]).toEqual({
      name: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '/tmp'],
      env: { NODE_ENV: 'production' },
      enabled: true,
    })
  })

  it('rejects malformed JSON, empty objects, plain http URLs, blocked headers, query URLs, and invalid env names', () => {
    expect(parseMcpServersJson('{bad')).toEqual({ ok: false, reason: 'invalid_json' })
    expect(parseMcpServersJson('{}')).toEqual({ ok: false, reason: 'empty' })
    expect(parseMcpServersJson(JSON.stringify({ insecure: { url: 'http://mcp.example.com/mcp' } }))).toEqual({
      ok: false,
      reason: 'invalid_entry',
      entry: 'insecure',
    })
    expect(parseMcpServersJson(JSON.stringify({ bad: { url: 'https://mcp.example.com?token=1' } }))).toEqual({
      ok: false,
      reason: 'invalid_entry',
      entry: 'bad',
    })
    expect(
      parseMcpServersJson(
        JSON.stringify({ bad: { url: 'https://mcp.example.com/mcp', headers: { Cookie: 'a=1' } } }),
      ),
    ).toEqual({ ok: false, reason: 'invalid_entry', entry: 'bad' })
    expect(parseMcpServersJson(JSON.stringify({ bad: { command: 'node', env: { '1BAD': 'x' } } }))).toEqual({
      ok: false,
      reason: 'invalid_entry',
      entry: 'bad',
    })
  })
})

describe('MCP batch import', () => {
  it('keeps local commands and their environment out of workspace imports', () => {
    const input = JSON.stringify({
      mcpServers: {
        docs: { url: 'https://example.com/mcp', type: 'streamable-http', disabled: true },
        local: { command: 'node', env: { CONFIG: 'local-only' } },
      },
    })
    expect(parseMcpServersJson(input, 'workspace')).toEqual({
      ok: false,
      reason: 'local_only',
      entry: 'local',
    })
    const personal = parseMcpServersJson(input)
    expect(personal.ok && mcpImportBody(personal.servers)).toEqual({
      mcpServers: {
        docs: { url: 'https://example.com/mcp', transport: 'http', enabled: false },
        local: { command: 'node', transport: 'stdio', enabled: true, env: { CONFIG: 'local-only' } },
      },
    })
  })
  it('keeps partial results distinct and strips credential fields from import summaries', () => {
    const summary = {
      dryRun: false,
      imported: [{ name: 'docs' }],
      skipped: [{ name: 'old', reason: 'alreadyExists' }],
      rejected: [{ name: 'bad', reason: 'invalidServerConfig' }],
    }
    expect(
      mcpImportSummary.parse({ ...summary, imported: [{ name: 'docs', headers: { Extra: 'untrusted' } }] }),
    ).toEqual(summary)
    expect(mcpImportSummary.safeParse({ ...summary, dryRun: true }).success).toBe(false)
  })
  it('preserves disabled entries and rejects obsolete scoping instead of widening access', () => {
    const result = parseMcpServersJson(
      JSON.stringify({ mcpServers: { docs: { url: 'https://example.com/mcp', enabled: false } } }),
    )
    expect(result).toMatchObject({ ok: true, servers: [{ name: 'docs', enabled: false }] })
    expect(
      parseMcpServersJson(
        JSON.stringify({ mcpServers: { docs: { url: 'https://example.com/mcp', environmentId: 'old' } } }),
      ),
    ).toMatchObject({ ok: false, reason: 'invalid_entry' })
  })
  it('enforces the batch and byte limits without losing servers or exposing malformed input', () => {
    const entries = Array.from({ length: 50 }, (_, i) => ['s' + i, { command: 'mcp' }])
    expect(parseMcpServersJson(JSON.stringify({ mcpServers: Object.fromEntries(entries) })).ok).toBe(true)
    expect(
      parseMcpServersJson(
        JSON.stringify({ mcpServers: { ...Object.fromEntries(entries), more: { command: 'mcp' } } }),
      ),
    ).toEqual({ ok: false, reason: 'too_many' })
    expect(parseMcpServersJson('你'.repeat(22000))).toEqual({ ok: false, reason: 'too_large' })
    expect(parseMcpServersJson('{"mcpServers":{"__proto__":{"command":"node"}}}').ok).toBe(false)
    expect(parseMcpServersJson('{"mcpServers":{"a":{"command":"a"}," a ":{"command":"b"}}}').ok).toBe(false)
  })
})
