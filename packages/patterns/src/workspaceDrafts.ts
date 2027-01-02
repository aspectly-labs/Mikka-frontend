import { createContext, useEffect, useState } from 'react'
import { ApiError } from '@mikka/client'
import type { Draft } from './Composer'
import { isDraft } from './workspaceRoutes'

export type Drafts = Record<string, Draft>
export type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>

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

// Only a successful, intentional switch can carry drafts across the temporary null account.
export const WorkspaceSwitch = createContext<((sameAccount: boolean) => void) | null>(null)

export function useWorkspaceDrafts(restored: Drafts | undefined, otherDrafts: boolean) {
  const [drafts, setDrafts] = useState<Drafts>(restored ?? {})
  const dirty =
    otherDrafts || Object.values(drafts).some((draft) => draft.text || needsCurrentWorkspace(draft))
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return { drafts, setDrafts }
}
