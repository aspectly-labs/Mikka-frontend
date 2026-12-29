import { ArrowLeft, ArrowRight, ArrowUpRight, PanelRightClose } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@mikka/ui'
import type { BlueprintStageRun, FactoryWorker } from '@mikka/client'
import { BlueprintRunsList } from './BlueprintRuns'
import { WorkerMark } from './WorkerMark'
import { blueprintGateLabel, resolveStageWorker } from './blueprintMeta'
import type { OpenView } from './controls'
import type { BlueprintPosition, BlueprintSelection } from './BlueprintLayout'
import type { BlueprintLayout, BlueprintRoute } from './blueprintMeta'

export type BlueprintNavigation = {
  layout: BlueprintLayout
  selection: BlueprintSelection
  stageNames: ReadonlyMap<string, string>
  onCollapse?: () => void
  onSelect: (selection: BlueprintSelection) => void
}

function useRouteInfo(p: BlueprintNavigation) {
  const { t } = useTranslation('factory')
  function label(id: string): string {
    if (id === 'start') return t('Start')
    if (id === 'completed') return t('Completed')
    if (id.startsWith('start:')) return t('Start of {{name}}', { name: label(id.slice(6)) })
    const scope = p.layout.scopeById.get(id)
    return scope?.name === 'Work' ? t('Work') : (scope?.name ?? p.stageNames.get(id) ?? id)
  }
  function reason(route: BlueprintRoute) {
    if (route.condition) return t(route.condition.when as never) as string
    const target = label(route.targetId)
    return route.scopeId
      ? t('When {{name}} starts, enter {{target}}.', { name: label(route.scopeId), target })
      : t('Enter {{name}} when this flow starts.', { name: target })
  }
  const origin: BlueprintPosition =
    p.selection.kind === 'transition' ? (p.selection.origin ?? { kind: 'overview' }) : p.selection
  return { label, reason, origin }
}

export function TransitionList({
  p,
  routes,
  slot,
  current,
}: {
  p: BlueprintNavigation
  routes: BlueprintRoute[]
  slot: string
  current?: BlueprintRoute
}) {
  const { t } = useTranslation('factory')
  const { label, reason, origin } = useRouteInfo(p)
  const numbered = current || p.selection.kind === 'stage'
  return (
    <div className="flex flex-col gap-1">
      {!current && (
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transitions')}</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{routes.length}</span>
        </div>
      )}
      <ol data-slot={slot} className="flex flex-col gap-0.5">
        {routes.map((route) => (
          <li key={route.id}>
            <Button
              variant="row"
              data-route-id={route.id}
              title={reason(route)}
              aria-current={current?.id === route.id ? 'true' : undefined}
              onClick={() => p.onSelect({ kind: 'transition', routeId: route.id, origin })}
            >
              <span className="flex w-full min-w-0 flex-col items-start gap-1 py-0.5 text-left text-xs">
                <span className="inline-flex w-full min-w-0 items-center gap-1.5">
                  {numbered ? (
                    <span className="shrink-0 font-mono text-muted-foreground">{route.index + 1}</span>
                  ) : (
                    <span className="inline-flex text-muted-foreground">
                      <ArrowUpRight aria-hidden="true" />
                    </span>
                  )}
                  <span className="truncate font-medium">{label(route.sourceId)}</span>
                  <span className="text-muted-foreground">{' → '}</span>
                  <span className="truncate font-medium">{label(route.targetId)}</span>
                  {current?.id === route.id && (
                    <span className="ml-auto text-status-working">{t('Viewing')}</span>
                  )}
                </span>
                <span className="whitespace-normal text-muted-foreground wrap-anywhere">{reason(route)}</span>
              </span>
            </Button>
          </li>
        ))}
      </ol>
    </div>
  )
}

function TransitionConditions({ route }: { route: BlueprintRoute }) {
  const { t } = useTranslation('factory')
  const rule = route.condition?.rule
  if (!rule) return null
  const names: Record<string, string> = {
    answer: t('Answer'),
    deliverable: t('Deliverable'),
    pull_request: t('Pull request'),
    detect: t('Determine during work'),
  }
  const outcomes = (ids: string[]) => ids.map((id) => names[id] ?? id).join(' / ')
  const conditions = [
    rule.outcomeIn && t('Result is {{kind}}', { kind: outcomes(rule.outcomeIn) }),
    rule.outcomeNotIn && t('Result excludes {{kind}}', { kind: outcomes(rule.outcomeNotIn) }),
    rule.directAnswer !== undefined && (rule.directAnswer ? t('Direct answer') : t('Requires execution')),
    rule.directDelivery !== undefined && (rule.directDelivery ? t('Direct delivery') : t('Requires handoff')),
    rule.needsSpec !== undefined && (rule.needsSpec ? t('Plan required') : t('No plan required')),
    rule.reviewed !== undefined && (rule.reviewed ? t('Previously reviewed') : t('Awaiting first review')),
    rule.repair !== undefined && (rule.repair ? t('Changes requested') : t('No changes requested')),
  ].filter(Boolean)
  return (
    <ul data-slot="blueprint-conditions" className="flex flex-wrap gap-1">
      {conditions.map((text) => (
        <li key={String(text)} className="rounded-md bg-muted px-2 py-1 text-xs">
          {text}
        </li>
      ))}
    </ul>
  )
}

type RouteContext = BlueprintNavigation & {
  workers: FactoryWorker[]
  recentRuns: BlueprintStageRun[]
  onOpenThread: OpenView
}

export function BlueprintTransitionDetail({ p, route }: { p: RouteContext; route: BlueprintRoute }) {
  const { t } = useTranslation('factory')
  const { label, reason, origin } = useRouteInfo(p)
  const siblings = p.layout.routes.filter((item) => item.sourceId === route.sourceId)
  function endpoint(id: string) {
    const target = id.startsWith('start:') ? id.slice(6) : id
    const next: BlueprintPosition | null = p.layout.scopeById.has(target)
      ? { kind: 'scope', scopeId: target }
      : p.layout.stageById.has(target)
        ? { kind: 'stage', stageId: target }
        : null
    if (!next) return <span className="text-sm font-medium">{label(id)}</span>
    const stage = p.layout.stageById.get(target)
    const worker = stage && resolveStageWorker(stage, p.workers)
    return (
      <>
        <Button variant="outline" onClick={() => p.onSelect(next)}>
          {label(id)}
          <ArrowUpRight aria-hidden="true" />
        </Button>
        {worker && (
          <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-muted-foreground">
            <WorkerMark worker={worker} size="sm" />
            <span className="truncate">{worker.name}</span>
          </span>
        )}
        {stage?.gate && (
          <span className="text-xs text-status-attention">
            {blueprintGateLabel(p.layout.gateById.get(stage.gate), stage.gate, t)}
          </span>
        )}
      </>
    )
  }
  return (
    <aside
      aria-label={t('Transition details')}
      data-slot="blueprint-transition-details"
      className="capy-scroll flex h-full flex-col gap-4 rounded-xl border bg-card p-4 shadow-sm"
    >
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={() => p.onSelect(origin)}>
          <ArrowLeft aria-hidden="true" />
          {origin.kind === 'overview'
            ? t('Overview')
            : label(origin.kind === 'scope' ? origin.scopeId : origin.stageId)}
        </Button>
        {p.onCollapse && (
          <Button variant="icon" aria-label={t('Hide details')} onClick={p.onCollapse}>
            <PanelRightClose aria-hidden="true" />
          </Button>
        )}
      </div>
      <h2 className="text-base font-semibold wrap-anywhere">
        {label(route.sourceId) + ' → ' + label(route.targetId)}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="text-xs text-muted-foreground">{t('From')}</span>
          {endpoint(route.sourceId)}
        </div>
        <span className="inline-flex text-muted-foreground">
          <ArrowRight aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-col items-start gap-1">
          <span className="text-xs text-muted-foreground">{t('To')}</span>
          {endpoint(route.targetId)}
        </div>
      </div>
      <section className="flex flex-col gap-1.5 border-t pt-3">
        <h3 className="text-xs font-medium text-muted-foreground">{t('Transition rule')}</h3>
        {route.index > 0 && !route.condition?.rule && (
          <p className="text-xs text-muted-foreground">{t('If no earlier rule matches')}</p>
        )}
        <p className="text-sm leading-5 wrap-anywhere">{reason(route)}</p>
        <TransitionConditions route={route} />
      </section>
      <section className="border-t pt-3">
        <BlueprintRunsList
          transition
          runs={p.recentRuns.filter((run) => run.transitionIds.includes(route.id))}
          stageNames={p.stageNames}
          workers={p.workers}
          showStage
          onOpenThread={p.onOpenThread}
        />
      </section>
      {siblings.length > 1 && (
        <section className="flex flex-col gap-2 border-t pt-3">
          <h3 className="text-xs font-medium text-muted-foreground">{t('Transition priority')}</h3>
          <p className="text-xs leading-5 text-muted-foreground">
            {t('The first matching rule determines the next step.')}
          </p>
          <TransitionList p={p} slot="blueprint-priority" routes={siblings} current={route} />
        </section>
      )}
    </aside>
  )
}
