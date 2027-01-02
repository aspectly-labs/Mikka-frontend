import { useTranslation } from 'react-i18next'
import type { Bot, Environment, Schedule } from '@mikka/client'
import { Button, DropdownMenu, Picker, Textarea } from '@mikka/ui'
import { Check, ChevronDown, ChevronRight, MoreHorizontal, Pin, Play, Trash2 } from 'lucide-react'
import { Notice } from './controls'
import { formatGithubRepository, type AdvancedDraft, type TriggerDraft } from './AutomationTriggerModel'
import { formatEventLabel } from './AutomationsTable'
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
      <div className="rounded-xl border bg-card p-1">
        <Textarea
          variant="ghost"
          aria-label={p.ariaLabel}
          placeholder={t('Describe what this automation should do…')}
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

function AutomationTarget(p: {
  triggers: TriggerDraft
  review: Schedule['code_review']
  environment?: Environment
}) {
  const { t } = useTranslation('planning')
  const { triggers, review } = p
  const sources = new Set<string>()
  if (triggers.timingKind !== 'manual') sources.add(t('On a schedule'))
  for (const event of triggers.events) {
    const label = formatEventLabel(event)
    const repos = event.source === 'github' ? event.repositories.map(formatGithubRepository) : []
    sources.add(repos.length ? label + ' · ' + repos.join(', ') : label)
  }
  if (triggers.webhook.enabled) sources.add(t('Webhook'))
  const defaultRepo = p.environment?.repositoryKeys[0]
  return (
    <div
      data-slot="automation-target"
      className="flex w-full flex-col gap-1 text-xs wrap-anywhere text-muted-foreground"
    >
      <span>{sources.size ? [...sources].join(' / ') : t('Manual')}</span>
      {review === 'unavailable' ? (
        <span className="text-destructive">{t('Code review unavailable')}</span>
      ) : review ? (
        <strong className="text-foreground">
          {review.enabled ? t('Workspace code review') : t('Code review disabled')} ·{' '}
          {formatGithubRepository(review.repository)}
        </strong>
      ) : (
        defaultRepo && (
          <span>
            {t('Default repository')} · {formatGithubRepository(defaultRepo)}
          </span>
        )
      )}
    </div>
  )
}

export function MetadataPillBar(p: {
  mode: 'create' | 'edit'
  bots: Bot[]
  environments: Environment[]
  bot?: Bot
  environmentId?: string
  isDispatch: boolean
  triggers: TriggerDraft
  eachRun: AdvancedDraft['eachRun']
  hasSingleThread: boolean
  item?: Schedule
  disabled?: boolean
  onSelectBot?: (bot?: Bot) => void
  onSelectEnv?: (env: string) => void
  onSelectEachRun?: (next: AdvancedDraft['eachRun']) => void
}) {
  const { t } = useTranslation('planning')
  const hasExternal = p.triggers.events.length > 0 || p.triggers.webhook.enabled
  const effectiveEachRun = hasExternal ? 'new_task' : p.eachRun
  const eachRunItems = [
    { id: 'new_task', label: t('New thread per run') },
    { id: 'same_task', label: t('Reuse same thread') },
    ...(p.hasSingleThread ? [{ id: 'existing_thread', label: t('Append to thread') }] : []),
  ]
  const eachRunLabel = eachRunItems.find((i) => i.id === effectiveEachRun)?.label ?? t('New thread per run')
  const envItems = [
    { id: 'default', label: t('Default environment', { ns: 'threads' }) },
    ...p.environments.map((e) => ({ id: e.id, label: e.name })),
  ]
  const envMatch = envItems.find((e) => e.id === (p.environmentId ?? 'default'))
  const currentEnvLabel = envMatch?.label ?? t('Environment unavailable', { ns: 'threads' })
  const envEditable = p.mode === 'create' && Boolean(p.onSelectEnv) && Boolean(p.bot) && !p.bot?.environmentId
  const eachRunEditable = Boolean(p.onSelectEachRun) && !hasExternal
  const nextRun =
    p.item && p.item.status === 'active' && p.item.next_at ? formatShortTimestamp(p.item.next_at) : null
  return (
    <div data-slot="automation-schedule-info" className="flex flex-wrap items-center gap-2">
      {p.isDispatch && (
        <AutomationTarget
          triggers={p.triggers}
          review={p.item?.code_review}
          environment={p.environments.find((e) => e.id === p.environmentId)}
        />
      )}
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
        p.isDispatch && (
          <StatusPill tone="neutral">
            {p.bot?.name ?? (p.item?.definition.task?.botId ? t('Bot unavailable') : t('Default bot'))}
          </StatusPill>
        )
      )}
      {p.isDispatch &&
        (envEditable ? (
          <Picker
            label={t('Environment', { ns: 'shell' })}
            value={p.environmentId ?? 'default'}
            disabled={p.disabled}
            items={envItems}
            change={(env) => p.onSelectEnv?.(env)}
          >
            <span className="truncate">{currentEnvLabel}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <span data-slot="automation-env">
            <StatusPill tone={envMatch ? 'neutral' : 'attention'}>{currentEnvLabel}</StatusPill>
          </span>
        ))}
      {p.isDispatch &&
        (eachRunEditable ? (
          <Picker
            label={t('Run mode')}
            value={effectiveEachRun}
            disabled={p.disabled}
            items={eachRunItems}
            change={(next) => p.onSelectEachRun?.(next as AdvancedDraft['eachRun'])}
          >
            <span className="truncate">{eachRunLabel}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <span data-slot="automation-run-mode">
            <StatusPill tone="neutral">{eachRunLabel}</StatusPill>
          </span>
        ))}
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

export function AutomationStatusNotices(p: {
  title: string
  error: unknown
  runRequested: boolean
  saved: boolean
  confirmDelete: boolean
  deletePending: boolean
  deleteError: unknown
  onCancelDelete: () => void
  onConfirmDelete: () => void
}) {
  const { t } = useTranslation('planning')
  return (
    <>
      <Notice error={p.error} />
      {p.runRequested && (
        <p role="status" className="text-xs text-status-success">
          {t('Run requested')}
        </p>
      )}
      {p.saved && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {t('Changes saved')}
        </p>
      )}
      {p.confirmDelete && (
        <DeleteConfirmBanner
          title={p.title}
          pending={p.deletePending}
          error={p.deleteError}
          onCancel={p.onCancelDelete}
          onConfirm={p.onConfirmDelete}
        />
      )}
    </>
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
  busy: boolean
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
            disabled: p.busy,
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
        {p.showSave && (
          <Button variant="primary" disabled={!p.canSave || p.busy} onClick={p.onSave}>
            {p.savePending ? t('Saving…') : t('Save', { ns: 'factory' })}
          </Button>
        )}
        {p.canRun && (
          <Button variant="outline" disabled={p.busy} onClick={p.onRun}>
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
      </div>
    </div>
  )
}
