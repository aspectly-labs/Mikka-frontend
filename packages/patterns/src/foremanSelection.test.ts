import { expect, it } from 'vitest'
import type { Models } from '@mikka/client'
import { foremanLabels, foremanSelection } from './foremanSelection'

const option = (account: string) => ({
  id: 'apikey:' + account + ':gpt-5',
  name: 'GPT-5',
  modelId: 'gpt-5',
  provider: 'openai',
  route: { source: 'byok' as const, label: account },
  capabilities: { efforts: ['low', 'high'], defaultEffort: 'low' },
})
const original = option('first')
const alternate = option('second')
const groups = [{ options: [alternate, original] }]
const menu: Models = { current: original, groups, chat: { effort: 'high' } }

const local = (id: string) => ({
  id: 'device:' + id + ':qwen',
  name: 'qwen',
  modelId: 'qwen',
  provider: 'local',
  route: { source: 'device' as const, label: 'Laptop', connectionId: id },
})

it('distinguishes unpinned namesake devices only while both are visible', () => {
  const a = local('one-1abcdef')
  const b = local('two-2abcdef')
  const data = { current: a, groups: [{ options: [b, a] }] }
  const { options, selected, picked } = foremanSelection(data, { id: b.id })
  const label = foremanLabels(options, selected)
  expect(options.map(label)).toEqual(['qwen · Laptop …2abcdef', 'qwen · Laptop …1abcdef'])
  expect(label(selected!)).toBe('qwen · Laptop …2abcdef')
  expect(picked?.id).toBe(b.id)
  const pinned = foremanSelection({ current: a, groups: [{ options: [a] }] })
  expect(pinned.options.map(foremanLabels(pinned.options, pinned.selected))).toEqual(['qwen · Laptop'])
})

it('uses the account ID for a saved route outside the menu and respects distinct server labels', () => {
  const route = { source: 'byok' as const, label: 'Team ····1234' }
  const a = { ...option('first-1abcdef'), available: true, route }
  const b = { ...option('other-2abcdef'), route }
  const { options, selected } = foremanSelection({ current: a, groups: [{ options: [b] }] })
  const label = foremanLabels(options, selected)
  expect(label(a)).toBe('GPT-5 · Team ····1234 …1abcdef')
  expect(label(b)).toBe('GPT-5 · Team ····1234 …2abcdef')
  const named = [a, b].map((item, i) => ({
    ...item,
    route: { ...route, label: route.label + ' …' + (i + 1) + 'abcdef' },
  }))
  expect(named.map(foremanLabels(named))).toEqual([label(a), label(b)])
})

it('uses the subscription entry across binding rotations without exposing the model twice', () => {
  const account = (id: string) => ({
    ...original,
    id: crypto.randomUUID(),
    entryId: 'subscription:' + id + ':gpt-5',
    route: { source: 'subscription' as const, label: 'Work' },
  })
  const options = [account('one-123456'), account('two-654321')]
  const rotated = { ...options[0], id: crypto.randomUUID() }
  const label = foremanLabels(options, rotated)
  expect(options.map(label)).toEqual(['GPT-5 · Work …123456', 'GPT-5 · Work …654321'])
  expect(label(rotated)).toBe(label(options[0]))
})

it('does not replace a thread’s unavailable device with a same-name model from another device', () => {
  const a = local('a')
  const b = local('b')
  const bound = { current: a, groups: [{ options: [a] }] }
  const other = foremanSelection(bound, { id: b.id })
  expect(other).toMatchObject({ selected: undefined, available: false, options: [a], picked: undefined })
  expect(other.problem).toContain('unavailable')
  expect(foremanSelection(bound, { id: a.id })).toMatchObject({ available: true, options: [a], selected: a })
})

it('uses only the server default for a new thread, preserving compatible effort and Pro', () => {
  expect(foremanSelection(menu).picked).toEqual({ id: original.id, effort: 'high' })
  expect(foremanSelection({ ...menu, chat: { effort: 'high', modes: { pro: true } } }).picked).toEqual({
    id: original.id,
  })
  expect(foremanSelection({ ...menu, chat: { effort: 'max' } }).picked).toEqual({ id: original.id })
  const current = {
    kind: 'none',
    id: '',
    modelId: '',
    provider: '',
    chosen: false,
    available: false,
  } as const
  expect(foremanSelection({ current, groups })).toMatchObject({
    selected: undefined,
    available: false,
    problem: undefined,
  })
  expect(foremanSelection({ current: { ...current, chosen: true }, groups }).problem).toContain('unavailable')
})

it('a pinned conversation needs its exact route and cannot substitute another account with the same model', () => {
  const changed = { ...menu, current: alternate }
  const missing = { ...changed, groups: [{ options: [alternate] }] }
  const choice = { id: original.id }
  for (const selection of [foremanSelection(changed, null), foremanSelection(missing, choice)]) {
    expect(selection.available).toBe(false)
    expect(selection.selected).toBeUndefined()
    expect(selection.problem).toContain('unavailable')
  }
  expect(foremanSelection(changed, choice)).toMatchObject({
    selected: original,
    available: true,
    picked: choice,
  })
  expect(foremanSelection(missing, { id: alternate.id }).selected).toEqual(alternate)
  expect(foremanSelection(changed, { ...choice, effort: 'max' }).available).toBe(false)
})

it('keeps a separately resolved subscription usable after pinning only while explicitly available', () => {
  const current = {
    ...original,
    id: crypto.randomUUID(),
    entryId: 'subscription:' + crypto.randomUUID() + ':gpt-5',
    route: { source: 'subscription' as const, label: 'Work' },
    available: true,
  }
  const data = { current, groups: [{ options: [alternate] }], chat: { effort: 'high' } }
  const pick = foremanSelection(data).picked
  expect(pick).toEqual({ id: current.id, effort: 'high' })
  expect(foremanSelection(data, pick)).toMatchObject({ selected: current, picked: pick, available: true })
  expect(foremanSelection(data, { ...pick!, entryId: current.entryId + '-mini' }).available).toBe(false)
  expect(
    foremanSelection(data, { ...pick!, id: crypto.randomUUID(), entryId: current.entryId }).picked,
  ).toEqual(pick)
  for (const choice of [undefined, pick]) {
    for (const change of [
      { available: undefined },
      { available: false },
      { unavailable: { reason: 'quota' } },
    ])
      expect(foremanSelection({ ...data, current: { ...current, ...change } }, choice)).toMatchObject({
        available: false,
        picked: undefined,
      })
    const disabled = { ...current, available: false }
    expect(foremanSelection({ current, groups: [{ options: [disabled] }] }, choice).available).toBe(false)
  }
})

it('never treats a current route on a different device as an authorized saved choice', () => {
  const current = { ...local('other'), available: true }
  const data = { current, groups: [{ options: [local('pinned')] }] }
  for (const choice of [undefined, { id: current.id }])
    expect(foremanSelection(data, choice)).toMatchObject({
      selected: undefined,
      available: false,
      picked: undefined,
    })
})

it('replaces only the unavailable device explicitly acknowledged for this account', () => {
  const device = crypto.randomUUID()
  const current = {
    kind: 'none',
    chosen: true,
    available: false,
    id: '',
    modelId: '',
    provider: '',
    unavailableDeviceId: device,
  } as const
  const missing = { current, groups }
  const choice = { id: original.id, effort: 'high' }
  for (const stale of [undefined, crypto.randomUUID()]) {
    expect(foremanSelection(missing, choice, stale)).toMatchObject({
      available: false,
      selected: undefined,
      picked: undefined,
      unavailableDeviceId: device,
      deviceChanged: true,
    })
  }
  expect(foremanSelection(missing, undefined, device).available).toBe(false)
  expect(foremanSelection(missing, choice, device)).toMatchObject({
    available: true,
    selected: original,
    picked: choice,
  })
  expect(foremanSelection(menu, choice, device)).toMatchObject({
    available: false,
    selected: undefined,
    picked: undefined,
  })
})

it('matches only a rotated subscription binding with the identical account and model', () => {
  const entryId = 'subscription:' + crypto.randomUUID() + ':gpt-5'
  const choice = { id: crypto.randomUUID(), entryId, effort: 'high' }
  const same = { ...original, id: crypto.randomUUID(), entryId, route: { source: 'subscription' as const } }
  const other = {
    ...same,
    id: crypto.randomUUID(),
    entryId: 'subscription:' + crypto.randomUUID() + ':gpt-5',
  }
  const active = (options: Models['groups'][number]['options']) =>
    foremanSelection({ current: other, groups: [{ options }] }, choice)
  const valid = active([other, same])
  expect(valid.selected).toEqual(same)
  expect(valid.picked).toStrictEqual({ id: same.id, effort: 'high' })
  expect(active([other]).available).toBe(false)
  expect(active([{ ...same, entryId: entryId + '-mini' }]).available).toBe(false)
  expect(active([{ ...alternate, entryId }]).available).toBe(false)
  expect(active([{ ...other, id: choice.id }, same]).available).toBe(false)
})

it('offers recovery when the only listed subscription is still checking its allowance', () => {
  const subscription = {
    ...original,
    id: crypto.randomUUID(),
    route: { source: 'subscription' as const, label: 'Office' },
  }
  const current = { ...subscription, available: false, availability: 'checking' as const }
  const menu = (options: Models['groups'][number]['options']) =>
    foremanSelection({ current, groups: [{ options }] })
  const only = menu([subscription])
  expect(only.available).toBe(false)
  expect(only.options.some(only.canPick)).toBe(false)
  const other = menu([subscription, alternate])
  expect(other.options.filter(other.canPick)).toEqual([alternate])
})

it.each(['quota', 'points'])(
  'retains the exhausted route without choosing an active alternative for %s',
  (reason) => {
    const current = {
      ...original,
      available: false,
      availability: 'exhausted' as const,
      unavailable: { reason },
    }
    const exhausted = { current, groups }
    for (const selection of [foremanSelection(exhausted), foremanSelection(exhausted, { id: original.id })]) {
      expect(selection.selected).toEqual(current)
      expect(selection.available).toBe(false)
      expect(selection.problem).toContain(reason === 'points' ? 'credits' : 'usage limit')
    }
    expect(foremanSelection(exhausted, { id: alternate.id }).available).toBe(true)
  },
)

it.each([
  ['usage_budget_exhausted', 'budget'],
  ['platform_paused', 'temporarily unavailable'],
  ['billing_authorization_revoked', 'authorization'],
  ['billing_scope_missing', 'billing account'],
  ['usage_cost_unavailable', 'Pricing'],
  ['verification_required', 'Verify'],
])('keeps the selected account blocked and explains %s without suggesting a purchase', (reason, message) => {
  const current = {
    ...original,
    available: false,
    unavailable: { reason },
    availability: 'exhausted' as const,
  }
  const result = foremanSelection({ current, groups })
  expect(result.problem).toContain(message)
  expect(result.problem).not.toMatch(/credits|top up|choose another/i)
  expect(result.selected).toEqual(current)
  expect(result.available).toBe(false)
  expect(result.picked).toBeUndefined()
})
