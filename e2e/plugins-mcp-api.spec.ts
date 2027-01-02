import { expect, test, type Page } from '@playwright/test'
import { createWave2FixtureState } from './fixtures'

test.use({ baseURL: 'http://127.0.0.1:4182', locale: 'en-US' })

async function mockPluginsWorkspace(page: Page) {
  const userId = '00000000-0000-4000-8000-000000000001'
  const personal = { id: '00000000-0000-4000-8000-000000000002', name: 'Personal', kind: 'personal' }
  const team = { id: '00000000-0000-4000-8000-000000000006', name: 'Aspectly Team', kind: 'team' }
  const bot = {
    id: '00000000-0000-4000-8000-000000000003',
    name: 'Coordinator',
    factoryName: null,
    coordinator: true as const,
  }
  const env = {
    id: '00000000-0000-4000-8000-000000000090',
    name: 'Prod Build',
    repositoryKeys: ['v2/github.com/aspectly-labs/Mikka-frontend'],
  }
  const deviceId = '00000000-0000-4000-8000-000000000071'
  const svcId = '00000000-0000-4000-8000-000000000081'
  const wsMcpMemberId = '00000000-0000-4000-8000-000000000098'
  const keyPersonalId = '00000000-0000-4000-8000-0000000000a1'

  let composioAccounts = [
    {
      id: 'acc_notion_1',
      toolkit: 'notion',
      status: 'ACTIVE',
      enabled: true,
      alias: 'Work Notion' as string | null,
      createdAt: '2026-12-01T00:00:00.000Z',
      email: 'alex@aspectly.dev' as string | null,
      isDefault: true,
    },
  ]

  let telegramState = {
    configured: true,
    botUsername: 'mikka_bot',
    connected: false,
    telegramUserName: null as string | null,
    linkedAt: null as string | null,
  }

  let personalMcp = [
    {
      id: '00000000-0000-4000-8000-000000000094',
      name: 'Context7 Docs',
      url: 'https://mcp.context7.com/mcp' as string | null,
      transport: 'http' as 'http' | 'sse' | 'stdio',
      enabled: true,
      revision: 1,
      authKind: 'none' as 'none' | 'header' | 'env' | 'oauth',
      createdAt: '2026-12-02T00:00:00.000Z',
    },
  ]
  const personalTools = new Map<
    string,
    { name: string; enabled: boolean; description: string; available: boolean }[]
  >([
    [
      '00000000-0000-4000-8000-000000000094',
      [{ name: 'query_docs', enabled: true, description: 'Search docs', available: true }],
    ],
  ])
  const personalDeviceChecks = new Map<
    string,
    { id: string; deviceId: string; expiresAt: string; status: 'pending' | 'expired' }
  >()

  let wsMcp = [
    {
      id: '00000000-0000-4000-8000-000000000095',
      workspaceId: team.id,
      serverKey: 'sentry',
      name: 'Sentry Issues',
      url: 'https://mcp.sentry.io/sse',
      transport: 'sse' as const,
      connectionMode: 'shared' as 'shared' | 'member',
      authKind: 'oauth' as const,
      enabled: true,
      revision: 1,
      group: 'organization' as 'organization' | 'member',
      connected: true,
      toolCount: 1,
      shadowedByPersonal: false,
      status: 'connected' as const,
      lastCheckedAt: '2026-12-30T10:00:00.000Z',
      failureReason: null as string | null,
      authorizationUrl: null as string | null,
      tools: [{ name: 'list_issues', enabled: true, description: 'List Sentry issues', available: true }],
      connections: [{ userId, name: 'Alex' }],
    },
    {
      id: wsMcpMemberId,
      workspaceId: team.id,
      serverKey: 'linear-mcp',
      name: 'Linear Team MCP',
      url: 'https://mcp.linear.app/mcp',
      transport: 'http' as const,
      connectionMode: 'member' as const,
      authKind: 'oauth' as const,
      enabled: true,
      revision: 1,
      group: 'member' as const,
      connected: true,
      toolCount: 2,
      shadowedByPersonal: true,
      status: 'connected' as const,
      lastCheckedAt: '2026-12-30T10:00:00.000Z',
      failureReason: null as string | null,
      authorizationUrl: null as string | null,
      tools: [{ name: 'list_tickets', enabled: true, description: 'List Linear tickets', available: true }],
      connections: [{ userId, name: 'Alex' }],
    },
    {
      id: '00000000-0000-4000-8000-000000000099',
      workspaceId: team.id,
      serverKey: 'internal-docs',
      name: 'Internal Docs MCP',
      url: 'https://docs.internal.example/mcp',
      transport: 'http' as const,
      connectionMode: 'shared' as const,
      authKind: 'header' as const,
      enabled: true,
      revision: 1,
      group: 'organization' as const,
      connected: true,
      toolCount: 1,
      shadowedByPersonal: false,
      status: 'connected' as const,
      lastCheckedAt: '2026-12-30T10:00:00.000Z',
      failureReason: null as string | null,
      authorizationUrl: null as string | null,
      tools: [{ name: 'read_doc', enabled: true, description: 'Read internal doc', available: true }],
      connections: [],
    },
    {
      id: '00000000-0000-4000-8000-00000000009a',
      workspaceId: team.id,
      serverKey: 'pending-oauth',
      name: 'Pending OAuth MCP',
      url: 'https://oauth.pending.example/mcp',
      transport: 'http' as const,
      connectionMode: 'shared' as const,
      authKind: 'none' as const,
      enabled: true,
      revision: 1,
      group: 'organization' as const,
      connected: false,
      toolCount: 0,
      shadowedByPersonal: false,
      status: 'needs_connect' as const,
      lastCheckedAt: '2026-12-30T10:00:00.000Z',
      failureReason: null as string | null,
      authorizationUrl: null as string | null,
      tools: [],
      connections: [],
    },
  ]
  const createdPersonalBodies: Record<string, unknown>[] = []

  let patTokens: {
    id: string
    name: string
    hint: string
    scopes: string[]
    legacy: boolean
    expiresAt: string | null
    expired: boolean
    lastUsedAt: string | null
  }[] = []

  let serviceIdentities: {
    id: string
    workspaceId: string
    name: string
    enabled: boolean
    revision: number
    configured: boolean
    expiresAt: string | null
  }[] = []

  let apiKeys = [
    {
      id: keyPersonalId,
      provider: 'openai' as 'anthropic' | 'openai' | 'deepseek' | 'kimi' | 'custom',
      name: null as string | null,
      baseUrl: null as string | null,
      protocol: 'openai' as 'anthropic' | 'openai' | 'openai_responses' | 'gemini',
      last4: '4321',
      models: ['gpt-5', 'gpt-5-mini'],
      modelsError: null as 'invalid' | 'unavailable' | null,
      responsesApi: true,
      shared: false,
    },
  ]
  let apiKeyWebSearch = false

  const baseFixture = createWave2FixtureState({
    userId,
    personalWorkspace: personal,
    teamWorkspace: team,
    coordinatorBot: bot,
    environment: env,
    getCurrentWorkspace: () => team,
  })

  await page.route('**/mikka/api/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    const method = req.method()
    const ok = (body: unknown, status = 200) =>
      route.fulfill({ status, headers: { 'X-Request-Id': 'req_plug' }, json: body })

    if (path.endsWith('/workspace/switcher')) {
      return ok({
        currentAccountId: userId,
        workspace: team,
        accounts: [{ id: userId, email: 'owner@example.test', choices: [team, personal] }],
      })
    }
    if (path.endsWith('/live/ticket')) {
      return ok({ url: 'ws://127.0.0.1:1/ws', protocol: 'test', expiresAt: Date.now() + 60000 })
    }

    // Composio Store & Accounts
    if (path.endsWith('/integrations/composio/catalog') && method === 'GET') {
      return ok({
        configured: true,
        apps: [
          {
            id: 'notion',
            name: 'Notion',
            description: 'Workspace docs and databases',
            iconUrl: null,
            categories: [{ id: 'productivity', name: 'Productivity' }],
            createdAt: '2026-11-01T00:00:00.000Z',
            connect: 'managed',
          },
          {
            id: 'stripe',
            name: 'Stripe',
            description: 'Payments and billing API',
            iconUrl: null,
            categories: [{ id: 'finance', name: 'Finance' }],
            createdAt: '2026-12-15T00:00:00.000Z',
            connect: 'credentials',
          },
        ],
        popular: ['notion', 'stripe'],
        latest: ['stripe', 'notion'],
        categories: [
          { id: 'productivity', name: 'Productivity', apps: ['notion'] },
          { id: 'finance', name: 'Finance', apps: ['stripe'] },
        ],
      })
    }
    if (path.endsWith('/integrations/composio/catalog/stripe') && method === 'GET') {
      return ok({
        id: 'stripe',
        name: 'Stripe',
        description: 'Payments and billing API',
        iconUrl: null,
        categories: [{ id: 'finance', name: 'Finance' }],
        website: 'https://stripe.com',
        version: '2026-12',
        auth: {
          kind: 'credentials',
          guideUrl: 'https://docs.stripe.com',
          forms: [
            {
              scheme: 'API_KEY',
              fields: [
                {
                  name: 'api_key',
                  label: 'Stripe API Key',
                  description: 'sk_live_…',
                  secret: true,
                  required: true,
                  defaultValue: null,
                },
              ],
            },
          ],
        },
        tools: {
          read: [
            { slug: 'STRIPE_LIST_CUSTOMERS', name: 'List customers', description: 'List Stripe customers' },
          ],
          write: [{ slug: 'STRIPE_CREATE_INVOICE', name: 'Create invoice', description: 'Create invoice' }],
        },
      })
    }
    if (path.endsWith('/integrations/composio/credentials') && method === 'POST') {
      composioAccounts = [
        ...composioAccounts,
        {
          id: 'acc_stripe_1',
          toolkit: 'stripe',
          status: 'ACTIVE',
          enabled: true,
          alias: 'Prod Stripe',
          createdAt: '2026-12-30T00:00:00.000Z',
          email: null,
          isDefault: true,
        },
      ]
      return ok({ accountId: 'acc_stripe_1' }, 201)
    }
    if (path.endsWith('/integrations/composio')) {
      if (method === 'GET') {
        return ok({
          configured: true,
          callbackVerifierConfigured: true,
          webhookConfigured: true,
          accounts: composioAccounts,
        })
      }
      if (method === 'PATCH' || method === 'DELETE') {
        return route.fulfill({ status: 204, headers: { 'X-Request-Id': 'req_204' } })
      }
    }

    // Personal MCP Registry, CRUD, Detail, Check, Tools
    if (path.endsWith('/integrations/mcp/catalog')) {
      if (method === 'GET') {
        return ok({
          entries: [
            {
              name: 'modelcontextprotocol/github',
              description: 'Official GitHub MCP server',
              version: '1.2.0',
              remotes: [{ index: 0, url: 'https://api.githubcopilot.com/mcp/', transport: 'http' }],
            },
          ],
          nextCursor: null,
        })
      }
      if (method === 'POST') {
        const created = {
          id: crypto.randomUUID(),
          name: 'modelcontextprotocol/github',
          url: 'https://api.githubcopilot.com/mcp/',
          transport: 'http' as const,
          enabled: true,
          revision: 1,
          authKind: 'none' as const,
          createdAt: new Date().toISOString(),
        }
        personalMcp = [...personalMcp, created]
        personalTools.set(created.id, [])
        return ok({ server: created }, 201)
      }
    }
    const mcpToolMatch = /\/integrations\/mcp\/([^/]+)\/tools\/([^/]+)$/.exec(path)
    if (mcpToolMatch && method === 'PATCH') {
      const body = req.postDataJSON() as { enabled: boolean }
      const id = mcpToolMatch[1]
      const name = decodeURIComponent(mcpToolMatch[2])
      const list = (personalTools.get(id) ?? []).map((t) =>
        t.name === name ? { ...t, enabled: body.enabled } : t,
      )
      personalTools.set(id, list)
      return ok({
        id,
        status: 'connected',
        lastCheckedAt: new Date().toISOString(),
        failureReason: null,
        authorizationUrl: null,
        tools: list,
        deviceCheck: personalDeviceChecks.get(id) ?? null,
      })
    }
    const mcpCheckMatch = /\/integrations\/mcp\/([^/]+)\/check$/.exec(path)
    if (mcpCheckMatch && method === 'POST') {
      const id = mcpCheckMatch[1]
      const body = req.postDataJSON() as { deviceId?: string }
      if (body.deviceId) {
        personalDeviceChecks.set(id, {
          id: 'chk_dev_1',
          deviceId: body.deviceId,
          expiresAt: '2026-12-31T00:00:00.000Z',
          status: 'pending',
        })
      }
      return ok({
        id,
        status: 'connected',
        lastCheckedAt: new Date().toISOString(),
        failureReason: null,
        authorizationUrl: null,
        tools: personalTools.get(id) ?? [],
        deviceCheck: personalDeviceChecks.get(id) ?? null,
      })
    }
    const mcpDetailMatch = /\/integrations\/mcp\/([0-9a-f-]{36})$/.exec(path)
    if (mcpDetailMatch && method === 'GET') {
      const id = mcpDetailMatch[1]
      return ok({
        id,
        status: 'connected',
        lastCheckedAt: '2026-12-30T10:00:00.000Z',
        failureReason: null,
        authorizationUrl: null,
        tools: personalTools.get(id) ?? [],
        deviceCheck: personalDeviceChecks.get(id) ?? null,
      })
    }
    if (path.endsWith('/integrations/mcp')) {
      if (method === 'GET') return ok({ servers: personalMcp, count: personalMcp.length })
      if (method === 'POST') {
        const body = req.postDataJSON() as { name: string; transport: 'http' | 'sse' | 'stdio'; url?: string }
        createdPersonalBodies.push(body as Record<string, unknown>)
        const created = {
          id: crypto.randomUUID(),
          name: body.name,
          url: body.url ?? null,
          transport: body.transport,
          enabled: true,
          revision: 1,
          authKind: body.transport === 'stdio' ? ('env' as const) : ('none' as const),
          createdAt: new Date().toISOString(),
        }
        personalMcp = [...personalMcp, created]
        personalTools.set(created.id, [
          { name: 'read_local', enabled: true, description: 'Read local file', available: true },
        ])
        return ok({ server: created }, 201)
      }
    }

    // Workspace MCP Detail & List
    const wsMcpItemMatch = /\/workspaces\/[^/]+\/mcp-servers\/([0-9a-f-]{36})$/.exec(path)
    if (wsMcpItemMatch) {
      const target = wsMcp.find((s) => s.id === wsMcpItemMatch[1])
      if (method === 'GET' && target) return ok(target)
      if (method === 'PATCH' && target) {
        const patch = req.postDataJSON() as { connectionMode?: 'shared' | 'member'; enabled?: boolean }
        if (patch.connectionMode) {
          target.connectionMode = patch.connectionMode
          target.group = patch.connectionMode === 'member' ? 'member' : 'organization'
        }
        if (patch.enabled !== undefined) target.enabled = patch.enabled
        target.revision += 1
        return ok(target)
      }
    }
    if (/\/workspaces\/[^/]+\/mcp-servers$/.exec(path) && method === 'GET') {
      return ok({
        workspaceId: team.id,
        workspaceKind: 'team',
        canAdd: true,
        servers: wsMcp,
        count: wsMcp.length,
      })
    }

    // Service Identities & OpenAPI
    const svcCredMatch = /\/workspaces\/[^/]+\/service-identities\/([^/]+)\/credential$/.exec(path)
    if (svcCredMatch) {
      const row = serviceIdentities.find((s) => s.id === svcCredMatch[1])!
      if (method === 'GET') {
        return ok({
          enabled: row.enabled,
          revision: row.revision,
          configured: row.configured,
          expiresAt: row.expiresAt,
        })
      }
      if (method === 'POST') {
        const body = req.postDataJSON() as { action: 'rotate' | 'revoke'; expiresAt?: string | null }
        row.revision += 1
        if (body.action === 'rotate') {
          row.configured = true
          row.expiresAt = body.expiresAt ?? null
          return ok({
            enabled: row.enabled,
            revision: row.revision,
            configured: true,
            expiresAt: row.expiresAt,
            token: 'mksvc_' + 'B'.repeat(43),
          })
        }
        row.configured = false
        row.expiresAt = null
        return ok({ enabled: row.enabled, revision: row.revision, configured: false, expiresAt: null })
      }
    }
    if (/\/workspaces\/[^/]+\/service-identities$/.exec(path)) {
      if (method === 'GET') {
        return ok({
          identities: serviceIdentities.map(({ id, workspaceId, name, enabled, revision }) => ({
            id,
            workspaceId,
            name,
            enabled,
            revision,
          })),
          nextCursor: null,
        })
      }
      if (method === 'POST') {
        const body = req.postDataJSON() as { name: string }
        const created = {
          id: svcId,
          workspaceId: team.id,
          name: body.name,
          enabled: true,
          revision: 1,
          configured: false,
          expiresAt: null,
        }
        serviceIdentities = [...serviceIdentities, created]
        return ok({
          id: created.id,
          workspaceId: created.workspaceId,
          name: created.name,
          enabled: created.enabled,
          revision: created.revision,
        })
      }
    }
    if (path.endsWith('/v1/openapi.json') && method === 'GET') {
      return ok({
        openapi: '3.1.0',
        info: { title: 'Mikka Interop API', version: '1.0.0' },
        paths: {
          '/api/v1/me': { get: { summary: 'Current token identity', tags: ['Identity'] } },
          '/api/v1/threads': {
            get: { summary: 'List threads', tags: ['Threads'] },
            post: { summary: 'Create thread', tags: ['Threads'] },
          },
        },
      })
    }

    if (await baseFixture.handleRest(route, path)) return

    if (method === 'POST' && path.endsWith('/rpc')) {
      const { action, args } = req.postDataJSON() as { action: string; args: unknown[] }
      const reply = (result: unknown) => ok({ version: 1, ok: true, result })

      if (action === 'telegram.getTelegramIntegrationStatus') return reply(telegramState)
      if (action === 'telegram.createTelegramConnectLink')
        return reply({ link: 'https://t.me/mikka_bot?start=tok123', expiresAt: '2026-12-31T00:00:00.000Z' })
      if (action === 'telegram.disconnectTelegram') {
        telegramState = { ...telegramState, connected: false, telegramUserName: null, linkedAt: null }
        return reply({ success: true })
      }
      if (action === 'agents.listDevices') {
        return reply([{ id: deviceId, name: 'MacBook Dev', enabled: true, online: true, harnesses: [] }])
      }
      if (action === 'tokens.listAccessTokens') return reply(patTokens)
      if (action === 'tokens.createAccessToken') {
        const [input] = args as [{ name: string; scopes: string[]; expiresAt: string | null }]
        const created = {
          id: crypto.randomUUID(),
          name: input.name,
          hint: 'wxyz',
          scopes: input.scopes,
          legacy: false,
          expiresAt: input.expiresAt,
          expired: false,
          lastUsedAt: null,
        }
        patTokens = [...patTokens, created]
        return reply({ ...created, token: 'mkp_' + 'Z'.repeat(39) + 'wxyz' })
      }
      if (action === 'model-api-keys.getApiKeys') {
        return reply({
          quotaRecovery: 'owner_choice',
          keys: apiKeys,
          sharedKeys: [],
          canShare: true,
          apiKeyWebSearch,
        })
      }
      if (action === 'model-api-keys.testApiKey') return reply({ ok: true, models: ['claude-sonnet-4'] })
      if (action === 'model-api-keys.detectProtocol')
        return reply({ protocol: 'anthropic', models: ['claude-sonnet-4'] })
      if (action === 'model-api-keys.createApiKey') {
        const [input, , opts] = args as [
          {
            provider: 'anthropic' | 'openai' | 'deepseek' | 'kimi' | 'custom'
            name?: string
            baseUrl?: string
            protocol?: 'anthropic' | 'openai' | 'openai_responses' | 'gemini'
          },
          string,
          { share?: boolean }?,
        ]
        const created = {
          id: crypto.randomUUID(),
          provider: input.provider,
          name: input.name ?? null,
          baseUrl: input.baseUrl ?? null,
          protocol: input.protocol ?? 'anthropic',
          last4: '9988',
          models: ['claude-sonnet-4'],
          modelsError: null,
          responsesApi: true,
          shared: Boolean(opts?.share),
        }
        apiKeys = [...apiKeys, created]
        return reply(created)
      }
      if (action === 'model-api-keys.updateApiKeyWebSearch') {
        apiKeyWebSearch = Boolean(args[0])
        return reply({
          quotaRecovery: 'owner_choice',
          keys: apiKeys,
          sharedKeys: [],
          canShare: true,
          apiKeyWebSearch,
        })
      }
      if (action === 'model-api-keys.refetchApiKeyModels') {
        return reply({
          quotaRecovery: 'owner_choice',
          keys: apiKeys,
          sharedKeys: [],
          canShare: true,
          apiKeyWebSearch,
        })
      }
      const handled = baseFixture.handleRpc(req, action, args)
      if (handled) return reply(handled.result)
      const zone = { timeZone: 'UTC', detected: 'UTC', source: 'auto' }
      const fallback: Record<string, unknown> = {
        'task-runs.listConversations': { items: [], cursor: null },
        'coordinator.syncCoordinatorChat': {
          chat: {
            botId: bot.id,
            expectedQuestionId: null,
            working: false,
            enabled: true,
            error: null,
            artifacts: {},
            sources: {},
            items: [],
            historyBefore: null,
            continuation: { after: 0, prefix: '', cursor: 0 },
          },
        },
        'coordinator.getBotCommands': { commands: [] },
        'execution-settings.getBotModelMenu': {
          current: { id: 'default', name: 'Default', modelId: 'default', provider: 'custom' },
          groups: [],
        },
        'model-order.getModelOrder': {
          location: 'cloud',
          cloudReady: true,
          preferredHarness: 'claude_code',
          defaultEffort: 'medium',
          entries: [],
          candidates: [],
          cloudModels: {},
        },
        'agents.listAgents': [],
        'preferences.reportTimeZone': zone,
        'preferences.getTimeZoneSetting': zone,
        'desktop.bootstrap': { daemonPackageName: '@company/mikka' },
        'issues.listWorkspaceTaskPage': { workspaceId: team.id, items: [], next: null, reset: false },
        'issue-states.getIssueStates': { states: [] },
        'automations.listAutomations': { schedules: [], nextCursor: null },
      }
      if (Object.hasOwn(fallback, action)) return reply(fallback[action])
      throw new Error(`Unhandled mocked RPC action: ${action}`)
    }

    throw new Error(`Unhandled mocked API route: ${method} ${path}`)
  })
  return { createdPersonalBodies }
}

test('Composio App Store, Telegram card, and credential connection modal work end-to-end', async ({
  page,
}) => {
  await mockPluginsWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=integrations')

  await expect(page.getByRole('heading', { name: 'Telegram', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Connect Telegram' }).click()
  await expect(page.getByRole('link', { name: 'Open Telegram' })).toBeVisible()

  await expect(page.getByText('App store')).toBeVisible()
  await expect(page.getByText('Notion', { exact: true })).toBeVisible()
  await expect(page.getByText('Stripe', { exact: true })).toBeVisible()

  const stripeCard = page.locator('[data-slot="composio-app-card"]', { hasText: 'Stripe' })
  await stripeCard.getByRole('button', { name: 'Connect' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('List customers')).toBeVisible()
  const input = dialog.getByLabel('Stripe API Key')
  await input.fill('sk_test_123')
  await input.pressSequentially('45678')
  await expect(input).toHaveValue('sk_test_12345678')
  await dialog.getByRole('button', { name: 'Connect' }).click()
  await expect(dialog.getByText('Prod Stripe')).toBeVisible()
})

test('Skills catalog only searches on the Skills tab with an empty or complete query', async ({ page }) => {
  await mockPluginsWorkspace(page)
  const searches: (string | null)[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/skills/search')) searches.push(url.searchParams.get('q'))
  })
  await page.goto('/settings?section=skills-mcp')
  const addMcp = page.getByRole('button', { name: 'Add MCP' })
  await expect(addMcp).toHaveCount(1)

  // Non-matching search shows Clear search without duplicating Add MCP
  const searchBar = page.getByLabel('Search skills and MCP')
  await searchBar.fill('no-such-mcp-server')
  await expect(page.getByText('No MCP servers')).toBeVisible()
  await expect(addMcp).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(searchBar).toHaveValue('')
  await expect(page.getByText('Sentry Issues · Workspace')).toBeVisible()

  const skills = page.getByRole('tab', { name: 'Skills 1' })
  await expect(skills).toBeVisible()
  await page.getByRole('tab', { name: 'MCP Registry' }).click()
  await expect(addMcp).toHaveCount(1)
  await expect(page.getByText('modelcontextprotocol/github')).toBeVisible()
  expect(searches).toEqual([])

  await skills.click()
  await expect(addMcp).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Create skill' })).toHaveCount(1)
  await expect(page.getByText('React Perf Review')).toBeVisible()
  expect(searches).toEqual([''])
  const search = page.getByLabel('Search skills catalog')
  await search.fill(' R ')
  await expect(page.getByText('React Perf Review')).toHaveCount(0)
  await expect(page.getByText('Loading skills catalog')).toHaveCount(0)
  await search.fill(' Re ')
  await expect(page.getByText('React Perf Review')).toBeVisible()
  expect(searches).toEqual(['', 'Re'])
})

test('Empty MCP servers state renders a single top-bar Add MCP button without duplicate empty-card CTA', async ({
  page,
}) => {
  await mockPluginsWorkspace(page)
  await page.route('**/mikka/api/integrations/mcp', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { servers: [], count: 0 } })
      : route.fallback(),
  )
  await page.route('**/mikka/api/workspaces/*/mcp-servers', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: {
            workspaceId: '00000000-0000-4000-8000-000000000006',
            workspaceKind: 'team',
            canAdd: true,
            servers: [],
            count: 0,
          },
        })
      : route.fallback(),
  )
  await page.goto('/settings?section=skills-mcp')
  await expect(page.getByText('No MCP servers')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add MCP' })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Clear search' })).toHaveCount(0)
})

test('MCP 3 ownership groups, STDIO/Remote auth merge + Detail Drawer + Device check + MCP Registry install work', async ({
  page,
}) => {
  const { createdPersonalBodies } = await mockPluginsWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=skills-mcp')

  // 3 strict ownership groups + shadowedByPersonal pill
  await expect(page.getByRole('heading', { name: 'Shared by workspace' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Connect your own account' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Personal only' })).toBeVisible()
  await expect(page.getByText('Overridden by personal server')).toBeVisible()

  // Non-OAuth (header) workspace server hides Connect OAuth / Disconnect OAuth
  const internalCard = page.locator('[data-slot="mcp-card"]', { hasText: 'Internal Docs MCP' })
  await internalCard.getByRole('button', { name: 'Details' }).click()
  const wsDrawer = page.getByRole('dialog')
  await expect(wsDrawer.getByText('read_doc')).toBeVisible()
  await expect(wsDrawer.getByLabel('Environment', { exact: true })).toHaveCount(0)
  await expect(wsDrawer.getByRole('button', { name: 'Connect OAuth' })).toHaveCount(0)
  await expect(wsDrawer.getByRole('button', { name: 'Disconnect OAuth' })).toHaveCount(0)
  await wsDrawer.getByRole('button', { name: 'Close' }).click()

  // Fresh workspace server (authKind: none + needs_connect) shows Connect OAuth without Disconnect OAuth
  const pendingCard = page.locator('[data-slot="mcp-card"]', { hasText: 'Pending OAuth MCP' })
  await pendingCard.getByRole('button', { name: 'Details' }).click()
  const pendingDrawer = page.getByRole('dialog')
  await expect(pendingDrawer.getByRole('button', { name: 'Connect OAuth' })).toBeVisible()
  await expect(pendingDrawer.getByRole('button', { name: 'Disconnect OAuth' })).toHaveCount(0)
  await pendingDrawer.getByRole('button', { name: 'Close' }).click()

  // Connected OAuth workspace server shows Disconnect OAuth
  const sentryCard = page.locator('[data-slot="mcp-card"]', { hasText: 'Sentry Issues' })
  await sentryCard.getByRole('button', { name: 'Details' }).click()
  const sentryDrawer = page.getByRole('dialog')
  await expect(sentryDrawer.getByRole('button', { name: 'Disconnect OAuth' })).toBeVisible()
  await sentryDrawer.getByRole('button', { name: 'Close' }).click()

  // Unsubmitted files stay private when changing scope, and local commands never go to the team.
  await page.getByRole('button', { name: 'Add MCP' }).click()
  const importer = page.getByRole('dialog')
  await importer.getByText('Import JSON', { exact: true }).click()
  const file = {
    name: '.mcp.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ mcpServers: { local: { command: 'node', env: { CONFIG: 'local-value' } } } }),
    ),
  }
  await importer.getByLabel('.mcp.json').setInputFiles(file)
  await expect(importer.getByRole('status')).toHaveText('local')
  await expect(importer.getByText('local-value')).toHaveCount(0)
  await importer.getByLabel('Scope').click()
  await page.getByRole('option', { name: 'Workspace', exact: true }).click()
  await expect(importer.getByLabel('Paste mcpServers JSON')).toHaveValue('')
  await expect(importer.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  await importer.getByLabel('.mcp.json').setInputFiles(file)
  await expect(importer.getByText('STDIO requires personal scope')).toBeVisible()
  await expect(importer.getByRole('button', { name: 'Import', exact: true })).toBeDisabled()
  await importer.getByRole('button', { name: 'Remove file' }).click()
  await importer
    .getByLabel('Paste mcpServers JSON')
    .fill('{"mcpServers":{"docs":{"url":"https://example.com/mcp"}}}')
  await expect(importer.getByRole('button', { name: 'Import', exact: true })).toBeEnabled()
  await importer.getByRole('button', { name: 'Cancel' }).click()

  // Remote MCP: duplicate auth header blocked, distinct custom header + auth merged without drop
  await page.getByRole('button', { name: 'Add MCP' }).click()
  const remoteModal = page.getByRole('dialog')
  await remoteModal.getByLabel('Name').fill('Merged MCP')
  await remoteModal.getByLabel('Server URL').fill('https://merged.example.com/mcp')
  await remoteModal.getByLabel('Auth header').click()
  await page.getByRole('option', { name: 'Authorization', exact: true }).click()
  await remoteModal.getByLabel('Auth value').fill('Bearer secret_tok')
  await remoteModal.getByLabel('Custom headers').fill('authorization: dup')
  await expect(remoteModal.getByText('Duplicate auth header in custom headers')).toBeVisible()
  await expect(remoteModal.getByRole('button', { name: 'Add' })).toBeDisabled()
  await remoteModal.getByLabel('Custom headers').fill('X-Tenant: acme')
  await remoteModal.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByText('Merged MCP')).toBeVisible()
  expect(createdPersonalBodies[0]).toMatchObject({
    name: 'Merged MCP',
    headers: { 'X-Tenant': 'acme', Authorization: 'Bearer secret_tok' },
  })
  expect(createdPersonalBodies[0]).not.toHaveProperty('auth')

  // Add STDIO MCP
  await page.getByRole('button', { name: 'Add MCP' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByText('STDIO', { exact: true }).click()
  await modal.getByLabel('Name').fill('Local FS')
  await modal.getByLabel('Command').fill('npx')
  await modal.getByLabel('Arguments').fill('-y @mcp/fs /tmp')
  await modal.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByText('Local FS')).toBeVisible()

  // Open Detail Drawer on STDIO server -> Device check + Tool switch + Delete ConfirmActionModal
  const fsCard = page.locator('[data-slot="mcp-card"]', { hasText: 'Local FS' })
  await fsCard.getByRole('button', { name: 'Details' }).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByText('read_local')).toBeVisible()
  await expect(drawer.getByText('Environment bindings')).toHaveCount(0)
  await drawer.getByRole('button', { name: 'Check now' }).click()
  await expect(drawer.getByText('Device check pending')).toBeVisible()
  await drawer.getByRole('switch', { name: 'read_local' }).click()
  await drawer.getByRole('button', { name: 'Delete' }).click()
  const confirm = page.locator('[data-slot="confirm-delete-personal-mcp"]')
  await expect(confirm.getByRole('button', { name: 'Confirm delete' })).toBeVisible()
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await expect(confirm).toHaveCount(0)
  await drawer.getByRole('button', { name: 'Close' }).click()

  // Install from MCP Registry tab
  await page.getByRole('tab', { name: 'MCP Registry' }).click()
  await expect(page.getByText('modelcontextprotocol/github')).toBeVisible()
  await page.getByRole('button', { name: 'Install' }).click()
  await page.getByRole('tab', { name: /MCP servers/ }).click()
  await expect(page.getByText('modelcontextprotocol/github')).toBeVisible()
})

test('Settings -> API supports PAT presets, Service keys rotate reveal, and interactive API & MCP docs', async ({
  page,
}) => {
  await mockPluginsWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=developer')

  // PAT preset + one-time reveal with Copy
  const devPanel = page.locator('[data-slot="developer-api-panel"]')
  await devPanel.getByRole('button', { name: 'New', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Name').fill('CI Token')
  await dialog.getByRole('button', { name: 'Full access' }).click()
  await dialog.getByRole('button', { name: 'New', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Copy' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()

  // Service keys tab: create & rotate one-time mksvc_ key
  await devPanel.getByRole('tab', { name: 'Service keys' }).click()
  await devPanel.getByRole('button', { name: 'New', exact: true }).first().click()
  const svcModal = page.getByRole('dialog')
  await svcModal.getByLabel('Name').fill('Deploy Pipeline')
  await svcModal.getByRole('button', { name: 'Create' }).click()
  await expect(page.getByText('Deploy Pipeline')).toBeVisible()
  await page.getByRole('button', { name: 'Rotate key' }).click()
  const secretModal = page.getByRole('dialog')
  await expect(secretModal.getByLabel('Token')).toHaveValue(/^mksvc_/)
  await secretModal.getByRole('button', { name: 'Done' }).click()

  // API & MCP docs tab: OpenAPI endpoints + OAuth-native MCP snippets
  await page.getByRole('tab', { name: 'API & MCP docs' }).click()
  await expect(page.getByText('Current token identity')).toBeVisible()
  await expect(page.getByText(/claude mcp add --transport http mikka/)).toBeVisible()
  await expect(page.locator('[data-slot="api-reference-tab"] pre').first()).not.toContainText('MIKKA_TOKEN')
  await page.getByText('Codex', { exact: true }).click()
  await expect(page.getByText(/\[mcp_servers\.mikka\]/)).toBeVisible()
  await expect(page.locator('[data-slot="api-reference-tab"] pre').first()).not.toContainText('MIKKA_TOKEN')
})

test('BYOK Model API Keys separate Personal vs Workspace keys and Composer Connectors popover shows active MCP/Apps', async ({
  page,
}) => {
  await mockPluginsWorkspace(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/settings?section=models')

  await expect(page.getByRole('heading', { name: 'Personal API keys' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Workspace API keys' })).toBeVisible()
  await expect(page.getByText('…4321')).toBeVisible()

  await page.getByRole('button', { name: 'Add workspace key' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Provider').click()
  await page.getByRole('option', { name: 'Anthropic', exact: true }).click()
  await modal.getByLabel('API key').fill('sk-ant-1234567890')
  await modal.getByRole('button', { name: 'Test' }).click()
  await expect(modal.getByText(/Connection valid/)).toBeVisible()
  await modal.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByText('…9988')).toBeVisible()

  // Navigate to New chat and open Connectors popover
  await page.goto('/?view=new')
  await page.getByRole('button', { name: 'Connectors' }).click()
  await expect(page.getByText('Active connectors')).toBeVisible()
  await expect(page.getByText('Context7 Docs')).toBeVisible()
  await expect(page.getByText('Sentry Issues')).toBeVisible()
  await expect(page.getByText('Work Notion')).toBeVisible()
})
