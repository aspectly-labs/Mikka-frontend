import { useState } from 'react'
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
import { Field, PickerField, renderConfirmModal, useAction } from './shared'

const AGENT_CHOICES = [
  { id: 'none', label: '跟随工作区默认' },
  { id: 'claude_code', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
]
const EFFORT_CHOICES = [
  { id: 'none', label: '模型默认' },
  { id: 'low', label: '低' },
  { id: 'medium', label: '中' },
  { id: 'high', label: '高' },
  { id: 'xhigh', label: '极高' },
  { id: 'max', label: '最高' },
]
const VISIBILITY_CHOICES = [
  { id: 'private', label: '仅自己可见' },
  { id: 'shared', label: '团队共享' },
]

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
): BotUpdate {
  const patch: BotUpdate = {
    name: draft.name.trim(),
    alias: draft.alias.trim() || null,
    publicRole: draft.publicRole.trim(),
    defaultAgent: draft.defaultAgent === 'none' ? null : (draft.defaultAgent as 'claude_code' | 'codex'),
    defaultProfileId: draft.defaultProfileId === 'none' ? null : draft.defaultProfileId,
    effort: draft.effort === 'none' ? null : (draft.effort as BotEffort),
    visibility: workspaceKind === 'personal' ? 'private' : draft.visibility,
  }
  // Backend forbids changing/clearing an already-bound environmentId (Mikka/lib/bot-update.ts:50-54).
  if (!detail.environmentId && draft.environmentId !== 'none') patch.environmentId = draft.environmentId
  return patch
}

function renderBotIdentityFields(draft: BotFormDraft, onChange: DraftUpdater) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Bot 名称">
          <Input
            name="botName"
            required
            maxLength={40}
            value={draft.name}
            onChange={(e) => onChange('name', e.currentTarget.value)}
          />
        </Field>
        <Field label="调用别名">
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
      <Field label="职责说明">
        <Input
          name="publicRole"
          maxLength={200}
          placeholder="负责发布前检查与 PR 跟进"
          value={draft.publicRole}
          onChange={(e) => onChange('publicRole', e.currentTarget.value)}
        />
      </Field>
    </>
  )
}

function renderBotConfigFields(
  draft: BotFormDraft,
  detail: BotDetail,
  workspaceKind: 'personal' | 'team',
  environments: Environment[],
  profiles: { id: string; name: string; enabled?: boolean }[],
  onChange: DraftUpdater,
) {
  const envItems = [
    { id: 'none', label: '未绑定环境' },
    ...environments.map((e) => ({ id: e.id, label: e.name })),
  ]
  const boundEnv = detail.environmentId ? environments.find((e) => e.id === detail.environmentId) : null
  const enabledProfiles = profiles.filter((p) => p.enabled !== false || p.id === detail.defaultProfileId)
  const profileItems = [
    { id: 'none', label: '默认配置' },
    ...enabledProfiles.map((p) => ({ id: p.id, label: p.name })),
  ]
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {detail.environmentId ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">绑定环境</span>
          <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
            {(boundEnv?.name ?? detail.environmentId.slice(0, 8)) + ' · 已锁定'}
          </span>
        </div>
      ) : (
        <PickerField
          label="绑定环境"
          value={draft.environmentId}
          items={envItems}
          change={(v) => onChange('environmentId', v)}
        />
      )}
      <PickerField
        label="默认 Agent"
        value={draft.defaultAgent}
        items={AGENT_CHOICES}
        change={(v) => onChange('defaultAgent', v)}
      />
      <PickerField
        label="默认配置档"
        value={draft.defaultProfileId}
        items={profileItems}
        change={(v) => onChange('defaultProfileId', v)}
      />
      <PickerField
        label="推理强度"
        value={draft.effort}
        items={EFFORT_CHOICES}
        change={(v) => onChange('effort', v)}
      />
      {workspaceKind === 'team' ? (
        <PickerField
          label="可见范围"
          value={draft.visibility}
          items={VISIBILITY_CHOICES}
          change={(v) => onChange('visibility', v as 'private' | 'shared')}
        />
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">可见范围</span>
          <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">仅自己可见</span>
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
  const client = useQueryClient()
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
      onSaved()
    },
  })
  const archive = useAction(
    () => 'bot:archive:' + bot.id,
    (_, key) => api.archiveBot(workspaceId, bot.id, true, key),
    [
      [scope, 'bots'],
      [scope, 'archivedBots'],
    ],
    onSaved,
  )
  const remove = useAction(
    () => 'bot:delete:' + bot.id,
    (_, key) => api.deleteBot(workspaceId, bot.id, key),
    [[scope, 'bots']],
    () => {
      setConfirmDelete(false)
      onSaved()
    },
  )

  return (
    <form
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!draft.name.trim() || save.isPending) return
        save.mutate(buildBotUpdatePatch(draft, detail, workspaceKind))
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h3 className="font-semibold">配置 Bot · {detail.name}</h3>
        <Button onClick={onSaved}>收起</Button>
      </div>
      {renderBotIdentityFields(draft, update)}
      {renderBotConfigFields(draft, detail, workspaceKind, environments, profiles, update)}
      <Notice error={save.error ?? archive.error ?? remove.error} />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          {!bot.coordinator && (
            <>
              <Button
                variant="outline"
                disabled={archive.isPending}
                onClick={() => archive.mutate(undefined)}
              >
                <Archive />
                归档 Bot
              </Button>
              <Button disabled={remove.isPending} onClick={() => setConfirmDelete(true)}>
                删除 Bot
              </Button>
            </>
          )}
        </div>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          保存配置
        </Button>
      </div>
      {confirmDelete &&
        renderConfirmModal(
          '删除 ' + detail.name,
          '删除后将清除此 Bot 的聊天记录，已派发的线程与任务会继续保留',
          '确认删除',
          remove.error,
          remove.isPending,
          () => setConfirmDelete(false),
          () => remove.mutate(undefined),
        )}
    </form>
  )
}
