import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import type { Account, Bot, Environment, Schedule } from '@mikka/client'
import { Input, SegmentedControl, Switch } from '@mikka/ui'
import { Check } from 'lucide-react'
import { automationQuery } from './conversationQueries'
import { Notice, type OpenView } from './controls'
import { AutomationEditorAdvanced } from './AutomationEditorAdvanced'
import {
  AutomationEditHeaderBar,
  AutomationMissingView,
  DeleteConfirmBanner,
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
import { AutomationTriggerSection } from './AutomationTriggerSection'
import { StatusPill } from './settings/shared'
import {
  canEditAutomationPrompt,
  getAutomationPrompt,
  useAutomationDetailActions,
  type useScheduleActions,
} from './schedule'

type EditDraft = {
  baseVersion: number
  title: string
  description: string
  prompt: string
  environmentId?: string
  triggers: TriggerDraft
  advanced: AdvancedDraft
}

function useEditAutomationState(scope: string, account: Account, scheduleId: string, locale: 'en' | 'zh-CN') {
  const workspace = account.workspace.id
  const detail = useQuery({ ...automationQuery(scope, workspace, scheduleId), enabled: false })
  const item = detail.isSuccess ? detail.data.automation : null
  const actions = useAutomationDetailActions(scope, workspace, scheduleId)
  const [draft, setDraft] = useState<EditDraft | null>(null)
  const [saved, setSaved] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!item) return { detail, item }
  const def = item.definition
  const serverPrompt = getAutomationPrompt(def)
  const delegated = item.run_as_user_id && item.run_as_user_id !== item.owner_id
  const promptEditable = !delegated && canEditAutomationPrompt(def)
  const isOwner = item.owner_id === account.currentAccountId
  const editable =
    isOwner &&
    !(delegated && def.notify?.slack.postAsRunner) &&
    !item.deleted &&
    (item.status === 'active' || item.status === 'paused')
  const baseDraft: EditDraft = {
    baseVersion: item.version,
    title: def.title,
    description: def.description ?? '',
    prompt: serverPrompt,
    environmentId: def.environmentId,
    triggers: definitionToTriggerDraft(def),
    advanced: definitionToAdvancedDraft(def),
  }
  const activeDraft = draft && draft.baseVersion === item.version ? draft : null
  const current = activeDraft ?? baseDraft
  const toDef = (d: EditDraft, prompt: string) =>
    serializeAutomationDefinition({
      base: def,
      title: d.title,
      description: d.description,
      prompt,
      timezone: def.timezone,
      environmentId: d.environmentId,
      triggers: d.triggers,
      advanced: d.advanced,
      locale,
    })
  const candidate = toDef(current, promptEditable ? current.prompt : serverPrompt)
  const dirty = activeDraft !== null && !sameDefinitionValue(candidate, toDef(baseDraft, serverPrompt))
  const canSave =
    editable &&
    dirty &&
    current.title.trim().length > 0 &&
    (!promptEditable || current.prompt.trim().length > 0) &&
    isTriggerDraftValid(current.triggers) &&
    isAdvancedDraftValid(current.advanced)
  const patch = (diff: Partial<Omit<EditDraft, 'baseVersion'>>) => {
    actions.update.reset()
    setSaved(false)
    setDraft({ ...current, ...diff, baseVersion: item.version })
  }
  return {
    detail,
    item,
    actions,
    isOwner,
    editable,
    promptEditable,
    serverPrompt,
    current,
    candidate,
    dirty,
    canSave,
    saved,
    setSaved,
    confirmDelete,
    setConfirmDelete,
    patch,
    clearDraft: () => setDraft(null),
  }
}

type EditState = Extract<ReturnType<typeof useEditAutomationState>, { item: Schedule }>

function EditHeroHeader(p: {
  s: EditState
  tab: 'config' | 'runs'
  bots: Bot[]
  environments: Environment[]
  isDispatch: boolean
  hasExternal: boolean
  change: ReturnType<typeof useScheduleActions>
  onTab: (next: 'config' | 'runs') => void
}) {
  const { t } = useTranslation('planning')
  const { s, tab } = p
  const { item } = s
  const active = item.status === 'active'
  const canToggle = s.isOwner && (active || item.status === 'paused')
  const boundBot =
    p.isDispatch && item.definition.task?.botId
      ? p.bots.find((b) => b.id === item.definition.task?.botId)
      : undefined
  return (
    <div className="flex flex-col gap-3">
      {s.editable && tab === 'config' ? (
        <div className="flex flex-col gap-2">
          <Input
            aria-label={t('Automation title')}
            required
            maxLength={200}
            disabled={s.actions.update.isPending}
            value={s.current.title}
            onChange={(e) => s.patch({ title: e.currentTarget.value })}
          />
          <Input
            aria-label={t('Description', { ns: 'factory' })}
            placeholder={t('Optional description')}
            maxLength={2000}
            disabled={s.actions.update.isPending}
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
            disabled={!canToggle || p.change.isPending}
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
          {item.disabled_reason && <StatusPill tone="attention">{item.disabled_reason}</StatusPill>}
        </div>
        <SegmentedControl
          label={t('Automation view')}
          value={tab}
          onValueChange={(next) => p.onTab(next as 'config' | 'runs')}
          options={[
            { value: 'config', label: t('Configuration') },
            { value: 'runs', label: t('Runs') },
          ]}
        />
      </div>
      <MetadataPillBar
        mode="edit"
        bots={p.bots}
        environments={p.environments}
        bot={boundBot}
        environmentId={s.current.environmentId}
        isDispatch={p.isDispatch}
        hasExternal={p.hasExternal}
        eachRun={s.current.advanced.eachRun}
        hasSingleThread={Boolean(item.definition.singleThreadId)}
        item={item}
        disabled={!s.editable || s.actions.update.isPending}
        onSelectEnv={
          s.editable ? (env) => s.patch({ environmentId: env === 'default' ? undefined : env }) : undefined
        }
        onSelectEachRun={
          s.editable ? (eachRun) => s.patch({ advanced: { ...s.current.advanced, eachRun } }) : undefined
        }
      />
    </div>
  )
}

function EditStatusNotices(p: {
  s: EditState
  change: ReturnType<typeof useScheduleActions>
  onBack: () => void
}) {
  const { t } = useTranslation('planning')
  const { s } = p
  const { item } = s
  return (
    <>
      <Notice
        error={
          (p.change.variables?.item.id === item.id && p.change.error) ||
          s.actions.pin.error ||
          s.actions.update.error
        }
      />
      {p.change.isSuccess && p.change.variables.requestId && p.change.variables.item.id === item.id && (
        <p role="status" className="text-xs text-status-success">
          {t('Run requested')}
        </p>
      )}
      {s.saved && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {t('Changes saved')}
        </p>
      )}
      {s.confirmDelete && (
        <DeleteConfirmBanner
          title={item.definition.title}
          pending={s.actions.remove.isPending}
          error={s.actions.remove.error}
          onCancel={() => s.setConfirmDelete(false)}
          onConfirm={() => s.actions.remove.mutate(item.version, { onSuccess: p.onBack })}
        />
      )}
    </>
  )
}

function EditConfigBody(p: {
  scope: string
  workspace: string
  environments: Environment[]
  s: EditState
  isDispatch: boolean
  hasExternal: boolean
}) {
  const { t } = useTranslation('planning')
  const { s } = p
  return (
    <>
      <AutomationTriggerSection
        scope={p.scope}
        workspace={p.workspace}
        item={s.item}
        environments={p.environments}
        environmentId={s.current.environmentId}
        timezone={s.item.definition.timezone}
        draft={s.current.triggers}
        disabled={!s.editable || s.actions.update.isPending}
        canManageKey={s.editable}
        allowExternalTriggers={p.isDispatch}
        onChange={(triggers) => s.patch({ triggers })}
      />
      {(s.promptEditable || s.serverPrompt) && (
        <InstructionsSection
          ariaLabel={t('Automation instructions')}
          value={s.current.prompt}
          disabled={s.actions.update.isPending}
          readOnly={!s.editable || !s.promptEditable}
          onChange={(prompt) => s.patch({ prompt })}
        />
      )}
      {s.editable && (
        <AutomationEditorAdvanced
          scope={p.scope}
          workspace={p.workspace}
          allowSlackNotify={p.isDispatch}
          sameThreadLocked={!p.hasExternal && s.current.advanced.eachRun === 'same_task'}
          draft={s.current.advanced}
          disabled={s.actions.update.isPending}
          onChange={(advanced) => s.patch({ advanced })}
        />
      )}
    </>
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
  const [tab, setTab] = useState<'config' | 'runs'>('config')
  const s = useEditAutomationState(p.scope, p.account, p.scheduleId, locale)
  const item = s.item
  if (!item) {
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

  const isDispatch = item.definition.task?.kind === 'dispatch_task'
  const hasExternal = s.current.triggers.events.length > 0 || s.current.triggers.webhook.enabled
  const onSave = () => {
    if (!s.canSave || s.actions.update.isPending) return
    s.actions.update.mutate(
      { version: item.version, definition: s.candidate },
      {
        onSuccess: () => {
          s.clearDraft()
          s.setSaved(true)
        },
      },
    )
  }
  const top = (
    <>
      <EditHeroHeader
        s={s}
        tab={tab}
        bots={p.bots}
        environments={p.environments}
        isDispatch={isDispatch}
        hasExternal={hasExternal}
        change={p.change}
        onTab={setTab}
      />
      <EditStatusNotices s={s} change={p.change} onBack={p.onBack} />
    </>
  )

  return (
    <div data-slot="automation-detail" className="flex h-full min-w-0 flex-col">
      <AutomationEditHeaderBar
        title={item.definition.title}
        pinned={Boolean(item.pinned)}
        canRun={s.isOwner && item.status === 'active'}
        canDelete={s.isOwner && !item.deleted}
        canSave={s.canSave}
        showSave={s.editable && tab === 'config'}
        runPending={p.change.isPending}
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
        onSave={onSave}
      />
      <div className="capy-scroll flex-1 overflow-y-auto">
        {tab === 'config' ? (
          <form
            data-slot="automation-editor"
            className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6"
            onSubmit={(e) => {
              e.preventDefault()
              onSave()
            }}
          >
            {top}
            <EditConfigBody
              scope={p.scope}
              workspace={p.account.workspace.id}
              environments={p.environments}
              s={s}
              isDispatch={isDispatch}
              hasExternal={hasExternal}
            />
          </form>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
            {top}
            <AutomationRunsTab
              scope={p.scope}
              account={p.account}
              item={item}
              canManage={s.editable}
              open={p.open}
            />
          </div>
        )}
      </div>
    </div>
  )
}
