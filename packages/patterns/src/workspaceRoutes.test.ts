import { describe, expect, it } from 'vitest'
import { resumeTab } from './workspaceRoutes'

describe('workspace tab restoration', () => {
  const factory = '00000000-0000-4000-8000-000000000003'
  const settings = { factory, section: 'workers', worker: 'implementer' }
  const locations = {
    settings: { ...settings, view: 'threads', query: 'temporary filter' },
    inbox: { factory: 'home' },
    tasks: { factory, issue: factory },
  }

  it('uses only the original active tab’s navigable details at the bare root', () => {
    const resume = (active: string) => resumeTab('/', { active, locations })
    expect(resume('settings')).toEqual({ view: 'settings', ...settings })
    expect(resume('inbox')).toEqual({ view: 'inbox', factory: 'home' })
    expect(resume('tasks')).toEqual({ view: 'tasks', factory, issue: factory })
    expect(resume('bot:' + factory)).toBeUndefined()
    expect(resumeTab('/', { active: 'inbox' })).toBeUndefined()
  })

  it('does not supply missing parameters to explicit or partial links', () => {
    for (const href of [
      '/settings',
      '/?view=settings',
      '/?factory=home',
      '/?section=workers',
      '/?bot=' + factory,
      '/w/team',
    ]) {
      expect(resumeTab(href, { active: 'settings', locations })).toBeUndefined()
    }
  })

  it('retains invalid scope as unavailable and discards Workers from unrelated sections', () => {
    const saved = { ...settings, section: 'account', factory: 'missing' }
    expect(resumeTab('/', { active: 'settings', locations: { settings: saved } })).toEqual({
      view: 'settings',
      factory: 'unavailable',
      section: 'account',
    })
  })
})
