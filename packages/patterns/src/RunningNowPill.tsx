import { factoryDirectoryFilters, directoryAttentionLabel } from './directoryProjection'
import { useEffect, useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { FactoryPublicStage, ThreadRow } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { ChevronDown, ChevronRight, Inbox } from 'lucide-react'
import { useDirectory } from './controls'
import { WorkerMark } from './WorkerMark'
import { factoryStageLabel } from './FactoryProjection'
import { formatStepProgress, ProgressRing, stepProgressFraction } from './ProgressRing'

type MenuItems = ComponentProps<typeof DropdownMenu>['items']

export type RunningThreadStatus = 'working' | 'needs_you'

export type RunningThreadItem = {
  threadId: string
  title: string
  status: RunningThreadStatus
  stage?: FactoryPublicStage | null
  workerName?: string | null
  completedSteps?: number
  totalSteps?: number
  startedAt?: string | null
  updatedAt?: string | null
  needsYouLabel?: string | null
}

export type RunningNowPillProps = {
  items: readonly RunningThreadItem[]
  onOpenThread: (threadId: string) => void
  onOpenInbox?: () => void
  activeThreadId?: string
  side?: 'top' | 'bottom'
  align?: 'start' | 'end'
  now?: number
  onLoadMore?: () => void
}

export type WorkspaceRunningNowPillProps = {
  botId?: string
  ready: boolean
  scope: string
  activeThreadId?: string
  onOpenThread: (threadId: string) => void
  onOpenInbox: () => void
  side?: 'top' | 'bottom'
  align?: 'start' | 'end'
}

function formatUnit(value: number, unit: 'second' | 'minute' | 'hour', language: string): string {
  return new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
}

export function formatDurationMs(
  ms: number | null | undefined,
  language = i18n.language,
): string | undefined {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return undefined
  const totalSeconds = Math.floor(ms / 1000)
  if (totalSeconds < 60) return formatUnit(totalSeconds, 'second', language)
  if (totalSeconds < 3600) {
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = totalSeconds % 60
    const minuteText = formatUnit(minutes, 'minute', language)
    return seconds > 0 && minutes < 10
      ? minuteText + ' ' + formatUnit(seconds, 'second', language)
      : minuteText
  }
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const hourText = formatUnit(hours, 'hour', language)
  return minutes > 0 ? hourText + ' ' + formatUnit(minutes, 'minute', language) : hourText
}

export function formatElapsedDuration(
  startedAt: string | null | undefined,
  endedAt?: string | null,
  now = Date.now(),
  language = i18n.language,
): string | undefined {
  if (!startedAt) return undefined
  const start = Date.parse(startedAt)
  if (!Number.isFinite(start)) return undefined
  const end = endedAt ? Date.parse(endedAt) : now
  if (!Number.isFinite(end)) return undefined
  return formatDurationMs(Math.max(0, end - start), language)
}

function timestampValue(value: string | null | undefined): number {
  if (!value) return 0
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function projectRunningThreads(threads: readonly ThreadRow[]): RunningThreadItem[] {
  const projected: RunningThreadItem[] = []
  for (const row of threads) {
    if (row.workStatus !== 'working' && row.workStatus !== 'needs_you') continue
    projected.push({
      threadId: row.threadId,
      title: row.title,
      status: row.workStatus,
      stage: row.factoryStage,
      needsYouLabel: row.workStatus === 'needs_you' ? directoryAttentionLabel(row) : undefined,
      updatedAt: row.at ?? null,
    })
  }
  return projected.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'working' ? -1 : 1
    const bTime = timestampValue(b.updatedAt ?? b.startedAt)
    const aTime = timestampValue(a.updatedAt ?? a.startedAt)
    return bTime - aTime
  })
}

function buildItemMetaParts(item: RunningThreadItem, now: number, language: string): string[] {
  const parts: string[] = []
  if (item.stage) parts.push(factoryStageLabel(item.stage))
  if (item.workerName) parts.push(item.workerName)
  if (item.needsYouLabel) parts.push(item.needsYouLabel)
  const steps = formatStepProgress(item.completedSteps, item.totalSteps)
  if (steps) parts.push(steps)
  const elapsed =
    item.status === 'working' ? formatElapsedDuration(item.startedAt, undefined, now, language) : undefined
  if (elapsed) parts.push(elapsed)
  return parts
}

function buildThreadMenuItem(
  item: RunningThreadItem,
  activeThreadId: string | undefined,
  now: number,
  language: string,
  onOpenThread: (threadId: string) => void,
) {
  const tf = i18n.getFixedT(language, 'factory')
  const ts = i18n.getFixedT(language, 'shell')
  const title = item.title || ts('Work thread')
  const metaParts = buildItemMetaParts(item, now, language)
  const isNeedsYou = item.status === 'needs_you'
  const ctaLabel = isNeedsYou ? tf('Respond') : tf('Open thread')
  const fraction = stepProgressFraction(item.completedSteps, item.totalSteps)
  const icon =
    fraction !== undefined ? (
      <ProgressRing value={fraction} tone={isNeedsYou ? 'attention' : 'working'} />
    ) : isNeedsYou ? (
      <ProgressRing mode="waiting" tone="attention" />
    ) : item.stage && item.stage !== 'handoff' ? (
      <WorkerMark role={item.stage} working />
    ) : (
      <ProgressRing mode="spinning" tone="working" />
    )
  return {
    id: 'running-thread:' + item.threadId,
    icon,
    label: (
      <span
        data-slot="running-now-item"
        data-thread-id={item.threadId}
        data-status={item.status}
        data-current={activeThreadId === item.threadId ? 'true' : undefined}
        className="flex min-w-0 flex-1 flex-col gap-0.5"
      >
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate text-xs font-medium leading-4 text-foreground">
            {title}
          </span>
          {isNeedsYou ? (
            <span data-slot="running-now-cta" data-status="needs_you" className="mikka-needs-pill">
              {ctaLabel}
            </span>
          ) : (
            <span
              data-slot="running-now-cta"
              data-status="working"
              className="inline-flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground"
            >
              <span>{ctaLabel}</span>
              <ChevronRight aria-hidden="true" />
            </span>
          )}
        </span>
        {metaParts.length > 0 && (
          <span
            data-slot="running-now-meta"
            className="truncate text-xs leading-4 tabular-nums text-muted-foreground"
          >
            {metaParts.join(' · ')}
          </span>
        )}
      </span>
    ),
    action: () => onOpenThread(item.threadId),
  }
}

export function buildRunningNowMenuItems(
  items: readonly RunningThreadItem[],
  options: {
    activeThreadId?: string
    onOpenThread: (threadId: string) => void
    onOpenInbox?: () => void
    now: number
    language: string
  },
): MenuItems {
  const tf = i18n.getFixedT(options.language, 'factory')
  const working = items.filter((item) => item.status === 'working')
  const needsYou = items.filter((item) => item.status === 'needs_you')
  const entries: MenuItems = []
  if (working.length > 0) {
    entries.push({
      kind: 'group',
      id: 'running-now-working',
      label: tf('Working ({{count, number}})', { count: working.length }),
      items: working.map((item) =>
        buildThreadMenuItem(
          item,
          options.activeThreadId,
          options.now,
          options.language,
          options.onOpenThread,
        ),
      ),
    })
  }
  if (working.length > 0 && needsYou.length > 0) {
    entries.push({ kind: 'separator', id: 'running-now-sep-groups' })
  }
  if (needsYou.length > 0) {
    entries.push({
      kind: 'group',
      id: 'running-now-needs-you',
      label: tf('Needs you ({{count, number}})', { count: needsYou.length }),
      items: needsYou.map((item) =>
        buildThreadMenuItem(
          item,
          options.activeThreadId,
          options.now,
          options.language,
          options.onOpenThread,
        ),
      ),
    })
  }
  if (needsYou.length > 0 && options.onOpenInbox) {
    entries.push({ kind: 'separator', id: 'running-now-sep-inbox' })
    entries.push({
      id: 'running-now-open-inbox',
      icon: <Inbox aria-hidden="true" />,
      label: tf('Open Inbox'),
      action: options.onOpenInbox,
    })
  }
  return entries
}

export function RunningNowPill({
  items,
  onOpenThread,
  onOpenInbox,
  activeThreadId,
  side = 'bottom',
  align = 'end',
  now: controlledNow,
  onLoadMore,
}: RunningNowPillProps) {
  const { t, i18n: activeI18n } = useTranslation('factory')
  const [clockNow, setClockNow] = useState(() => controlledNow ?? Date.now())
  const workingCount = items.filter((item) => item.status === 'working').length
  const needsYouCount = items.filter((item) => item.status === 'needs_you').length
  const hasWorking = workingCount > 0
  const hasTimer = items.some((item) => item.status === 'working' && item.startedAt)

  useEffect(() => {
    if (controlledNow !== undefined || !hasTimer) return
    setClockNow(Date.now())
    const timer = setInterval(() => setClockNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [controlledNow, hasTimer])

  if (items.length === 0) return null

  const now = controlledNow ?? clockNow
  const primaryState: RunningThreadStatus = hasWorking ? 'working' : 'needs_you'
  const primaryLabel = hasWorking
    ? t('Working · {{count, number}}', { count: workingCount })
    : t('Needs you · {{count, number}}', { count: needsYouCount })
  const pillLabel = onLoadMore ? primaryLabel + '+' : primaryLabel
  const secondaryLabel =
    hasWorking && needsYouCount > 0
      ? onLoadMore
        ? t('{{count, number}}+ need you', { count: needsYouCount })
        : t('{{count, number}} needs you', { count: needsYouCount })
      : null
  const accessibleLabel = secondaryLabel ? pillLabel + ' · ' + secondaryLabel : pillLabel
  const menuItems = buildRunningNowMenuItems(items, {
    activeThreadId,
    onOpenThread,
    onOpenInbox,
    now,
    language: activeI18n.language,
  })
  if (onLoadMore) {
    menuItems.push(
      { kind: 'separator', id: 'running-now-sep-more' },
      {
        id: 'running-now-load-more',
        label: t('Load more threads'),
        action: onLoadMore,
      },
    )
  }

  return (
    <span
      data-slot="running-now-pill"
      data-state={primaryState}
      className="running-now-pill inline-flex shrink-0 items-center"
    >
      <DropdownMenu
        label={accessibleLabel}
        title={onLoadMore ? t('Active threads in recent results') : t('Active threads')}
        variant="outline"
        side={side}
        align={align}
        items={menuItems}
      >
        {hasWorking ? (
          <span
            aria-hidden="true"
            data-slot="running-now-dot"
            data-state="working"
            className="running-now-dot"
          />
        ) : (
          <span
            aria-hidden="true"
            data-slot="running-now-dot"
            data-state="needs_you"
            className="running-now-dot"
          />
        )}
        <span data-slot="running-now-label" className="tabular-nums font-medium text-foreground">
          {pillLabel}
        </span>
        {secondaryLabel && (
          <span
            data-slot="running-now-secondary"
            className="inline-flex shrink-0 items-center gap-1.5 tabular-nums font-medium text-status-attention"
          >
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-status-attention" />
            <span>{secondaryLabel}</span>
          </span>
        )}
        <span className="inline-flex shrink-0 text-muted-foreground">
          <ChevronDown aria-hidden="true" />
        </span>
      </DropdownMenu>
    </span>
  )
}

export function WorkspaceRunningNowPill({
  botId,
  ready,
  scope,
  activeThreadId,
  onOpenThread,
  onOpenInbox,
  side = 'bottom',
  align = 'end',
}: WorkspaceRunningNowPillProps) {
  const filters = factoryDirectoryFilters(botId)
  const recent = useDirectory(scope, filters, ready)
  // Share a complete first page with the sidebar. A partial Recent list
  // cannot establish that all the Factory's older work has finished.
  const overflow = ready && recent.query.hasNextPage
  const active = useDirectory(scope, { ...filters, activity: true }, overflow)
  const { query, rows } = overflow && active.query.isSuccess ? active : recent
  const items = projectRunningThreads(ready ? rows : [])
  const { hasNextPage, fetchNextPage, isFetching, isSuccess, isFetchNextPageError } = active.query
  useEffect(() => {
    if (overflow && isSuccess && !items.length && hasNextPage && !isFetching && !isFetchNextPageError)
      void fetchNextPage({ cancelRefetch: false })
  }, [overflow, isSuccess, items.length, hasNextPage, isFetching, isFetchNextPageError, fetchNextPage])
  if (items.length === 0) return null
  return (
    <RunningNowPill
      items={items}
      onLoadMore={query.hasNextPage ? () => void query.fetchNextPage({ cancelRefetch: false }) : undefined}
      activeThreadId={activeThreadId}
      onOpenThread={onOpenThread}
      onOpenInbox={onOpenInbox}
      side={side}
      align={align}
    />
  )
}
