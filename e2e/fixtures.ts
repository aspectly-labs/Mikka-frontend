import type { Request, Route } from '@playwright/test'

const subConnId = '00000000-0000-4000-8000-000000000092'
export const claudeRoute = {
  harness: 'claude_code',
  provider: 'claude',
  source: { kind: 'subscription', connectionId: subConnId },
}
export const deepSeekModel = {
  id: 'fixture',
  available: true,
  name: 'DeepSeek V4.1 Flash',
  provider: 'deepseek',
  modelId: 'deepseek-v4.1-flash',
}

export type FixtureMutationRecord = {
  method: string
  path: string
  action?: string
  idempotencyKey?: string
  apiVersion?: string
}

export function createWave2FixtureState(opts: {
  userId: string
  personalWorkspace: { id: string; name: string; kind: string }
  teamWorkspace: { id: string; name: string; kind: string }
  coordinatorBot: { id: string; name: string; factoryName?: string | null; coordinator: true }
  extraBot?: { id: string; name: string; environmentId?: string | null; visibility?: 'shared' | 'private' }
  environment?: { id: string; name: string; repositoryKeys: string[] }
  getCurrentWorkspace: () => { id: string; name: string; kind: string }
  linearEnabled?: boolean
}) {
  const envId = opts.environment?.id ?? '00000000-0000-4000-8000-000000000090'
  const profileId = '00000000-0000-4000-8000-000000000091'
  const skillId = '00000000-0000-4000-8000-000000000093'
  const mcpId = '00000000-0000-4000-8000-000000000094'
  const wsMcpId = '00000000-0000-4000-8000-000000000095'
  const invId = '00000000-0000-4000-8000-000000000096'

  const mutations: FixtureMutationRecord[] = []
  let reqCounter = 0
  const nextReqId = () => 'req_fix_' + String(++reqCounter)

  const defaultSettings = (): Record<
    string,
    { value: string | number | boolean | string[]; source: 'personal' | 'workspace' | 'default' }
  > => ({
    appearanceSync: { value: true, source: 'default' },
    appearanceColorScheme: { value: 'system', source: 'default' },
    appearanceTheme: { value: 'mikka', source: 'default' },
    appearanceAccentColor: { value: '#2365db', source: 'default' },
    appearanceBackgroundEffect: { value: 'colorful', source: 'default' },
    codeFontSize: { value: 'default', source: 'default' },
    diffColors: { value: 'redGreen', source: 'default' },
    hiddenFiles: { value: 'generated', source: 'default' },
    chatFont: { value: 'default', source: 'default' },
    diffView: { value: 'unified', source: 'default' },
    'keyboardShortcuts.search.open': { value: 'Mod+KeyK', source: 'default' },
    'keyboardShortcuts.settings.open': { value: 'Mod+Comma', source: 'default' },
    'keyboardShortcuts.sidebar.toggle': { value: 'Mod+KeyB', source: 'default' },
    'keyboardShortcuts.task.create': { value: 'KeyC', source: 'default' },
    'keyboardShortcuts.theme.toggle': { value: 'KeyD', source: 'default' },
  })
  let personalValues = defaultSettings()

  const activeBots: {
    id: string
    name: string
    coordinator?: boolean
    factoryName?: string | null
    color?: string
    shape?: string
    publicRole?: string
    alias?: string | null
    environmentId?: string | null
    defaultAgent?: 'claude_code' | 'codex' | null
    defaultPlannerId?: string | null
    defaultProfileId?: string | null
    effort?: 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null
    visibility?: 'shared' | 'private'
    instructions: string
  }[] = [
    {
      ...opts.coordinatorBot,
      publicRole: '默认工作区协调助手',
      alias: 'coord',
      environmentId: opts.environment ? envId : null,
      defaultAgent: 'claude_code',
      defaultPlannerId: null,
      defaultProfileId: null,
      effort: 'medium',
      visibility: 'private',
      instructions: '优先汇总 PR 与关键阻塞项',
    },
    ...(opts.extraBot
      ? [
          {
            ...opts.extraBot,
            publicRole: '发布检查与回归验证',
            alias: 'release-bot',
            environmentId: opts.extraBot.environmentId ?? (opts.environment ? envId : null),
            defaultAgent: 'codex' as const,
            defaultProfileId: profileId,
            effort: 'high' as const,
            visibility: opts.extraBot.visibility ?? ('shared' as const),
            instructions: '执行测试并输出风险摘要',
          },
        ]
      : []),
  ]
  const pausedBots: { id: string; name: string; color: string; shape: string }[] = []
  const archivedBots: { id: string; name: string; color?: string; shape?: string }[] = []

  const otherEnvId = '00000000-0000-4000-8000-000000000099'
  const foreignWsEnvId = '00000000-0000-4000-8000-0000000000fa'
  const environments = opts.environment
    ? [
        opts.environment,
        { id: otherEnvId, name: '预发构建环境', repositoryKeys: ['aspectly-labs/Mikka-frontend'] },
      ]
    : []

  let connections: {
    id: string
    provider: 'claude' | 'codex'
    state: string
    revision: number
    account: string | null
    paused: boolean
    lastErrorCode: string | null
    activeAttempt?: {
      connectionId: string
      flow: 'device' | 'callback_handoff'
      state: string
      authorizationUrl: string
      revision: number
      expiresAt: string
      userCode?: string
      interval?: number
    } | null
  }[] = [
    {
      id: subConnId,
      provider: 'claude',
      state: 'connected',
      revision: 1,
      account: 'alex@aspectly.dev',
      paused: false,
      lastErrorCode: null,
      activeAttempt: null,
    },
  ]

  let github = {
    viewerId: opts.userId,
    configured: true,
    connected: true,
    githubAccountId: '424242',
    login: 'aspectly-dev',
    installed: true,
    repositories: [
      { fullName: 'aspectly-labs/Mikka', name: 'Mikka', private: false },
      { fullName: 'aspectly-labs/Mikka-frontend', name: 'Mikka-frontend', private: false },
    ],
  }

  let slackInstallation: {
    teamName: string
    connected: boolean
    enabled: boolean
    watched: string[]
    canUninstall: boolean
  } | null = {
    teamName: 'Aspectly Labs',
    connected: true,
    enabled: true,
    watched: ['C01ENG', 'C02REL'],
    canUninstall: true,
  }

  const teamMembers: {
    userId: string
    name: string
    email: string
    role: 'admin' | 'member'
    status: 'active' | 'suspended'
    createdAt: string
  }[] = [
    {
      userId: opts.userId,
      name: 'Alex',
      email: 'test@example.test',
      role: 'admin',
      status: 'active',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      userId: '00000000-0000-4000-8000-000000000088',
      name: 'Lin',
      email: 'lin@example.test',
      role: 'member',
      status: 'active',
      createdAt: '2026-10-12T00:00:00.000Z',
    },
  ]

  let teamInvitations: {
    id: string
    email: string
    role: 'admin' | 'member'
    status: string
    createdAt: string
    expiresAt: string
  }[] = [
    {
      id: invId,
      email: 'pending@example.test',
      role: 'member',
      status: 'pending',
      createdAt: '2026-12-20T00:00:00.000Z',
      expiresAt: '2026-12-27T00:00:00.000Z',
    },
  ]

  let skills = [
    {
      id: skillId,
      name: 'Security Audit',
      source: 'aspectly/skills',
      slug: 'security-audit',
      sourceKind: 'skills.sh' as const,
      enabled: true,
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ]

  const skillCatalog = [
    {
      id: 'cat-1',
      name: 'Security Audit',
      slug: 'security-audit',
      source: 'aspectly/skills',
      installs: 1240,
      url: 'https://skills.sh/aspectly/skills/security-audit',
    },
    {
      id: 'cat-2',
      name: 'React Perf Review',
      slug: 'react-perf',
      source: 'vercel/skills',
      installs: 3890,
      url: 'https://skills.sh/vercel/skills/react-perf',
    },
  ]

  let personalMcp: {
    id: string
    name: string
    url: string
    transport: 'http' | 'sse' | 'stdio'
    enabled: boolean
    revision: number
    authKind: 'header' | 'none' | 'env' | 'oauth'
    createdAt: string
  }[] = [
    {
      id: mcpId,
      name: 'Context7 Docs',
      url: 'https://mcp.context7.com/mcp',
      transport: 'http',
      enabled: true,
      revision: 1,
      authKind: 'none',
      createdAt: '2026-12-02T00:00:00.000Z',
    },
  ]

  let wsMcp = [
    {
      id: wsMcpId,
      workspaceId: opts.teamWorkspace.id,
      serverKey: 'sentry',
      name: 'Sentry Issues',
      url: 'https://mcp.sentry.io/sse',
      transport: 'sse' as const,
      environmentId: null as string | null,
      connectionMode: 'shared' as const,
      authKind: 'oauth' as const,
      enabled: true,
      revision: 1,
      group: 'organization' as const,
      connected: true,
      toolCount: 8,
      shadowedByPersonal: false,
    },
  ]

  const mcpEnvMap = new Map<string, string[]>([[mcpId, [otherEnvId, foreignWsEnvId]]])
  let lastMcpPatchEnvIds: string[] = []

  function record(request: Request, path: string, action?: string) {
    const method = request.method()
    if (method !== 'GET' && !(path.endsWith('/rpc') && !request.headers()['idempotency-key'])) {
      mutations.push({
        method,
        path,
        action,
        idempotencyKey: request.headers()['idempotency-key'],
        apiVersion: request.headers()['x-mikka-api-version'],
      })
    }
  }

  function fulfill(route: Route, body: unknown, status = 200) {
    return route.fulfill({ status, headers: { 'X-Request-Id': nextReqId() }, json: body })
  }

  const billing = {
    canManagePayments: true,
    canPurchasePlatform: true,
    billing: {
      configured: true,
      resourceCheckoutAvailable: true,
      billingModel: 'resource_v1',
      entitlementPlan: 'pro',
      entitlementExpiresAt: '2027-01-25T00:00:00.000Z',
      plan: 'Pro',
      status: 'active',
      live: true,
      seats: 2,
      members: teamMembers.length,
      currentPeriodEnd: '2027-01-25T00:00:00.000Z',
      hasCustomer: true,
      planPoints: 1850,
      planPointsLimit: 2000,
      purchasedPoints: 1250,
    },
    credits: {
      balancePoints: 3100,
      transactions: [
        {
          id: 'tx_1',
          date: '2026-12-01T00:00:00.000Z',
          type: 'subscription',
          points: 2000,
          amountCents: 2000,
          currency: 'usd',
          status: 'succeeded',
        },
        {
          id: 'tx_2',
          date: '2026-12-10T00:00:00.000Z',
          type: 'topup',
          points: 1250,
          amountCents: 1250,
          currency: 'usd',
          status: 'succeeded',
        },
      ],
    },
  }
  const suggestionMethods: string[] = []
  const inboxScopes: (string | null)[] = []
  async function handleRest(route: Route, path: string): Promise<boolean> {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const ws = opts.getCurrentWorkspace()

    if (path.endsWith('/api/search') && method === 'GET' && url.searchParams.get('source') === 'tasks') {
      await fulfill(route, { source: 'tasks', items: [], nextCursor: null })
      return true
    }
    if (path.endsWith('/mentions') && method === 'GET') {
      await fulfill(route, { type: url.searchParams.get('type') || 'file', items: [] })
      return true
    }
    if (path.endsWith('/inbox') && method === 'GET') {
      const scope = url.searchParams.get('workspaceId')
      inboxScopes.push(scope)
      if (url.searchParams.has('count'))
        await fulfill(route, { count: scope === opts.teamWorkspace.id ? 2 : 1 })
      else await fulfill(route, { items: [], nextCursor: null })
      return true
    }
    if (path.endsWith('/suggestions')) {
      suggestionMethods.push(method)
      if (method === 'GET') await fulfill(route, { groups: [] })
      else await route.fulfill({ status: 204 })
      return true
    }
    if (path.endsWith('/factory/workers') && method === 'GET') {
      const workers = [
        ['triager', 'Triager', 'classifier', 'triage'],
        ['planner', 'Planner', 'analyst', 'spec'],
        ['implementer', 'Implementer', 'implementer', 'implement'],
        ['reviewer', 'Reviewer', 'reviewer', 'review'],
      ].map(([id, name, capabilityRole, stage]) => ({
        id,
        name,
        kind: 'builtin',
        capabilityRole,
        stageIds: [stage],
        enabled: true,
        conversationMode: id === 'implementer' ? 'persistent' : 'isolated',
        routing:
          id === 'triager'
            ? { place: 'inherit', harness: 'inherit', provider: null, model: null, effort: null }
            : {
                place: 'cloud',
                harness: claudeRoute.harness,
                source: claudeRoute.source,
                provider: null,
                model: 'cloud-model',
                effort: null,
              },
      }))
      if (opts.extraBot)
        workers.push(
          { ...workers[1], kind: 'custom', id: '00000000-0000-4000-8000-000000000092', name: '交付规划师' },
          { ...workers[2], kind: 'custom', id: profileId, name: '代码审查专家' },
          {
            ...workers[2],
            kind: 'custom',
            id: '00000000-0000-4000-8000-000000000097',
            name: '已停用配置档',
            enabled: false,
          },
        )
      await fulfill(route, { workers })
      return true
    }
    if (path.endsWith('/factory/questions') && method === 'GET') {
      await fulfill(route, { questions: [] })
      return true
    }
    if (/\/factory\/tasks\/[^/]+\/flow$/.test(path) && method === 'GET') {
      await fulfill(route, { error: 'factoryNotFound' }, 404)
      return true
    }
    if (path.endsWith('/workspaces/' + ws.id + '/billing')) {
      if (method === 'POST') {
        record(request, path)
        const { action } = request.postDataJSON()
        await fulfill(route, {
          url:
            action === 'portal'
              ? 'https://billing.stripe.com/p/session/test'
              : 'https://checkout.stripe.com/c/pay/test',
        })
        return true
      }
      await fulfill(route, { account: { workspaceId: ws.id }, ...billing })
      return true
    }
    if (path.endsWith('/billing/catalog')) {
      await fulfill(route, {
        configured: true,
        plans: [],
        creditConversion: { topUpAmountsUsd: [5, 10, 25, 50] },
        activeOffer: null,
      })
      return true
    }
    if (path.endsWith('/settings/personal')) {
      if (method === 'GET') {
        await fulfill(route, { workspaceId: ws.id, values: personalValues })
        return true
      }
      if (method === 'PATCH') {
        record(request, path)
        const { values } = request.postDataJSON() as { values: Record<string, string | null> }
        for (const [k, v] of Object.entries(values)) {
          if (k.startsWith('keyboardShortcuts.') && v) {
            const clash = Object.entries(personalValues).find(
              ([otherKey, entry]) =>
                otherKey !== k && otherKey.startsWith('keyboardShortcuts.') && entry.value === v,
            )
            if (clash) {
              await fulfill(route, { error: 'keyboardShortcutConflict' }, 409)
              return true
            }
          }
        }
        for (const [k, v] of Object.entries(values)) {
          if (v === null) {
            const def = defaultSettings()[k]
            if (def) personalValues[k] = def
          } else {
            personalValues[k] = { value: v, source: 'personal' }
          }
        }
        await fulfill(route, { workspaceId: ws.id, values: personalValues })
        return true
      }
    }

    if (path.endsWith('/settings/personal/reset') && method === 'POST') {
      record(request, path)
      const { group } = request.postDataJSON() as { group: string }
      const defs = defaultSettings()
      for (const [key, value] of Object.entries(defs)) {
        const fieldGroup = key.startsWith('keyboardShortcuts.') ? 'keyboard_shortcuts' : 'appearance'
        if (fieldGroup === group) personalValues[key] = value
      }
      await fulfill(route, { workspaceId: ws.id, values: personalValues })
      return true
    }

    const botInstMatch = /\/bots\/([^/]+)\/instructions$/.exec(path)
    if (botInstMatch) {
      const target = activeBots.find((b) => b.id === botInstMatch[1])
      if (!target) {
        await fulfill(route, { error: 'botNotFound' }, 404)
        return true
      }
      if (method === 'PATCH') {
        record(request, path)
        target.instructions = String(request.postDataJSON().instructions ?? '')
      }
      await fulfill(route, { instructions: target.instructions })
      return true
    }

    const botMatch = /\/bots\/([^/]+)$/.exec(path)
    if (botMatch) {
      if (!url.searchParams.get('workspaceId')) {
        await fulfill(route, { error: 'workspaceAccessDenied' }, 400)
        return true
      }
      const target = activeBots.find((b) => b.id === botMatch[1])
      if (!target) {
        await fulfill(route, { error: 'botNotFound' }, 404)
        return true
      }
      if (method === 'PATCH') {
        record(request, path)
        const patch = request.postDataJSON() as Record<string, unknown>
        if (
          typeof patch.alias === 'string' &&
          patch.alias &&
          activeBots.some((b) => b.id !== target.id && b.alias === patch.alias)
        ) {
          await fulfill(route, { error: 'botAliasTaken' }, 400)
          return true
        }
        if (
          Object.hasOwn(patch, 'environmentId') &&
          target.environmentId &&
          patch.environmentId !== target.environmentId
        ) {
          await fulfill(route, { error: 'botEnvironmentUnavailable' }, 400)
          return true
        }
        Object.assign(target, patch)
      }
      await fulfill(route, target)
      return true
    }

    if (path.endsWith('/factory/agent-profiles') && method === 'GET') {
      await fulfill(route, {
        profiles: [
          { id: profileId, name: '代码审查专家', description: '聚焦安全与回归风险', enabled: true },
          { id: '00000000-0000-4000-8000-000000000097', name: '已停用配置档', enabled: false },
        ],
      })
      return true
    }

    if (path.endsWith('/subscriptions')) {
      if (method === 'GET') {
        await fulfill(route, {
          enabled: true,
          providers: [
            { provider: 'claude', available: true },
            { provider: 'codex', available: true },
          ],
          connections,
        })
        return true
      }
      if (method === 'POST') {
        record(request, path)
        const body = request.postDataJSON() as Record<string, unknown>
        const mkAttempt = (connectionId: string, provider: 'claude' | 'codex', revision: number) => {
          const st = (provider === 'codex' ? 'X' : 'C').repeat(43)
          const expiresAt = new Date(Date.now() + 600000).toISOString()
          return provider === 'codex'
            ? {
                connectionId,
                flow: 'device' as const,
                state: st,
                authorizationUrl: 'https://auth.openai.com/codex/device',
                revision,
                expiresAt,
                userCode: 'ABCD-1234',
                interval: 5,
              }
            : {
                connectionId,
                flow: 'callback_handoff' as const,
                state: st,
                authorizationUrl:
                  'https://claude.ai/oauth/authorize?state=' +
                  st +
                  '&redirect_uri=' +
                  encodeURIComponent('https://platform.claude.com/oauth/code/callback') +
                  '&code_challenge_method=S256',
                revision,
                expiresAt,
              }
        }
        if (body.action === 'connect') {
          const newId = crypto.randomUUID()
          const provider = body.provider as 'claude' | 'codex'
          const attempt = mkAttempt(newId, provider, 1)
          connections = [
            ...connections,
            {
              id: newId,
              provider,
              state: 'pending',
              revision: 1,
              account: null,
              paused: false,
              lastErrorCode: null,
              activeAttempt: attempt,
            },
          ]
          await fulfill(route, attempt)
          return true
        }
        if (body.action === 'reconnect') {
          const existing = connections.find((c) => c.id === body.connectionId)
          if (existing) {
            const nextRev = existing.revision + 1
            const attempt = mkAttempt(existing.id, existing.provider, nextRev)
            existing.state = 'pending'
            existing.revision = nextRev
            existing.activeAttempt = attempt
            await fulfill(route, attempt)
            return true
          }
        }
        if (body.action === 'poll') {
          connections = connections.map((c) =>
            c.id === body.connectionId
              ? { ...c, state: 'connected', account: 'codex@aspectly.dev', activeAttempt: null }
              : c,
          )
          await fulfill(route, { pending: false })
          return true
        }
        if (body.action === 'callback') {
          connections = connections.map((c) =>
            c.id === body.connectionId
              ? { ...c, state: 'connected', account: 'claude2@aspectly.dev', activeAttempt: null }
              : c,
          )
          await fulfill(route, { id: body.connectionId, state: 'connected' })
          return true
        }
        if (body.action === 'pause') {
          connections = connections.map((c) =>
            c.id === body.connectionId ? { ...c, paused: Boolean(body.paused) } : c,
          )
          await fulfill(route, { id: body.connectionId, paused: Boolean(body.paused) })
          return true
        }
        if (body.action === 'remove') {
          connections = connections.filter((c) => c.id !== body.connectionId)
          await fulfill(route, { id: body.connectionId, removed: true })
          return true
        }
      }
    }

    if (path.endsWith('/integrations/github') && method === 'GET') {
      await fulfill(route, github)
      return true
    }

    if (path.endsWith('/integrations/github/connection') && method === 'DELETE') {
      record(request, path)
      const body = request.postDataJSON() as { viewerId: string; githubAccountId: string }
      github = {
        ...github,
        connected: false,
        githubAccountId: null as unknown as string,
        login: null as unknown as string,
        installed: false,
        repositories: [],
      }
      await fulfill(route, body)
      return true
    }

    if (path.endsWith('/integrations/slack')) {
      if (method === 'GET') {
        await fulfill(route, {
          configured: true,
          viewerId: opts.userId,
          workspaceId: ws.id,
          installation: slackInstallation,
          channels: [{ id: 'C01ENG', name: 'engineering' }],
        })
        return true
      }
      if (method === 'POST') {
        record(request, path)
        const body = request.postDataJSON() as { operation: string }
        if (body.operation === 'connect') {
          await fulfill(route, { intent: 'S'.repeat(43) })
          return true
        }
        slackInstallation = null
        await fulfill(route, { ok: true })
        return true
      }
    }

    if (path.endsWith('/integrations/linear/status') && method === 'GET') {
      await fulfill(route, {
        enabled: Boolean(opts.linearEnabled),
        state: opts.linearEnabled ? 'enabled' : 'disabled',
      })
      return true
    }

    if (path.endsWith('/workspace') && method === 'GET') {
      const isTeam = ws.kind === 'team'
      await fulfill(route, {
        workspace: ws,
        role: teamMembers[0].role,
        currentUserId: opts.userId,
        members: isTeam ? teamMembers : [teamMembers[0]],
        invitations: isTeam ? teamInvitations : [],
      })
      return true
    }

    if (path.endsWith('/skills/search') && method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const data = q
        ? skillCatalog.filter((s) => (s.name + ' ' + s.slug + ' ' + s.source).toLowerCase().includes(q))
        : skillCatalog
      await fulfill(route, { data, hasMore: false })
      return true
    }

    if (path.endsWith('/skills')) {
      if (method === 'GET') {
        await fulfill(route, { skills, count: skills.length, scope: 'personal' })
        return true
      }
      if (method === 'POST') {
        record(request, path)
        const body = request.postDataJSON() as { source?: string; slug: string; name?: string }
        const created = {
          id: crypto.randomUUID(),
          name: body.name ?? skillCatalog.find((s) => s.slug === body.slug)?.name ?? body.slug,
          source: body.source ?? 'local/manual',
          slug: body.slug,
          sourceKind: 'skills.sh' as const,
          enabled: true,
          createdAt: new Date().toISOString(),
        }
        skills = [...skills, created]
        await fulfill(route, { skill: created }, 201)
        return true
      }
      if (method === 'PATCH') {
        record(request, path)
        const body = request.postDataJSON() as { id: string; enabled: boolean }
        skills = skills.map((s) => (s.id === body.id ? { ...s, enabled: body.enabled } : s))
        await fulfill(route, { skill: skills.find((s) => s.id === body.id) })
        return true
      }
      if (method === 'DELETE') {
        record(request, path)
        const body = request.postDataJSON() as { id: string }
        skills = skills.filter((s) => s.id !== body.id)
        await fulfill(route, { deleted: true })
        return true
      }
    }

    if (path.endsWith('/integrations/mcp/search') && method === 'GET') {
      await fulfill(route, {
        servers: personalMcp.map((s) => ({ ...s, environmentIds: mcpEnvMap.get(s.id) ?? [] })),
        count: personalMcp.length,
      })
      return true
    }

    const mcpEnvMatch = /\/integrations\/mcp\/([^/]+)\/environments$/.exec(path)
    if (mcpEnvMatch && method === 'PATCH') {
      record(request, path)
      const body = request.postDataJSON() as { environmentIds: string[] }
      const allowed = new Set(environments.map((e) => e.id))
      if (body.environmentIds.some((id) => !allowed.has(id))) {
        await fulfill(route, { error: 'environmentAccessDenied' }, 403)
        return true
      }
      lastMcpPatchEnvIds = [...body.environmentIds]
      const preservedForeign = (mcpEnvMap.get(mcpEnvMatch[1]) ?? []).filter((id) => !allowed.has(id))
      mcpEnvMap.set(mcpEnvMatch[1], [...preservedForeign, ...body.environmentIds])
      await fulfill(route, { id: mcpEnvMatch[1], environmentIds: mcpEnvMap.get(mcpEnvMatch[1]) ?? [] })
      return true
    }

    if (path.endsWith('/integrations/mcp')) {
      if (method === 'GET') {
        await fulfill(route, { servers: personalMcp, count: personalMcp.length })
        return true
      }
      if (method === 'POST') {
        record(request, path)
        const body = request.postDataJSON() as { name: string; url: string; transport: 'http' | 'sse' }
        const created = {
          id: crypto.randomUUID(),
          name: body.name,
          url: body.url,
          transport: body.transport,
          enabled: true,
          revision: 1,
          authKind: 'none' as const,
          createdAt: new Date().toISOString(),
        }
        personalMcp = [...personalMcp, created]
        await fulfill(route, { server: created }, 201)
        return true
      }
      if (method === 'PATCH') {
        record(request, path)
        const body = request.postDataJSON() as { id: string; enabled: boolean }
        personalMcp = personalMcp.map((s) =>
          s.id === body.id ? { ...s, enabled: body.enabled, revision: s.revision + 1 } : s,
        )
        await fulfill(route, { server: personalMcp.find((s) => s.id === body.id) })
        return true
      }
      if (method === 'DELETE') {
        record(request, path)
        const body = request.postDataJSON() as { id: string }
        personalMcp = personalMcp.filter((s) => s.id !== body.id)
        mcpEnvMap.delete(body.id)
        await fulfill(route, { deleted: true })
        return true
      }
    }

    const wsMcpDetail = /\/workspaces\/[^/]+\/mcp-servers\/([^/]+)$/.exec(path)
    if (wsMcpDetail && method === 'PATCH') {
      record(request, path)
      const body = request.postDataJSON() as { enabled: boolean }
      wsMcp = wsMcp.map((s) =>
        s.id === wsMcpDetail[1] ? { ...s, enabled: body.enabled, revision: s.revision + 1 } : s,
      )
      // Real Mikka backend returns WorkspaceMcpServerDetail flat at top level (not wrapped in { server }).
      const updated = wsMcp.find((s) => s.id === wsMcpDetail[1])
      await fulfill(
        route,
        updated
          ? {
              ...updated,
              status: updated.enabled ? 'connected' : 'disabled',
              lastCheckedAt: null,
              failureReason: null,
              authorizationUrl: null,
              tools: [],
              connections: [],
            }
          : updated,
      )
      return true
    }

    if (/\/workspaces\/[^/]+\/mcp-servers$/.exec(path) && method === 'GET') {
      await fulfill(route, {
        workspaceId: ws.id,
        workspaceKind: ws.kind,
        canAdd: ws.kind === 'team',
        servers: ws.kind === 'team' ? wsMcp : [],
        count: ws.kind === 'team' ? wsMcp.length : 0,
      })
      return true
    }

    if (path.endsWith('/integrations/composio/catalog') && method === 'GET') {
      await fulfill(route, { configured: true, apps: [], popular: [], latest: [], categories: [] })
      return true
    }

    if (path.endsWith('/integrations/composio') && method === 'GET') {
      await fulfill(route, {
        configured: true,
        callbackVerifierConfigured: true,
        webhookConfigured: true,
        accounts: [],
      })
      return true
    }

    if (path.endsWith('/integrations/mcp/catalog') && method === 'GET') {
      await fulfill(route, { entries: [], nextCursor: null })
      return true
    }

    if (/\/workspaces\/[^/]+\/service-identities$/.exec(path) && method === 'GET') {
      await fulfill(route, { identities: [], nextCursor: null })
      return true
    }

    if (path.endsWith('/v1/openapi.json') && method === 'GET') {
      await fulfill(route, { error: 'not_found' }, 404)
      return true
    }

    return false
  }

  function handleRpc(
    request: Request,
    action: string,
    args: unknown[],
  ): { handled: true; result: unknown } | null {
    const path = new URL(request.url()).pathname
    if (action === 'bots.listBotsForWorkspace') {
      return {
        handled: true,
        result: activeBots.map(({ id, name, factoryName, coordinator, environmentId, visibility }) => ({
          id,
          name,
          factoryName,
          ...(coordinator ? { coordinator } : {}),
          environmentId: environmentId ?? null,
          visibility,
        })),
      }
    }
    if (action === 'bots.listBotEnvironments') {
      return { handled: true, result: { environments } }
    }
    if (
      action === 'workspace-settings.listArchivedBots' ||
      action === 'workspace-settings.takeOverArchivedBot'
    ) {
      const listing = action === 'workspace-settings.listArchivedBots'
      if (!listing) record(request, path, action)
      if (teamMembers[0].role !== 'admin' || args.at(-1) !== opts.teamWorkspace.id)
        return { handled: true, result: { error: 'workspaceAccessDenied' } }
      if (listing) return { handled: true, result: { bots: pausedBots } }
      const index = pausedBots.findIndex((b) => b.id === args[0])
      if (index < 0) return { handled: true, result: { error: 'botNotFound' } }
      const [claimed] = pausedBots.splice(index, 1)
      activeBots.push({ ...claimed, visibility: 'private', instructions: '' })
      return { handled: true, result: { bots: 1 } }
    }
    if (action === 'bots.listArchivedOwnBots') {
      return { handled: true, result: { bots: archivedBots } }
    }
    if (action === 'bots.archiveBot') {
      record(request, path, action)
      const [botId, archived] = args as [string, boolean]
      if (archived) {
        const idx = activeBots.findIndex((b) => b.id === botId)
        if (idx >= 0) {
          const [removed] = activeBots.splice(idx, 1)
          archivedBots.push({ id: removed.id, name: removed.name })
        }
      } else {
        const idx = archivedBots.findIndex((b) => b.id === botId)
        if (idx >= 0) {
          const [restored] = archivedBots.splice(idx, 1)
          activeBots.push({ ...restored, visibility: 'private', instructions: '' })
        }
      }
      return { handled: true, result: { id: botId, archived } }
    }
    if (action === 'bots.deleteBot') {
      record(request, path, action)
      const [botId] = args as [string]
      const idx = activeBots.findIndex((b) => b.id === botId)
      if (idx >= 0) activeBots.splice(idx, 1)
      return { handled: true, result: { id: botId, deleted: true } }
    }
    if (action === 'usage.getUsage') {
      const [month] = args as [string]
      return {
        handled: true,
        result: {
          month,
          scope: 'workspace',
          totals: { threads: 18, seconds: 2460 },
          bots: [
            { id: opts.coordinatorBot.id, name: 'Coordinator', threads: 12, seconds: 1560 },
            ...(opts.extraBot
              ? [{ id: opts.extraBot.id, name: opts.extraBot.name, threads: 6, seconds: 900 }]
              : []),
          ],
          executionAccounts: [
            {
              id: 'ea-1',
              kind: 'subscription',
              ownerName: 'Alex',
              lane: 'model',
              runs: 14,
              seconds: 1800,
              chargedByMikka: false,
            },
            {
              id: 'ea-2',
              kind: 'e2b',
              ownerName: 'Alex',
              lane: 'runtime',
              runs: 6,
              seconds: 660,
              chargedByMikka: false,
            },
          ],
        },
      }
    }
    if (action === 'workspace.createWorkspaceInvitation') {
      record(request, path, action)
      const [{ emails, role }] = args as [{ workspaceId: string; emails: string[]; role: 'admin' | 'member' }]
      if (opts.getCurrentWorkspace().kind === 'personal') {
        return {
          handled: true,
          result: {
            ok: false,
            code: 'workspaceOperationFailed',
            error: '个人工作区不支持邀请成员，请切换到团队工作区',
          },
        }
      }
      const links: { email: string; path: string }[] = []
      const outcomes: (
        | { email: string; created: true; path: string }
        | { email: string; created: false; reason: 'alreadyMember' | 'duplicate' }
      )[] = []
      for (const email of emails) {
        if (teamMembers.some((m) => m.email === email && m.status === 'active')) {
          outcomes.push({ email, created: false, reason: 'alreadyMember' })
          continue
        }
        if (teamInvitations.some((i) => i.email === email)) {
          outcomes.push({ email, created: false, reason: 'duplicate' })
          continue
        }
        const token = 'a'.repeat(64)
        teamInvitations = [
          ...teamInvitations,
          {
            id: crypto.randomUUID(),
            email,
            role,
            status: 'pending',
            createdAt: new Date().toISOString(),
            expiresAt: '2027-01-01T00:00:00.000Z',
          },
        ]
        const path = '/invite/' + token
        links.push({ email, path })
        outcomes.push({ email, created: true, path })
      }
      return { handled: true, result: { ok: true, data: links, outcomes } }
    }
    if (action === 'workspace.updateWorkspaceMember') {
      record(request, path, action)
      const [{ userId, role, status }] = args as [
        { workspaceId: string; userId: string; role: 'admin' | 'member'; status: 'active' | 'suspended' },
      ]
      const target = teamMembers.find((m) => m.userId === userId)
      if (!target)
        return {
          handled: true,
          result: { ok: false, code: 'workspaceOperationFailed', error: '未找到该成员' },
        }
      const otherAdmins = teamMembers.filter(
        (m) => m.userId !== userId && m.role === 'admin' && m.status === 'active',
      )
      if (target.role === 'admin' && (role !== 'admin' || status !== 'active') && !otherAdmins.length) {
        return {
          handled: true,
          result: { ok: false, code: 'workspaceOperationFailed', error: '工作区至少需要保留一位管理员' },
        }
      }
      target.role = role
      target.status = status
      return { handled: true, result: { ok: true } }
    }
    if (action === 'workspace.revokeWorkspaceInvitation') {
      record(request, path, action)
      const [, invitationId] = args as [string, string]
      teamInvitations = teamInvitations.filter((i) => i.id !== invitationId)
      return { handled: true, result: { ok: true } }
    }
    if (action === 'telegram.getTelegramIntegrationStatus') {
      return {
        handled: true,
        result: {
          configured: true,
          botUsername: 'mikka_bot',
          connected: false,
          telegramUserName: null,
          linkedAt: null,
        },
      }
    }
    if (action === 'model-api-keys.getApiKeys') {
      return {
        handled: true,
        result: {
          quotaRecovery: 'owner_choice',
          keys: [],
          sharedKeys: [],
          canShare: opts.getCurrentWorkspace().kind === 'team' && teamMembers[0].role === 'admin',
          apiKeyWebSearch: false,
        },
      }
    }
    return null
  }

  return {
    mutations,
    pausedBots,
    teamMembers,
    billing,
    suggestionMethods,
    inboxScopes,
    handleRest,
    handleRpc,
    getPersonalValues: () => personalValues,
    getMcpEnvBindings: (serverId: string) => mcpEnvMap.get(serverId) ?? [],
    getLastMcpPatchEnvIds: () => lastMcpPatchEnvIds,
    otherEnvId,
    foreignWsEnvId,
    mcpId,
  }
}
