import { expect, it } from 'vitest'
import { factoryList, threadContextName } from './factoryIdentity'

it('keeps the workspace, a custom Factory and its agent distinct even if all have the same role', () => {
  const seed = { id: 'a', name: 'Coordinator', coordinator: true, factoryName: null }
  const custom = { id: 'b', name: 'Coordinator', factoryName: 'Release' }
  const bots = [seed, custom]
  expect(factoryList(bots, 'Studio').map((f) => f.name)).toEqual(['Studio', 'Release'])
  expect(factoryList(bots, 'Other').map((f) => f.name)).toEqual(['Other', 'Release'])
  expect(threadContextName(bots, 'b', 'Studio')).toBe('Release')
  expect(threadContextName(bots, 'hidden', 'Studio')).toBe('Studio')
  expect(seed.name).toBe('Coordinator')
  expect(custom.name).toBe('Coordinator')
})
