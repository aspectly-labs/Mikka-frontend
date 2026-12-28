import { expect, it } from 'vitest'
import type { Account } from '@mikka/client'
import { workspaceLinkTarget } from './WorkspaceLink'

const current = { id: crypto.randomUUID(), name: 'Current', kind: 'personal' as const }
const team = { ...current, id: crypto.randomUUID(), kind: 'team' as const }
const other = { ...team, id: crypto.randomUUID() }
const account: Account = {
  currentAccountId: 'owner',
  workspace: current,
  accounts: [
    { id: 'owner', email: 'owner@example.test', choices: [current, team] },
    { id: 'other', email: 'other@example.test', choices: [other] },
  ],
}

it('only opens links in the signed-in account, never another saved account', () => {
  expect(workspaceLinkTarget(account, team.id, {})).toBe('switch')
  expect(workspaceLinkTarget(account, other.id, {})).toBe('missing')
  expect(workspaceLinkTarget(account, undefined, {})).toBe('missing')
})

it('does not discard a draft or pending send when following a workspace link', () => {
  const drafts = { home: { text: 'Unsent' } }
  expect(workspaceLinkTarget(account, current.id, drafts)).toBe('current')
  expect(workspaceLinkTarget(account, team.id, drafts)).toBe('draft')
  const input = { id: 'request', botId: 'bot', text: 'Task', workspace: current.id, owner: 'owner' }
  for (const state of ['pending', 'accepted'] as const)
    expect(
      workspaceLinkTarget(account, team.id, { tasks: { text: '', taskDispatch: { state, input } } }),
    ).toBe('draft')
  const taskDispatch = { state: 'confirmed' as const, identifier: 'TEST-42', botId: 'bot' }
  expect(workspaceLinkTarget(account, team.id, { tasks: { text: '', taskDispatch } })).toBe('switch')
  expect(workspaceLinkTarget(account, team.id, { home: { text: '' } })).toBe('switch')
})
