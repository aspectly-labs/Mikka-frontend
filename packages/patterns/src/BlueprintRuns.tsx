import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { BlueprintStage, BlueprintStageRun, FactoryWorker } from '@mikka/client'
import { Button, SectionTabs, SegmentedControl } from '@mikka/ui'
import { ArrowLeft, Box, PanelRightClose, ShieldCheck, UserCheck, Workflow } from 'lucide-react'
import { WorkerMark } from './WorkerMark'
import { workStatusLabels } from './SidebarHeader'
import { blueprintStageName } from './blueprintMeta'
import type { OpenView } from './controls'

type StageGlyph = {
  stageId: string
  worker?: FactoryWorker
  working?: boolean
  large?: boolean
}

export function BlueprintStageIcon({ stageId, worker, working, large }: StageGlyph) {
  if (stageId === 'scope') return <Box aria-hidden="true" />
  if (stageId === 'handoff')
    return (
      <span className="inline-flex text-status-attention">
        <UserCheck aria-hidden="true" />
      </span>
    )
  if (!worker && !['triage', 'spec', 'implement', 'review'].includes(stageId))
    return <Workflow aria-hidden="true" />
  return <WorkerMark worker={worker} role={stageId} working={working} size={large ? 'lg' : 'sm'} />
}

export function BlueprintStageBadge(props: StageGlyph) {
  return (
    <span
      data-slot="blueprint-stage-badge"
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted"
    >
      <BlueprintStageIcon stageId={props.stageId} worker={props.worker} working={props.working} large />
    </span>
  )
}

export function BlueprintStageRow({
  stage,
  worker,
  working,
  onSelect,
}: {
  stage: BlueprintStage
  worker?: FactoryWorker
  working?: boolean
  onSelect: (stageId: string) => void
}) {
  const { t } = useTranslation('factory')
  return (
    <Button variant="row" onClick={() => onSelect(stage.id)}>
      <span className="inline-flex min-w-0 items-center gap-2 text-xs text-foreground">
        <BlueprintStageIcon stageId={stage.id} worker={worker} working={working} />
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

export function BlueprintRunsList(p: {
  runs: readonly BlueprintStageRun[]
  stageNames: ReadonlyMap<string, string>
  workers: FactoryWorker[]
  showStage: boolean
  transition?: boolean
  onOpenThread: OpenView
}) {
  const { t, i18n } = useTranslation('factory')
  const fmt = new Intl.DateTimeFormat(i18n.language, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const status = workStatusLabels()
  const date = (value: string) => fmt.format(new Date(value))
  return (
    <div data-slot="blueprint-runs-list" className="flex flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">
        {p.transition ? t('Recent threads on this route') : t('Recent threads')}
      </h3>
      {!p.runs.length && (
        <p className="text-xs text-muted-foreground">
          {p.transition
            ? t('No recent thread took this route')
            : p.showStage
              ? t('No threads yet')
              : t('No recent threads in this stage')}
        </p>
      )}
      {p.runs.map((run) => {
        const target = run.homeBotId ? 'bot:' + run.homeBotId : run.threadId && 'thread:' + run.threadId
        const worker = run.workerId ? p.workers.find((w) => w.id === run.workerId) : undefined
        const label =
          run.status === 'failed'
            ? t('Failed')
            : run.status === 'cancelled' || run.status === 'revoked'
              ? t('Cancelled')
              : status[run.workStatus]
        const row = (
          <>
            {run.workerId && (
              <WorkerMark role={run.workerId} worker={worker} working={run.workStatus === 'working'} />
            )}
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1 text-xs">
              <span className="w-full truncate text-left font-medium text-foreground" dir="auto">
                {run.title.trim() || t('Thread')}
              </span>
              <span className="flex w-full flex-wrap items-center gap-1 text-muted-foreground">
                {p.showStage && <span>{(p.stageNames.get(run.stage) ?? run.stage) + ' · '}</span>}
                <span data-state={run.workStatus}>{label}</span>
                <time dateTime={run.updatedAt} className="ml-auto shrink-0 tabular-nums">
                  {date(run.updatedAt)}
                </time>
              </span>
              {!target && <span className="text-muted-foreground">{t('No thread link available')}</span>}
            </span>
          </>
        )
        return target ? (
          <Button
            key={run.id}
            variant="row"
            data-thread-view={target}
            onClick={() => void p.onOpenThread(target)}
          >
            {row}
          </Button>
        ) : (
          <div className="flex items-center gap-3 px-2.5" key={run.id}>
            {row}
          </div>
        )
      })}
    </div>
  )
}

export function StageThreadsTab({
  workers,
  stageTitle,
  runs,
  stageNames,
  showAll,
  onShowAllChange,
  onOpenThread,
}: {
  stageTitle: string
  workers: FactoryWorker[]
  runs: readonly BlueprintStageRun[]
  stageNames: ReadonlyMap<string, string>
  showAll: boolean
  onShowAllChange: (all: boolean) => void
  onOpenThread: OpenView
}) {
  const { t } = useTranslation('factory')
  return (
    <div data-slot="blueprint-stage-executions" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground">{stageTitle}</span>
        <SegmentedControl
          label={t('Threads')}
          value={showAll ? 'all' : 'stage'}
          onValueChange={(v) => onShowAllChange(v === 'all')}
          options={[
            { value: 'stage', label: t('Selected stage') },
            { value: 'all', label: t('All stages') },
          ]}
        />
      </div>
      <BlueprintRunsList
        workers={workers}
        runs={runs}
        stageNames={stageNames}
        showStage={showAll}
        onOpenThread={onOpenThread}
      />
    </div>
  )
}
