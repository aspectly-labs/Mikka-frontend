import { createContext, useContext } from 'react'
import type { OpenView } from './controls'
import type { ArtifactListRow } from './workAreaModel'

export type ConversationPaneContextValue = {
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
