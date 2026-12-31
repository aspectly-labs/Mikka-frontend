import { afterEach, describe, expect, it, vi } from 'vitest'
import { modelKeysApi } from './model-keys-api'

const originalFetch = globalThis.fetch
const rpcOk = (result: unknown) =>
  new Response(JSON.stringify({ version: 1, ok: true, result }), {
    status: 200,
    headers: { 'content-type': 'application/json', 'x-request-id': 'req_keys' },
  })

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('modelKeysApi', () => {
  const wsId = '00000000-0000-4000-8000-000000000041'
  const keyId = '00000000-0000-4000-8000-000000000042'
  const sampleKey = {
    id: keyId,
    provider: 'openai' as const,
    name: null,
    baseUrl: null,
    protocol: 'openai' as const,
    last4: '9a8b',
    models: ['gpt-5', 'gpt-5-mini'],
    modelsError: null,
    responsesApi: true,
    shared: false,
  }
  const page = {
    quotaRecovery: 'owner_choice' as const,
    keys: [sampleKey],
    sharedKeys: [],
    canShare: true,
    apiKeyWebSearch: true,
  }

  it('keeps personal vs workspace create calls strictly separated and supports test/detect/refresh/delete', async () => {
    const sent: { action: string; args: unknown[]; idem: string | null }[] = []
    globalThis.fetch = vi.fn(async (_input, init) => {
      const headers = new Headers(init?.headers)
      const body = JSON.parse(String(init?.body)) as { action: string; args: unknown[] }
      sent.push({ action: body.action, args: body.args, idem: headers.get('idempotency-key') })
      if (body.action === 'model-api-keys.getApiKeys') return rpcOk(page)
      if (body.action === 'model-api-keys.createApiKey') return rpcOk(sampleKey)
      if (body.action === 'model-api-keys.testApiKey') return rpcOk({ ok: true, models: ['gpt-5'] })
      if (body.action === 'model-api-keys.detectProtocol')
        return rpcOk({ protocol: 'openai', models: ['gpt-5'], candidates: ['openai', 'anthropic'] })
      if (body.action === 'model-api-keys.refetchApiKeyModels') return rpcOk(page)
      if (body.action === 'model-api-keys.updateApiKeyWebSearch')
        return rpcOk({ ...page, apiKeyWebSearch: false })
      if (body.action === 'model-api-keys.deleteApiKey') return rpcOk({ removed: true })
      return rpcOk({ error: 'unexpected' })
    })

    const listed = await modelKeysApi.list(wsId)
    expect(listed.keys[0].last4).toBe('9a8b')
    await modelKeysApi.create({ provider: 'openai', apiKey: 'sk-12345678' }, wsId, false, 'k-pers')
    await modelKeysApi.create({ provider: 'anthropic', apiKey: 'sk-ant-12345678' }, wsId, true, 'k-ws')
    await expect(modelKeysApi.test({ provider: 'openai', apiKey: 'sk-1' }, wsId, 'k-test')).resolves.toEqual({
      ok: true,
      models: ['gpt-5'],
    })
    await expect(
      modelKeysApi.detectProtocol({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-1' }, wsId, 'k-det'),
    ).resolves.toMatchObject({ protocol: 'openai' })
    await modelKeysApi.refetchModels(keyId, wsId, 'k-ref')
    const toggled = await modelKeysApi.setWebSearch(false, wsId, 'k-ws-search')
    expect(toggled.apiKeyWebSearch).toBe(false)
    await expect(modelKeysApi.remove(keyId, wsId, 'k-del')).resolves.toEqual({ removed: true })

    expect(sent[1].args).toEqual([{ provider: 'openai', apiKey: 'sk-12345678' }, wsId])
    expect(sent[2].args).toEqual([
      { provider: 'anthropic', apiKey: 'sk-ant-12345678' },
      wsId,
      { share: true },
    ])
    expect(sent[1].idem).toBe('k-pers')
    expect(sent[2].idem).toBe('k-ws')
  })
})
