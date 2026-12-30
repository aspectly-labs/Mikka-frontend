import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import type {
  AutomationOccurrenceStatus,
  AutomationResult,
  IssuePriority,
  Schedule,
  TaskPresentationView,
} from '@mikka/client'
import { ArrowDown, ArrowUp, CircleAlert, Minus } from 'lucide-react'
import {
  AUTOMATION_STATUS_LABELS,
  TASK_PRIORITY_LABELS,
  describeTaskFactoryStage,
  normalizeTaskPriority,
  occurrenceStatusMeta,
  type SemanticTone,
} from './schedule'

export function SemanticPill({
  label,
  tone,
  slot,
  icon,
  priority,
}: {
  label: string
  tone: SemanticTone
  slot?: string
  icon?: ReactNode
  priority?: IssuePriority
}) {
  const body = (
    <>
      {icon}
      {label}
    </>
  )
  if (tone === 'working')
    return (
      <span
        data-slot={slot}
        data-priority={priority}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {body}
      </span>
    )
  if (tone === 'attention')
    return (
      <span
        data-slot={slot}
        data-priority={priority}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {body}
      </span>
    )
  if (tone === 'success')
    return (
      <span
        data-slot={slot}
        data-priority={priority}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {body}
      </span>
    )
  if (tone === 'destructive')
    return (
      <span
        data-slot={slot}
        data-priority={priority}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {body}
      </span>
    )
  if (tone === 'neutral')
    return (
      <span
        data-slot={slot}
        data-priority={priority}
        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
      >
        {body}
      </span>
    )
  return (
    <span
      data-slot={slot}
      data-priority={priority}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground"
    >
      {body}
    </span>
  )
}

export function TaskPriorityBadge({ priority }: { priority?: IssuePriority | null }) {
  useTranslation('planning')
  const p = normalizeTaskPriority(priority)
  const tone: SemanticTone =
    p === 'urgent' ? 'destructive' : p === 'high' ? 'attention' : p === 'normal' ? 'neutral' : 'muted'
  const Icon = p === 'urgent' ? CircleAlert : p === 'high' ? ArrowUp : p === 'normal' ? Minus : ArrowDown
  return (
    <SemanticPill
      slot="task-priority-badge"
      priority={p}
      label={TASK_PRIORITY_LABELS[p]}
      tone={tone}
      icon={<Icon aria-hidden="true" />}
    />
  )
}

export function TaskFactoryStageBadge({
  presentation,
  loading,
  failed,
}: {
  presentation: TaskPresentationView | null | undefined
  loading: boolean
  failed: boolean
}) {
  useTranslation('factory')
  const info = describeTaskFactoryStage(presentation, loading, failed)
  return <SemanticPill slot="task-factory-stage" label={info.label} tone={info.tone} />
}

export function AutomationStatusBadge({ status }: { status: Schedule['status'] }) {
  useTranslation('planning')
  const tone: SemanticTone = status === 'active' ? 'success' : status === 'paused' ? 'attention' : 'muted'
  return <SemanticPill slot="automation-status-badge" label={AUTOMATION_STATUS_LABELS[status]} tone={tone} />
}

export function OccurrenceStatusBadge({
  status,
  result,
}: {
  status: AutomationOccurrenceStatus
  result?: AutomationResult | null
}) {
  useTranslation('planning')
  const meta = occurrenceStatusMeta(status, result)
  return <SemanticPill slot="occurrence-status-badge" label={meta.label} tone={meta.tone} />
}
