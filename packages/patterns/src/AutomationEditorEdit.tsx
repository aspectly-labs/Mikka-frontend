import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import type { Account, Bot, Environment, Schedule } from '@mikka/client'
import { Input, SegmentedControl, Switch } from '@mikka/ui'
import { automationQuery } from './conversationQueries'
import { type OpenView } from './controls'
import { AutomationEditorAdvanced } from './AutomationEditorAdvanced'
import {
  AutomationEditHeaderBar,
  AutomationMissingView,
  AutomationStatusNotices,
  InstructionsSection,
  MetadataPillBar,
} from './AutomationEditorShared'
import { AutomationRunsTab } from './AutomationRunsTab'
import {
  definitionToAdvancedDraft,
  definitionToTriggerDraft,
  isAdvancedDraftValid,
  isTriggerDraftValid,
  sameDefinitionValue,
  serializeAutomationDefinition,
  type AdvancedDraft,
  type TriggerDraft,
} from './AutomationTriggerModel'
import {
  AutomationTriggerSection,
  buildRequiredConfigMap,
  useTriggerSourceMetadata,
} from './AutomationTriggerSection'
import { StatusPill } from './settings/shared'
import {
  canEditAutomationPrompt,
  formatShortTimestamp,
  getAutomationPrompt,
  useAutomationDetailActions,
  type useScheduleActions,
} from './schedule'

type EditDraft = {
  baseVersion: number
  title: string
  description: string
  prompt: string
  triggers: TriggerDraft
  advanced: AdvancedDraft
}

function useEditAutomationState(
  scope: string,
  account: Account,
  environments: Environment[],
  scheduleId: string,
  locale: 'en' | 'zh-CN',
) {
  const workspace = account.workspace.id
  const detail = useQuery({ ...automationQuery(scope, workspace, scheduleId), enabled: false })
  const item = detail.isSuccess ? detail.data.automation : null
  const actions = useAutomationDetailActions(scope, workspace, scheduleId)
  const [draft, setDraft] = useState<EditDraft | null>(null)
  const [saved, setSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const activeDraft = item && draft && draft.baseVersion === item.version ? draft : null
  const baseTriggers = item ? definitionToTriggerDraft(item.definition) : null
  const currentEvents = activeDraft ? activeDraft.triggers.events : (baseTriggers?.events ?? [])
  const meta = useTriggerSourceMetadata(
    scope,
    workspace,
    environments,
    item?.definition.environmentId,
    item?.code_review ? [] : currentEvents,
  )
  if (!item || !baseTriggers) return { detail, item: null }
  const def = item.definition
  const serverPrompt = getAutomationPrompt(def)
  const delegated = Boolean(item.run_as_user_id && item.run_as_user_id !== item.owner_id)
  const isOwner = item.owner_id === account.currentAccountId
  const editable =
    isOwner &&
    !item.code_review &&
    !(delegated && def.notify?.slack.postAsRunner) &&
    !item.deleted &&
    (item.status === 'active' || item.status === 'paused')
  const configEditable = editable && !delegated
  const promptEditable = configEditable && canEditAutomationPrompt(def)
  const baseDraft: EditDraft = {
    baseVersion: item.version,
    title: def.title,
    description: def.description ?? '',
    prompt: serverPrompt,
    triggers: baseTriggers,
    advanced: definitionToAdvancedDraft(def),
  }
  const current = activeDraft ?? baseDraft
  const toDef = (d: EditDraft, prompt: string) =>
    serializeAutomationDefinition({
      base: def,
      title: d.title,
      description: d.description,
      prompt,
      timezone: def.timezone,
      environmentId: def.environmentId,
      triggers: d.triggers,
      advanced: d.advanced,
      locale,
    })
  const candidate = toDef(current, promptEditable ? current.prompt : serverPrompt)
  const dirty = activeDraft !== null && !sameDefinitionValue(candidate, toDef(baseDraft, serverPrompt))
  const hasExternal = current.triggers.events.length > 0 || current.triggers.webhook.enabled
  const isDispatch = def.task?.kind === 'dispatch_task'
  const sameThreadLocked = !hasExternal && current.advanced.eachRun === 'same_task'
  const requiredConfig = buildRequiredConfigMap(meta)
  const canSave =
    editable &&
    dirty &&
    current.title.trim().length > 0 &&
    (!promptEditable || current.prompt.trim().length > 0) &&
    (!configEditable ||
      (isTriggerDraftValid(current.triggers, requiredConfig) &&
        isAdvancedDraftValid(current.advanced, sameThreadLocked)))
  const patch = (diff: Partial<Omit<EditDraft, 'baseVersion'>>) => {
    actions.update.reset()
    setSaved(false)
    setDraft({ ...current, ...diff, baseVersion: item.version })
  }
  const save = (busy: boolean) => {
    if (!canSave || busy) return
    actions.update.mutate(
      { version: item.version, definition: candidate },
      {
        onSuccess: () => {
          setDraft(null)
          setSaved(true)
        },
      },
    )
  }
  return {
    detail,
    item,
    actions,
    meta,
    isOwner,
    editable,
    configEditable,
    promptEditable,
    isDispatch,
    hasExternal,
    serverPrompt,
    current,
    dirty,
    canSave,
    saved,
    setSaved,
    confirmDelete,
    setConfirmDelete,
    patch,
    save,
  }
}

type EditState = Extract<ReturnType<typeof useEditAutomationState>, { item: Schedule }>

function EditHeroHeader(p: {
  s: EditState
  tab: 'config' | 'history'
  bots: Bot[]
  environments: Environment[]
  busy: boolean
  change: ReturnType<typeof useScheduleActions>
  onTab: (next: 'config' | 'history') => void
}) {
  const { t } = useTranslation('planning')
  const { s, tab, busy } = p
  const { item } = s
  const active = item.status === 'active'
  const canToggle = s.isOwner && !item.code_review && (active || item.status === 'paused')
  const boundBot =
    s.isDispatch && item.definition.task?.botId
      ? p.bots.find((b) => b.id === item.definition.task?.botId)
      : undefined
  const nextRun = tab === 'history' && active && item.next_at ? formatShortTimestamp(item.next_at) : null
  return (
    <div className="flex flex-col gap-3">
      {s.editable && tab === 'config' ? (
        <div className="flex flex-col gap-1">
          <Input
            variant="title"
            aria-label={t('Automation title')}
            required
            maxLength={200}
            disabled={busy}
            value={s.current.title}
            onChange={(e) => s.patch({ title: e.currentTarget.value })}
          />
          <Input
            variant="ghost"
            aria-label={t('Description', { ns: 'factory' })}
            placeholder={t('Optional description')}
            maxLength={2000}
            disabled={busy}
            value={s.current.description}
            onChange={(e) => s.patch({ description: e.currentTarget.value })}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-foreground">{item.definition.title}</h1>
          {item.definition.description && (
            <p className="text-sm text-muted-foreground">{item.definition.description}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            label={t('Active')}
            checked={active}
            disabled={!canToggle || s.dirty || busy}
            onCheckedChange={() => {
              s.setSaved(false)
              p.change.mutate({ item })
            }}
          />
          {item.owner_name && (
            <span className="text-xs text-muted-foreground">
              {t('Owner · {{name}}', { name: item.owner_name })}
            </span>
          )}
          {item.pinned && <StatusPill tone="neutral">{t('Pinned', { ns: 'shell' })}</StatusPill>}
          {nextRun && <StatusPill tone="neutral">{t('Next run') + ' · ' + nextRun}</StatusPill>}
          {item.disabled_reason && <StatusPill tone="attention">{item.disabled_reason}</StatusPill>}
        </div>
        <SegmentedControl
          label={t('Automation view')}
          value={tab}
          onValueChange={(next) => p.onTab(next as 'config' | 'history')}
          options={[
            { value: 'config', label: t('Configuration') },
            { value: 'history', label: t('History') },
          ]}
        />
      </div>
      {tab === 'config' && (
        <MetadataPillBar
          mode="edit"
          bots={p.bots}
          environments={p.environments}
          bot={boundBot}
          environmentId={item.definition.environmentId ?? boundBot?.environmentId ?? undefined}
          isDispatch={s.isDispatch}
          triggers={s.current.triggers}
          eachRun={s.current.advanced.eachRun}
          hasSingleThread={Boolean(item.definition.singleThreadId)}
          item={item}
          disabled={!s.configEditable || busy}
          onSelectEachRun={
            s.configEditable
              ? (eachRun) => s.patch({ advanced: { ...s.current.advanced, eachRun } })
              : undefined
          }
        />
      )}
    </div>
  )
}

function EditConfigBody(p: { scope: string; workspace: string; s: EditState; busy: boolean }) {
  const { t } = useTranslation('planning')
  const { s, busy } = p
  if (s.item.code_review) return null
  return (
    <>
      <AutomationTriggerSection
        scope={p.scope}
        workspace={p.workspace}
        item={s.item}
        meta={s.meta}
        timezone={s.item.definition.timezone}
        draft={s.current.triggers}
        disabled={!s.configEditable || busy}
        canManageKey={s.configEditable && !s.dirty && !busy}
        allowExternalTriggers={s.isDispatch}
        onChange={(triggers) => s.patch({ triggers })}
      />
      {(s.promptEditable || s.serverPrompt) && (
        <InstructionsSection
          ariaLabel={t('Automation instructions')}
          value={s.current.prompt}
          disabled={busy}
          readOnly={!s.promptEditable}
          onChange={(prompt) => s.patch({ prompt })}
        />
      )}
      {s.configEditable && (
        <AutomationEditorAdvanced
          scope={p.scope}
          workspace={p.workspace}
          allowSlackNotify={s.isDispatch}
          sameThreadLocked={!s.hasExternal && s.current.advanced.eachRun === 'same_task'}
          draft={s.current.advanced}
          disabled={busy}
          onChange={(advanced) => s.patch({ advanced })}
        />
      )}
    </>
  )
}

function EditNotices(p: {
  s: EditState
  busy: boolean
  change: ReturnType<typeof useScheduleActions>
  onBack: () => void
}) {
  const { s, busy, change, onBack } = p
  const { item } = s
  const error =
    (change.variables?.item.id === item.id && change.error) || s.actions.pin.error || s.actions.update.error
  const runRequested = Boolean(
    change.isSuccess && change.variables.requestId && change.variables.item.id === item.id,
  )
  return (
    <AutomationStatusNotices
      title={item.definition.title}
      error={error}
      runRequested={runRequested}
      saved={s.saved}
      confirmDelete={s.confirmDelete}
      deletePending={busy}
      deleteError={s.actions.remove.error}
      onCancelDelete={() => s.setConfirmDelete(false)}
      onConfirmDelete={() => s.actions.remove.mutate(item.version, { onSuccess: onBack })}
    />
  )
}

export function AutomationEditorEdit(p: {
  scope: string
  account: Account
  bots: Bot[]
  environments: Environment[]
  scheduleId: string
  open: OpenView
  change: ReturnType<typeof useScheduleActions>
  onBack: () => void
}) {
  const { i18n } = useTranslation('planning')
  const locale = i18n.resolvedLanguage === 'zh-CN' ? 'zh-CN' : 'en'
  const [tab, setTab] = useState<'config' | 'history'>('config')
  const s = useEditAutomationState(p.scope, p.account, p.environments, p.scheduleId, locale)
  if (!s.item) {
    return (
      <AutomationMissingView
        error={s.detail.error}
        isPending={s.detail.isPending}
        isSuccess={s.detail.isSuccess}
        retry={() => void s.detail.refetch()}
        onBack={p.onBack}
      />
    )
  }
  const { item } = s

  const busy = p.change.isPending || s.actions.update.isPending || s.actions.remove.isPending
  const top = (
    <>
      <EditHeroHeader
        s={s}
        tab={tab}
        bots={p.bots}
        environments={p.environments}
        busy={busy}
        change={p.change}
        onTab={setTab}
      />
      <EditNotices s={s} busy={busy} change={p.change} onBack={p.onBack} />
    </>
  )

  return (
    <div data-slot="automation-detail" className="flex h-full min-w-0 flex-col">
      <AutomationEditHeaderBar
        title={item.definition.title}
        pinned={Boolean(item.pinned)}
        canRun={s.isOwner && !item.code_review && !s.dirty && item.status === 'active'}
        canDelete={s.isOwner && !item.code_review && !item.deleted}
        canSave={s.canSave}
        showSave={s.editable && tab === 'config'}
        busy={busy}
        pinPending={s.actions.pin.isPending}
        savePending={s.actions.update.isPending}
        onBack={p.onBack}
        onRun={() => {
          s.setSaved(false)
          p.change.run(item)
        }}
        onTogglePin={() => s.actions.pin.mutate(!item.pinned)}
        onRequestDelete={() => {
          s.actions.remove.reset()
          s.setConfirmDelete(true)
        }}
        onSave={() => s.save(busy)}
      />
      <div className="capy-scroll flex-1 overflow-y-auto">
        {tab === 'config' ? (
          <form
            data-slot="automation-editor"
            className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6"
            onSubmit={(e) => {
              e.preventDefault()
              s.save(busy)
            }}
          >
            {top}
            <EditConfigBody scope={p.scope} workspace={p.account.workspace.id} s={s} busy={busy} />
          </form>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
            {top}
            <AutomationRunsTab
              scope={p.scope}
              account={p.account}
              item={item}
              canViewBatches={s.isOwner || Boolean(item.can_take_over)}
              canManage={s.configEditable}
              open={p.open}
            />
          </div>
        )}
      </div>
    </div>
  )
}
