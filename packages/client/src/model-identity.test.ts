import { expect, it } from 'vitest'
import { modelMenu, modelOrder } from './contracts'
import { threadModels } from './core-api'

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
  expect(modelMenu.safeParse({ ...menu, current: { ...option, provider: 123 } }).success).toBe(false)
})

it('carries the selected harness through model deduplication, never a credential', () => {
  const source = { kind: 'api_key', keyId: 'unused' }
  const candidate = { model: 'deepseek-v4', name: 'Review', harness: 'codex', provider: 'deepseek', source }
  const candidates = [candidate, { ...candidate, harness: 'claude_code' }]
  const order = {
    preferredHarness: 'claude_code',
    defaultEffort: 'high',
    location: 'cloud',
    cloudReady: true,
    readyDeviceIds: [],
    entries: candidates.map((c) => ({ ...c, id: c.harness, block: null })),
    cloudModels: { claude_code: 'ready', codex: 'ready' },
    candidates,
  }
  const data = modelOrder.parse(order)
  expect(data.entries[0].source).toEqual({ kind: 'api_key' })
  expect(data.entries[0].provider).toBe('deepseek')
  expect(data.candidates[0].provider).toBe('deepseek')
  expect(threadModels(data)).toEqual([
    { id: 'deepseek-v4', label: 'Review', harness: 'claude_code', provider: 'deepseek', efforts: [] },
  ])
  expect(threadModels(data, ['codex'])[0].harness).toBe('codex')
  data.candidates.push({ ...data.candidates[1], name: 'Other account', provider: 'custom' })
  expect(threadModels(data)[0]).toMatchObject({ label: 'Review', provider: 'deepseek' })
  expect(
    modelOrder.safeParse({ ...order, entries: [{ ...order.entries[0], source: { kind: 'other' } }] }).success,
  ).toBe(false)
})
