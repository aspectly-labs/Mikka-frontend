import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { Schedule } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { MoreVertical, Pin, Play, SlidersHorizontal } from 'lucide-react'
import { formatAutomationTiming, formatShortTimestamp } from './schedule'

const EVENT_SOURCE_LABELS: Record<string, string> = {
  github: 'GitHub',
  linear: 'Linear',
  slack: 'Slack',
}

export function formatAutomationTrigger(definition: Schedule['definition']): string {
  if (definition.timing.kind === 'manual' && definition.events?.length) {
    const first = definition.events[0]
    const source = typeof first.source === 'string' ? (EVENT_SOURCE_LABELS[first.source] ?? first.source) : ''
    const rawEvent = typeof first.event === 'string' ? first.event.replaceAll('_', ' ') : ''
    const event = rawEvent ? rawEvent[0].toUpperCase() + rawEvent.slice(1) : ''
    const base =
      source && event ? `${source}: ${event}` : source || event || formatAutomationTiming(definition)
    return definition.events.length > 1 ? `${base} +${definition.events.length - 1}` : base
  }
  if (definition.timing.kind === 'manual' && definition.webhook) return 'Webhook'
  return formatAutomationTiming(definition)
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

export function AutomationToggleSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean
  disabled: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <Button
      variant="switch"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
    >
      {checked ? (
        <span
          aria-hidden="true"
          data-slot="automation-switch-track"
          className="inline-flex w-10 items-center justify-end rounded-full border border-transparent bg-primary p-0.5"
        >
          <span className="size-4 rounded-full bg-background shadow-sm" />
        </span>
      ) : (
        <span
          aria-hidden="true"
          data-slot="automation-switch-track"
          className="inline-flex w-10 items-center rounded-full border border-transparent bg-muted-foreground p-0.5"
        >
          <span className="size-4 rounded-full bg-background shadow-sm" />
        </span>
      )}
    </Button>
  )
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

function AutomationTableRow({ item, ...actions }: AutomationTableActions & { item: Schedule }) {
  const { t } = useTranslation('planning')
  const pinnedLabel = t('Pinned', { ns: 'shell' })
  const active = item.status === 'active'
  const isOwner = item.owner_id === actions.currentAccountId
  const canManage = isOwner && (active || item.status === 'paused')
  const menuItems = [
    ...(isOwner && active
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
        {formatAutomationTrigger(item.definition)}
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
        <AutomationToggleSwitch
          checked={active}
          disabled={!canManage || actions.pending}
          label={t('Enable {{title}}', { title: item.definition.title })}
          onToggle={() => actions.onToggle(item)}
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

export function AutomationsTable({ rows, ...actions }: AutomationTableActions & { rows: Schedule[] }) {
  const { t } = useTranslation('planning')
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
                {t('Last thread')}
              </th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">
                {t('Enabled')}
              </th>
              <th scope="col" className="px-2 py-3 text-right font-medium">
                <span className="sr-only">{t('Row actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((item) => (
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
