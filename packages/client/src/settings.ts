import {
  array as a,
  boolean,
  enum as en,
  extend,
  literal as lit,
  nullable as nul,
  nullish as nsh,
  number,
  object as o,
  optional as opt,
  record,
  regex,
  string,
  union,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'

const str = string()
const bool = boolean()
const num = number()
const uuid = zuuid()

const settingValue = union([str, num, bool, a(str)])
export type SettingValue = Infer<typeof settingValue>
export type PersonalSettingsPatch = Record<string, SettingValue | null>

export const personalSettings = o({
  workspaceId: uuid,
  values: record(str, o({ value: settingValue, source: en(['personal', 'workspace', 'default']) })),
})
export type PersonalSettings = Infer<typeof personalSettings>

export const botEffort = en(['low', 'medium', 'high', 'xhigh', 'max'])
export type BotEffort = Infer<typeof botEffort>

export const botDetail = o({
  id: uuid,
  factoryName: nsh(str),
  name: str,
  color: opt(str),
  shape: opt(str),
  publicRole: opt(str),
  alias: nsh(str),
  environmentId: nsh(uuid),
  defaultAgent: nsh(en(['claude_code', 'codex'])),
  defaultPlannerId: nsh(uuid),
  defaultProfileId: nsh(uuid),
  effort: nsh(botEffort),
  visibility: opt(en(['shared', 'private'])),
  instructions: opt(str),
})
export type BotDetail = Infer<typeof botDetail>

export type BotUpdate = {
  factoryName?: string | null
  name?: string
  publicRole?: string
  alias?: string | null
  environmentId?: string | null
  defaultAgent?: 'claude_code' | 'codex' | null
  defaultPlannerId?: string | null
  defaultProfileId?: string | null
  effort?: BotEffort | null
  visibility?: 'shared' | 'private'
}

export const archivedBots = o({
  bots: a(o({ id: uuid, name: str, color: opt(str), shape: opt(str) })),
})
export type ArchivedBot = Infer<typeof archivedBots>['bots'][number]

export { agentProfiles, type AgentProfile } from './factory-blueprint'
export const botInstructions = o({ instructions: str })

export const subscriptionProvider = en(['codex', 'claude'])
export type SubscriptionProvider = Infer<typeof subscriptionProvider>

export const subscriptionFlow = en(['device', 'callback_handoff'])
export type SubscriptionFlow = Infer<typeof subscriptionFlow>

export const subscriptionAttempt = o({
  connectionId: uuid,
  flow: subscriptionFlow,
  state: str,
  authorizationUrl: str,
  revision: num,
  expiresAt: str,
  userCode: opt(str),
  interval: opt(num),
})
export type SubscriptionAttempt = Infer<typeof subscriptionAttempt>

const CLAUDE_REDIRECT_URIS = new Set([
  'http://localhost:54545/callback',
  'https://platform.claude.com/oauth/code/callback',
])

export function isTrustedSubscriptionUrl(
  rawUrl: string,
  provider: SubscriptionProvider,
  flow: SubscriptionFlow,
  state: string,
): boolean {
  try {
    const url = new URL(rawUrl)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) return false
    if (provider === 'codex') {
      return (
        flow === 'device' &&
        url.origin === 'https://auth.openai.com' &&
        url.pathname === '/codex/device' &&
        !url.search
      )
    }
    return (
      flow === 'callback_handoff' &&
      url.origin === 'https://claude.ai' &&
      url.pathname === '/oauth/authorize' &&
      url.searchParams.getAll('state').length === 1 &&
      url.searchParams.get('state') === state &&
      url.searchParams.getAll('redirect_uri').length === 1 &&
      CLAUDE_REDIRECT_URIS.has(url.searchParams.get('redirect_uri') ?? '') &&
      url.searchParams.get('code_challenge_method') === 'S256'
    )
  } catch {
    // boundary-fallback: new URL throws TypeError on malformed untrusted subscription URLs
    return false
  }
}

export const subscriptions = o({
  enabled: bool,
  providers: a(o({ provider: subscriptionProvider, available: bool })),
  connections: a(
    o({
      id: uuid,
      provider: subscriptionProvider,
      state: str,
      revision: num,
      account: nsh(str),
      paused: bool,
      lastErrorCode: nsh(str),
      activeAttempt: nsh(subscriptionAttempt),
    }),
  ),
})
export type SubscriptionsView = Infer<typeof subscriptions>
export type SubscriptionConnection = SubscriptionsView['connections'][number]

export type SubscriptionActionInput =
  | { action: 'connect'; workspaceId: string; provider: SubscriptionProvider; redirect?: 'code' }
  | { action: 'reconnect'; connectionId: string; revision: number; redirect?: 'code' }
  | { action: 'poll'; connectionId: string; state: string }
  | { action: 'callback'; connectionId: string; state: string; callbackUrl: string }
  | { action: 'pause'; connectionId: string; paused: boolean }
  | { action: 'disconnect'; connectionId: string; revision?: number }
  | { action: 'remove'; connectionId: string; revision: number }

export const subscriptionActionResult = o({
  connectionId: opt(uuid),
  id: opt(uuid),
  flow: opt(subscriptionFlow),
  state: opt(str),
  authorizationUrl: opt(str),
  revision: opt(num),
  expiresAt: opt(str),
  userCode: opt(str),
  interval: opt(num),
  pending: opt(bool),
  paused: opt(bool),
  removed: opt(bool),
})

export const githubConnection = o({
  viewerId: str,
  configured: bool,
  connected: bool,
  source: opt(str),
  githubAccountId: nsh(str),
  login: nsh(str),
  installed: bool,
  repositories: a(o({ fullName: opt(str), name: opt(str), private: opt(bool) })),
})
export type GitHubConnection = Infer<typeof githubConnection>

export const slackConnection = o({
  configured: bool,
  viewerId: str,
  workspaceId: uuid,
  installation: nul(
    o({
      teamName: str,
      connected: bool,
      enabled: bool,
      watched: a(str),
      canUninstall: bool,
      revoking: opt(bool),
    }),
  ),
  channels: a(o({ id: str, name: str })),
})
export type SlackConnection = Infer<typeof slackConnection>
export type SlackActionInput =
  | { operation: 'connect' | 'unlink' | 'uninstall'; workspaceId: string; viewerId: string }
  | { operation: 'configure'; workspaceId: string; viewerId: string; enabled: boolean; watched: string[] }
export const slackActionResult = o({ ok: opt(lit(true)), intent: opt(str) })

const authAttemptId = string().check(regex(/^[A-Za-z0-9_-]{16,64}$/))
export const linearAuthorization = o({ url: str, authAttemptId })
export const linearStatus = o({
  enabled: bool,
  state: str,
  authAttemptId: nsh(authAttemptId),
  pendingReauth: opt(bool),
})
export type LinearStatus = Infer<typeof linearStatus>

export const overagePolicy = o({
  enabled: bool,
  monthlyCapPoints: nul(num),
  spentOveragePoints: num,
  remainingOveragePoints: nul(num),
  revision: num,
})
export type OveragePolicy = Infer<typeof overagePolicy>

const billingCategoryTotals = o({
  receipts: num,
  costMicroUsd: num,
  activeSeconds: opt(num),
})
const billingDailyPoint = o({ date: str, costMicroUsd: num, reservedMicroUsd: num, unknownCalls: num })
const billingUsageSummary = o({
  month: str,
  costMicroUsd: num,
  reservedMicroUsd: num,
  unknownCalls: num,
  categories: opt(o({ byCategory: o({ model: billingCategoryTotals, machine: billingCategoryTotals }) })),
  daily: opt(a(billingDailyPoint)),
})
export type BillingUsageSummary = Infer<typeof billingUsageSummary>
export type BillingDailyPoint = Infer<typeof billingDailyPoint>

const billingView = o({
  configured: bool,
  resourceCheckoutAvailable: bool,
  billingModel: nul(en(['legacy_seat', 'resource_v1'])),
  entitlementPlan: en(['free', 'pro', 'enterprise']),
  entitlementExpiresAt: nul(str),
  plan: nul(str),
  status: nul(str),
  live: bool,
  seats: num,
  members: num,
  currentPeriodEnd: nul(str),
  hasCustomer: bool,
  planPoints: nul(num),
  planPointsLimit: nul(num),
  purchasedPoints: num,
  overage: opt(overagePolicy),
})
export type BillingView = Infer<typeof billingView>

const creditBilling = o({
  balancePoints: num,
  transactions: a(
    o({
      id: str,
      date: str,
      type: en(['topup', 'verification', 'refund', 'subscription']),
      points: num,
      amountCents: nul(num),
      currency: nul(str),
      status: lit('succeeded'),
    }),
  ),
})
export type CreditBilling = Infer<typeof creditBilling>

export const billingManagement = (workspaceId: string) =>
  o({
    account: o({ workspaceId: lit(workspaceId) }),
    billing: billingView,
    credits: creditBilling,
    canManagePayments: bool,
    canPurchasePlatform: bool,
    canManageRecharge: opt(bool),
    usage: opt(billingUsageSummary),
  })

export const billingCatalog = o({
  configured: bool,
  plans: a(
    o({
      id: str,
      name: str,
      active: bool,
      stripePriceId: nul(str),
      amountCents: num,
      currency: lit('usd'),
      interval: lit('month'),
      includedCreditCents: num,
      seatModel: en(['per_workspace', 'per_seat']),
    }),
  ),
  creditConversion: o({ topUpAmountsUsd: a(num) }),
  activeOffer: nul(
    o({
      planId: str,
      introAmountCents: num,
      introInterval: en(['week', 'month']),
      introCreditCents: num,
      endsAt: str,
    }),
  ),
})

export const executionAccountKind = en([
  'api_key',
  'subscription',
  'native_login',
  'local_device',
  'e2b',
  'cloudflare_sponsored',
])
export type ExecutionAccountKind = Infer<typeof executionAccountKind>

export const workspaceUsage = o({
  month: str,
  scope: en(['workspace', 'own']),
  totals: o({ threads: num, seconds: num }),
  bots: a(o({ id: str, name: str, threads: num, seconds: num })),
  executionAccounts: opt(
    a(
      o({
        id: str,
        kind: executionAccountKind,
        ownerName: str,
        lane: en(['model', 'runtime']),
        runs: num,
        seconds: num,
        chargedByMikka: lit(false),
      }),
    ),
  ),
})
export type WorkspaceUsage = Infer<typeof workspaceUsage>

export const memberRole = en(['admin', 'member'])
export type MemberRole = Infer<typeof memberRole>

export const workspaceDetail = o({
  workspace: o({ id: uuid, name: str, kind: en(['personal', 'team']) }),
  role: memberRole,
  currentUserId: str,
  members: a(
    o({
      userId: str,
      name: str,
      email: str,
      role: memberRole,
      status: en(['active', 'suspended']),
      createdAt: str,
    }),
  ),
  invitations: a(o({ id: uuid, email: str, role: memberRole, status: str, createdAt: str, expiresAt: str })),
})
export type WorkspaceDetail = Infer<typeof workspaceDetail>

export const invitationResult = o({
  ok: lit(true),
  data: a(o({ email: str, path: str })),
  outcomes: opt(
    a(
      union([
        o({ email: str, created: lit(true), path: str }),
        o({ email: str, created: lit(false), reason: en(['alreadyMember', 'duplicate']) }),
      ]),
    ),
  ),
})
export type InvitationResult = Infer<typeof invitationResult>

export const skillItem = o({
  id: uuid,
  name: str,
  source: str,
  slug: str,
  sourceKind: en(['skills.sh', 'built-in', 'self-improvement']),
  enabled: bool,
  createdAt: str,
})
export type InstalledSkill = Infer<typeof skillItem>
export const skillsList = o({ skills: a(skillItem), count: num, scope: lit('personal') })
export const skillsSearch = o({
  data: a(o({ id: str, name: str, slug: str, source: str, installs: num, url: str })),
  hasMore: bool,
})
export type SkillSearchResult = Infer<typeof skillsSearch>['data'][number]

export const mcpServer = o({
  id: uuid,
  name: str,
  url: nsh(str),
  transport: en(['http', 'sse', 'stdio']),
  enabled: bool,
  revision: num,
  authKind: en(['header', 'none', 'env', 'oauth']),
  createdAt: str,
})
export type McpServer = Infer<typeof mcpServer>
export const mcpList = o({ servers: a(mcpServer), count: num })

export const mcpConnectionSearch = o({
  servers: a(extend(mcpServer, { environmentIds: a(uuid) })),
  count: num,
})
export type McpConnectionSearchItem = Infer<typeof mcpConnectionSearch>['servers'][number]

export const workspaceMcpServer = o({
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
  connected: bool,
  toolCount: num,
})
export type WorkspaceMcpServer = Infer<typeof workspaceMcpServer>
export const workspaceMcpList = o({
  workspaceId: uuid,
  workspaceKind: en(['personal', 'team']),
  canAdd: bool,
  servers: a(workspaceMcpServer),
  count: num,
})
export type WorkspaceMcpList = Infer<typeof workspaceMcpList>
export const mcpEnvironments = o({ id: uuid, environmentIds: a(uuid) })
export const okTrue = o({ ok: lit(true) })
export const deletedTrue = o({ deleted: lit(true) })
export const skillWrap = o({ skill: skillItem })
export const mcpWrap = o({ server: mcpServer })
