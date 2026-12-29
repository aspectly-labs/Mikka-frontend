import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import type { Chat, Message } from '@mikka/client'
import { Button } from '@mikka/ui'
import { useConversationPane } from './ConversationPanes'
import { ArtifactSummaryRows } from './InspectorFilesTab'
import { Notice, type OpenView } from './controls'
import { projectBotDispatchedWork, type BotDispatchedWork } from './FactoryProjection'
import { AgentBrandMark, harnessBrand } from './ProviderMark'
import { SemanticPill } from './PlanningBadges'

function DispatchedWorkCard({ work, open }: { work: BotDispatchedWork; open?: OpenView }) {
  const { t } = useTranslation('factory')
  const jump = useMutation({
    mutationFn: (nav: OpenView) => nav({ runId: work.runId }),
  })
  const actionLabel = t('Open thread')
  return (
    <div className="flex flex-col gap-1">
      <section
        aria-label={t('Dispatched thread')}
        data-slot="bot-dispatched-work"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-xs"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {work.harness && <AgentBrandMark brand={harnessBrand(work.harness)} />}
          <span className="font-medium text-foreground wrap-anywhere">{work.title}</span>
          <SemanticPill slot="bot-dispatched-status" label={work.statusLabel} tone={work.statusTone} />
        </div>
        {open && (
          <Button variant="outline" disabled={jump.isPending} onClick={() => jump.mutate(open)}>
            <span>{actionLabel}</span>
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </section>
      <Notice error={jump.error} retry={open ? () => jump.mutate(open) : undefined} />
    </div>
  )
}

export function BotReplyAttachments({ item, chat, open }: { item: Message; chat: Chat; open?: OpenView }) {
  const { openArtifact } = useConversationPane()
  const work = projectBotDispatchedWork(item, chat.sources)
  const documents = [...new Set(item.artifacts)].flatMap((id) => {
    const doc = chat.artifacts[id]
    return doc?.id === id ? [doc] : []
  })
  return (
    <>
      {work.map((entry) => (
        <DispatchedWorkCard key={entry.runId} work={entry} open={open} />
      ))}
      {openArtifact && documents.length > 0 && (
        <ArtifactSummaryRows
          items={documents}
          slot="bot-reply-documents"
          onSelect={(id) => openArtifact(chat.artifacts[id])}
        />
      )}
    </>
  )
}
