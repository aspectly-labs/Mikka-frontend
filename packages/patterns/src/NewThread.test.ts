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
  const first = 'v2/github.com/example/core'
  const second = 'v2/github.com/example/web'
  const env = { id: 'e', name: 'Team', repositoryKeys: [first, second, first.toUpperCase()] }
  const draft = { text: '' }
  expect(threadRepositories(draft, env)).toMatchObject({
    selected: [first, second],
    repositoryKey: undefined,
    repoMissing: false,
    canClear: false,
  })
  expect(threadRepositories(draft).selected).toEqual([])
  const narrowed = { ...draft, repositoryKeys: [second] }
  expect(threadRepositories(narrowed, env)).toMatchObject({ selected: [second], repoMissing: false })
  expect(threadRepositories({ ...narrowed, repositoryKey: first }, env).repoMissing).toBe(true)
  expect(threadRepositories(narrowed, { ...env, repositoryKeys: [first] }).repoMissing).toBe(true)
})

it('keeps optional repositories out of the default scope and blocks stale drafts instead of expanding', () => {
  const core = 'v2/github.com/example/core'
  const web = 'v2/github.com/example/web'
  const env = { id: 'e', name: 'Team', repositoryKeys: [core], configuredRepositoryKeys: [core, web] }
  expect(threadRepositories({ text: '' }, env)).toMatchObject({ repositories: [core, web], selected: [core] })
  expect(threadRepositories({ text: '', repositoryKeys: [web] }, env)).toMatchObject({
    selected: [web],
    repoMissing: false,
  })
  expect(threadRepositories({ text: '', repositoryKeys: [] }, env)).toMatchObject({
    selected: [],
    repoMissing: true,
  })
  expect(
    threadRepositories({ text: '', repositoryKeys: [core] }, { ...env, repositoryKeys: [core, web] })
      .selected,
  ).toEqual([core])
  expect(
    threadRepositories({ text: '', repositoryKeys: [web] }, { ...env, configuredRepositoryKeys: [core] })
      .repoMissing,
  ).toBe(true)
})

it('allows clearing all repositories when an environment has only on-demand repositories', () => {
  const docs = 'v2/github.com/example/docs'
  const env = { id: 'e', name: 'Docs', repositoryKeys: [], configuredRepositoryKeys: [docs] }
  expect(threadRepositories({ text: '' }, env)).toMatchObject({
    repositories: [docs],
    selected: [],
    canClear: true,
    repoMissing: false,
  })
  expect(threadRepositories({ text: '', repositoryKeys: [docs] }, env)).toMatchObject({
    selected: [docs],
    repoMissing: false,
  })
  expect(threadRepositories({ text: '', repositoryKeys: [] }, env)).toMatchObject({
    selected: [],
    repoMissing: false,
  })
  expect(threadRepositories({ text: '', repositoryKeys: [], repositoryKey: docs }, env).repoMissing).toBe(
    true,
  )
})
