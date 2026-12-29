import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { BlueprintStage, BlueprintStageRun } from '@mikka/client'
import { Button, SectionTabs } from '@mikka/ui'
import {
  ArrowLeft,
  FileDiff,
  FileText,
  ListFilter,
  Search,
  ShieldCheck,
  Workflow,
  Wrench,
} from 'lucide-react'
import { blueprintStageName } from './blueprintMeta'
import type { OpenView } from './controls'

export function BlueprintStageIcon({ stageId }: { stageId: string }) {
  if (stageId === 'research') return <Search aria-hidden="true" />
  if (stageId === 'triage') return <ListFilter aria-hidden="true" />
  if (stageId === 'spec') return <FileText aria-hidden="true" />
  if (stageId === 'implement') return <Wrench aria-hidden="true" />
  if (stageId === 'review') return <FileDiff aria-hidden="true" />
  if (stageId === 'handoff') return <ShieldCheck aria-hidden="true" />
  return <Workflow aria-hidden="true" />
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
  title,
  onBack,
  tab,
  onTabChange,
  configContent,
  runsBadge,
  runsContent,
}: {
  slot: string
  ariaLabel: string
  backLabel: string
  title: string
  onBack: () => void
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
      className="capy-scroll flex h-full flex-col gap-3 border-l bg-sidebar p-4"
    >
      <div className="flex flex-col items-start gap-1">
        <Button variant="ghost" onClick={onBack}>
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Button>
        <h2 className="px-2 text-base font-semibold text-foreground">{title}</h2>
      </div>
      <SectionTabs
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
