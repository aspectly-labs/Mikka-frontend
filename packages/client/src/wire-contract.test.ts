import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { api, loadAutomationsApi, type Account, type Pull } from './index'

type ParseableSchema = { parse(input: unknown): unknown }
type BackendWireContracts = {
  desktopActionSchemas: Record<string, ParseableSchema>
  desktopActionOutputSchemas: Partial<Record<string, ParseableSchema>>
}
type BackendWireContractBridge = {
  hasBackend: boolean
  requireBackend: boolean
  backendDir: string
  load(): Promise<BackendWireContracts | null>
}

const bridge = (globalThis as { __mikkaWireContract?: BackendWireContractBridge }).__mikkaWireContract
if (!bridge) throw new Error('Missing __mikkaWireContract setup bridge (check vitest.config.ts setupFiles)')

const IDS = {
  workspace: '11111111-1111-4111-8111-111111111111',
  bot: '22222222-2222-4222-8222-222222222222',
  environment: '33333333-3333-4333-8333-333333333333',
  thread: '44444444-4444-4444-8444-444444444444',
  run: '55555555-5555-4555-8555-555555555555',
  turn: '66666666-6666-4666-8666-666666666666',
  request: '77777777-7777-4777-8777-777777777777',
  schedule: '88888888-8888-4888-8888-888888888888',
  connection: '99999999-9999-4999-8999-999999999999',
}
const SHA = 'a'.repeat(40)
const ISO = '2026-12-25T15:00:00.000Z'
const REPO_KEY = 'v2/github.com/aspectly-labs/mikka'

const ACCOUNT: Account = {
  currentAccountId: 'user-owner-1',
  workspace: { id: IDS.workspace, name: 'Core', kind: 'team' },
  accounts: [
    {
      id: 'user-owner-1',
      email: 'owner@example.com',
      choices: [{ id: IDS.workspace, name: 'Core', kind: 'team' }],
    },
  ],
}

const PULL: Pull = {
  repo: 'aspectly-labs/mikka',
  number: 42,
  runId: IDS.run,
  url: 'https://github.com/aspectly-labs/mikka/pull/42',
  title: 'Wire contract check',
  state: 'open',
  headSha: SHA,
  autoMerge: false,
  mergeIntentState: null,
}

const AUTOMATION_DEF = {
  title: 'Daily triage',
  timezone: 'UTC',
  timing: { kind: 'daily', time: '09:00', fold: 'earlier' as const, gap: 'skip' as const },
  task: { kind: 'dispatch_task', botId: IDS.bot, prompt: 'Check open issues' },
  misfire: 'skip' as const,
  maxLatenessMinutes: 30,
}

type CapturedCall = {
  url: string
  method: string
  headers: Record<string, string>
  version: number
  action: string
  args: unknown[]
  outputValidated: boolean
}

type RpcScenario = {
  name: string
  action: string
  mutating: boolean
  response: unknown
  invoke: () => Promise<unknown>
  verify: (parsed: unknown) => void
}

async function captureRpc<T>(
  responseFixture: unknown,
  invoke: () => Promise<T>,
  contracts?: BackendWireContracts | null,
): Promise<{ parsed: T; captured: CapturedCall }> {
  let captured: CapturedCall | null = null
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      version: number
      action: string
      args: unknown[]
    }
    const outputSchema = contracts?.desktopActionOutputSchemas[body.action]
    if (outputSchema) outputSchema.parse(responseFixture)
    captured = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      version: body.version,
      action: body.action,
      args: body.args,
      outputValidated: Boolean(outputSchema),
    }
    return new Response(JSON.stringify({ version: 1, ok: true, result: responseFixture }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-wire-1' },
    })
  })
  const parsed = await invoke()
  if (!captured) throw new Error('Expected fetch to be invoked for RPC call')
  return { parsed, captured }
}

const SCENARIOS: RpcScenario[] = [
  {
    name: 'startThread (new chat)',
    action: 'agents.startThread',
    mutating: true,
    response: { threadId: IDS.thread, duplicate: false },
    invoke: () =>
      api.startThread({
        expectedOwnerId: ACCOUNT.currentAccountId,
        expectedWorkspaceId: IDS.workspace,
        requestId: IDS.request,
        message: 'Check cross-repo contract',
        botId: IDS.bot,
        environmentId: IDS.environment,
        repositoryKey: REPO_KEY,
        delivery: 'pull_request',
        needsSpec: true,
        foremanModel: { id: 'claude-sonnet-4-5', effort: 'high' },
      }),
    verify: (parsed) => expect(parsed).toEqual({ threadId: IDS.thread, duplicate: false }),
  },
  {
    name: 'startThread (bot surface)',
    action: 'agents.startThread',
    mutating: true,
    response: { threadId: IDS.thread, duplicate: false },
    invoke: () =>
      api.startThread({
        surface: 'bot',
        expectedOwnerId: ACCOUNT.currentAccountId,
        expectedWorkspaceId: IDS.workspace,
        expectedQuestionId: null,
        requestId: IDS.request,
        message: 'Summarize latest status',
        botId: IDS.bot,
        environmentId: IDS.environment,
      }),
    verify: (parsed) => expect(parsed).toEqual({ threadId: IDS.thread, duplicate: false }),
  },
  {
    name: 'replyToThread (foreman)',
    action: 'agents.replyToThread',
    mutating: true,
    response: { sent: true, threadId: IDS.thread, duplicate: false },
    invoke: () =>
      api.replyToThread(IDS.thread, ACCOUNT, 'Follow up on tests', IDS.request, IDS.run, {
        expectedTurnId: IDS.turn,
        foremanModel: { id: 'claude-sonnet-4-5', effort: 'medium' },
      }),
    verify: (parsed) => expect(parsed).toEqual({ sent: true, threadId: IDS.thread, duplicate: false }),
  },
  {
    name: 'replyToThread (worker steer)',
    action: 'agents.replyToThread',
    mutating: true,
    response: { sent: true, runId: IDS.run, continued: true },
    invoke: () =>
      api.replyToThread(IDS.thread, ACCOUNT, 'Steer worker now', IDS.request, IDS.run, { delivery: 'steer' }),
    verify: (parsed) => expect(parsed).toEqual({ sent: true, runId: IDS.run, continued: true }),
  },
  {
    name: 'stopThread (latest run)',
    action: 'agents.stopThread',
    mutating: true,
    response: { stoppedRunIds: [IDS.run] },
    invoke: () => api.stopThread(IDS.thread, { expectedLatestRunId: IDS.run }, IDS.request),
    verify: (parsed) => expect(parsed).toEqual({ stoppedRunIds: [IDS.run] }),
  },
  {
    name: 'stopDeviceTurn',
    action: 'agents.stopThread',
    mutating: true,
    response: { stoppedRunIds: [], stoppedTurnId: IDS.turn },
    invoke: () => api.stopDeviceTurn({ threadId: IDS.thread, attemptId: IDS.turn }, IDS.request),
    verify: (parsed) => expect(parsed).toEqual({ stopped: true }),
  },
  {
    name: 'createBot',
    action: 'bots.createBot',
    mutating: true,
    response: { id: IDS.bot, name: 'Builder', environmentId: IDS.environment, visibility: 'private' },
    invoke: () => api.createBot(IDS.workspace, 'Builder', IDS.environment, IDS.request),
    verify: (parsed) => expect(parsed).toMatchObject({ id: IDS.bot, name: 'Builder' }),
  },
  {
    name: 'createEnvironment',
    action: 'project-resources.saveEnvironment',
    mutating: true,
    response: { id: IDS.environment },
    invoke: () => api.createEnvironment(IDS.workspace, 'Core repo', IDS.request),
    verify: (parsed) => expect(parsed).toEqual({ id: IDS.environment }),
  },
  {
    name: 'bots',
    action: 'bots.listBotsForWorkspace',
    mutating: false,
    response: [{ id: IDS.bot, name: 'Builder', environmentId: IDS.environment }],
    invoke: () => api.bots(IDS.workspace),
    verify: (parsed) => expect(parsed).toHaveLength(1),
  },
  {
    name: 'environments',
    action: 'bots.listBotEnvironments',
    mutating: false,
    response: { environments: [{ id: IDS.environment, name: 'Core repo', repositoryKeys: [REPO_KEY] }] },
    invoke: () => api.environments(IDS.workspace),
    verify: (parsed) =>
      expect(parsed).toEqual({
        environments: [{ id: IDS.environment, name: 'Core repo', repositoryKeys: [REPO_KEY] }],
      }),
  },
  {
    name: 'thread',
    action: 'agents.getIssueThread',
    mutating: false,
    response: {
      chunks: [],
      messages: [],
      chunksAppend: false,
      chunkCursor: null,
      thread: {
        id: IDS.run,
        threadId: IDS.thread,
        issueId: null,
        factoryTaskId: null,
        latestRunId: IDS.run,
        prompt: 'Check contract',
        status: 'running',
        stopping: false,
        ownedByCurrentUser: true,
        replyAvailable: true,
        detail: { name: 'Contract', agentName: 'Eve', harness: 'codex', botId: IDS.bot },
      },
      historyPage: { chain: IDS.run, count: 0, before: null, latest: null, append: false },
    },
    invoke: () => api.thread(IDS.thread),
    verify: (parsed) => expect(parsed).toMatchObject({ thread: { threadId: IDS.thread } }),
  },
  {
    name: 'directory (archived + filters)',
    action: 'task-runs.listConversations',
    mutating: false,
    response: {
      items: [
        {
          kind: 'run',
          id: IDS.run,
          threadId: IDS.thread,
          title: 'Contract check',
          botId: IDS.bot,
          state: 'idle',
          unread: false,
        },
      ],
      cursor: null,
    },
    invoke: () => api.directory(null, undefined, { botId: IDS.bot, search: 'auth', workStatus: 'archived' }),
    verify: (parsed) =>
      expect(parsed).toMatchObject({ items: [{ threadId: IDS.thread, workStatus: 'archived' }] }),
  },
  {
    name: 'setMerge (enable)',
    action: 'agents.setThreadPullMergeWhenReady',
    mutating: true,
    response: {
      state: 'armed',
      outcome: { repo: PULL.repo, number: PULL.number, outcome: 'armed', code: null },
    },
    invoke: () => api.setMerge(IDS.thread, PULL, IDS.request),
    verify: (parsed) => expect(parsed).toMatchObject({ state: 'armed' }),
  },
  {
    name: 'createAutomation',
    action: 'automations.createAutomation',
    mutating: true,
    response: {
      replayed: false,
      schedule: {
        id: IDS.schedule,
        version: 1,
        owner_id: ACCOUNT.currentAccountId,
        status: 'active',
        next_at: ISO,
        definition: AUTOMATION_DEF,
      },
    },
    invoke: async () =>
      (await loadAutomationsApi()).automationsApi.createAutomation(
        IDS.workspace,
        IDS.request,
        AUTOMATION_DEF,
      ),
    verify: (parsed) => expect(parsed).toMatchObject({ replayed: false, schedule: { id: IDS.schedule } }),
  },
  {
    name: 'setZone',
    action: 'preferences.setTimeZone',
    mutating: true,
    response: { timeZone: 'America/Los_Angeles', source: 'manual', detected: 'UTC' },
    invoke: () => api.setZone('America/Los_Angeles', IDS.request),
    verify: (parsed) =>
      expect(parsed).toEqual({ timeZone: 'America/Los_Angeles', source: 'manual', detected: 'UTC' }),
  },
  {
    name: 'threadChanges',
    action: 'agents.getThreadChanges',
    mutating: false,
    response: {
      state: 'ready',
      changes: {
        files: [
          {
            path: 'src/index.ts',
            status: 'modified',
            previousPath: null,
            binary: false,
            additions: 1,
            deletions: 0,
            blocks: [{ kind: 'line', line: { kind: 'added', old: null, new: 1, text: 'export {}' } }],
          },
        ],
        additions: 1,
        deletions: 0,
      },
    },
    invoke: () => api.threadChanges(IDS.thread),
    verify: (parsed) => expect(parsed).toMatchObject({ state: 'ready', changes: { additions: 1 } }),
  },
  {
    name: 'threadModelMenu',
    action: 'agents.getThreadModelMenu',
    mutating: false,
    response: {
      current: {
        model: 'claude-sonnet-4-5',
        source: { kind: 'subscription', connectionId: IDS.connection },
        effort: 'medium',
      },
      options: [
        {
          model: 'claude-sonnet-4-5',
          source: { kind: 'subscription', connectionId: IDS.connection },
          provider: 'anthropic',
          label: 'Claude Sonnet 4.5',
          efforts: ['low', 'medium', 'high'],
          defaultEffort: 'medium',
        },
      ],
    },
    invoke: () => api.threadModelMenu(IDS.thread, IDS.run),
    verify: (parsed) => expect(parsed).toMatchObject({ current: { model: 'claude-sonnet-4-5' } }),
  },
  {
    name: 'switchWorkspace',
    action: 'workspace.switchWorkspace',
    mutating: true,
    response: { ok: true, data: { workspaceId: IDS.workspace } },
    invoke: () => api.switchWorkspace(IDS.workspace, undefined, IDS.request),
    verify: (parsed) => expect(parsed).toEqual({ ok: true, data: { workspaceId: IDS.workspace } }),
  },
]

describe('cross-repo RPC wire contract', () => {
  let contracts: BackendWireContracts | null = null

  beforeAll(async () => {
    if (bridge.requireBackend && !bridge.hasBackend) {
      throw new Error(
        `MIKKA_REQUIRE_BACKEND_CONTRACT=1 requires a Mikka checkout at ${bridge.backendDir} with lib/desktop-rpc/schemas.ts`,
      )
    }
    if (bridge.hasBackend) {
      contracts = await bridge.load()
      expect(contracts).not.toBeNull()
      expect(Object.keys(contracts?.desktopActionSchemas ?? {}).length).toBeGreaterThan(0)
      expect(Object.keys(contracts?.desktopActionOutputSchemas ?? {}).length).toBeGreaterThan(0)
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('serializes real @mikka/client RPC calls and round-trips response parsers', async () => {
    for (const scenario of SCENARIOS) {
      const { parsed, captured } = await captureRpc(scenario.response, scenario.invoke)
      expect(captured.url, scenario.name).toBe('/mikka/api/rpc')
      expect(captured.method, scenario.name).toBe('POST')
      expect(captured.version, scenario.name).toBe(1)
      expect(captured.action, scenario.name).toBe(scenario.action)
      expect(captured.headers['x-mikka-api-version'], scenario.name).toBe('1')
      expect(Boolean(captured.headers['idempotency-key']), scenario.name).toBe(scenario.mutating)
      scenario.verify(parsed)
    }
  })

  it.skipIf(!bridge.hasBackend)(
    'validates every real @mikka/client request against backend desktopActionSchemas and server fixtures against desktopActionOutputSchemas',
    async () => {
      if (!contracts) throw new Error('Backend wire contracts failed to load')
      let outputChecked = 0
      for (const scenario of SCENARIOS) {
        const { parsed, captured } = await captureRpc(scenario.response, scenario.invoke, contracts)
        const inputSchema = contracts.desktopActionSchemas[captured.action]
        expect(inputSchema, `missing backend input schema for ${captured.action}`).toBeDefined()
        expect(() => inputSchema.parse(captured.args), `${scenario.name} (${captured.action})`).not.toThrow()
        if (captured.outputValidated) outputChecked += 1
        scenario.verify(parsed)
      }
      expect(outputChecked).toBeGreaterThanOrEqual(10)
    },
  )

  it.skipIf(!bridge.hasBackend)(
    'rejects unknown fields, invalid refinements, and impossible output shapes on agents.startThread',
    async () => {
      if (!contracts) throw new Error('Backend wire contracts failed to load')
      const [newChatScenario, botScenario] = SCENARIOS
      const { captured: newChatCall } = await captureRpc(
        newChatScenario.response,
        newChatScenario.invoke,
        contracts,
      )
      const { captured: botCall } = await captureRpc(botScenario.response, botScenario.invoke, contracts)
      const inputSchema = contracts.desktopActionSchemas['agents.startThread']
      const outputSchema = contracts.desktopActionOutputSchemas['agents.startThread']
      if (!outputSchema) throw new Error('Missing backend output schema for agents.startThread')

      expect(() => inputSchema.parse(newChatCall.args)).not.toThrow()
      const newChatArgs = newChatCall.args[0] as Record<string, unknown>
      expect(() => inputSchema.parse([{ ...newChatArgs, unknownDriftField: true }])).toThrow()

      const botArgs = botCall.args[0] as Record<string, unknown>
      expect(() => inputSchema.parse([{ ...botArgs, repositoryKey: REPO_KEY }])).toThrow()

      expect(() => outputSchema.parse({ threadId: 'not-a-uuid', duplicate: false })).toThrow()
    },
  )
})
