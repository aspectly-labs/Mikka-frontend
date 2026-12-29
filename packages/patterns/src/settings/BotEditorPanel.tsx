import { useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type Bot,
  type BotDetail,
  type BotEffort,
  type BotUpdate,
  type Environment,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Archive } from 'lucide-react'
import { Notice } from '../controls'
import { DispatchProfilePicker } from './DispatchProfile'
import { executionAgents } from '../ProviderMark'
import { Field, PickerField, renderConfirmModal, useAction, type SettingsT } from './shared'

type BotFormDraft = {
  name: string
  alias: string
  publicRole: string
  environmentId: string
  defaultAgent: string
  defaultProfileId: string
  effort: string
  visibility: 'private' | 'shared'
}

type DraftUpdater = <K extends keyof BotFormDraft>(key: K, value: BotFormDraft[K]) => void

function buildBotUpdatePatch(
  draft: BotFormDraft,
  detail: BotDetail,
  workspaceKind: 'personal' | 'team',
  initialProfileId: string,
): BotUpdate {
  const patch: BotUpdate = {
    name: draft.name.trim(),
    alias: draft.alias.trim() || null,
    publicRole: draft.publicRole.trim(),
    defaultAgent: draft.defaultAgent === 'none' ? null : (draft.defaultAgent as 'claude_code' | 'codex'),
    ...(draft.defaultProfileId === initialProfileId
      ? {}
      : { defaultProfileId: draft.defaultProfileId === 'none' ? null : draft.defaultProfileId }),
    effort: draft.effort === 'none' ? null : (draft.effort as BotEffort),
    visibility: workspaceKind === 'personal' ? 'private' : draft.visibility,
  }
  // Backend forbids changing/clearing an already-bound environmentId (Mikka/lib/bot-update.ts:50-54).
  if (!detail.environmentId && draft.environmentId !== 'none') patch.environmentId = draft.environmentId
  return patch
}

function renderBotIdentityFields(t: SettingsT, draft: BotFormDraft, onChange: DraftUpdater) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t('Bot name')}>
          <Input
            name="botName"
            required
            maxLength={40}
            value={draft.name}
            onChange={(e) => onChange('name', e.currentTarget.value)}
          />
        </Field>
        <Field label={t('Alias')}>
          <Input
            name="botAlias"
            pattern="[a-z0-9][a-z0-9_-]{0,31}"
            maxLength={32}
            placeholder="ops-bot"
            value={draft.alias}
            onChange={(e) => onChange('alias', e.currentTarget.value)}
          />
        </Field>
      </div>
      <Field label={t('Role description')}>
        <Input
          name="publicRole"
          maxLength={200}
          placeholder={t('Release checks and PR follow-ups')}
          value={draft.publicRole}
          onChange={(e) => onChange('publicRole', e.currentTarget.value)}
        />
      </Field>
    </>
  )
}

function renderBotConfigFields(
  t: SettingsT,
  draft: BotFormDraft,
  detail: BotDetail,
  workspaceKind: 'personal' | 'team',
  environments: Environment[],
  profiles: { id: string; name: string; enabled?: boolean }[],
  onChange: DraftUpdater,
) {
  const agentChoices = [{ id: 'none', label: t('Workspace default') }, ...executionAgents]
  const effortChoices = [
    { id: 'none', label: t('Model default') },
    { id: 'low', label: t('Low') },
    { id: 'medium', label: t('Medium') },
    { id: 'high', label: t('High') },
    { id: 'xhigh', label: t('Extra high') },
    { id: 'max', label: t('Max') },
  ]
  const visibilityChoices = [
    { id: 'private', label: t('Private') },
    { id: 'shared', label: t('Shared with team') },
  ]
  const envItems = [
    { id: 'none', label: t('No environment') },
    ...environments.map((e) => ({ id: e.id, label: e.name })),
  ]
  const boundEnv = detail.environmentId ? environments.find((e) => e.id === detail.environmentId) : null
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {detail.environmentId ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">{t('Environment')}</span>
          <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
            {t('{{name}} · Locked', { name: boundEnv?.name ?? detail.environmentId.slice(0, 8) })}
          </span>
        </div>
      ) : (
        <PickerField
          label={t('Environment')}
          value={draft.environmentId}
          items={envItems}
          change={(v) => onChange('environmentId', v)}
        />
      )}
      <PickerField
        label={t('Default agent')}
        value={draft.defaultAgent}
        items={agentChoices}
        change={(v) => onChange('defaultAgent', v)}
      />
      <DispatchProfilePicker
        label={t('Default agent profile')}
        value={draft.defaultProfileId}
        profiles={profiles}
        change={(v) => onChange('defaultProfileId', v)}
      />
      <PickerField
        label={t('Reasoning effort', { ns: 'threads' })}
        value={draft.effort}
        items={effortChoices}
        change={(v) => onChange('effort', v)}
      />
      {workspaceKind === 'team' ? (
        <PickerField
          label={t('Visibility')}
          value={draft.visibility}
          items={visibilityChoices}
          change={(v) => onChange('visibility', v as 'private' | 'shared')}
        />
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">{t('Visibility')}</span>
          <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">{t('Private')}</span>
        </div>
      )}
    </div>
  )
}

export type BotEditorProps = {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
  bot: Bot
  detail: BotDetail
  environments: Environment[]
  profiles: { id: string; name: string; enabled?: boolean }[]
  onSaved: () => void
}

export function BotEditor({
  scope,
  workspaceId,
  workspaceKind,
  bot,
  detail,
  environments,
  profiles,
  onSaved,
}: BotEditorProps) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const initialProfileId = useRef(detail.defaultProfileId ?? 'none').current
  const [draft, setDraft] = useState<BotFormDraft>({
    name: detail.name,
    alias: detail.alias ?? '',
    publicRole: detail.publicRole ?? '',
    environmentId: detail.environmentId ?? 'none',
    defaultAgent: detail.defaultAgent ?? 'none',
    defaultProfileId: detail.defaultProfileId ?? 'none',
    effort: detail.effort ?? 'none',
    visibility: detail.visibility ?? 'private',
  })
  const [intentId, setIntentId] = useState(() => crypto.randomUUID())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const rotate = () => setIntentId(crypto.randomUUID())
  const update: DraftUpdater = (key, value) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    rotate()
  }

  const save = useMutation({
    mutationFn: (patch: BotUpdate) => api.updateBot(bot.id, workspaceId, patch, intentId),
    onSuccess: async (updated) => {
      client.setQueryData([scope, 'botDetail', bot.id], updated)
      await client.invalidateQueries({ queryKey: [scope, 'bots'] })
      rotate()
    },
  })
  const archive = useAction(
    () => 'bot:archive:' + bot.id,
    (_, key) => api.archiveBot(workspaceId, bot.id, true, key),
    [
      [scope, 'bots'],
      [scope, 'archivedBots'],
    ],
  )
  const remove = useAction(
    () => 'bot:delete:' + bot.id,
    (_, key) => api.deleteBot(workspaceId, bot.id, key),
    [[scope, 'bots']],
  )
  const pending = save.isPending || archive.isPending || remove.isPending

  return (
    <form
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.name.trim() || pending) return
        save.mutate(buildBotUpdatePatch(draft, detail, workspaceKind, initialProfileId), {
          onSuccess: onSaved,
        })
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h3 className="font-semibold">{t('Configure Bot · {{name}}', { name: detail.name })}</h3>
        <Button onClick={onSaved}>{t('Collapse')}</Button>
      </div>
      <div inert={pending} className="flex flex-col gap-4">
        {renderBotIdentityFields(t, draft, update)}
        {renderBotConfigFields(t, draft, detail, workspaceKind, environments, profiles, update)}
      </div>
      <Notice error={save.error ?? archive.error ?? remove.error} />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          {!bot.coordinator && (
            <>
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => archive.mutate(undefined, { onSuccess: onSaved })}
              >
                <Archive />
                {t('Archive Bot')}
              </Button>
              <Button disabled={pending} onClick={() => setConfirmDelete(true)}>
                {t('Delete Bot')}
              </Button>
            </>
          )}
        </div>
        <Button type="submit" variant="primary" disabled={pending}>
          {t('Save changes')}
        </Button>
      </div>
      {confirmDelete &&
        renderConfirmModal(
          t('Delete {{name}}', { name: detail.name }),
          t('Deleting clears Bot chats. Threads and tasks stay.'),
          t('Confirm delete'),
          remove.error,
          remove.isPending,
          () => setConfirmDelete(false),
          () => remove.mutate(undefined, { onSuccess: onSaved }),
        )}
    </form>
  )
}
