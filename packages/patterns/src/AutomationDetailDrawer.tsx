import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Account, Bot, Environment, Schedule } from '@mikka/client'
import { automationQuery } from './conversationQueries'
import { Button, Input, Modal, Textarea } from '@mikka/ui'
import { Check, Clock3, Pause, Pin, Play, Trash2 } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import { AutomationHistorySection } from './AutomationHistorySection'
import { formatAutomationTrigger } from './AutomationsTable'
import { AutomationStatusBadge } from './PlanningBadges'
import {
  buildAutomationUpdateDefinition,
  canEditAutomationPrompt,
  formatShortTimestamp,
  getAutomationPrompt,
  useAutomationDetailActions,
  type useScheduleActions,
} from './schedule'

const t = i18n.getFixedT(null, 'planning')

const EACH_RUN_KEYS = {
  new_task: 'New thread per run',
  same_task: 'Reuse same thread',
  existing_thread: 'Append to thread',
} as const satisfies Record<NonNullable<Schedule['definition']['eachRun']>, string>

function useAutomationDetailState(scope: string, account: Account, scheduleId: string) {
  const workspace = account.workspace.id
  const detail = useQuery({ ...automationQuery(scope, workspace, scheduleId), enabled: false })
  const item = detail.isSuccess ? detail.data.automation : null
  const actions = useAutomationDetailActions(scope, workspace, scheduleId)
  type Draft = { baseVersion: number; basePrompt: string; title: string; prompt: string }
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saved, setSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!item) return { detail, item }
  const serverTitle = item.definition.title
  const serverPrompt = getAutomationPrompt(item.definition)
  const delegated = item.run_as_user_id && item.run_as_user_id !== item.owner_id
  const promptEditable = !delegated && canEditAutomationPrompt(item.definition)
  const isOwner = item.owner_id === account.currentAccountId
  const editable =
    isOwner &&
    !(delegated && item.definition.notify?.slack.postAsRunner) &&
    !item.deleted &&
    (item.status === 'active' || item.status === 'paused')
  const activeDraft =
    draft && draft.baseVersion === item.version && draft.basePrompt === serverPrompt ? draft : null
  const currentTitle = activeDraft ? activeDraft.title : serverTitle
  const currentPrompt = activeDraft ? activeDraft.prompt : serverPrompt
  const dirty =
    currentTitle.trim() !== serverTitle.trim() ||
    (promptEditable && currentPrompt.trim() !== serverPrompt.trim())
  const canSave =
    editable &&
    dirty &&
    currentTitle.trim().length > 0 &&
    (!promptEditable || currentPrompt.trim().length > 0)
  const setEditor = (next: { title: string; prompt: string }) => {
    actions.update.reset()
    setSaved(false)
    setDraft({ baseVersion: item.version, basePrompt: serverPrompt, ...next })
  }
  return {
    detail,
    actions,
    item,
    isOwner,
    editable,
    promptEditable,
    serverPrompt,
    currentTitle,
    currentPrompt,
    dirty,
    canSave,
    saved,
    setSaved,
    confirmDelete,
    setConfirmDelete,
    setEditor,
    clearDraft: () => setDraft(null),
  }
}

type DetailState = Extract<ReturnType<typeof useAutomationDetailState>, { item: Schedule }>
type ScheduleActions = ReturnType<typeof useScheduleActions>

function AutomationHeaderActions({ s, change }: { s: DetailState; change: ScheduleActions }) {
  const { item } = s
  const active = item.status === 'active'
  const runAction = (fn: () => void) => () => {
    s.setSaved(false)
    fn()
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AutomationStatusBadge status={item.status} />
          {item.owner_name && (
            <span className="text-xs text-muted-foreground">
              {t('Owner · {{name}}', { name: item.owner_name })}
            </span>
          )}
        </div>
        <Button
          variant="outline"
          aria-pressed={Boolean(item.pinned)}
          disabled={s.actions.pin.isPending}
          onClick={runAction(() => s.actions.pin.mutate(!item.pinned))}
        >
          <Pin aria-hidden="true" />
          {item.pinned ? t('Unpin', { ns: 'shell' }) : t('Pin', { ns: 'shell' })}
        </Button>
      </div>
      {item.disabled_reason && (
        <div
          role="status"
          className="rounded-lg border border-status-attention bg-background px-3 py-2 text-xs text-status-attention"
        >
          {t('Paused reason: {{reason}}', { reason: item.disabled_reason })}
        </div>
      )}
      {s.isOwner && (active || item.status === 'paused') && (
        <div className="flex flex-wrap items-center gap-2">
          {active && (
            <Button variant="primary" disabled={change.isPending} onClick={runAction(() => change.run(item))}>
              <Play aria-hidden="true" />
              {t('Run now')}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={change.isPending}
            onClick={runAction(() => change.mutate({ item }))}
          >
            {active && <Pause aria-hidden="true" />}
            {active ? t('Pause') : t('Resume')}
          </Button>
        </div>
      )}
      <Notice error={(change.variables?.item.id === item.id && change.error) || s.actions.pin.error} />
      {change.isSuccess && change.variables.requestId && change.variables.item.id === item.id && (
        <p role="status" className="text-xs text-status-success">
          {t('Run requested')}
        </p>
      )}
    </>
  )
}

function AutomationScheduleInfo(p: { item: Schedule; bots: Bot[]; environments: Environment[] }) {
  const { item, bots, environments } = p
  const taskDef = item.definition.task
  const botName =
    taskDef?.kind === 'dispatch_task'
      ? taskDef.botId
        ? (bots.find((b) => b.id === taskDef.botId)?.name ?? t('Selected bot'))
        : t('Default bot')
      : null
  const envName = item.definition.environmentId
    ? (environments.find((e) => e.id === item.definition.environmentId)?.name ?? t('Selected environment'))
    : t('Default environment', { ns: 'threads' })
  const { events, webhook, eachRun } = item.definition
  const runMode = events || webhook ? 'New task per run' : eachRun && EACH_RUN_KEYS[eachRun]
  const nextRun =
    item.status === 'active' && item.next_at ? formatShortTimestamp(item.next_at) : t('Not scheduled')
  const entries: [string, string | null][] = [
    [t('Time zone', { ns: 'personal' }), item.definition.timezone],
    [t('Next run'), nextRun],
    [t('Bot'), botName],
    [
      t('Run as'),
      item.run_as_user_id && item.run_as_user_id !== item.owner_id
        ? (item.run_as_name ?? t('Member unavailable'))
        : null,
    ],
    [t('Environment', { ns: 'shell' }), taskDef?.kind === 'dispatch_task' ? envName : null],
    [t('Run mode'), runMode ? t(runMode) : null],
  ]
  const rows = entries.filter(([, value]) => value != null)
  return (
    <div
      data-slot="automation-schedule-info"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">{t('Schedule')}</span>
        <span className="inline-flex items-center gap-1 font-medium text-foreground">
          <Clock3 aria-hidden="true" />
          {formatAutomationTrigger(item.definition)}
        </span>
      </div>
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{label}</span>
          <span className="truncate tabular-nums text-foreground">{value}</span>
        </div>
      ))}
    </div>
  )
}

function AutomationEditorForm({ s }: { s: DetailState }) {
  const { update } = s.actions
  const submit = () =>
    update.mutate(
      {
        version: s.item.version,
        definition: buildAutomationUpdateDefinition(s.item, {
          title: s.currentTitle,
          prompt: s.currentPrompt,
        }),
      },
      {
        onSuccess: () => {
          s.clearDraft()
          s.setSaved(true)
        },
      },
    )
  return (
    <form
      data-slot="automation-editor"
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (s.canSave && !update.isPending) submit()
      }}
    >
      <h3 className="text-xs font-semibold text-muted-foreground">{t('Edit settings')}</h3>
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
        {t('Title', { ns: 'threads' })}
        <Input
          aria-label={t('Automation title')}
          required
          maxLength={200}
          disabled={update.isPending}
          value={s.currentTitle}
          onChange={(e) => s.setEditor({ title: e.currentTarget.value, prompt: s.currentPrompt })}
        />
      </label>
      {(s.promptEditable || s.serverPrompt) && (
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('Instructions')}
          <Textarea
            aria-label={t('Automation instructions')}
            rows={4}
            required
            maxLength={8000}
            disabled={update.isPending}
            readOnly={!s.promptEditable}
            value={s.currentPrompt}
            onChange={(e) => s.setEditor({ title: s.currentTitle, prompt: e.currentTarget.value })}
          />
        </label>
      )}
      <Notice error={update.error} />
      {s.saved && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {t('Changes saved')}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {s.dirty && (
          <Button
            variant="outline"
            disabled={update.isPending}
            onClick={() => {
              update.reset()
              s.clearDraft()
            }}
          >
            {t('Reset')}
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!s.canSave || update.isPending}>
          {update.isPending ? t('Saving…') : t('Save changes')}
        </Button>
      </div>
    </form>
  )
}

function AutomationDeleteSection({ s, close }: { s: DetailState; close: () => void }) {
  const { remove } = s.actions
  const toggleConfirm = (next: boolean) => () => {
    remove.reset()
    s.setConfirmDelete(next)
  }
  return (
    <div data-slot="automation-delete-section" className="border-t pt-3">
      {!s.confirmDelete ? (
        <Button variant="outline" disabled={remove.isPending} onClick={toggleConfirm(true)}>
          <Trash2 aria-hidden="true" />
          {t('Delete automation')}
        </Button>
      ) : (
        <div
          data-slot="automation-delete-confirm"
          role="region"
          aria-label={t('Confirm delete automation')}
          className="flex flex-col gap-2.5 rounded-lg border border-destructive bg-card p-3"
        >
          <p className="text-xs text-foreground">
            {t('Delete "{{title}}"? Future runs will stop.', { title: s.item.definition.title })}
          </p>
          <Notice error={remove.error} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" disabled={remove.isPending} onClick={toggleConfirm(false)}>
              {t('Cancel', { ns: 'common' })}
            </Button>
            <Button
              variant="primary"
              disabled={remove.isPending}
              onClick={() => remove.mutate(s.item.version, { onSuccess: close })}
            >
              {remove.isPending ? t('Deleting…') : t('Confirm delete')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function AutomationDetailDrawer(p: {
  scope: string
  account: Account
  bots: Bot[]
  environments: Environment[]
  scheduleId: string
  open: OpenView
  change: ScheduleActions
  close: () => void
}) {
  useTranslation('planning')
  const s = useAutomationDetailState(p.scope, p.account, p.scheduleId)
  return (
    <Modal
      side="right"
      title={t('Automation details')}
      closeLabel={t('Close', { ns: 'shell' })}
      close={p.close}
    >
      <div data-slot="automation-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice error={s.detail.error} retry={s.detail.refetch} />
        {s.detail.isPending && <p role="status">{t('Loading…')}</p>}
        {s.detail.isSuccess && !s.item && (
          <p className="text-sm text-muted-foreground">{t('Automation not found')}</p>
        )}
        {s.item && (
          <>
            <AutomationHeaderActions s={s} change={p.change} />
            <AutomationScheduleInfo item={s.item} bots={p.bots} environments={p.environments} />
            {s.editable ? (
              <AutomationEditorForm s={s} />
            ) : (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-3">
                <h2 className="text-sm font-semibold text-foreground">{s.item.definition.title}</h2>
                {s.serverPrompt && (
                  <p className="whitespace-pre-wrap text-xs text-muted-foreground">{s.serverPrompt}</p>
                )}
              </div>
            )}
            <AutomationHistorySection
              scope={p.scope}
              account={p.account}
              scheduleId={p.scheduleId}
              open={p.open}
            />
            {s.isOwner && !s.item.deleted && <AutomationDeleteSection s={s} close={p.close} />}
          </>
        )}
      </div>
    </Modal>
  )
}
