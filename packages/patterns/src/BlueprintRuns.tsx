import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { BlueprintStage, BlueprintStageRun } from '@mikka/client'
import { Button, SectionTabs } from '@mikka/ui'
import {
  ArrowLeft,
  ArrowUpRight,
  Box,
  Code2,
  FileDiff,
  FileText,
  ListFilter,
  PanelRightClose,
  Search,
  ShieldCheck,
  UserCheck,
  Workflow,
} from 'lucide-react'
import { blueprintStageName } from './blueprintMeta'
import type { OpenView } from './controls'

export function BlueprintTransitionRow({
  fromLabel,
  toLabel,
  title,
  onSelect,
}: {
  fromLabel: string
  toLabel: string
  title?: string
  onSelect?: () => void
}) {
  const rowContent = (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-foreground">
      <span className="inline-flex shrink-0 items-center text-muted-foreground">
        <ArrowUpRight aria-hidden="true" />
      </span>
      <span className="truncate font-medium">{fromLabel}</span>
      <span className="text-muted-foreground">{' → '}</span>
      <span className="truncate font-medium">{toLabel}</span>
    </span>
  )
  return onSelect ? (
    <li>
      <Button variant="row" title={title} onClick={onSelect}>
        {rowContent}
      </Button>
    </li>
  ) : (
    <li title={title} className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-foreground">
      {rowContent}
    </li>
  )
}

function stageGlyph(stageId: string) {
  if (stageId === 'scope') return <Box aria-hidden="true" />
  if (stageId === 'research') return <Search aria-hidden="true" />
  if (stageId === 'triage') return <ListFilter aria-hidden="true" />
  if (stageId === 'spec') return <FileText aria-hidden="true" />
  if (stageId === 'implement') return <Code2 aria-hidden="true" />
  if (stageId === 'review') return <FileDiff aria-hidden="true" />
  if (stageId === 'handoff') return <UserCheck aria-hidden="true" />
  return <Workflow aria-hidden="true" />
}

export function BlueprintStageIcon({ stageId }: { stageId: string }) {
  const glyph = stageGlyph(stageId)
  if (stageId === 'triage')
    return <span className="inline-flex shrink-0 items-center text-status-working">{glyph}</span>
  if (stageId === 'spec' || stageId === 'handoff')
    return <span className="inline-flex shrink-0 items-center text-status-attention">{glyph}</span>
  if (stageId === 'implement')
    return <span className="inline-flex shrink-0 items-center text-diff-remove-fg">{glyph}</span>
  if (stageId === 'review')
    return <span className="inline-flex shrink-0 items-center text-diff-add-fg">{glyph}</span>
  return <span className="inline-flex shrink-0 items-center text-muted-foreground">{glyph}</span>
}

export function BlueprintStageBadge({ stageId }: { stageId: string }) {
  const glyph = stageGlyph(stageId)
  if (stageId === 'triage')
    return (
      <span
        data-slot="blueprint-stage-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-status-working/10 text-status-working"
      >
        {glyph}
      </span>
    )
  if (stageId === 'spec' || stageId === 'handoff')
    return (
      <span
        data-slot="blueprint-stage-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-status-attention"
      >
        {glyph}
      </span>
    )
  if (stageId === 'implement')
    return (
      <span
        data-slot="blueprint-stage-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-diff-remove-bg text-diff-remove-fg"
      >
        {glyph}
      </span>
    )
  if (stageId === 'review')
    return (
      <span
        data-slot="blueprint-stage-badge"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-diff-add-bg text-diff-add-fg"
      >
        {glyph}
      </span>
    )
  return (
    <span
      data-slot="blueprint-stage-badge"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
    >
      {glyph}
    </span>
  )
}

export function BlueprintStageRow({
  stage,
  onSelect,
}: {
  stage: BlueprintStage
  onSelect: (stageId: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <Button variant="row" onClick={() => onSelect(stage.id)}>
      <span className="inline-flex min-w-0 items-center gap-2 text-xs text-foreground">
        <BlueprintStageIcon stageId={stage.id} />
        <span className="truncate">{blueprintStageName(stage, t)}</span>
        {stage.gate && (
          <span className="inline-flex shrink-0 items-center text-status-attention">
            <ShieldCheck aria-hidden="true" />
          </span>
        )}
      </span>
    </Button>
  )
}

export function BlueprintDetailShell({
  slot,
  ariaLabel,
  backLabel,
  badge,
  title,
  onBack,
  onCollapse,
  tab,
  onTabChange,
  configContent,
  runsBadge,
  runsContent,
}: {
  slot: string
  ariaLabel: string
  backLabel: string
  badge: ReactNode
  title: string
  onBack: () => void
  onCollapse?: () => void
  tab: 'config' | 'runs'
  onTabChange: (next: 'config' | 'runs') => void
  configContent: ReactNode
  runsBadge: number
  runsContent: ReactNode
}) {
  const { t } = useTranslation('factory')
  return (
    <aside
      aria-label={ariaLabel}
      data-slot={slot}
      className="capy-scroll flex h-full flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Button>
        {onCollapse && (
          <Button
            variant="icon"
            aria-label={t('Hide details')}
            title={t('Hide details')}
            onClick={onCollapse}
          >
            <PanelRightClose aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="flex flex-col items-start gap-2 px-1.5">
        {badge}
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
      </div>
      <SectionTabs
        variant="pill"
        value={tab}
        onValueChange={(next) => onTabChange(next as 'config' | 'runs')}
        label={t('Config') + ' / ' + t('Threads')}
        items={[
          { value: 'config', label: t('Config'), content: configContent },
          { value: 'runs', label: t('Threads'), badge: runsBadge, content: runsContent },
        ]}
      />
    </aside>
  )
}

function RunStatus({ run }: { run: BlueprintStageRun }) {
  const { t } = useTranslation('factory')
  const badge = (kind: 'bad' | 'wait' | 'ok' | 'work', label: string) =>
    kind === 'bad' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-destructive">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-destructive" />
        <span>{label}</span>
      </span>
    ) : kind === 'wait' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-attention">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
        <span>{label}</span>
      </span>
    ) : kind === 'ok' ? (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-success">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-success" />
        <span>{label}</span>
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center gap-1 text-xs text-status-working">
        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-working" />
        <span>{label}</span>
      </span>
    )
  if (run.workStatus === 'blocked' || run.status === 'failed' || run.status === 'blocked')
    return badge('bad', run.status === 'failed' ? t('Failed') : t('Blocked'))
  if (run.workStatus === 'needs_you' || run.workStatus === 'waiting' || run.status === 'waiting')
    return badge('wait', t('Awaiting reply'))
  if (run.workStatus === 'done' || run.status === 'passed') return badge('ok', t('Passed'))
  return badge('work', run.status === 'pending' ? t('Pending') : t('In progress'))
}

export function BlueprintRunsList(p: {
  runs: readonly BlueprintStageRun[]
  stageNames: ReadonlyMap<string, string>
  showStage: boolean
  onOpenThread: OpenView
}) {
  const { t, i18n } = useTranslation('factory')
  if (!p.runs.length) return <p className="text-xs text-muted-foreground">{t('No threads yet')}</p>
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <div data-slot="blueprint-runs-list" className="flex flex-col divide-y rounded-xl border bg-card">
      {p.runs.map((run) => (
        <Button
          key={run.id}
          variant="row"
          onClick={() => void p.onOpenThread(run.threadId ? 'thread:' + run.threadId : 'tasks')}
        >
          <RunStatus run={run} />
          <span className="min-w-0 flex-1 truncate text-xs text-foreground">
            {run.title.trim() || run.id.slice(0, 8)}
          </span>
          {p.showStage && (
            <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
              {p.stageNames.get(run.stage) ?? run.stage}
            </span>
          )}
          <time dateTime={run.updatedAt} className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {fmt.format(new Date(run.updatedAt))}
          </time>
        </Button>
      ))}
    </div>
  )
}
