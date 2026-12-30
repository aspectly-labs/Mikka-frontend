import { expect, it } from 'vitest'
import { modelMenu, modelOrder } from './contracts'
import { factoryWorkersData } from './factory-blueprint'
import { threadModelMenu } from './thread'

it('parses the model identity and service, without retaining account details', () => {
  const option = {
    id: 'binding',
    entryId: 'selected',
    name: 'Release review',
    modelId: 'gpt-5',
    provider: 'codex',
    route: { source: 'subscription', service: 'codex', label: 'Personal' },
  }
  const menu = {
    current: { ...option, route: { ...option.route, connectionId: 'private' } },
    groups: [{ options: [option] }],
  }
  const parsed = modelMenu.parse(menu)
  expect(parsed.current).toEqual(option)
  expect(parsed.groups[0].options[0]).toEqual(option)
  const device = { ...option, route: { source: 'device', connectionId: 'laptop', label: 'Laptop' } }
  expect(modelMenu.parse({ ...menu, current: device }).current).toEqual(device)
  expect(modelMenu.safeParse({ ...menu, current: { ...device, route: { source: 'device' } } }).success).toBe(
    false,
  )
  expect(modelMenu.safeParse({ ...menu, current: { ...option, provider: 123 } }).success).toBe(false)
})

it('preserves an unavailable saved choice separately from an empty account and exhausted funding', () => {
  const current = { kind: 'none', id: '', provider: '', modelId: '', chosen: true, available: false }
  const unavailableSelection = { reason: 'key_rejected' }
  const menu = { current, groups: [], unavailableSelection }
  expect(modelMenu.parse(menu)).toEqual(menu)
  expect(modelMenu.safeParse({ ...menu, current: { ...current, chosen: 'true' } }).success).toBe(false)
  const subscription = {
    id: 'subscription',
    provider: 'codex',
    modelId: 'gpt-5',
    name: 'GPT-5',
    available: false,
    availability: 'exhausted',
    unavailable: { reason: 'quota' },
  }
  expect(modelMenu.parse({ current: subscription, groups: [] }).current).toEqual(subscription)
})

it('retains only a valid unavailable device ID on the unselected menu entry', () => {
  const current = {
    kind: 'none',
    chosen: true,
    available: false,
    id: '',
    modelId: '',
    provider: '',
    unavailableDeviceId: crypto.randomUUID(),
  }
  const parse = (unavailableDeviceId: string) =>
    modelMenu.safeParse({ current: { ...current, unavailableDeviceId }, groups: [] })
  expect(parse(current.unavailableDeviceId).data?.current).toEqual(current)
  expect(parse('invalid-device').success).toBe(false)
})

it('keeps the exact worker source in candidates and saved settings without exposing credential metadata', () => {
  const source = { kind: 'api_key', keyId: crypto.randomUUID() }
  const route = { harness: 'codex', model: 'gpt-5', source }
  const candidate = { ...route, provider: 'openai', name: 'GPT-5', accountLabel: 'Work · …4500' }
  const order = {
    location: 'local',
    preferredHarness: 'codex',
    defaultEffort: 'high',
    cloudReady: false,
    entries: [],
    cloudModels: {},
  }
  const invalid = { kind: 'api_key', keyId: 'removed' }
  expect(
    modelOrder.parse({ ...order, candidates: [{ ...candidate, credentialOwnerId: 'private' }] }).candidates,
  ).toEqual([candidate])
  expect(modelOrder.safeParse({ ...order, candidates: [{ ...candidate, source: invalid }] }).success).toBe(
    false,
  )
  expect(modelOrder.safeParse({ ...order, candidates: [{ ...candidate, source: undefined }] }).success).toBe(
    false,
  )
  const sources = [
    source,
    { ...source, keyId: crypto.randomUUID() },
    { kind: 'subscription', connectionId: crypto.randomUUID() },
  ]
  const candidates = sources.map((source) => ({ ...candidate, source }))
  const entries = sources.map((source) => ({
    ...route,
    provider: 'openai',
    id: crypto.randomUUID(),
    source,
    block: null,
  }))
  expect(modelOrder.parse({ ...order, candidates, entries })).toEqual({ ...order, candidates, entries })
  for (const source of [invalid, { kind: 'api_key' }, { kind: 'subscription', connectionId: 'removed' }]) {
    expect(modelOrder.safeParse({ ...order, candidates, entries: [{ ...entries[0], source }] }).success).toBe(
      false,
    )
  }
  const worker = {
    id: 'reviewer',
    name: 'Reviewer',
    kind: 'builtin',
    capabilityRole: 'reviewer',
    conversationMode: 'isolated',
    stageIds: ['review'],
    enabled: true,
  }
  const parse = (routing: unknown) => factoryWorkersData.safeParse({ workers: [{ ...worker, routing }] })
  const saved = { ...route, place: 'cloud', provider: null, effort: null }
  expect(parse(saved).data?.workers[0].routing).toEqual(saved)
  expect(parse({ ...saved, source: invalid }).success).toBe(false)
  expect(parse(route).success).toBe(false)
  const unset = { harness: 'inherit', place: 'inherit', provider: null, model: null, effort: null }
  expect(parse(unset).data?.workers[0].routing).toEqual(unset)
})

it('reasoning options and a worker continuation use only the exact active route', () => {
  const source = { kind: 'api_key', keyId: '4616121b-05c6-41d0-8a43-37dfc70295da' }
  const option = {
    model: 'example',
    source,
    provider: 'openai',
    label: 'Example',
    efforts: ['low', 'high'],
    defaultEffort: 'low',
  }
  const current = { model: 'example', source, effort: 'high' }
  expect(threadModelMenu.parse({ current, options: [{ ...option, apiKey: 'never surfaced' }] })).toEqual({
    current,
    options: [option],
  })
  expect(
    threadModelMenu.safeParse({ current, options: [{ ...option, source: { kind: 'api_key' } }] }).success,
  ).toBe(false)
  expect(threadModelMenu.parse(null)).toBeNull()
})
