import { it, expect } from 'vitest'
import { draftTarget } from './NewThread'

it('binds a new thread to the chosen Factory even if another Bot shares its environment', () => {
  const current = { id: 'b', environmentId: 'shared' }
  expect(draftTarget({ text: '' }, current)).toEqual({ botId: 'b', environmentId: 'shared' })
  const draft = { text: 'Write a file', factoryId: 'a', environmentId: 'shared' }
  expect(draftTarget(draft, current)).toEqual({ botId: 'a', environmentId: 'shared' })
  expect(draftTarget({ ...draft, factoryId: null, environmentId: undefined }, current)).toEqual({
    botId: undefined,
    environmentId: undefined,
  })
  expect(draftTarget({ text: '', factoryId: null, environmentId: 'other' }, current)).toEqual({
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
