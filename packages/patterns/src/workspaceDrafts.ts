import { createContext, useEffect, useState } from 'react'
import type { Draft } from './Composer'
import { isDraft } from './workspaceRoutes'

export type Drafts = Record<string, Draft>
export type SetDrafts = React.Dispatch<React.SetStateAction<Drafts>>

export function needsCurrentWorkspace(draft: Draft) {
  return !!(draft.image || draft.attachments?.length || draft.pendingStart || draft.submissionId)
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
