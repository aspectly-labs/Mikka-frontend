import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { Schedule } from '@mikka/client'
import { Button, DropdownMenu, Switch } from '@mikka/ui'
import { Blocks, Clock3, Globe, MoreVertical, Pin, Play, SlidersHorizontal } from 'lucide-react'
import { formatAutomationTiming, formatShortTimestamp } from './schedule'
import { AgentBrandMark, serviceNames, type ProviderBrand } from './ProviderMark'

type EventTriggerItem = NonNullable<Schedule['definition']['events']>[number]

function humanizeTriggerSlug(slug: string, stripPrefix?: string): string {
  const prefix = stripPrefix?.trim().toLowerCase() ?? ''
  const tokens = slug
    .trim()
    .split('_')
    .map((t) => t.toLowerCase())
    .filter(Boolean)
  const filtered = prefix ? tokens.filter((t) => t !== prefix) : tokens
  const words = filtered.length ? filtered : tokens
  const spaced = words.join(' ')
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : slug
}

const BUILT_IN_EVENT_LABELS: Record<string, readonly [string, string]> = {
  pull_request_opened: ['Pull request opened', 'PR 已打开'],
  draft_opened: ['Draft opened', '草稿 PR 已打开'],
  pull_request_pushed: ['Pull request pushed', 'PR 有新提交'],
  pull_request_merged: ['Pull request merged', 'PR 已合并'],
  pull_request_closed: ['Pull request closed', 'PR 已关闭'],
  label_change: ['Label change', '标签变更'],
  issue_opened: ['Issue opened', '议题已打开'],
  comment: ['Comment', '新评论'],
  review_submitted: ['Review submitted', '提交代码审查'],
  review_comment: ['Review comment', '审查评论'],
  checks_completed: ['Checks completed', '检查完成'],
  checks_failed: ['Checks failed', '检查失败'],
  issue_created: ['Issue created', '创建议题'],
  issue_status_changed: ['Issue status changed', '议题状态变更'],
  issue_label_added: ['Issue label added', '议题添加标签'],
  issue_assigned: ['Issue assigned', '议题指派'],
  comment_created: ['Comment created', '新增评论'],
  message: ['Message', '新消息'],
  mention: ['Mention', '提及我'],
  reaction_added: ['Reaction added', '添加表情回应'],
}

export function localizeBuiltInEvent(event: string): string {
  const pair = BUILT_IN_EVENT_LABELS[event]
  if (pair) return i18n.resolvedLanguage === 'zh-CN' ? pair[1] : pair[0]
  return humanizeTriggerSlug(event)
}

export function formatEventLabel(
  item: Pick<EventTriggerItem, 'source' | 'event' | 'toolkit' | 'trigger'>,
): string {
  if (item.source === 'composio') {
    const slug = (item.toolkit ?? '').toLowerCase()
    const app =
      slug in serviceNames
        ? serviceNames[slug as keyof typeof serviceNames]
        : slug
          ? humanizeTriggerSlug(slug)
          : 'App'
    const trig = item.trigger ? humanizeTriggerSlug(item.trigger, slug) : ''
    return trig ? app + ': ' + trig : app
  }
  const event = item.event ? localizeBuiltInEvent(item.event) : ''
  return serviceNames[item.source] + (event ? ': ' + event : '')
}

function eventBrand(item: EventTriggerItem): ProviderBrand | null {
  if (item.source === 'github' || item.source === 'linear' || item.source === 'slack') return item.source
  const slug = (item.toolkit ?? '').toLowerCase()
  if (slug === 'github' || slug === 'linear' || slug === 'slack' || slug === 'gmail' || slug === 'notion')
    return slug
  return null
}

export function formatAutomationTrigger(definition: Schedule['definition']): string {
  const parts: string[] = []
  if (definition.timing.kind !== 'manual') parts.push(formatAutomationTiming(definition))
  if (definition.events?.length) {
    const base = formatEventLabel(definition.events[0])
    parts.push(definition.events.length > 1 ? `${base} +${definition.events.length - 1}` : base)
  }
  if (definition.webhook) parts.push('Webhook')
  return parts.length ? parts.join(' + ') : formatAutomationTiming(definition)
}

function TriggerSummaryCell({ definition }: { definition: Schedule['definition'] }) {
  const segments: { key: string; icon: React.ReactNode; text: string }[] = []
  if (definition.timing.kind !== 'manual') {
    segments.push({
      key: 'schedule',
      icon: <Clock3 aria-hidden="true" />,
      text: formatAutomationTiming(definition),
    })
  }
  if (definition.events?.length) {
    const first = definition.events[0]
    const brand = eventBrand(first)
    const base = formatEventLabel(first)
    segments.push({
      key: 'event',
      icon: brand ? <AgentBrandMark brand={brand} /> : <Blocks aria-hidden="true" />,
      text: definition.events.length > 1 ? `${base} +${definition.events.length - 1}` : base,
    })
  }
  if (definition.webhook) {
    segments.push({ key: 'webhook', icon: <Globe aria-hidden="true" />, text: 'Webhook' })
  }
  if (!segments.length) return <span>{formatAutomationTiming(definition)}</span>
  return (
    <span className="inline-flex items-center gap-1.5">
      {segments.map((seg, idx) => (
        <span key={seg.key} className="inline-flex items-center gap-1.5">
          {idx > 0 && <span className="text-muted-foreground">+</span>}
          {seg.icon}
          {seg.text}
        </span>
      ))}
    </span>
  )
}

export function formatRelativeTimestamp(iso: string | null | undefined, nowMs = Date.now()): string {
  if (iso === undefined) return '—'
  if (iso === null) return i18n.t('Never', { ns: 'planning' })
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  const diffSeconds = Math.round((parsed - nowMs) / 1000)
  if (Math.abs(diffSeconds) < 45) return i18n.t('Now', { ns: 'shell' })
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' })
  const minutes = Math.round(diffSeconds / 60)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
  const hours = Math.round(diffSeconds / 3600)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')
  const days = Math.round(diffSeconds / 86400)
  if (Math.abs(days) < 30) return rtf.format(days, 'day')
  const months = Math.round(diffSeconds / 2592000)
  if (Math.abs(months) < 12) return rtf.format(months, 'month')
  return rtf.format(Math.round(diffSeconds / 31536000), 'year')
}

export type AutomationTableActions = {
  currentAccountId: string
  pending: boolean
  pinPending: boolean
  onSelect: (id: string) => void
  onToggle: (item: Schedule) => void
  onRun: (item: Schedule) => void
  onPin: (item: Schedule) => void
}

export type AutomationTableSection = {
  key: string
  label: string
  rows: Schedule[]
}

function AutomationTableRow({ item, ...actions }: AutomationTableActions & { item: Schedule }) {
  const { t } = useTranslation('planning')
  const pinnedLabel = t('Pinned', { ns: 'shell' })
  const active = item.status === 'active'
  const isOwner = item.owner_id === actions.currentAccountId
  const canManage = isOwner && !item.code_review && (active || item.status === 'paused')
  const menuItems = [
    ...(canManage && active
      ? [
          {
            id: 'run',
            label: t('Run now'),
            icon: <Play aria-hidden="true" />,
            disabled: actions.pending,
            action: () => actions.onRun(item),
          },
        ]
      : []),
    {
      id: 'pin',
      label: item.pinned ? t('Unpin', { ns: 'shell' }) : t('Pin', { ns: 'shell' }),
      icon: <Pin aria-hidden="true" />,
      disabled: actions.pinPending,
      action: () => actions.onPin(item),
    },
    {
      id: 'details',
      label: t('View details'),
      icon: <SlidersHorizontal aria-hidden="true" />,
      action: () => actions.onSelect(item.id),
    },
  ]
  return (
    <tr data-slot="automation-row" className="hover:bg-muted">
      <th scope="row" className="px-1.5 py-2 font-medium text-foreground">
        <Button variant="row" onClick={() => actions.onSelect(item.id)}>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-semibold text-foreground">{item.definition.title}</span>
            {item.pinned && (
              <span
                data-slot="automation-pinned-badge"
                title={pinnedLabel}
                className="inline-flex shrink-0 items-center text-muted-foreground"
              >
                <Pin aria-hidden="true" />
                <span className="sr-only">{pinnedLabel}</span>
              </span>
            )}
          </span>
        </Button>
      </th>
      <td className="whitespace-nowrap px-4 py-3 text-foreground">
        <TriggerSummaryCell definition={item.definition} />
      </td>
      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">
        {typeof item.last_run_at === 'string' ? (
          <time dateTime={item.last_run_at} title={formatShortTimestamp(item.last_run_at)}>
            {formatRelativeTimestamp(item.last_run_at)}
          </time>
        ) : item.last_run_at === null ? (
          t('Never')
        ) : (
          '—'
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2">
        <Switch
          checked={active}
          disabled={!canManage || actions.pending}
          aria-label={t('Enable {{title}}', { title: item.definition.title })}
          onCheckedChange={() => actions.onToggle(item)}
        />
      </td>
      <td className="whitespace-nowrap px-2 py-2 text-right">
        <DropdownMenu
          label={t('More actions {{title}}', { title: item.definition.title })}
          variant="icon"
          align="end"
          items={menuItems}
        >
          <MoreVertical aria-hidden="true" />
        </DropdownMenu>
      </td>
    </tr>
  )
}

export function AutomationsTable({
  rows,
  sections,
  ...actions
}: AutomationTableActions & { rows: Schedule[]; sections?: AutomationTableSection[] }) {
  const { t } = useTranslation('planning')
  const renderRows = (list: Schedule[]) =>
    list.map((item) => (
      <AutomationTableRow
        key={item.id}
        item={item}
        currentAccountId={actions.currentAccountId}
        pending={actions.pending}
        pinPending={actions.pinPending}
        onSelect={actions.onSelect}
        onToggle={actions.onToggle}
        onRun={actions.onRun}
        onPin={actions.onPin}
      />
    ))
  return (
    <div data-slot="automations-table-card" className="min-w-0 overflow-hidden rounded-xl border bg-card">
      <div tabIndex={0} role="region" aria-label={t('Automations list')} className="relative overflow-x-auto">
        <table data-slot="automations-table" className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b text-xs font-medium text-muted-foreground">
              <th scope="col" className="px-4 py-3 font-medium">
                {t('Automation')}
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                {t('Trigger')}
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                {t('Last triggered')}
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                {t('Enabled')}
              </th>
              <th scope="col" className="px-2 py-3 text-right font-medium">
                <span className="sr-only">{t('Row actions')}</span>
              </th>
            </tr>
          </thead>
          {sections ? (
            sections.map((section) => (
              <tbody key={section.key} className="divide-y">
                <tr data-slot="automation-group-row">
                  <th
                    scope="colgroup"
                    colSpan={5}
                    className="bg-muted/50 px-4 py-2 text-xs font-semibold text-muted-foreground"
                  >
                    {section.label}
                  </th>
                </tr>
                {renderRows(section.rows)}
              </tbody>
            ))
          ) : (
            <tbody className="divide-y">{renderRows(rows)}</tbody>
          )}
        </table>
      </div>
    </div>
  )
}
