import { expect, it } from 'vitest'
import { modelMenu } from './contracts'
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
