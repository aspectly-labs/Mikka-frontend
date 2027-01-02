import { expect, it } from 'vitest'
import type { Account } from '@mikka/client'
import { workspaceLinkTarget } from './WorkspaceLink'
import { assertWorkspaceSwitch, canRestoreDraft, nextSavedDrafts } from './workspaceDrafts'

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

it('allows unsent text but protects attachments and pending sends when following a workspace link', () => {
  const drafts = { home: { text: 'Unsent' } }
  expect(workspaceLinkTarget(account, current.id, drafts)).toBe('current')
  expect(workspaceLinkTarget(account, team.id, drafts)).toBe('switch')
  const quote = { artifactId: crypto.randomUUID(), version: 1, kind: 'text' as const, text: 'Selection' }
  const quoted = { home: { text: '', quote } }
  expect(workspaceLinkTarget(account, team.id, quoted)).toBe('draft')
  expect(canRestoreDraft(quoted.home)).toBe(true)
  expect(() => assertWorkspaceSwitch(quoted)).not.toThrow()
  expect(canRestoreDraft({ ...quoted.home, submissionId: 'attempt' })).toBe(false)
  const cleared = { home: { text: 'Recheck', quote: undefined } }
  expect(workspaceLinkTarget(account, team.id, cleared)).toBe('switch')
  expect(canRestoreDraft(cleared.home)).toBe(true)
  expect(workspaceLinkTarget(account, team.id, { home: { text: 'Sent?', submissionId: 'attempt' } })).toBe(
    'draft',
  )
  const pendingStart = {
    requestId: 'request',
    botId: 'bot',
    message: 'Task',
    expectedWorkspaceId: current.id,
    expectedOwnerId: 'owner',
  }
  expect(workspaceLinkTarget(account, team.id, { new: { text: '', pendingStart } })).toBe('draft')
  expect(() => assertWorkspaceSwitch({ new: { text: '', pendingStart } })).toThrow('workspaceDraftPending')
  expect(
    workspaceLinkTarget(account, team.id, {
      home: {
        text: '',
        attachments: [
          { localId: '1', name: 'spec.pdf', mediaType: 'application/pdf', size: 12, status: 'ready' },
        ],
      },
    }),
  ).toBe('draft')
  expect(workspaceLinkTarget(account, team.id, { home: { text: '' } })).toBe('switch')
})

it('protects images and uploads in inactive drafts during an intentional switch', () => {
  const home = { text: 'Still editing' }
  const image = { data: 'data:image/png;base64,AA==', mediaType: 'image/png' }
  const file = { localId: '1', name: 'spec.pdf', mediaType: 'application/pdf', size: 12 }
  expect(() => assertWorkspaceSwitch({ home, new: { text: '', image } })).toThrow('workspaceDraftPending')
  for (const status of ['uploading', 'ready', 'error'] as const) {
    const draft = { text: 'See file', attachments: [{ ...file, status }] }
    expect(() => assertWorkspaceSwitch({ home, new: draft })).toThrow('workspaceDraftPending')
  }
  expect(() => assertWorkspaceSwitch({ home, new: { text: 'See file', attachments: [] } })).not.toThrow()
})

it('preserves workspace A drafts across an onboarding-gated workspace B switch and clears them on sign-out', () => {
  const scopeA = 'owner:' + current.id
  const scopeB = 'owner:' + team.id
  const draftsA = { home: { text: 'Plain note in A' } }
  const afterLeaveA = nextSavedDrafts({}, scopeA, draftsA, true)
  expect(afterLeaveA).toEqual({ [scopeA]: draftsA })
  // Workspace B is onboarding-gated and calls useWorkspaceSession(client, {}, { logoutForm }).
  const afterLeaveOnboardingB = nextSavedDrafts(afterLeaveA, scopeB, {}, true)
  expect(afterLeaveOnboardingB).toEqual({ [scopeA]: draftsA })
  expect(nextSavedDrafts(afterLeaveA, scopeB, {}, false)).toEqual({})
  // Failed-send and attachment drafts still block switching and are never saved for restoration.
  const failedSend = { home: { text: 'Retry me', submissionId: 'failed-1' } }
  expect(() => assertWorkspaceSwitch(failedSend)).toThrow('workspaceDraftPending')
  expect(nextSavedDrafts({}, scopeA, failedSend, true)).toEqual({})
  const withAttachment = {
    home: {
      text: 'Attached file',
      attachments: [
        { localId: '1', name: 'spec.pdf', mediaType: 'application/pdf', size: 12, status: 'ready' as const },
      ],
    },
  }
  expect(() => assertWorkspaceSwitch(withAttachment)).toThrow('workspaceDraftPending')
  expect(nextSavedDrafts({}, scopeA, withAttachment, true)).toEqual({})
})
