import { describe, expect, it, vi } from 'vitest'
import {
  assertWorkspaceSwitch,
  canRestoreDraft,
  createDraftStore,
  draftTabs,
  isBlankDraft,
  nextSavedDrafts,
  SEED_DRAFT,
} from './workspaceDrafts'

describe('createDraftStore', () => {
  it('isolates keystroke notifications per draft key without bumping routingVersion', () => {
    const store = createDraftStore()
    const onBotA = vi.fn()
    const onBotB = vi.fn()
    const onRouting = vi.fn()
    const onAny = vi.fn()

    const unsubA = store.subscribeKey('bot:a', onBotA)
    const unsubB = store.subscribeKey('bot:b', onBotB)
    const unsubRouting = store.subscribeRouting(onRouting)
    const unsubAny = store.subscribe(onAny)

    expect(store.get('bot:a')).toBe(SEED_DRAFT)
    expect(store.get('bot:b')).toBe(SEED_DRAFT)
    expect(store.getRoutingVersion()).toBe(0)
    expect(store.isDirty()).toBe(false)

    store.update('bot:a', { text: 'Hello' })
    expect(store.get('bot:a')).toEqual({ text: 'Hello' })
    expect(store.get('bot:b')).toBe(SEED_DRAFT)
    expect(onBotA).toHaveBeenCalledTimes(1)
    expect(onBotB).toHaveBeenCalledTimes(0)
    expect(onRouting).toHaveBeenCalledTimes(0)
    expect(store.getRoutingVersion()).toBe(0)
    expect(onAny).toHaveBeenCalledTimes(1)
    expect(store.isDirty()).toBe(true)

    const quote = { artifactId: crypto.randomUUID(), version: 1, kind: 'text' as const, text: 'Excerpt' }
    store.update('bot:a', { text: '', quote })
    expect(onRouting).toHaveBeenCalledTimes(0)
    expect(store.isDirty()).toBe(true)

    store.update('bot:a', { quote: undefined })
    expect(store.isDirty()).toBe(false)

    unsubA()
    unsubB()
    unsubRouting()
    unsubAny()
    store.update('bot:a', { text: 'After unsubscribe' })
    expect(onBotA).toHaveBeenCalledTimes(3)
    expect(onAny).toHaveBeenCalledTimes(3)
  })

  it('notifies routing subscribers only when factoryId, createdThreadId, or pendingStart.botId changes', () => {
    const store = createDraftStore()
    const onRouting = vi.fn()
    const unsub = store.subscribeRouting(onRouting)

    store.update('new:1', { text: 'Draft prompt' })
    expect(onRouting).toHaveBeenCalledTimes(0)
    expect(store.getRoutingVersion()).toBe(0)

    store.update('new:1', { factoryId: 'bot-1' })
    expect(onRouting).toHaveBeenCalledTimes(1)
    expect(store.getRoutingVersion()).toBe(1)

    // Updating text while factoryId stays identical does not bump routingVersion.
    store.update('new:1', { text: 'Draft prompt edited', factoryId: 'bot-1' })
    expect(onRouting).toHaveBeenCalledTimes(1)
    expect(store.getRoutingVersion()).toBe(1)

    store.update('new:1', {
      pendingStart: {
        requestId: 'req-1',
        botId: 'bot-2',
        message: 'Go',
        expectedWorkspaceId: 'ws-1',
        expectedOwnerId: 'owner-1',
      },
    })
    expect(onRouting).toHaveBeenCalledTimes(2)
    expect(store.getRoutingVersion()).toBe(2)

    store.update('new:1', { createdThreadId: 'thread-99' })
    expect(onRouting).toHaveBeenCalledTimes(3)
    expect(store.getRoutingVersion()).toBe(3)

    unsub()
  })

  it('enforces completedId guard against stale submission completions', () => {
    const store = createDraftStore({
      'bot:a': { text: 'First attempt', submissionId: 'sub-1' },
    })

    // Mismatched completedId is ignored.
    store.update('bot:a', { text: '', submissionId: undefined }, 'sub-0')
    expect(store.get('bot:a')).toEqual({ text: 'First attempt', submissionId: 'sub-1' })

    // Matching completedId clears cleanly.
    store.update('bot:a', { text: '', submissionId: undefined }, 'sub-1')
    expect(store.get('bot:a')).toEqual({ text: '', submissionId: undefined })
  })

  it('preserves workspace switch, sign-out, quote, attachment, and tab restoration invariants', () => {
    const quote = { artifactId: crypto.randomUUID(), version: 2, kind: 'text' as const, text: 'Line 10' }
    const store = createDraftStore({
      'new:1': { text: 'Ship PR', factoryId: 'bot-1' },
      'bot:a': { text: '', quote },
    })

    expect(draftTabs(store.getAll())).toEqual({
      'bot-1': { order: ['new:1'], closed: [] },
    })
    expect(() => assertWorkspaceSwitch(store.getAll())).not.toThrow()
    expect(canRestoreDraft(store.get('bot:a'))).toBe(true)
    expect(isBlankDraft('new:1', store.get('new:1'), 'bot-1')).toBe(false)
    expect(isBlankDraft('new:blank', { text: '', factoryId: 'bot-1' }, 'bot-1')).toBe(true)

    const saved = nextSavedDrafts({}, 'scopeA', store.getAll(), true)
    expect(saved).toEqual({ scopeA: store.getAll() })
    expect(nextSavedDrafts(saved, 'scopeA', store.getAll(), false)).toEqual({})

    // Adding an attachment blocks workspace switch and excludes the draft from restoration.
    store.update('bot:a', {
      attachments: [
        { localId: 'f1', name: 'notes.md', mediaType: 'text/markdown', size: 42, status: 'ready' },
      ],
    })
    expect(() => assertWorkspaceSwitch(store.getAll())).toThrow('workspaceDraftPending')
    expect(nextSavedDrafts({}, 'scopeA', store.getAll(), true)).toEqual({
      scopeA: { 'new:1': { text: 'Ship PR', factoryId: 'bot-1' } },
    })
  })
})
