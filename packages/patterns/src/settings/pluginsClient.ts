import {
  loadDeveloperApi,
  loadModelKeysApi,
  loadPluginsApi,
  type ComposioAccountPatch,
  type ComposioCredentialScheme,
  type CreateApiKeyInput,
  type CreatePersonalMcpInput,
  type CreateWorkspaceMcpInput,
  type GatewayFeatures,
  type TestApiKeyInput,
  type UpdateApiKeyInput,
  type UpdatePersonalMcpInput,
  type UpdateWorkspaceMcpInput,
} from '@mikka/client'

export const apiKeyPresets = ['anthropic', 'openai', 'deepseek', 'kimi'] as const
export const apiKeyProtocols = ['anthropic', 'openai', 'openai_responses', 'gemini'] as const

export function isSafeHttpsUrl(raw: string | null | undefined): raw is string {
  if (!raw) return false
  const url = URL.parse(raw)
  return Boolean(url && url.protocol === 'https:' && !url.username && !url.password)
}

export const pluginsApi = {
  composioCatalog: async (signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.composioCatalog(signal),
  composioAppDetail: async (toolkit: string, signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.composioAppDetail(toolkit, signal),
  composioAccounts: async (signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.composioAccounts(signal),
  connectComposio: async (
    input: { toolkit: string; returnTo?: string } | { accountId: string; returnTo?: string },
    key?: string,
  ) => (await loadPluginsApi()).pluginsApi.connectComposio(input, key),
  connectComposioCredentials: async (
    input: {
      toolkit: string
      scheme: ComposioCredentialScheme
      fields: Record<string, string>
      replaceAccountId?: string
    },
    key?: string,
  ) => (await loadPluginsApi()).pluginsApi.connectComposioCredentials(input, key),
  updateComposioAccount: async (input: ComposioAccountPatch, key?: string) =>
    (await loadPluginsApi()).pluginsApi.updateComposioAccount(input, key),
  disconnectComposioAccount: async (accountId: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.disconnectComposioAccount(accountId, key),
  createComposioConnectIntent: async (
    input:
      | { toolkit: string; loopback: { returnTo: string; returnState: string } }
      | { accountId: string; loopback: { returnTo: string; returnState: string } },
    key?: string,
  ) => (await loadPluginsApi()).pluginsApi.createComposioConnectIntent(input, key),
  telegramStatus: async (signal?: AbortSignal) => (await loadPluginsApi()).pluginsApi.telegramStatus(signal),
  createTelegramConnectLink: async (key?: string) =>
    (await loadPluginsApi()).pluginsApi.createTelegramConnectLink(key),
  disconnectTelegram: async (key?: string) => (await loadPluginsApi()).pluginsApi.disconnectTelegram(key),
  createPersonalMcp: async (input: CreatePersonalMcpInput, key?: string) =>
    (await loadPluginsApi()).pluginsApi.createPersonalMcp(input, key),
  updatePersonalMcp: async (input: UpdatePersonalMcpInput, key?: string) =>
    (await loadPluginsApi()).pluginsApi.updatePersonalMcp(input, key),
  mcpDetail: async (id: string, workspaceId?: string, signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.mcpDetail(id, workspaceId, signal),
  checkMcp: async (id: string, deviceId?: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.checkMcp(id, deviceId, key),
  startMcpOAuth: async (id: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.startMcpOAuth(id, key),
  setMcpTool: async (id: string, name: string, enabled: boolean, prev?: boolean, key?: string) =>
    (await loadPluginsApi()).pluginsApi.setMcpTool(id, name, enabled, prev, key),
  mcpCatalog: async (q = '', cursor?: string, signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.mcpCatalog(q, cursor, signal),
  installCatalogMcp: async (name: string, remoteIndex = 0, key?: string) =>
    (await loadPluginsApi()).pluginsApi.installCatalogMcp(name, remoteIndex, key),
  workspaceMcpServersFull: async (workspaceId: string, signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.workspaceMcpServersFull(workspaceId, signal),
  createWorkspaceMcp: async (workspaceId: string, input: CreateWorkspaceMcpInput, key?: string) =>
    (await loadPluginsApi()).pluginsApi.createWorkspaceMcp(workspaceId, input, key),
  workspaceMcpDetail: async (workspaceId: string, serverId: string, signal?: AbortSignal) =>
    (await loadPluginsApi()).pluginsApi.workspaceMcpDetail(workspaceId, serverId, signal),
  updateWorkspaceMcp: async (
    workspaceId: string,
    serverId: string,
    input: UpdateWorkspaceMcpInput,
    key?: string,
  ) => (await loadPluginsApi()).pluginsApi.updateWorkspaceMcp(workspaceId, serverId, input, key),
  deleteWorkspaceMcp: async (workspaceId: string, serverId: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.deleteWorkspaceMcp(workspaceId, serverId, key),
  checkWorkspaceMcp: async (workspaceId: string, serverId: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.checkWorkspaceMcp(workspaceId, serverId, key),
  connectWorkspaceMcp: async (workspaceId: string, serverId: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.connectWorkspaceMcp(workspaceId, serverId, key),
  disconnectWorkspaceMcp: async (workspaceId: string, serverId: string, key?: string) =>
    (await loadPluginsApi()).pluginsApi.disconnectWorkspaceMcp(workspaceId, serverId, key),
  setWorkspaceMcpTool: async (
    workspaceId: string,
    serverId: string,
    name: string,
    enabled: boolean,
    prev?: boolean,
    key?: string,
  ) =>
    (await loadPluginsApi()).pluginsApi.setWorkspaceMcpTool(workspaceId, serverId, name, enabled, prev, key),
  createManualSkill: async (input: { name: string; slug: string; instructions: string }, key?: string) =>
    (await loadPluginsApi()).pluginsApi.createManualSkill(input, key),
}

export const developerApi = {
  listServiceIdentities: async (workspaceId: string, after?: string | null, signal?: AbortSignal) =>
    (await loadDeveloperApi()).developerApi.listServiceIdentities(workspaceId, after, signal),
  createServiceIdentity: async (workspaceId: string, name: string, requestId: string, key?: string) =>
    (await loadDeveloperApi()).developerApi.createServiceIdentity(workspaceId, name, requestId, key),
  updateServiceIdentity: async (
    workspaceId: string,
    identityId: string,
    input:
      | { action: 'rename'; revision: number; name: string }
      | { action: 'disable' | 'restore'; revision: number },
    key?: string,
  ) => (await loadDeveloperApi()).developerApi.updateServiceIdentity(workspaceId, identityId, input, key),
  serviceCredential: async (workspaceId: string, identityId: string, signal?: AbortSignal) =>
    (await loadDeveloperApi()).developerApi.serviceCredential(workspaceId, identityId, signal),
  rotateServiceCredential: async (
    workspaceId: string,
    identityId: string,
    input: { revision: number; expiresAt?: string | null; organizationId?: string },
    key?: string,
  ) => (await loadDeveloperApi()).developerApi.rotateServiceCredential(workspaceId, identityId, input, key),
  revokeServiceCredential: async (workspaceId: string, identityId: string, revision: number, key?: string) =>
    (await loadDeveloperApi()).developerApi.revokeServiceCredential(workspaceId, identityId, revision, key),
}

export const modelKeysApi = {
  list: async (workspaceId: string, signal?: AbortSignal) =>
    (await loadModelKeysApi()).modelKeysApi.list(workspaceId, signal),
  create: async (input: CreateApiKeyInput, workspaceId: string, share: boolean, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.create(input, workspaceId, share, key),
  update: async (id: string, input: UpdateApiKeyInput, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.update(id, input, workspaceId, key),
  remove: async (id: string, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.remove(id, workspaceId, key),
  refetchModels: async (id: string, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.refetchModels(id, workspaceId, key),
  test: async (input: TestApiKeyInput, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.test(input, workspaceId, key),
  detectProtocol: async (
    input: { baseUrl: string; apiKey: string; customHeaders?: Record<string, string> },
    workspaceId: string,
    key?: string,
  ) => (await loadModelKeysApi()).modelKeysApi.detectProtocol(input, workspaceId, key),
  setWebSearch: async (on: boolean, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.setWebSearch(on, workspaceId, key),
  setFeatures: async (id: string, features: GatewayFeatures, workspaceId: string, key?: string) =>
    (await loadModelKeysApi()).modelKeysApi.setFeatures(id, features, workspaceId, key),
}
