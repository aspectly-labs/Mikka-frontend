import { it, expect } from 'vitest'
import { draftTarget, factoryForEnvironment } from './NewThread'

it('resolves only unambiguous environment targets without redirecting a shared environment', () => {
  const a = { id: 'a', name: 'First', environmentId: 'shared', coordinator: true }
  const b = { id: 'b', name: 'Second', environmentId: 'shared' }
  expect(factoryForEnvironment([a, b])).toBe(a)
  expect(factoryForEnvironment([a, b], 'shared')).toBeUndefined()
  expect(factoryForEnvironment([a, b], 'shared', b.id)).toBe(b)
  expect(factoryForEnvironment([a, b], 'missing', a.id)).toBeUndefined()
  expect(factoryForEnvironment([b], 'shared')).toBe(b)
  expect(factoryForEnvironment([])).toBeUndefined()
})

it('binds a new thread to the chosen Factory even if another Bot shares its environment', () => {
  const current = { id: 'b', environmentId: 'shared' }
  expect(draftTarget({ text: '' }, current)).toEqual({ botId: 'b', environmentId: 'shared' })
  const draft = { text: 'Write a file', factoryId: 'a', environmentId: 'shared' }
  expect(draftTarget(draft, current)).toEqual({ botId: 'a', environmentId: 'shared' })
  expect(draftTarget({ ...draft, factoryId: null, environmentId: undefined }, current)).toEqual({
    botId: undefined,
    environmentId: undefined,
  })
  expect(draftTarget({ text: '', environmentId: 'other' }, current)).toEqual({
    botId: undefined,
    environmentId: 'other',
  })
  const pendingStart = {
    botId: 'original',
    environmentId: 'old',
    message: 'original',
    requestId: '1',
    expectedWorkspaceId: 'ws',
    expectedOwnerId: 'me',
  }
  expect(draftTarget({ ...draft, pendingStart }, current)).toEqual({
    botId: 'original',
    environmentId: 'old',
  })
})
