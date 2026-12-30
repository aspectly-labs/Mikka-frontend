import {
  array as a,
  boolean,
  enum as en,
  literal as lit,
  nullable as nul,
  object as o,
  optional as opt,
  record,
  string,
  uuid as zuuid,
  type infer as Infer,
} from 'zod/mini'
import { mutateRpc, rpc } from './transport'

const str = string()
const bool = boolean()
const uuid = zuuid()

export const apiKeyPresets = ['anthropic', 'openai', 'deepseek', 'kimi'] as const
export const apiKeyPreset = en(apiKeyPresets)
export type ApiKeyPreset = Infer<typeof apiKeyPreset>

export const apiKeyProvider = en(['anthropic', 'openai', 'deepseek', 'kimi', 'custom'])
export type ApiKeyProvider = Infer<typeof apiKeyProvider>

export const apiKeyProtocols = ['anthropic', 'openai', 'openai_responses', 'gemini'] as const
export const apiKeyProtocol = en(apiKeyProtocols)
export type ApiKeyProtocol = Infer<typeof apiKeyProtocol>

export const gatewayFeatures = o({
  strict: opt(bool),
  customTools: opt(bool),
  fallbacks: opt(bool),
  thinking: opt(bool),
})
export type GatewayFeatures = Infer<typeof gatewayFeatures>

const baseApiKeyFields = {
  id: uuid,
  provider: apiKeyProvider,
  name: nul(str),
  baseUrl: nul(str),
  protocol: apiKeyProtocol,
  last4: str,
  models: a(str),
  modelsError: nul(en(['invalid', 'unavailable'])),
  responsesApi: bool,
  features: opt(gatewayFeatures),
  customHeaders: opt(record(str, str)),
}

export const apiKeyView = o(baseApiKeyFields)
export type ApiKeyView = Infer<typeof apiKeyView>

export const managedApiKey = o({ ...baseApiKeyFields, shared: bool })
export type ManagedApiKey = Infer<typeof managedApiKey>

export const sharedApiKey = o({
  ...baseApiKeyFields,
  ownerName: str,
  ownerId: opt(str),
  mine: opt(bool),
  workspace: opt(bool),
})
export type SharedApiKey = Infer<typeof sharedApiKey>

export const apiKeysPage = o({
  quotaRecovery: lit('owner_choice'),
  keys: a(managedApiKey),
  sharedKeys: a(sharedApiKey),
  canShare: bool,
  apiKeyWebSearch: bool,
})
export type ApiKeysPage = Infer<typeof apiKeysPage>

export const testApiKeyResult = o({ ok: lit(true), models: a(str) })
export type TestApiKeyResult = Infer<typeof testApiKeyResult>

export const detectProtocolResult = o({
  protocol: apiKeyProtocol,
  models: a(str),
  candidates: opt(a(apiKeyProtocol)),
})
export type DetectProtocolResult = Infer<typeof detectProtocolResult>

export type CreateApiKeyInput =
  | {
      provider: ApiKeyPreset
      apiKey: string
      name?: string
      replaceId?: string
    }
  | {
      provider: 'custom'
      name: string
      apiKey: string
      baseUrl: string
      protocol: ApiKeyProtocol
      models?: string[]
      customHeaders?: Record<string, string>
      replaceId?: string
    }

export type TestApiKeyInput =
  | { provider: ApiKeyPreset; apiKey: string; name?: string }
  | {
      provider: 'custom'
      apiKey: string
      baseUrl: string
      protocol: ApiKeyProtocol
      name?: string
      models?: string[]
      customHeaders?: Record<string, string>
    }

export type UpdateApiKeyInput = {
  name?: string | null
  apiKey?: string
  baseUrl?: string
  protocol?: ApiKeyProtocol
  models?: string[]
  customHeaders?: Record<string, string> | null
}

export const modelKeysApi = {
  list: (workspaceId: string, signal?: AbortSignal) =>
    rpc(apiKeysPage, 'model-api-keys.getApiKeys', [workspaceId], signal),
  create: (input: CreateApiKeyInput, workspaceId: string, share: boolean, idempotencyKey?: string) =>
    mutateRpc(
      apiKeyView,
      'model-api-keys.createApiKey',
      share ? [input, workspaceId, { share: true }] : [input, workspaceId],
      idempotencyKey,
    ),
  update: (id: string, input: UpdateApiKeyInput, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(apiKeysPage, 'model-api-keys.updateApiKey', [id, input, workspaceId], idempotencyKey),
  remove: (id: string, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(o({ removed: bool }), 'model-api-keys.deleteApiKey', [id, workspaceId], idempotencyKey),
  refetchModels: (id: string, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(apiKeysPage, 'model-api-keys.refetchApiKeyModels', [id, workspaceId], idempotencyKey),
  test: (input: TestApiKeyInput, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(testApiKeyResult, 'model-api-keys.testApiKey', [input, workspaceId], idempotencyKey),
  detectProtocol: (
    input: { baseUrl: string; apiKey: string; customHeaders?: Record<string, string> },
    workspaceId: string,
    idempotencyKey?: string,
  ) => mutateRpc(detectProtocolResult, 'model-api-keys.detectProtocol', [input, workspaceId], idempotencyKey),
  setWebSearch: (on: boolean, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(apiKeysPage, 'model-api-keys.updateApiKeyWebSearch', [on, workspaceId], idempotencyKey),
  setFeatures: (id: string, features: GatewayFeatures, workspaceId: string, idempotencyKey?: string) =>
    mutateRpc(
      apiKeysPage,
      'model-api-keys.updateApiKeyFeatures',
      [id, features, workspaceId],
      idempotencyKey,
    ),
}
