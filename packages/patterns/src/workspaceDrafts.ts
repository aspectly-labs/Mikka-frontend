import { createContext, useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError } from '@mikka/client'
import type { Draft } from './Composer'
import { isDraft } from './workspaceRoutes'

export type Drafts = Record<string, Draft>
export const SEED_DRAFT: Draft = { text: '' }

export type DraftStore = {
  getAll(): Drafts
  get(key: string): Draft
  update(key: string, patch: Partial<Draft>, completedId?: string): void
  subscribe(listener: () => void): () => void
  subscribeKey(key: string, listener: () => void): () => void
  subscribeRouting(listener: () => void): () => void
  getRoutingVersion(): number
  isDirty(): boolean
}

function hasUploadOrSend(draft: Draft) {
  return !!(draft.image || draft.attachments?.length || draft.pendingStart || draft.submissionId)
}

export function needsCurrentWorkspace(draft: Draft) {
  return !!draft.quote || hasUploadOrSend(draft)
}

export function assertWorkspaceSwitch(drafts: Drafts) {
  if (Object.values(drafts).some(hasUploadOrSend)) throw new ApiError(409, 'workspaceDraftPending')
}

// An intentional switch can keep a selection in the source workspace's in-memory draft.
export function canRestoreDraft(draft: Draft) {
  return (!!draft.text || !!draft.quote) && !hasUploadOrSend(draft)
}

export function isBlankDraft(view: string, draft: Draft | undefined, factoryId?: string) {
  return (
    isDraft(view) &&
    (draft?.factoryId ?? null) === (factoryId ?? null) &&
    !draft?.text &&
    (!draft || !needsCurrentWorkspace(draft))
  )
}

export function nextSavedDrafts(
  previous: Record<string, Drafts>,
  scope: string,
  drafts: Drafts,
  sameAccount: boolean,
) {
  if (!sameAccount) return {}
  const next = { ...previous }
  const keep = Object.entries(drafts).filter(([, draft]) => canRestoreDraft(draft))
  if (keep.length) next[scope] = Object.fromEntries(keep)
  else delete next[scope]
  return next
}

export function draftTabs(drafts: Drafts) {
  const groups: Record<string, { order: string[]; closed: string[] }> = {}
  for (const [key, draft] of Object.entries(drafts)) {
    if (!isDraft(key) || !draft.text) continue
    const group = (groups[draft.factoryId ?? 'home'] ??= { order: [], closed: [] })
    group.order.push(key)
  }
  return groups
}

export function createDraftStore(initial?: Drafts): DraftStore {
  let state: Drafts = initial ? { ...initial } : {}
  let routingVersion = 0
  const listeners = new Set<() => void>()
  const keyListeners = new Map<string, Set<() => void>>()
  const routingListeners = new Set<() => void>()

  const getAll = () => state
  const get = (key: string) => state[key] ?? SEED_DRAFT
  const getRoutingVersion = () => routingVersion
  const isDirty = () => Object.values(state).some((draft) => draft.text || needsCurrentWorkspace(draft))

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const subscribeKey = (key: string, listener: () => void) => {
    let set = keyListeners.get(key)
    if (!set) {
      set = new Set()
      keyListeners.set(key, set)
    }
    set.add(listener)
    return () => {
      set.delete(listener)
      if (!set.size) keyListeners.delete(key)
    }
  }

  const subscribeRouting = (listener: () => void) => {
    routingListeners.add(listener)
    return () => {
      routingListeners.delete(listener)
    }
  }

  const update = (key: string, patch: Partial<Draft>, completedId?: string) => {
    const current = state[key] ?? SEED_DRAFT
    if (completedId && current.submissionId !== completedId) return
    const next: Draft = { ...current, ...patch }
    const routingChanged =
      current.factoryId !== next.factoryId ||
      current.createdThreadId !== next.createdThreadId ||
      current.pendingStart?.botId !== next.pendingStart?.botId
    state = { ...state, [key]: next }
    if (routingChanged) {
      routingVersion += 1
      for (const listener of routingListeners) listener()
    }
    const perKey = keyListeners.get(key)
    if (perKey) for (const listener of perKey) listener()
    for (const listener of listeners) listener()
  }

  return {
    getAll,
    get,
    update,
    subscribe,
    subscribeKey,
    subscribeRouting,
    getRoutingVersion,
    isDirty,
  }
}

export function useDraft(store: DraftStore, key: string): Draft {
  const subscribe = useCallback((listener: () => void) => store.subscribeKey(key, listener), [store, key])
  return useSyncExternalStore(subscribe, () => store.get(key))
}

export function useDrafts(store: DraftStore): Drafts {
  return useSyncExternalStore(store.subscribe, store.getAll)
}

export function useDraftRoutingVersion(store: DraftStore): number {
  return useSyncExternalStore(store.subscribeRouting, store.getRoutingVersion)
}

export function useDraftTabTitlesKey(store: DraftStore, tabs: string[]): string {
  const draftKeys = tabs.filter(isDraft)
  const keySignature = draftKeys.join('\0')
  const subscribe = useCallback(
    (listener: () => void) => {
      const keys = keySignature ? keySignature.split('\0') : []
      if (!keys.length) return () => {}
      const unsubs = keys.map((k) => store.subscribeKey(k, listener))
      return () => {
        for (const unsub of unsubs) unsub()
      }
    },
    [store, keySignature],
  )
  return useSyncExternalStore(subscribe, () => {
    if (!draftKeys.length) return ''
    const all = store.getAll()
    return draftKeys.map((id) => all[id]?.text.trim().slice(0, 60) ?? '').join('\0')
  })
}

// Only a successful, intentional switch can carry drafts across the temporary null account.
export const WorkspaceSwitch = createContext<((sameAccount: boolean) => void) | null>(null)

export function useWorkspaceDraftStore(restored: Drafts | undefined, otherDrafts: boolean): DraftStore {
  const [store] = useState(() => createDraftStore(restored))
  useEffect(() => {
    let active = false
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    const sync = () => {
      const dirty = otherDrafts || store.isDirty()
      if (dirty === active) return
      active = dirty
      if (dirty) window.addEventListener('beforeunload', warn)
      else window.removeEventListener('beforeunload', warn)
    }
    sync()
    const unsub = store.subscribe(sync)
    return () => {
      unsub()
      if (active) window.removeEventListener('beforeunload', warn)
    }
  }, [store, otherDrafts])
  return store
}
