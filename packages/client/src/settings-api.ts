import * as z from 'zod/mini'
import { workspaceResult } from './contracts'
import { serverLink } from './desktop'
import { selectedWebServer } from './servers'
import * as cfg from './settings'
import { mutateRpc, rest, rpc } from './transport'

export const apiScopes = [
  'tasks:read',
  'tasks:write',
  'runs:read',
  'runs:write',
  'threads:read',
  'threads:write',
  'artifacts:read',
  'drive:read',
  'drive:write',
  'bots:read',
  'bots:write',
  'grants:read',
  'grants:write',
] as const
const accessToken = {
  id: z.uuid(),
  name: z.string().check(z.minLength(1), z.maxLength(64)),
  hint: z.string().check(z.regex(/^[A-Za-z0-9_-]{4}$/)),
  scopes: z.array(z.enum(apiScopes)),
  legacy: z.boolean(),
  expiresAt: z.nullable(z.iso.datetime()),
  expired: z.boolean(),
  lastUsedAt: z.nullable(z.iso.datetime()),
}

const githubIntentPattern = /^ghi_[A-Za-z0-9_-]{43}$/
const githubResumeUrl = (intent: string) =>
  '/mikka/api/integrations/github/connect?intent=' + encodeURIComponent(intent)
const invitationFields = { inviterName: z.nullable(z.string()), role: cfg.memberRole }

const billingPath = (workspaceId: string) => 'workspaces/' + encodeURIComponent(workspaceId) + '/billing'
const botPath = (botId: string, workspaceId: string) =>
  'bots/' + encodeURIComponent(botId) + '?workspaceId=' + encodeURIComponent(workspaceId)
const botInstructionsPath = (botId: string, workspaceId: string) =>
  'bots/' + encodeURIComponent(botId) + '/instructions?workspaceId=' + encodeURIComponent(workspaceId)

// Wave 2 — Personal Settings, Bot CRUD, Connections, Billing/Usage, Members, Skills & MCP
export const settingsApi = {
  connectionCatalog: (signal: AbortSignal) =>
    rest(
      z.object({
        configured: z.boolean(),
        apps: z.array(z.object({ id: z.string(), name: z.string(), connect: z.string() })),
      }),
      'integrations/composio/catalog',
      { signal },
    ),
  connectionSchemes: (toolkit: string, signal: AbortSignal) =>
    rest(
      z.object({ auth: z.object({ kind: z.string(), schemes: z.array(z.string()) }) }),
      'integrations/composio/catalog/' + encodeURIComponent(toolkit),
      { signal },
    ),
  connectedAccounts: (signal: AbortSignal) =>
    rest(
      z.object({
        accounts: z.array(
          z.object({
            id: z.string(),
            toolkit: z.string(),
            alias: z.nullable(z.string()),
            status: z.string(),
            enabled: z.boolean(),
          }),
        ),
      }),
      'integrations/composio',
      { signal },
    ),
  hostedConnection: (
    input: { toolkit: string } | { accountId: string },
    scheme: string,
    loopback?: { returnTo: string; returnState: string },
  ) =>
    rest(
      z.object({ token: z.string().check(z.regex(/^coi_[A-Za-z0-9_-]{43}$/)) }),
      'integrations/composio/connect/intent',
      { body: { ...input, scheme, loopback } },
    ),
  listAccessTokens: (workspaceId: string, signal: AbortSignal) =>
    rpc(z.array(z.object(accessToken)), 'tokens.listAccessTokens', [workspaceId], signal),
  createAccessToken: (
    workspaceId: string,
    input: { name: string; expiresAt: string | null; scopes: (typeof apiScopes)[number][] },
    key: string,
  ) =>
    mutateRpc(
      z
        .object({ ...accessToken, token: z.string().check(z.regex(/^mkp_[A-Za-z0-9_-]{43}$/)) })
        .check(
          z.refine(
            (row) =>
              !row.legacy &&
              row.expiresAt === input.expiresAt &&
              row.scopes.length === input.scopes.length &&
              input.scopes.every((scope) => row.scopes.includes(scope)),
          ),
        ),
      'tokens.createAccessToken',
      [input, workspaceId],
      key,
    ),
  revokeAccessToken: (workspaceId: string, id: string, key: string) =>
    mutateRpc(z.object({ id: z.literal(id) }), 'tokens.revokeAccessToken', [{ id }, workspaceId], key),
  async daemonCommands(signal: AbortSignal) {
    const { daemonPackageName } = await rpc(
      z.object({
        daemonPackageName: z.string().check(z.regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/)),
      }),
      'desktop.bootstrap',
      [],
      signal,
    )
    const address = serverLink('/mikka')
    if (address.includes("'")) throw new Error('Invalid server address')
    const flag = " --server '" + address + "'"
    return ['npm install --global ' + daemonPackageName, 'mikka daemon login' + flag, 'mikka daemon' + flag]
  },
  invitation: async (organization: boolean, token: string, signal: AbortSignal) =>
    organization
      ? rest(
          z.object({ ...invitationFields, organizationName: z.string() }),
          'organization-invitations/' + token,
          { signal },
        )
      : rest(z.object({ ...invitationFields, workspaceName: z.string() }), 'invitations/' + token, {
          signal,
        }),
  acceptInvitation: async (organization: boolean, token: string, idempotencyKey: string) =>
    organization
      ? rest(z.object({ joined: z.literal(true) }), 'organization-invitations/accept', {
          body: { token },
          idempotencyKey,
        })
      : mutateRpc(workspaceResult, 'workspace.acceptWorkspaceInvitation', [token], idempotencyKey),
  personalSettings: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.personalSettings, 'settings/personal?workspaceId=' + encodeURIComponent(workspaceId), {
      signal,
    }),
  patchPersonalSettings: (workspaceId: string, values: cfg.PersonalSettingsPatch, idempotencyKey?: string) =>
    rest(cfg.personalSettings, 'settings/personal?workspaceId=' + encodeURIComponent(workspaceId), {
      method: 'PATCH',
      body: { values },
      idempotencyKey,
    }),
  resetPersonalSettings: (workspaceId: string, group: string, idempotencyKey?: string) =>
    rest(cfg.personalSettings, 'settings/personal/reset?workspaceId=' + encodeURIComponent(workspaceId), {
      body: { group },
      idempotencyKey,
    }),
  botDetail: (botId: string, workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.botDetail, botPath(botId, workspaceId), { signal }),
  updateBot: (botId: string, workspaceId: string, patch: cfg.BotUpdate, idempotencyKey?: string) =>
    rest(cfg.botDetail, botPath(botId, workspaceId), { method: 'PATCH', body: patch, idempotencyKey }),
  archiveBot: (workspaceId: string, botId: string, archived: boolean, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid(), archived: z.boolean() }),
      'bots.archiveBot',
      [botId, archived, workspaceId],
      idempotencyKey,
    ),
  deleteBot: (workspaceId: string, botId: string, idempotencyKey?: string) =>
    mutateRpc(
      z.object({ id: z.uuid(), deleted: z.literal(true) }),
      'bots.deleteBot',
      [botId, workspaceId],
      idempotencyKey,
    ),
  archivedBots: (workspaceId: string, signal?: AbortSignal) =>
    rpc(cfg.archivedBots, 'bots.listArchivedOwnBots', [workspaceId], signal),
  pausedBots: (workspaceId: string, signal?: AbortSignal) =>
    rpc(cfg.archivedBots, 'workspace-settings.listArchivedBots', [workspaceId], signal),
  takeOverArchivedBot: (workspaceId: string, botId: string, idempotencyKey: string) =>
    mutateRpc(
      z.object({ bots: z.literal(1) }),
      'workspace-settings.takeOverArchivedBot',
      [botId, workspaceId],
      idempotencyKey,
    ),
  agentProfiles: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.agentProfiles, 'factory/agent-profiles?workspaceId=' + encodeURIComponent(workspaceId), {
      signal,
    }),
  botInstructions: (botId: string, workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.botInstructions, botInstructionsPath(botId, workspaceId), { signal }),
  updateBotInstructions: (
    botId: string,
    workspaceId: string,
    instructions: string,
    idempotencyKey?: string,
  ) =>
    rest(cfg.botInstructions, botInstructionsPath(botId, workspaceId), {
      method: 'PATCH',
      body: { instructions, workspaceId },
      idempotencyKey,
    }),
  subscriptions: (workspace: string, signal?: AbortSignal) =>
    rest(cfg.subscriptions, 'subscriptions?workspace=' + encodeURIComponent(workspace), { signal }),
  subscriptionAction: (input: cfg.SubscriptionActionInput, idempotencyKey?: string) =>
    rest(cfg.subscriptionActionResult, 'subscriptions', { body: input, idempotencyKey }),
  githubReturn: (search: string) => {
    const params = new URLSearchParams(search)
    const tokens = params.getAll('intent')
    return {
      failed: params.get('github') === 'link-failed',
      // An incoming intent belongs to the site that served the link.
      token:
        !selectedWebServer() && tokens.length === 1 && githubIntentPattern.test(tokens[0]) ? tokens[0] : null,
      hasIntent: tokens.length > 0,
    }
  },
  githubIntent: (token: string, signal: AbortSignal) =>
    rest(
      z.union([
        z.object({ state: z.enum(['waiting', 'started', 'expired']) }),
        z.object({ state: z.literal('otherAccount'), appAccount: z.string() }),
      ]),
      'integrations/github/connect/intent?token=' + encodeURIComponent(token),
      { signal },
    ),
  githubConnection: (signal?: AbortSignal) => rest(cfg.githubConnection, 'integrations/github', { signal }),
  githubConnectUrl: (workspace: string) =>
    '/mikka/api/integrations/github/connect?returnTo=' +
    encodeURIComponent(
      '/settings?' + new URLSearchParams({ section: 'integrations', app: 'github', workspace }),
    ),
  githubResumeUrl,
  async githubHandoff(idempotencyKey: string) {
    // The sign-in cookie at the destination may belong to another user.
    const { token } = await rest(
      z.object({ token: z.string().check(z.regex(githubIntentPattern)) }),
      'integrations/github/connect/intent',
      { body: {}, idempotencyKey },
    )
    return serverLink(githubResumeUrl(token))
  },
  disconnectGithub: (viewerId: string, githubAccountId: string, idempotencyKey?: string) =>
    rest(z.object({ viewerId: z.string(), githubAccountId: z.string() }), 'integrations/github/connection', {
      method: 'DELETE',
      body: { viewerId, githubAccountId },
      idempotencyKey,
    }),
  slackConnection: (workspaceId: string, signal?: AbortSignal) =>
    rest(
      cfg.slackConnection.check(z.refine((data) => data.workspaceId === workspaceId)),
      'integrations/slack?workspaceId=' + encodeURIComponent(workspaceId),
      { signal },
    ),
  slackAction: (input: cfg.SlackActionInput, idempotencyKey?: string) =>
    rest(cfg.slackActionResult, 'integrations/slack', { body: input, idempotencyKey }),
  slackConnectUrl: (intent: string) => {
    const path =
      '/mikka/api/integrations/slack/connect?intent=' + encodeURIComponent(intent) + '&settings=integrations'
    return selectedWebServer() ? serverLink(path) : path
  },
  linearStatus: (signal?: AbortSignal) => rest(cfg.linearStatus, 'integrations/linear/status', { signal }),
  connectLinear: (idempotencyKey?: string) =>
    mutateRpc(cfg.urlResult, 'linear-sync.startLinearOAuth', [], idempotencyKey),
  disconnectLinear: (idempotencyKey?: string) =>
    mutateRpc(
      z.object({ success: z.literal(true) }),
      'linear-sync.disconnectLinearAccount',
      [],
      idempotencyKey,
    ),
  billing: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.billingManagement(workspaceId), billingPath(workspaceId), { signal }),
  billingCatalog: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.billingCatalog, 'billing/catalog?workspace=' + encodeURIComponent(workspaceId), { signal }),
  usage: (workspaceId: string, month: string, signal?: AbortSignal) =>
    rpc(cfg.workspaceUsage, 'usage.getUsage', [month, workspaceId], signal),
  billingSession: (
    workspaceId: string,
    operation:
      | { action: 'portal' }
      | { action: 'checkout'; priceId: string }
      | { action: 'topup'; amount: number },
    idempotencyKey: string,
  ) => {
    const prefix =
      operation.action === 'portal' ? 'https://billing.stripe.com/' : 'https://checkout.stripe.com/'
    return rest(z.object({ url: z.url().check(z.startsWith(prefix)) }), billingPath(workspaceId), {
      body: {
        accountWorkspaceId: workspaceId,
        ...operation,
        ...(operation.action === 'topup' ? { locale: 'zh-CN' } : {}),
      },
      idempotencyKey,
    })
  },
  workspaceDetail: (workspace: string, signal?: AbortSignal) =>
    rest(cfg.workspaceDetail, 'workspace?workspace=' + encodeURIComponent(workspace), { signal }),
  inviteMembers: (workspaceId: string, emails: string[], role: cfg.MemberRole, idempotencyKey?: string) =>
    mutateRpc(
      cfg.invitationResult,
      'workspace.createWorkspaceInvitation',
      [{ workspaceId, emails, role }],
      idempotencyKey,
    ),
  updateMember: (
    workspaceId: string,
    userId: string,
    role: cfg.MemberRole,
    status: 'active' | 'suspended',
    idempotencyKey?: string,
  ) =>
    mutateRpc(
      cfg.okTrue,
      'workspace.updateWorkspaceMember',
      [{ workspaceId, userId, role, status }],
      idempotencyKey,
    ),
  revokeInvitation: (workspaceId: string, invitationId: string, idempotencyKey?: string) =>
    mutateRpc(cfg.okTrue, 'workspace.revokeWorkspaceInvitation', [workspaceId, invitationId], idempotencyKey),
  skills: (signal?: AbortSignal) => rest(cfg.skillsList, 'skills', { signal }),
  searchSkills: (q: string, page = 0, signal?: AbortSignal) =>
    rest(cfg.skillsSearch, 'skills/search?' + new URLSearchParams({ q, page: String(page) }), { signal }),
  installSkill: (
    input: { source: string; slug: string } | { name: string; slug: string; instructions: string },
    idempotencyKey?: string,
  ) => rest(cfg.skillWrap, 'skills', { body: input, idempotencyKey }),
  toggleSkill: (id: string, enabled: boolean, idempotencyKey?: string) =>
    rest(cfg.skillWrap, 'skills', { method: 'PATCH', body: { id, enabled }, idempotencyKey }),
  deleteSkill: (id: string, idempotencyKey?: string) =>
    rest(cfg.deletedTrue, 'skills', { method: 'DELETE', body: { id }, idempotencyKey }),
  mcpServers: (signal?: AbortSignal) => rest(cfg.mcpList, 'integrations/mcp', { signal }),
  mcpConnections: (signal?: AbortSignal) =>
    rest(cfg.mcpConnectionSearch, 'integrations/mcp/search', { signal }),
  createMcpServer: (
    input: { name: string; url: string; transport: 'http' | 'sse'; enabled: boolean },
    idempotencyKey?: string,
  ) => rest(cfg.mcpWrap, 'integrations/mcp', { body: input, idempotencyKey }),
  toggleMcpServer: (id: string, enabled: boolean, idempotencyKey?: string) =>
    rest(cfg.mcpWrap, 'integrations/mcp', { method: 'PATCH', body: { id, enabled }, idempotencyKey }),
  deleteMcpServer: (id: string, idempotencyKey?: string) =>
    rest(cfg.deletedTrue, 'integrations/mcp', { method: 'DELETE', body: { id }, idempotencyKey }),
  workspaceMcpServers: (workspaceId: string, signal?: AbortSignal) =>
    rest(cfg.workspaceMcpList, 'workspaces/' + encodeURIComponent(workspaceId) + '/mcp-servers', { signal }),
  toggleWorkspaceMcpServer: (
    workspaceId: string,
    serverId: string,
    enabled: boolean,
    expectedRevision?: number,
    idempotencyKey?: string,
  ) =>
    rest(
      cfg.workspaceMcpServer,
      'workspaces/' + encodeURIComponent(workspaceId) + '/mcp-servers/' + encodeURIComponent(serverId),
      { method: 'PATCH', body: { enabled, expectedRevision }, idempotencyKey },
    ),
  setMcpEnvironments: (
    serverId: string,
    workspaceId: string,
    environmentIds: string[],
    idempotencyKey?: string,
  ) =>
    rest(cfg.mcpEnvironments, 'integrations/mcp/' + encodeURIComponent(serverId) + '/environments', {
      method: 'PATCH',
      body: { workspaceId, environmentIds },
      idempotencyKey,
    }),
}
