import { it, expect } from 'vitest'
import { draftTarget } from './NewThread'
import { threadRepositories } from './NewThreadPickers'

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

it('uses all distinct startup repositories without guessing a primary or an environment', () => {
  const first = 'v2/github.com/example/api'
  const second = 'v2/github.com/example/web'
  const env = { id: 'e', name: 'Team', repositoryKeys: [first, second, first.toUpperCase()] }
  const draft = { text: '' }
  expect(threadRepositories(draft, env)).toMatchObject({
    selected: [first, second],
    repositoryKey: undefined,
    repoMissing: false,
  })
  expect(threadRepositories(draft).selected).toEqual([])
  const narrowed = { ...draft, repositoryKeys: [second] }
  expect(threadRepositories(narrowed, env)).toMatchObject({ selected: [second], repoMissing: false })
  expect(threadRepositories({ ...narrowed, repositoryKey: first }, env).repoMissing).toBe(true)
  expect(threadRepositories(narrowed, { ...env, repositoryKeys: [first] }).repoMissing).toBe(true)
})

it('keeps optional repositories out of the default scope and blocks stale drafts instead of expanding', () => {
  const api = 'v2/github.com/example/api'
  const web = 'v2/github.com/example/web'
  const env = { id: 'e', name: 'Team', repositoryKeys: [api], configuredRepositoryKeys: [api, web] }
  expect(threadRepositories({ text: '' }, env)).toMatchObject({ repositories: [api, web], selected: [api] })
  expect(threadRepositories({ text: '', repositoryKeys: [web] }, env)).toMatchObject({
    selected: [web],
    repoMissing: false,
  })
  expect(threadRepositories({ text: '', repositoryKeys: [] }, env)).toMatchObject({
    selected: [],
    repoMissing: true,
  })
  expect(
    threadRepositories({ text: '', repositoryKeys: [api] }, { ...env, repositoryKeys: [api, web] }).selected,
  ).toEqual([api])
  expect(
    threadRepositories({ text: '', repositoryKeys: [web] }, { ...env, configuredRepositoryKeys: [api] })
      .repoMissing,
  ).toBe(true)
})
