import { createContext, useContext } from 'react'
import type { Account, Submission } from '@mikka/client'
import type { OpenView } from './controls'
import type { ArtifactListRow } from './workAreaModel'

export type QuoteTarget = { botId: string; add: (quote: NonNullable<Submission['quote']>) => void }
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
  quoteTarget?: QuoteTarget
  setQuoteTarget?: (target: QuoteTarget | undefined) => void
  closeDrawer?: () => void
  registerStop?: (fn?: () => void) => void
}

export const ConversationPaneContext = createContext<ConversationPaneContextValue>({
  selectedWorkerStepId: null,
  selectWorkerStep: () => {},
})

export function useConversationPane() {
  return useContext(ConversationPaneContext)
}
