import { ApiError } from './error'
import { serverLink } from './desktop'
import * as p from './plugins'
import { deletedTrue, skillWrap } from './settings'
import { mutateRpc, request, rest, rpc } from './transport'

const enc = (value: string) => encodeURIComponent(value)
const wsMcpBase = (workspaceId: string) => 'workspaces/' + enc(workspaceId) + '/mcp-servers'
const wsMcpItem = (workspaceId: string, serverId: string) => wsMcpBase(workspaceId) + '/' + enc(serverId)

export const pluginsApi = {
  // Composio App Store & connected accounts
  composioCatalog: (signal?: AbortSignal) =>
    rest(p.composioCatalog, 'integrations/composio/catalog', { signal }),
  composioAppDetail: (toolkit: string, signal?: AbortSignal) =>
    rest(p.composioAppDetail, 'integrations/composio/catalog/' + enc(toolkit), { signal }),
  composioAccounts: (signal?: AbortSignal) => rest(p.composioAccounts, 'integrations/composio', { signal }),
  async connectComposio(
    input: { toolkit: string; returnTo?: string } | { accountId: string; returnTo?: string },
    idempotencyKey?: string,
  ) {
    const res = await rest(p.composioConnectResult, 'integrations/composio', {
      body: input,
      idempotencyKey,
    })
    if (!p.isTrustedComposioRedirectUrl(res.redirectUrl)) throw new ApiError(502, 'invalid_provider_url')
    return res
  },
  connectComposioCredentials: (
    input: {
      toolkit: string
      scheme: p.ComposioCredentialScheme
      fields: Record<string, string>
      replaceAccountId?: string
    },
    idempotencyKey?: string,
  ) =>
    rest(p.composioCredentialsResult, 'integrations/composio/credentials', {
      body: input,
      idempotencyKey,
    }),
  async updateComposioAccount(input: p.ComposioAccountPatch, idempotencyKey?: string) {
    await request('integrations/composio', {
      method: 'PATCH',
      body: input,
      idempotencyKey,
      noContent: true,
    })
  },
  async disconnectComposioAccount(accountId: string, idempotencyKey?: string) {
    await request('integrations/composio', {
      method: 'DELETE',
      body: { accountId },
      idempotencyKey,
      noContent: true,
    })
  },
  async createComposioConnectIntent(
    input:
      | { toolkit: string; loopback: { returnTo: string; returnState: string } }
      | { accountId: string; loopback: { returnTo: string; returnState: string } },
    idempotencyKey?: string,
  ) {
    const { token } = await rest(p.composioIntentResult, 'integrations/composio/connect/intent', {
      body: input,
      idempotencyKey,
    })
    return {
      token,
      url: serverLink('/mikka/api/integrations/composio/connect?intent=' + enc(token)),
    }
  },

  // Native Telegram integration RPCs
  telegramStatus: (signal?: AbortSignal) =>
    rpc(p.telegramStatus, 'telegram.getTelegramIntegrationStatus', [], signal),
  async createTelegramConnectLink(idempotencyKey?: string) {
    const res = await mutateRpc(
      p.telegramConnectLink,
      'telegram.createTelegramConnectLink',
      [],
      idempotencyKey,
    )
    if (!p.isTrustedTelegramLink(res.link)) throw new ApiError(502, 'invalid_provider_url')
    return res
  },
  disconnectTelegram: (idempotencyKey?: string) =>
    mutateRpc(p.telegramDisconnected, 'telegram.disconnectTelegram', [], idempotencyKey),

  // Personal MCP CRUD, detail, check, STDIO device check, OAuth, per-tool toggles, MCP Registry
  createPersonalMcp: (input: p.CreatePersonalMcpInput, idempotencyKey?: string) =>
    rest(p.personalMcpWrap, 'integrations/mcp', { body: input, idempotencyKey }),
  updatePersonalMcp: (input: p.UpdatePersonalMcpInput, idempotencyKey?: string) =>
    rest(p.personalMcpWrap, 'integrations/mcp', { method: 'PATCH', body: input, idempotencyKey }),
  mcpDetail: (id: string, workspaceId?: string, signal?: AbortSignal) =>
    rest(
      p.mcpConnectionDetails,
      'integrations/mcp/' + enc(id) + (workspaceId ? '?workspaceId=' + enc(workspaceId) : ''),
      { signal },
    ),
  checkMcp: (id: string, deviceId?: string, idempotencyKey?: string) =>
    rest(p.mcpConnectionDetails, 'integrations/mcp/' + enc(id) + '/check', {
      body: deviceId ? { deviceId } : {},
      idempotencyKey,
    }),
  startMcpOAuth: (id: string, idempotencyKey?: string) =>
    rest(p.mcpOAuthStartResult, 'integrations/mcp/' + enc(id) + '/oauth/start', {
      body: {},
      idempotencyKey,
    }),
  setMcpTool: (
    id: string,
    toolName: string,
    enabled: boolean,
    expectedEnabled?: boolean,
    idempotencyKey?: string,
  ) =>
    rest(p.mcpConnectionDetails, 'integrations/mcp/' + enc(id) + '/tools/' + enc(toolName), {
      method: 'PATCH',
      body: expectedEnabled === undefined ? { enabled } : { enabled, expectedEnabled },
      idempotencyKey,
    }),
  mcpCatalog: (query = '', cursor?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (query.trim()) params.set('q', query.trim())
    if (cursor) params.set('cursor', cursor)
    const qs = params.toString()
    return rest(p.mcpCatalogResponse, 'integrations/mcp/catalog' + (qs ? '?' + qs : ''), { signal })
  },
  installCatalogMcp: (name: string, remoteIndex = 0, idempotencyKey?: string) =>
    rest(p.personalMcpWrap, 'integrations/mcp/catalog', {
      body: { name, remoteIndex },
      idempotencyKey,
    }),

  // Workspace MCP CRUD, detail, check, shared/member OAuth, per-tool toggles
  workspaceMcpServersFull: (workspaceId: string, signal?: AbortSignal) =>
    rest(p.workspaceMcpListFull, wsMcpBase(workspaceId), { signal }),
  createWorkspaceMcp: (workspaceId: string, input: p.CreateWorkspaceMcpInput, idempotencyKey?: string) =>
    rest(p.workspaceMcpWrap, wsMcpBase(workspaceId), { body: input, idempotencyKey }),
  workspaceMcpDetail: (workspaceId: string, serverId: string, signal?: AbortSignal) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId), { signal }),
  updateWorkspaceMcp: (
    workspaceId: string,
    serverId: string,
    input: p.UpdateWorkspaceMcpInput,
    idempotencyKey?: string,
  ) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId), {
      method: 'PATCH',
      body: input,
      idempotencyKey,
    }),
  deleteWorkspaceMcp: (workspaceId: string, serverId: string, idempotencyKey?: string) =>
    rest(deletedTrue, wsMcpItem(workspaceId, serverId), { method: 'DELETE', idempotencyKey }),
  checkWorkspaceMcp: (workspaceId: string, serverId: string, idempotencyKey?: string) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId) + '/check', {
      body: {},
      idempotencyKey,
    }),
  connectWorkspaceMcp: (workspaceId: string, serverId: string, idempotencyKey?: string) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId) + '/connection', {
      body: {},
      idempotencyKey,
    }),
  disconnectWorkspaceMcp: (workspaceId: string, serverId: string, idempotencyKey?: string) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId) + '/connection', {
      method: 'DELETE',
      idempotencyKey,
    }),
  setWorkspaceMcpTool: (
    workspaceId: string,
    serverId: string,
    toolName: string,
    enabled: boolean,
    expectedEnabled?: boolean,
    idempotencyKey?: string,
  ) =>
    rest(p.workspaceMcpServerDetail, wsMcpItem(workspaceId, serverId) + '/tools/' + enc(toolName), {
      method: 'PATCH',
      body: expectedEnabled === undefined ? { enabled } : { enabled, expectedEnabled },
      idempotencyKey,
    }),

  // Manual skill creation
  createManualSkill: (input: { name: string; slug: string; instructions: string }, idempotencyKey?: string) =>
    rest(skillWrap, 'skills', { body: input, idempotencyKey }),
}

export { parseMcpServersJson } from './plugins'
