import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { loadAutomationsApi, type Bot, type Environment, type Schedule } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Notice, localZone } from './controls'
import { AutomationEditorAdvanced } from './AutomationEditorAdvanced'
import { EditorBreadcrumb, InstructionsSection, MetadataPillBar } from './AutomationEditorShared'
import { templateDraftPreset, type AutomationTemplateId } from './AutomationTemplates'
import {
  automationTarget,
  buildNewAutomationDefinition,
  createDefaultAdvancedDraft,
  createDefaultTriggerDraft,
  isAdvancedDraftValid,
  isTriggerDraftValid,
  type AdvancedDraft,
  type TriggerDraft,
} from './AutomationTriggerModel'
import { type TriggerSourceMetadata } from './AutomationEventTriggerRow'
import {
  AutomationTriggerSection,
  buildRequiredConfigMap,
  useTriggerSourceMetadata,
} from './AutomationTriggerSection'

function initialCreateState(
  factory: Bot | undefined,
  templateId: AutomationTemplateId | undefined,
  locale: 'en' | 'zh-CN',
) {
  const preset = templateId ? templateDraftPreset(templateId, locale) : null
  return {
    requestId: crypto.randomUUID(),
    selected: factory,
    env: 'default',
    title: preset?.title ?? '',
    description: '',
    prompt: preset?.prompt ?? '',
    triggers: preset?.triggers ?? (createDefaultTriggerDraft() as TriggerDraft),
    advanced: createDefaultAdvancedDraft() as AdvancedDraft,
  }
}

type CreateDraft = ReturnType<typeof initialCreateState>

function CreateCanvasBody(p: {
  scope: string
  workspace: string
  bots: Bot[]
  environments: Environment[]
  bot?: Bot
  environmentId?: string
  meta: TriggerSourceMetadata
  timezone: string
  draft: CreateDraft
  pending: boolean
  error: unknown
  edit: (patch: Partial<CreateDraft>) => void
}) {
  const { t } = useTranslation('planning')
  const { draft, edit } = p
  const hasExternal = draft.triggers.events.length > 0 || draft.triggers.webhook.enabled
  return (
    <div className="capy-scroll flex-1 overflow-y-auto">
      <div data-slot="automation-editor" className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-6">
        <div className="flex flex-col gap-1">
          <Input
            variant="title"
            aria-label={t('Title', { ns: 'threads' })}
            placeholder={t('Automation title')}
            required
            maxLength={200}
            disabled={p.pending}
            value={draft.title}
            onChange={(e) => edit({ title: e.currentTarget.value })}
          />
          <Input
            variant="ghost"
            aria-label={t('Description', { ns: 'factory' })}
            placeholder={t('Optional description')}
            maxLength={2000}
            disabled={p.pending}
            value={draft.description}
            onChange={(e) => edit({ description: e.currentTarget.value })}
          />
        </div>
        {draft.selected && !p.bot && (
          <p role="alert" className="text-xs text-destructive">
            {t('This draft’s factory changed. Choose a factory to continue.', { ns: 'threads' })}
          </p>
        )}
        <MetadataPillBar
          mode="create"
          bots={p.bots}
          environments={p.environments}
          bot={p.bot}
          environmentId={p.environmentId}
          isDispatch
          hasExternal={hasExternal}
          eachRun={draft.advanced.eachRun}
          hasSingleThread={false}
          disabled={p.pending}
          onSelectBot={(selected) => edit({ selected, env: 'default' })}
          onSelectEnv={(env) => edit({ env })}
          onSelectEachRun={(eachRun) => edit({ advanced: { ...draft.advanced, eachRun } })}
        />
        <Notice error={p.error} />
        <AutomationTriggerSection
          scope={p.scope}
          workspace={p.workspace}
          meta={p.meta}
          timezone={p.timezone}
          draft={draft.triggers}
          disabled={p.pending}
          onChange={(triggers) => edit({ triggers })}
        />
        <InstructionsSection
          ariaLabel={t('Instructions')}
          value={draft.prompt}
          disabled={p.pending}
          onChange={(prompt) => edit({ prompt })}
        />
        <AutomationEditorAdvanced
          scope={p.scope}
          workspace={p.workspace}
          allowSlackNotify
          sameThreadLocked={!hasExternal && draft.advanced.eachRun === 'same_task'}
          draft={draft.advanced}
          disabled={p.pending}
          onChange={(advanced) => edit({ advanced })}
        />
      </div>
    </div>
  )
}

export function AutomationEditorCreate(p: {
  scope: string
  workspace: string
  factory?: Bot
  bots: Bot[]
  environments: Environment[]
  templateId?: AutomationTemplateId
  onBack: () => void
  onCreated: (schedule: Schedule, botId: string) => void
}) {
  const { t, i18n } = useTranslation('planning')
  const locale = i18n.resolvedLanguage === 'zh-CN' ? 'zh-CN' : 'en'
  const client = useQueryClient()
  const [draft, setDraft] = useState(() => initialCreateState(p.factory, p.templateId, locale))
  const { bot, environmentId, available } = automationTarget(
    p.bots,
    p.environments,
    draft.selected,
    draft.env === 'default' ? undefined : draft.env,
  )
  const meta = useTriggerSourceMetadata(
    p.scope,
    p.workspace,
    p.environments,
    environmentId,
    draft.triggers.events,
  )
  const requiredConfig = buildRequiredConfigMap(meta)
  const timezone = localZone()
  const create = useMutation({
    networkMode: 'always',
    mutationFn: async (botId: string) => {
      const { automationsApi } = await loadAutomationsApi()
      const definition = buildNewAutomationDefinition({
        title: draft.title,
        description: draft.description,
        prompt: draft.prompt,
        botId,
        environmentId,
        timezone,
        triggers: draft.triggers,
        advanced: draft.advanced,
        locale,
      })
      return automationsApi.createAutomation(p.workspace, draft.requestId, definition)
    },
    onSuccess: ({ schedule }, botId) => {
      void client.invalidateQueries({ queryKey: [p.scope, 'schedules'] })
      p.onCreated(schedule, botId)
    },
  })
  const edit = (patch: Partial<CreateDraft>) => {
    setDraft({ ...draft, ...patch, requestId: crypto.randomUUID() })
    create.reset()
  }
  const hasExternal = draft.triggers.events.length > 0 || draft.triggers.webhook.enabled
  const sameThreadLocked = !hasExternal && draft.advanced.eachRun === 'same_task'
  const ready =
    !!bot &&
    available &&
    !create.isPending &&
    !!draft.title.trim() &&
    !!draft.prompt.trim() &&
    isTriggerDraftValid(draft.triggers, requiredConfig) &&
    isAdvancedDraftValid(draft.advanced, sameThreadLocked)

  return (
    <form
      data-slot="automation-create"
      className="flex h-full min-w-0 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) create.mutate(bot.id)
      }}
    >
      <div
        data-slot="automation-editor-header"
        className="flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3"
      >
        <EditorBreadcrumb current={t('New automation', { ns: 'threads' })} onBack={p.onBack} />
        <Button variant="primary" type="submit" disabled={!ready}>
          {create.isPending ? t('Creating…', { ns: 'threads' }) : t('Create automation')}
        </Button>
      </div>
      <CreateCanvasBody
        scope={p.scope}
        workspace={p.workspace}
        bots={p.bots}
        environments={p.environments}
        bot={bot}
        environmentId={environmentId}
        meta={meta}
        timezone={timezone}
        draft={draft}
        pending={create.isPending}
        error={create.error}
        edit={edit}
      />
    </form>
  )
}
