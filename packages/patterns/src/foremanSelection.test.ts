import { expect, it } from 'vitest'
import type { Models } from '@mikka/client'
import { foremanSelection } from './foremanSelection'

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

it('never presents the default from another machine in a thread bound to the original device', () => {
  const local = (id: string) => ({
    id: 'device:' + id + ':qwen',
    name: 'qwen',
    modelId: 'qwen',
    provider: 'local',
    route: { source: 'device' as const, label: 'Laptop', connectionId: id },
  })
  const a = local('a')
  const b = local('b')
  const stale = { current: b, groups: [{ options: [b] }] }
  for (const choice of [undefined, { id: a.id }, { id: b.id }]) {
    const menu = foremanSelection(stale, choice, 'a')
    expect(menu).toMatchObject({ selected: undefined, available: false, options: [], picked: undefined })
    expect(menu.problem).toContain('unavailable')
  }
  expect(foremanSelection({ current: b, groups: [{ options: [a, b] }] }, { id: a.id }, 'a')).toMatchObject({
    available: true,
    options: [a],
    selected: a,
  })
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
