import { useTranslation } from 'react-i18next'
import type { Bot, Environment, Schedule } from '@mikka/client'
import { Button, DropdownMenu, Picker, Textarea } from '@mikka/ui'
import { ChevronDown, ChevronRight, MoreHorizontal, Pin, Play, Trash2 } from 'lucide-react'
import { Notice } from './controls'
import type { AdvancedDraft } from './AutomationTriggerModel'
import { StatusPill } from './settings/shared'
import { formatShortTimestamp } from './schedule'

export function EditorBreadcrumb(p: { current: string; onBack: () => void }) {
  const { t } = useTranslation('planning')
  return (
    <nav
      aria-label={t('Automations', { ns: 'threads' })}
      className="flex min-w-0 items-center gap-1.5 text-sm"
    >
      <Button variant="ghost" onClick={p.onBack}>
        {t('Automations', { ns: 'threads' })}
      </Button>
      <span className="text-muted-foreground" aria-hidden="true">
        <ChevronRight aria-hidden="true" />
      </span>
      <span className="truncate font-medium text-foreground">{p.current}</span>
    </nav>
  )
}

export function InstructionsSection(p: {
  ariaLabel: string
  value: string
  disabled?: boolean
  readOnly?: boolean
  onChange: (value: string) => void
}) {
  const { t } = useTranslation('planning')
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-foreground">{t('Instructions')}</h2>
      <div className="rounded-xl border bg-card p-3">
        <Textarea
          aria-label={p.ariaLabel}
          rows={6}
          required
          maxLength={8000}
          disabled={p.disabled}
          readOnly={p.readOnly}
          value={p.value}
          onChange={(e) => p.onChange(e.currentTarget.value)}
        />
      </div>
    </section>
  )
}

export function MetadataPillBar(p: {
  mode: 'create' | 'edit'
  bots: Bot[]
  environments: Environment[]
  bot?: Bot
  environmentId?: string
  isDispatch: boolean
  hasExternal: boolean
  eachRun: AdvancedDraft['eachRun']
  hasSingleThread: boolean
  item?: Schedule
  disabled?: boolean
  onSelectBot?: (bot?: Bot) => void
  onSelectEnv?: (env: string) => void
  onSelectEachRun?: (next: AdvancedDraft['eachRun']) => void
}) {
  const { t } = useTranslation('planning')
  const effectiveEachRun = p.hasExternal ? 'new_task' : p.eachRun
  const eachRunItems = [
    { id: 'new_task', label: t('New thread per run') },
    { id: 'same_task', label: t('Reuse same thread') },
    ...(p.hasSingleThread ? [{ id: 'existing_thread', label: t('Append to thread') }] : []),
  ]
  const envItems = [
    { id: 'default', label: t('Default environment', { ns: 'threads' }) },
    ...p.environments.map((e) => ({ id: e.id, label: e.name })),
  ]
  const currentEnvLabel =
    envItems.find((e) => e.id === (p.environmentId ?? 'default'))?.label ??
    t('Environment unavailable', { ns: 'threads' })
  const nextRun =
    p.item && p.item.status === 'active' && p.item.next_at ? formatShortTimestamp(p.item.next_at) : null
  return (
    <div data-slot="automation-schedule-info" className="flex flex-wrap items-center gap-2">
      {p.mode === 'create' && p.onSelectBot ? (
        <Picker
          label={t('Assign to bot', { ns: 'threads' })}
          disabled={p.disabled || !p.bots.length}
          value={p.bot?.id ?? ''}
          items={p.bots.map((b) => ({ id: b.id, label: b.name }))}
          change={(id) => p.onSelectBot?.(p.bots.find((b) => b.id === id))}
        >
          <span className="truncate">{p.bot?.name ?? t('Choose factory', { ns: 'threads' })}</span>
          <ChevronDown />
        </Picker>
      ) : (
        p.isDispatch && <StatusPill tone="neutral">{p.bot?.name ?? t('Default bot')}</StatusPill>
      )}
      {p.isDispatch &&
        (p.onSelectEnv ? (
          <Picker
            label={t('Environment', { ns: 'shell' })}
            value={p.environmentId ?? 'default'}
            disabled={p.disabled || (p.mode === 'create' && (!p.bot || !!p.bot.environmentId))}
            items={envItems}
            change={(env) => p.onSelectEnv?.(env)}
          >
            <span className="truncate">{currentEnvLabel}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <StatusPill tone="neutral">{currentEnvLabel}</StatusPill>
        ))}
      {p.isDispatch && (
        <Picker
          label={t('Run mode')}
          value={effectiveEachRun}
          disabled={p.disabled || p.hasExternal}
          items={eachRunItems}
          change={(next) => p.onSelectEachRun?.(next as AdvancedDraft['eachRun'])}
        >
          <span className="truncate">
            {eachRunItems.find((i) => i.id === effectiveEachRun)?.label ?? t('New thread per run')}
          </span>
          <ChevronDown />
        </Picker>
      )}
      {p.item?.run_as_user_id && p.item.run_as_user_id !== p.item.owner_id && (
        <StatusPill tone="neutral">
          {t('Run as') + ' · ' + (p.item.run_as_name ?? t('Member unavailable'))}
        </StatusPill>
      )}
      {nextRun && <StatusPill tone="neutral">{t('Next run') + ' · ' + nextRun}</StatusPill>}
    </div>
  )
}

export function DeleteConfirmBanner(p: {
  title: string
  pending: boolean
  error: unknown
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('planning')
  return (
    <div
      data-slot="automation-delete-confirm"
      role="region"
      aria-label={t('Confirm delete automation')}
      className="flex flex-col gap-2.5 rounded-xl border border-destructive bg-card p-4"
    >
      <p className="text-xs text-foreground">
        {t('Delete "{{title}}"? Future runs will stop.', { title: p.title })}
      </p>
      <Notice error={p.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" disabled={p.pending} onClick={p.onCancel}>
          {t('Cancel', { ns: 'common' })}
        </Button>
        <Button variant="primary" disabled={p.pending} onClick={p.onConfirm}>
          {p.pending ? t('Deleting…') : t('Confirm delete')}
        </Button>
      </div>
    </div>
  )
}

export function AutomationMissingView(p: {
  error: unknown
  isPending: boolean
  isSuccess: boolean
  retry: () => void
  onBack: () => void
}) {
  const { t } = useTranslation('planning')
  return (
    <div data-slot="automation-detail" className="flex h-full min-w-0 flex-col">
      <div className="flex items-center gap-2 border-b px-6 py-3">
        <Button variant="ghost" onClick={p.onBack}>
          {t('Automations', { ns: 'threads' })}
        </Button>
      </div>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-6 py-6">
        <Notice error={p.error} retry={p.retry} />
        {p.isPending && <p role="status">{t('Loading…')}</p>}
        {p.isSuccess && <p className="text-sm text-muted-foreground">{t('Automation not found')}</p>}
      </div>
    </div>
  )
}

export function AutomationEditHeaderBar(p: {
  title: string
  pinned: boolean
  canRun: boolean
  canDelete: boolean
  canSave: boolean
  showSave: boolean
  runPending: boolean
  pinPending: boolean
  savePending: boolean
  onBack: () => void
  onRun: () => void
  onTogglePin: () => void
  onRequestDelete: () => void
  onSave: () => void
}) {
  const { t } = useTranslation('planning')
  const menuItems = [
    {
      id: 'pin',
      label: p.pinned ? t('Unpin', { ns: 'shell' }) : t('Pin', { ns: 'shell' }),
      icon: <Pin aria-hidden="true" />,
      disabled: p.pinPending,
      action: p.onTogglePin,
    },
    ...(p.canDelete
      ? [
          {
            id: 'delete',
            label: t('Delete automation'),
            icon: <Trash2 aria-hidden="true" />,
            destructive: true,
            action: p.onRequestDelete,
          },
        ]
      : []),
  ]
  return (
    <div
      data-slot="automation-editor-header"
      className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
    >
      <EditorBreadcrumb current={p.title} onBack={p.onBack} />
      <div className="flex flex-wrap items-center gap-2">
        {p.canRun && (
          <Button variant="outline" disabled={p.runPending} onClick={p.onRun}>
            <Play aria-hidden="true" />
            {t('Run now')}
          </Button>
        )}
        <DropdownMenu
          label={t('More actions {{title}}', { title: p.title })}
          variant="icon"
          align="end"
          items={menuItems}
        >
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenu>
        {p.showSave && (
          <Button variant="primary" disabled={!p.canSave || p.savePending} onClick={p.onSave}>
            {p.savePending ? t('Saving…') : t('Save', { ns: 'factory' })}
          </Button>
        )}
      </div>
    </div>
  )
}
