import { describe, expect, it } from 'vitest'
import { isBlankDraft } from './workspaceDrafts'
import { selectedScope, workspaceRoute } from './workspaceRoutes'

describe('workspace navigation', () => {
  const factory = '00000000-0000-4000-8000-000000000003'
  const issue = '00000000-0000-4000-8000-000000000004'

  it('opens a fresh New chat when the only draft already has a file', () => {
    const draft = { text: '', factoryId: factory }
    const file = {
      localId: issue,
      name: 'notes.txt',
      mediaType: 'text/plain',
      size: 3,
      status: 'uploading',
    } as const
    expect(isBlankDraft('new', draft, factory)).toBe(true)
    expect(isBlankDraft('new', { ...draft, attachments: [file] }, factory)).toBe(false)
  })

  it('keeps the current Factory and only the target view’s navigable details', () => {
    const detail = {
      factory: 'home',
      section: 'workers',
      worker: 'implementer',
      issue,
      query: 'temporary filter',
    }
    expect(workspaceRoute('settings', factory, detail)).toEqual({
      view: 'settings',
      factory,
      section: 'workers',
      worker: 'implementer',
    })
    expect(workspaceRoute('tasks', factory, detail)).toEqual({ view: 'tasks', factory, issue })
    expect(workspaceRoute('inbox', 'home', detail)).toEqual({ view: 'inbox', factory: 'home' })
    expect(workspaceRoute('new:' + issue, factory, detail)).toEqual({ view: 'new:' + issue, factory })
  })

  it('resolves Bot and thread links without borrowing a Factory from the previous page', () => {
    for (const view of ['home', 'bot:' + factory, 'thread:' + issue])
      expect(workspaceRoute(view, factory)).toEqual({ view })
  })

  it('keeps malformed scopes unavailable and drops Workers from unrelated sections', () => {
    const detail = { section: 'account', worker: 'implementer' }
    expect(workspaceRoute('settings', selectedScope('missing'), detail)).toEqual({
      view: 'settings',
      factory: 'unavailable',
      section: 'account',
    })
  })
})
