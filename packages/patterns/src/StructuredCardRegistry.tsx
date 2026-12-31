import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy, ExternalLink, FileText, GitPullRequest } from 'lucide-react'
import type {
  ArtifactRefCard,
  ClarifyChoiceCard,
  DiffSummaryCard,
  PlanApprovalCard,
  PluginMcpResultCard,
  PrCiStatusCard,
  StructuredCard,
} from '@mikka/client'
import { Button, Disclosure } from '@mikka/ui'
import { artifactDisplayKindLabel } from './artifactHelpers'
import { useConversationPane } from './conversationPaneContext'
import { getGenUiRuntime } from './genuiRuntime'
import { McpAppSandboxHost } from './McpAppSandboxHost'
import { SemanticPill } from './PlanningBadges'
import {
  UiSpecNodeView,
  createInitialCardInteractionState,
  type CardInteractionActions,
  type CardInteractionState,
} from './StructuredPrimitives'
import type { ToolCallItem } from './toolCallHelpers'
import { useCopyFeedback } from './useCopyFeedback'

function useCardInteractionState(): [CardInteractionState, CardInteractionActions] {
  const [state, setState] = useState<CardInteractionState>(createInitialCardInteractionState)
  const setSectionOpen = useCallback((nodeId: string, open: boolean) => {
    setState((prev) => ({ ...prev, openSections: { ...prev.openSections, [nodeId]: open } }))
  }, [])
  const setActiveTab = useCallback((nodeId: string, tabId: string) => {
    setState((prev) => ({ ...prev, activeTabs: { ...prev.activeTabs, [nodeId]: tabId } }))
  }, [])
  const setItemChecked = useCallback((itemKey: string, checked: boolean) => {
    setState((prev) => ({ ...prev, checkedItems: { ...prev.checkedItems, [itemKey]: checked } }))
  }, [])
  const actions = useMemo(
    () => ({ setSectionOpen, setActiveTab, setItemChecked }),
    [setSectionOpen, setActiveTab, setItemChecked],
  )
  return [state, actions]
}

export function StructuredCardShell({
  cardId,
  kind,
  title,
  badge,
  markdownSummary,
  children,
}: {
  cardId: string
  kind: StructuredCard['kind']
  title: string
  badge?: ReactNode
  markdownSummary?: string
  children: ReactNode
}) {
  const { t } = useTranslation('threads')
  const copyFeedback = useCopyFeedback()
  return (
    <section
      data-slot="structured-card"
      data-card-id={cardId}
      data-card-kind={kind}
      className="flex min-w-0 max-w-full flex-col gap-2.5 rounded-xl border bg-card p-3"
    >
      <header className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</h3>
          {badge}
        </div>
        {markdownSummary && (
          <div className="flex shrink-0 items-center gap-1">
            <span role="status" className="text-xs text-muted-foreground">
              {copyFeedback.statusText}
            </span>
            <Button
              variant="icon"
              aria-label={t('Copy content', { ns: 'inspector' })}
              title={t('Copy content', { ns: 'inspector' })}
              onClick={() => void copyFeedback.copy(markdownSummary)}
            >
              {copyFeedback.state === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            </Button>
          </div>
        )}
      </header>
      <div className="flex min-w-0 flex-col gap-2.5">{children}</div>
    </section>
  )
}

function PlanApprovalBody({
  card,
  state,
  actions,
}: {
  card: PlanApprovalCard
  state: CardInteractionState
  actions: CardInteractionActions
}) {
  return (
    <>
      {card.summary && (
        <p className="text-xs leading-5 text-muted-foreground wrap-anywhere">{card.summary}</p>
      )}
      {card.sections?.map((sec, idx) => {
        const key = 'plan-sec-' + idx
        return (
          <div key={key} className="rounded-lg border bg-background p-2">
            <Disclosure
              open={state.openSections[key] ?? idx === 0}
              onOpenChange={(next) => actions.setSectionOpen(key, next)}
              trigger={<span className="truncate font-medium text-foreground">{sec.heading}</span>}
            >
              <p className="pt-1.5 text-xs leading-5 text-foreground wrap-anywhere">{sec.body}</p>
            </Disclosure>
          </div>
        )
      })}
      {!!card.criteria?.length && (
        <ul className="flex flex-col gap-1 text-xs text-foreground">
          {card.criteria.map((criterion, idx) => (
            <li key={idx} className="flex items-start gap-1.5">
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
              <span className="min-w-0 wrap-anywhere">{criterion}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function ClarifyChoiceBody({ card }: { card: ClarifyChoiceCard }) {
  const { t } = useTranslation('threads')
  const selected = new Set(
    Array.isArray(card.selectedAnswer)
      ? card.selectedAnswer
      : card.selectedAnswer
        ? [card.selectedAnswer]
        : [],
  )
  return (
    <ul className="flex min-w-0 flex-col gap-1.5">
      {card.options.map((opt) => {
        const picked = selected.has(opt.id) || selected.has(opt.label)
        return (
          <li
            key={opt.id}
            data-selected={picked ? 'true' : 'false'}
            className="flex min-w-0 flex-col gap-0.5 rounded-lg border bg-background px-3 py-2 text-xs"
          >
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="font-medium text-foreground wrap-anywhere">{opt.label}</span>
              <div className="flex shrink-0 items-center gap-1">
                {opt.recommended && <SemanticPill label={t('Recommended')} tone="working" />}
                {picked && <SemanticPill label={t('Done')} tone="success" />}
              </div>
            </div>
            {opt.description && <p className="text-muted-foreground wrap-anywhere">{opt.description}</p>}
          </li>
        )
      })}
    </ul>
  )
}

function DiffSummaryBody({ card }: { card: DiffSummaryCard }) {
  const { t } = useTranslation('threads')
  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 tabular-nums">
        <span className="font-medium text-foreground">
          {t('{{count, number}} files', { count: card.fileCount })}
        </span>
        {card.additions !== undefined && <span className="text-diff-add-fg">+{card.additions}</span>}
        {card.deletions !== undefined && <span className="text-diff-remove-fg">-{card.deletions}</span>}
      </div>
      <ul className="flex min-w-0 flex-col gap-1 font-mono text-muted-foreground">
        {card.files.map((file) => (
          <li key={file} className="truncate">
            {file}
          </li>
        ))}
      </ul>
    </div>
  )
}

function PrCiStatusBody({ card }: { card: PrCiStatusCard }) {
  const { t } = useTranslation('threads')
  return (
    <div className="flex min-w-0 flex-col gap-2 text-xs">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <a
          href={card.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground hover:underline"
        >
          <GitPullRequest aria-hidden="true" />
          <span className="truncate">{card.title || t('Open on GitHub', { ns: 'inspector' })}</span>
          <ExternalLink aria-hidden="true" />
        </a>
        {card.branch && (
          <code className="truncate rounded bg-muted px-1.5 py-0.5 text-foreground">{card.branch}</code>
        )}
      </div>
      {(card.additions !== undefined || card.deletions !== undefined || card.checks) && (
        <div className="flex flex-wrap items-center gap-2 tabular-nums text-muted-foreground">
          {card.additions !== undefined && <span className="text-diff-add-fg">+{card.additions}</span>}
          {card.deletions !== undefined && <span className="text-diff-remove-fg">-{card.deletions}</span>}
          {card.checks && (
            <>
              <SemanticPill
                label={`${t('Passed', { ns: 'inspector' })} ${card.checks.passed}`}
                tone="success"
              />
              {card.checks.failed > 0 && (
                <SemanticPill
                  label={`${t('Failed', { ns: 'shell' })} ${card.checks.failed}`}
                  tone="destructive"
                />
              )}
              {card.checks.pending > 0 && (
                <SemanticPill
                  label={`${t('Pending', { ns: 'factory' })} ${card.checks.pending}`}
                  tone="working"
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function ArtifactRefBody({ card }: { card: ArtifactRefCard }) {
  const { t } = useTranslation('threads')
  const { openArtifact } = useConversationPane()
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <FileText aria-hidden="true" />
        <span className="min-w-0 truncate font-medium text-foreground">{card.title}</span>
        <SemanticPill label={artifactDisplayKindLabel(card.title, card.artifactKind)} tone="neutral" />
        {card.artifactVersion && (
          <span className="tabular-nums text-muted-foreground">v{card.artifactVersion}</span>
        )}
      </div>
      {openArtifact && (
        <Button
          variant="outline"
          onClick={() =>
            openArtifact({
              id: card.artifactId,
              title: card.title,
              kind: card.artifactKind,
              latestVersion: card.artifactVersion ?? 1,
            })
          }
        >
          {t('Open', { ns: 'shell' })}
        </Button>
      )}
    </div>
  )
}

function PluginMcpBody({
  card,
  state,
  actions,
  allowInteractive,
}: {
  card: PluginMcpResultCard
  state: CardInteractionState
  actions: CardInteractionActions
  allowInteractive: boolean
}) {
  return (
    <>
      {card.summary && <p className="text-xs leading-5 text-foreground wrap-anywhere">{card.summary}</p>}
      {card.structuredSpec?.map((node) => (
        <UiSpecNodeView key={node.id} node={node} state={state} actions={actions} />
      ))}
      {card.mcpApp && (
        <McpAppSandboxHost
          app={card.mcpApp}
          title={card.toolName}
          allowInteractive={allowInteractive}
          fallbackText={card.summary}
        />
      )}
    </>
  )
}

function cardHeaderMeta(
  card: StructuredCard,
  t: ReturnType<typeof useTranslation<'threads'>>['t'],
): { title: string; badge?: ReactNode } {
  const nsF = { ns: 'factory' } as const
  const nsI = { ns: 'inspector' } as const
  const nsS = { ns: 'shell' } as const
  switch (card.kind) {
    case 'plan_approval': {
      const tone =
        card.status === 'approved'
          ? 'success'
          : card.status === 'changes_requested'
            ? 'attention'
            : card.status === 'superseded'
              ? 'muted'
              : 'working'
      const label =
        card.status === 'approved'
          ? t('Approved', nsF)
          : card.status === 'changes_requested'
            ? t('Changes requested', nsF)
            : card.status === 'superseded'
              ? t('Superseded')
              : t('Pending', nsF)
      return { title: card.title, badge: <SemanticPill label={label} tone={tone} /> }
    }
    case 'clarify_choice':
      return { title: card.question, badge: <SemanticPill label={t('Clarification')} tone="attention" /> }
    case 'diff_summary': {
      const label =
        card.state === 'ready'
          ? t('Ready', nsI)
          : card.state === 'tooLarge'
            ? t('Preview limit exceeded')
            : t('Done')
      return { title: t('Changes', nsF), badge: <SemanticPill label={label} tone="neutral" /> }
    }
    case 'pr_ci_status': {
      const tone = card.state === 'merged' ? 'success' : card.state === 'closed' ? 'destructive' : 'working'
      const label =
        card.state === 'merged'
          ? t('Merged', nsS)
          : card.state === 'draft'
            ? t('Draft', nsS)
            : card.state === 'closed'
              ? t('Closed', nsS)
              : t('Open', nsI)
      return {
        title: card.title || t('Pull request', nsF),
        badge: <SemanticPill label={label} tone={tone} />,
      }
    }
    case 'artifact_ref':
      return {
        title: card.title,
        badge: <SemanticPill label={t('Artifacts', nsI)} tone="neutral" />,
      }
    case 'plugin_mcp_result': {
      const tone = card.status === 'error' ? 'destructive' : card.status === 'running' ? 'working' : 'success'
      const label =
        card.status === 'error' ? t('Error') : card.status === 'running' ? t('Running', nsI) : t('Done')
      return { title: card.toolName, badge: <SemanticPill label={label} tone={tone} /> }
    }
    case 'ui_spec':
      return { title: card.title || t('Plan', nsF) }
  }
}

export function StructuredCardView({
  card,
  allowInteractive = true,
}: {
  card: StructuredCard
  allowInteractive?: boolean
}) {
  const { t } = useTranslation('threads')
  const [state, actions] = useCardInteractionState()
  const markdownSummary = useMemo(() => getGenUiRuntime().serializeCardToMarkdown(card), [card])
  const header = cardHeaderMeta(card, t)

  return (
    <StructuredCardShell
      cardId={card.id}
      kind={card.kind}
      title={header.title}
      badge={header.badge}
      markdownSummary={markdownSummary}
    >
      {card.kind === 'plan_approval' && <PlanApprovalBody card={card} state={state} actions={actions} />}
      {card.kind === 'clarify_choice' && <ClarifyChoiceBody card={card} />}
      {card.kind === 'diff_summary' && <DiffSummaryBody card={card} />}
      {card.kind === 'pr_ci_status' && <PrCiStatusBody card={card} />}
      {card.kind === 'artifact_ref' && <ArtifactRefBody card={card} />}
      {card.kind === 'plugin_mcp_result' && (
        <PluginMcpBody card={card} state={state} actions={actions} allowInteractive={allowInteractive} />
      )}
      {card.kind === 'ui_spec' &&
        card.nodes.map((node) => (
          <UiSpecNodeView key={node.id} node={node} state={state} actions={actions} />
        ))}
    </StructuredCardShell>
  )
}

export function StructuredCardEntry({
  card,
  toolCall,
  allowInteractive = true,
}: {
  card?: unknown
  toolCall?: ToolCallItem
  allowInteractive?: boolean
}) {
  const rt = getGenUiRuntime()
  const resolved = useMemo(() => {
    if (card !== undefined) return rt.parseStructuredCard(card)
    if (toolCall) return rt.extractStructuredCardFromTool(toolCall)
    return null
  }, [rt, card, toolCall])

  if (!resolved) return null
  return <StructuredCardView key={resolved.id} card={resolved} allowInteractive={allowInteractive} />
}

export default StructuredCardEntry
