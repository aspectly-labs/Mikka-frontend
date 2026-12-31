import { createContext, useContext } from 'react'
import type { Account } from '@mikka/client'
import type { OpenView } from './controls'
import type { ArtifactListRow } from './workAreaModel'

export type ConversationPaneContextValue = {
  account?: Account
  scope?: string
  workspaceId?: string
  threadId?: string
  open?: OpenView
  selectedWorkerStepId: string | null
  selectWorkerStep: (stepId: string | null) => void
  inspectorOpen?: boolean
  toggleInspector?: () => void
  openArtifact?: (artifact: ArtifactListRow) => void
  registerStop?: (fn?: () => void) => void
}

export const ConversationPaneContext = createContext<ConversationPaneContextValue>({
  selectedWorkerStepId: null,
  selectWorkerStep: () => {},
})

export function useConversationPane() {
  return useContext(ConversationPaneContext)
}
