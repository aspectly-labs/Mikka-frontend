import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type Bot,
  type BotDetail,
  type BotEffort,
  type BotUpdate,
  type Environment,
} from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { Archive, Bot as BotIcon, ChevronDown, Plus, Search, Wrench } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Field, Row, useAction } from './shared'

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

function PickerField({
  label,
  value,
  items,
  change,
}: {
  label: string
  value: string
  items: { id: string; label: string }[]
  change: (next: string) => void
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium">{label}</span>
      <Picker label={label} value={value} items={items} change={change}>
        <span className="truncate">{items.find((i) => i.id === value)?.label}</span>
        <ChevronDown />
      </Picker>
    </div>
  )
}

function BotEditor({
  scope,
  workspaceId,
  workspaceKind,
  bot,
  detail,
  environments,
  profiles,
  onSaved,
}: {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
  bot: Bot
  detail: BotDetail
  environments: Environment[]
  profiles: { id: string; name: string; enabled?: boolean }[]
  onSaved: () => void
}) {
  const client = useQueryClient()
  const [name, setName] = useState(detail.name)
  const [alias, setAlias] = useState(detail.alias ?? '')
  const [publicRole, setPublicRole] = useState(detail.publicRole ?? '')
  const [environmentId, setEnvironmentId] = useState(detail.environmentId ?? 'none')
  const [defaultAgent, setDefaultAgent] = useState(detail.defaultAgent ?? 'none')
  const [defaultProfileId, setDefaultProfileId] = useState(detail.defaultProfileId ?? 'none')
  const [effort, setEffort] = useState(detail.effort ?? 'none')
  const [visibility, setVisibility] = useState<'private' | 'shared'>(detail.visibility ?? 'private')
  const [intentId, setIntentId] = useState(() => crypto.randomUUID())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const rotate = () => setIntentId(crypto.randomUUID())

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
    <form
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        if (!name.trim() || save.isPending) return
        const patch: BotUpdate = {
          name: name.trim(),
          alias: alias.trim() || null,
          publicRole: publicRole.trim(),
          defaultAgent: defaultAgent === 'none' ? null : (defaultAgent as 'claude_code' | 'codex'),
          defaultProfileId: defaultProfileId === 'none' ? null : defaultProfileId,
          effort: effort === 'none' ? null : (effort as BotEffort),
          visibility: workspaceKind === 'personal' ? 'private' : visibility,
        }
        // Backend forbids changing/clearing an already-bound environmentId (Mikka/lib/bot-update.ts:50-54).
        if (!detail.environmentId && environmentId !== 'none') patch.environmentId = environmentId
        save.mutate(patch)
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
        <h3 className="font-semibold">配置 Bot · {detail.name}</h3>
        <Button onClick={onSaved}>收起</Button>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Bot 名称">
          <Input
            name="botName"
            required
            maxLength={40}
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value)
              rotate()
            }}
          />
        </Field>
        <Field label="调用别名">
          <Input
            name="botAlias"
            pattern="[a-z0-9][a-z0-9_-]{0,31}"
            maxLength={32}
            placeholder="ops-bot"
            value={alias}
            onChange={(e) => {
              setAlias(e.currentTarget.value)
              rotate()
            }}
          />
        </Field>
      </div>
      <Field label="职责说明">
        <Input
          name="publicRole"
          maxLength={200}
          placeholder="负责发布前检查与 PR 跟进"
          value={publicRole}
          onChange={(e) => {
            setPublicRole(e.currentTarget.value)
            rotate()
          }}
        />
      </Field>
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
            value={environmentId}
            items={envItems}
            change={(v) => {
              setEnvironmentId(v)
              rotate()
            }}
          />
        )}
        <PickerField
          label="默认 Agent"
          value={defaultAgent}
          items={AGENT_CHOICES}
          change={(v) => {
            setDefaultAgent(v)
            rotate()
          }}
        />
        <PickerField
          label="默认配置档"
          value={defaultProfileId}
          items={profileItems}
          change={(v) => {
            setDefaultProfileId(v)
            rotate()
          }}
        />
        <PickerField
          label="推理强度"
          value={effort}
          items={EFFORT_CHOICES}
          change={(v) => {
            setEffort(v)
            rotate()
          }}
        />
        {workspaceKind === 'team' ? (
          <PickerField
            label="可见范围"
            value={visibility}
            items={VISIBILITY_CHOICES}
            change={(v) => {
              setVisibility(v as 'private' | 'shared')
              rotate()
            }}
          />
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium">可见范围</span>
            <span className="rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">仅自己可见</span>
          </div>
        )}
      </div>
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
      {confirmDelete && (
        <Modal title={'删除 ' + detail.name} close={() => setConfirmDelete(false)}>
          <p className="text-sm text-muted-foreground">
            删除后将清除此 Bot 的聊天记录，已派发的线程与任务会继续保留
          </p>
          <Notice error={remove.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              取消
            </Button>
            <Button variant="primary" disabled={remove.isPending} onClick={() => remove.mutate(undefined)}>
              确认删除
            </Button>
          </div>
        </Modal>
      )}
    </form>
  )
}

export function BotsPanel({
  scope,
  workspaceId,
  workspaceKind,
  bots,
  environments,
  createBot,
}: {
  scope: string
  workspaceId: string
  workspaceKind: 'personal' | 'team'
  bots: Bot[]
  environments: Environment[]
  createBot: () => void
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selectedBot = bots.find((b) => b.id === selectedId) ?? null
  const detail = useQuery({
    queryKey: [scope, 'botDetail', selectedId],
    queryFn: ({ signal }) => api.botDetail(selectedId!, workspaceId, signal),
    enabled: Boolean(selectedId),
  })
  const profiles = useQuery({
    queryKey: [scope, 'agentProfiles'],
    queryFn: ({ signal }) => api.agentProfiles(workspaceId, signal),
    enabled: Boolean(selectedId),
  })
  const archived = useQuery({
    queryKey: [scope, 'archivedBots'],
    queryFn: ({ signal }) => api.archivedBots(workspaceId, signal),
  })
  const restore = useAction(
    (botId: string) => 'bot:restore:' + botId,
    (botId, key) => api.archiveBot(workspaceId, botId, false, key),
    [
      [scope, 'bots'],
      [scope, 'archivedBots'],
    ],
  )

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">管理工作区 Bot 的模型配置、环境绑定与生命周期</p>
        <Button variant="primary" onClick={createBot}>
          <Plus />
          新建 Bot
        </Button>
      </div>

      <CardList>
        {!bots.length && <p className="p-4 text-sm text-muted-foreground">暂无 Bot</p>}
        {bots.map((b) => {
          const env = environments.find((e) => e.id === b.environmentId)
          return (
            <Row
              key={b.id}
              title={
                <span className="inline-flex items-center gap-2">
                  <BotIcon aria-hidden="true" />
                  <span>{b.name + (b.coordinator ? ' · 默认' : '')}</span>
                </span>
              }
              meta={
                (env ? env.name : '未绑定环境') +
                ' · ' +
                (b.visibility === 'shared' ? '团队共享' : '仅自己可见')
              }
            >
              <Button
                variant="outline"
                aria-label={'配置 ' + b.name}
                onClick={() => setSelectedId(selectedId === b.id ? null : b.id)}
              >
                {selectedId === b.id ? '收起' : '配置'}
              </Button>
            </Row>
          )
        })}
      </CardList>

      {selectedBot && detail.isPending && <p role="status">正在加载 Bot 配置…</p>}
      {selectedBot && <Notice error={detail.error} retry={detail.refetch} />}
      {selectedBot && detail.data && (
        <BotEditor
          key={detail.data.id}
          scope={scope}
          workspaceId={workspaceId}
          workspaceKind={workspaceKind}
          bot={selectedBot}
          detail={detail.data}
          environments={environments}
          profiles={profiles.data?.profiles ?? []}
          onSaved={() => setSelectedId(null)}
        />
      )}

      <Notice error={archived.error ?? restore.error} retry={archived.refetch} />
      {archived.data && archived.data.bots.length > 0 && (
        <Block title={'已归档 Bot · ' + archived.data.bots.length}>
          <CardList>
            {archived.data.bots.map((item) => (
              <Row key={item.id} title={item.name}>
                <Button
                  variant="outline"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(item.id)}
                >
                  取消归档
                </Button>
              </Row>
            ))}
          </CardList>
        </Block>
      )}
    </section>
  )
}

export function SkillsMcpPanel({
  scope,
  workspaceId,
  bots,
  environments,
}: {
  scope: string
  workspaceId: string
  bots: Bot[]
  environments: Environment[]
}) {
  const client = useQueryClient()
  const [query, setQuery] = useState('')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [showAddMcp, setShowAddMcp] = useState(false)
  const [confirmRemoveMcp, setConfirmRemoveMcp] = useState<{ id: string; name: string } | null>(null)
  const [mcpName, setMcpName] = useState('')
  const [mcpUrl, setMcpUrl] = useState('')
  const [mcpTransport, setMcpTransport] = useState<'http' | 'sse'>('http')
  const [selectedBotId, setSelectedBotId] = useState(bots[0]?.id ?? '')
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null)

  const skillsKey = [scope, 'skills']
  const mcpKey = [scope, 'mcp', 'personal']
  const mcpConnKey = [scope, 'mcp', 'connections', workspaceId]
  const wsMcpKey = [scope, 'mcp', 'workspace']
  const trimmedCatalog = catalogSearch.trim()

  const skills = useQuery({ queryKey: skillsKey, queryFn: ({ signal }) => api.skills(signal) })
  const catalog = useQuery({
    queryKey: [scope, 'skills', 'search', trimmedCatalog],
    queryFn: ({ signal }) => api.searchSkills(trimmedCatalog, 0, signal),
    enabled: trimmedCatalog.length === 0 || trimmedCatalog.length >= 2,
  })
  const personalMcp = useQuery({ queryKey: mcpKey, queryFn: ({ signal }) => api.mcpServers(signal) })
  const mcpConns = useQuery({
    queryKey: mcpConnKey,
    queryFn: ({ signal }) => api.mcpConnections(signal),
  })
  const wsMcp = useQuery({
    queryKey: wsMcpKey,
    queryFn: ({ signal }) => api.workspaceMcpServers(workspaceId, signal),
  })
  const activeBot = bots.find((b) => b.id === selectedBotId) ?? bots[0]
  const botInstKey = [scope, 'botInstructions', activeBot?.id]
  const botInst = useQuery({
    queryKey: botInstKey,
    queryFn: ({ signal }) => api.botInstructions(activeBot!.id, workspaceId, signal),
    enabled: Boolean(activeBot?.id),
  })

  const toggleSkill = useAction(
    ({ id, enabled }: { id: string; enabled: boolean }) => 'sk:t:' + id + ':' + String(enabled),
    ({ id, enabled }, key) => api.toggleSkill(id, enabled, key),
    [skillsKey],
  )
  const installSkill = useAction(
    ({ source, slug }: { source: string; slug: string }) => 'sk:i:' + source + ':' + slug,
    (input, key) => api.installSkill(input, key),
    [skillsKey],
  )
  const removeSkill = useAction(
    (id: string) => 'sk:d:' + id,
    (id, key) => api.deleteSkill(id, key),
    [skillsKey],
  )
  const toggleMcp = useAction(
    ({ id, enabled, revision }: { id: string; enabled: boolean; revision: number }) =>
      'mcp:t:' + id + ':' + String(enabled) + ':' + String(revision),
    ({ id, enabled }, key) => api.toggleMcpServer(id, enabled, key),
    [mcpKey, mcpConnKey],
  )
  const toggleWsMcp = useAction(
    ({ id, enabled, revision }: { id: string; enabled: boolean; revision: number }) =>
      'wsmcp:t:' + id + ':' + String(enabled) + ':' + String(revision),
    ({ id, enabled, revision }, key) => api.toggleWorkspaceMcpServer(workspaceId, id, enabled, revision, key),
    [wsMcpKey],
  )
  const createMcp = useAction(
    () => 'mcp:c:' + mcpName.trim() + ':' + mcpUrl.trim() + ':' + mcpTransport,
    (_, key) =>
      api.createMcpServer(
        { name: mcpName.trim(), url: mcpUrl.trim(), transport: mcpTransport, enabled: true },
        key,
      ),
    [mcpKey, mcpConnKey],
    () => {
      setMcpName('')
      setMcpUrl('')
      setShowAddMcp(false)
    },
  )
  const removeMcp = useAction(
    (id: string) => 'mcp:d:' + id,
    (id, key) => api.deleteMcpServer(id, key),
    [mcpKey, mcpConnKey],
    () => setConfirmRemoveMcp(null),
  )
  const bindEnvMcp = useAction(
    ({ serverId, environmentIds }: { serverId: string; environmentIds: string[] }) =>
      'mcp:e:' + serverId + ':' + [...environmentIds].sort().join(','),
    ({ serverId, environmentIds }, key) => api.setMcpEnvironments(serverId, workspaceId, environmentIds, key),
    [mcpConnKey],
  )
  const saveInst = useAction(
    (text: string) => 'bot:inst:' + activeBot!.id + ':' + text,
    (text: string, key) => api.updateBotInstructions(activeBot!.id, workspaceId, text, key),
    undefined,
    (data) => {
      client.setQueryData(botInstKey, data)
      setInstructionsDraft(null)
    },
  )

  const filter = query.trim().toLowerCase()
  const filteredSkills = (skills.data?.skills ?? []).filter(
    (s) => !filter || (s.name + ' ' + s.source + ' ' + s.slug).toLowerCase().includes(filter),
  )
  const filteredMcp = (personalMcp.data?.servers ?? []).filter(
    (s) => !filter || (s.name + ' ' + (s.url ?? '')).toLowerCase().includes(filter),
  )
  const filteredWsMcp = (wsMcp.data?.servers ?? []).filter(
    (s) => !filter || (s.name + ' ' + s.url).toLowerCase().includes(filter),
  )
  const installedKeys = new Set((skills.data?.skills ?? []).map((s) => s.source + '/' + s.slug))
  const hydratedEnvByServer = new Map((mcpConns.data?.servers ?? []).map((s) => [s.id, s.environmentIds]))
  const activeBotEnv = environments.find((e) => e.id === activeBot?.environmentId)
  const currentInstructions = instructionsDraft ?? botInst.data?.instructions ?? ''

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <Input
            type="search"
            aria-label="搜索技能与 MCP"
            placeholder="搜索已安装技能或 MCP 服务器…"
            maxLength={80}
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </div>
        <Button variant="outline" onClick={() => setShowAddMcp(true)}>
          <Plus />
          添加 MCP
        </Button>
      </div>

      <Notice
        error={
          skills.error ??
          personalMcp.error ??
          mcpConns.error ??
          wsMcp.error ??
          toggleSkill.error ??
          installSkill.error ??
          removeSkill.error ??
          toggleMcp.error ??
          toggleWsMcp.error ??
          removeMcp.error ??
          bindEnvMcp.error ??
          saveInst.error
        }
        retry={() => {
          void skills.refetch()
          void personalMcp.refetch()
          void mcpConns.refetch()
        }}
      />

      <Block title={'已安装技能 · ' + filteredSkills.length}>
        {skills.isPending && <p role="status">正在加载技能…</p>}
        <CardList>
          {!skills.isPending && !filteredSkills.length && (
            <p className="p-4 text-xs text-muted-foreground">暂无匹配技能</p>
          )}
          {filteredSkills.map((skill) => (
            <Row key={skill.id} title={skill.name} meta={skill.source + ' · ' + skill.slug}>
              <Button
                variant="outline"
                aria-pressed={skill.enabled}
                disabled={toggleSkill.isPending}
                onClick={() => toggleSkill.mutate({ id: skill.id, enabled: !skill.enabled })}
              >
                {skill.enabled ? '已启用' : '已停用'}
              </Button>
              <Button disabled={removeSkill.isPending} onClick={() => removeSkill.mutate(skill.id)}>
                移除
              </Button>
            </Row>
          ))}
        </CardList>
      </Block>

      <Block
        title="技能目录"
        action={
          <div className="flex items-center gap-2">
            <Search aria-hidden="true" />
            <Input
              type="search"
              aria-label="搜索技能目录"
              placeholder="输入 2 个以上字符检索目录…"
              maxLength={80}
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.currentTarget.value)}
            />
          </div>
        }
      >
        <Notice error={catalog.error} retry={catalog.refetch} />
        {catalog.isPending && <p role="status">正在检索技能目录…</p>}
        {catalog.data && (
          <CardList>
            {!catalog.data.data.length && (
              <p className="p-4 text-xs text-muted-foreground">未找到匹配的目录技能</p>
            )}
            {catalog.data.data.slice(0, 6).map((item) => {
              const installed = installedKeys.has(item.source + '/' + item.slug)
              return (
                <Row key={item.id} title={item.name} meta={item.source + ' · ' + item.installs + ' 次安装'}>
                  <Button
                    variant="outline"
                    disabled={installed || installSkill.isPending}
                    onClick={() => installSkill.mutate({ source: item.source, slug: item.slug })}
                  >
                    {installed ? '已安装' : '安装'}
                  </Button>
                </Row>
              )
            })}
          </CardList>
        )}
      </Block>

      <Block title={'MCP 服务器 · ' + (filteredMcp.length + filteredWsMcp.length)}>
        <CardList>
          {!personalMcp.isPending && !filteredMcp.length && !filteredWsMcp.length && (
            <p className="p-4 text-xs text-muted-foreground">暂无 MCP 服务器</p>
          )}
          {filteredWsMcp.map((srv) => (
            <Row
              key={srv.id}
              title={
                <span className="inline-flex items-center gap-2">
                  <Wrench aria-hidden="true" />
                  <span>{srv.name + ' · 工作区'}</span>
                </span>
              }
              meta={srv.url + ' · ' + srv.toolCount + ' 个工具'}
            >
              <Button
                variant="outline"
                aria-pressed={srv.enabled}
                disabled={toggleWsMcp.isPending}
                onClick={() =>
                  toggleWsMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })
                }
              >
                {srv.enabled ? '已启用' : '已停用'}
              </Button>
            </Row>
          ))}
          {filteredMcp.map((srv) => (
            <Row
              key={srv.id}
              title={
                <span className="inline-flex items-center gap-2">
                  <Wrench aria-hidden="true" />
                  <span>{srv.name}</span>
                </span>
              }
              meta={(srv.url ?? '本地命令') + ' · ' + srv.transport.toUpperCase()}
            >
              <Button
                variant="outline"
                aria-pressed={srv.enabled}
                disabled={toggleMcp.isPending}
                onClick={() =>
                  toggleMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })
                }
              >
                {srv.enabled ? '已启用' : '已停用'}
              </Button>
              <Button
                disabled={removeMcp.isPending}
                onClick={() => setConfirmRemoveMcp({ id: srv.id, name: srv.name })}
              >
                删除
              </Button>
            </Row>
          ))}
        </CardList>
      </Block>

      {activeBot && (
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">按 Bot 分配 MCP 与专属指令</h2>
            <Picker
              label="选择 Bot"
              value={activeBot.id}
              items={bots.map((b) => ({ id: b.id, label: b.name }))}
              change={(id) => {
                setSelectedBotId(id)
                setInstructionsDraft(null)
              }}
            >
              <span className="truncate">{activeBot.name}</span>
              <ChevronDown />
            </Picker>
          </div>
          {activeBotEnv ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                当前环境：{activeBotEnv.name} · 勾选分配给此 Bot 环境的个人 MCP
              </p>
              {mcpConns.isPending ? (
                <p role="status" className="text-xs text-muted-foreground">
                  正在读取环境绑定…
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(personalMcp.data?.servers ?? []).map((srv) => {
                    const wsEnvIds = new Set(environments.map((e) => e.id))
                    const rawEnvIds = hydratedEnvByServer.get(srv.id)
                    const ready = rawEnvIds !== undefined && !mcpConns.isError
                    const wsBoundIds = (rawEnvIds ?? []).filter((id) => wsEnvIds.has(id))
                    const bound = wsBoundIds.includes(activeBotEnv.id)
                    const nextIds = bound
                      ? wsBoundIds.filter((id) => id !== activeBotEnv.id)
                      : [...wsBoundIds, activeBotEnv.id]
                    return (
                      <Button
                        key={srv.id}
                        variant="outline"
                        aria-pressed={bound}
                        disabled={!ready || bindEnvMcp.isPending}
                        onClick={() => bindEnvMcp.mutate({ serverId: srv.id, environmentIds: nextIds })}
                      >
                        {srv.name + ' · ' + (bound ? '已分配' : '未分配')}
                      </Button>
                    )
                  })}
                  {!personalMcp.data?.servers.length && (
                    <span className="text-xs text-muted-foreground">请先添加个人 MCP 服务器</span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              该 Bot 尚未绑定云端环境，绑定环境后可按环境分配 MCP
            </p>
          )}
          <form
            className="flex flex-col gap-2 pt-2 border-t"
            onSubmit={(event) => {
              event.preventDefault()
              if (!saveInst.isPending) saveInst.mutate(currentInstructions)
            }}
          >
            <Field label="Bot 专属指令">
              <Input
                name="botInstructions"
                maxLength={2000}
                placeholder="例如：优先使用已启用的安全审计技能与代码检查规范"
                value={currentInstructions}
                onChange={(e) => setInstructionsDraft(e.currentTarget.value)}
              />
            </Field>
            <div className="flex justify-end">
              <Button type="submit" variant="outline" disabled={saveInst.isPending}>
                保存指令
              </Button>
            </div>
          </form>
        </div>
      )}

      {showAddMcp && (
        <Modal title="添加个人 MCP 服务器" close={() => setShowAddMcp(false)}>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              if (mcpName.trim() && mcpUrl.trim() && !createMcp.isPending) createMcp.mutate(undefined)
            }}
          >
            <Field label="名称">
              <Input
                name="mcpName"
                required
                maxLength={80}
                placeholder="GitHub MCP"
                value={mcpName}
                onChange={(e) => setMcpName(e.currentTarget.value)}
              />
            </Field>
            <Field label="服务地址">
              <Input
                type="url"
                name="mcpUrl"
                required
                placeholder="https://mcp.example.com/sse"
                value={mcpUrl}
                onChange={(e) => setMcpUrl(e.currentTarget.value)}
              />
            </Field>
            <PickerField
              label="传输协议"
              value={mcpTransport}
              items={[
                { id: 'http', label: 'HTTP' },
                { id: 'sse', label: 'SSE' },
              ]}
              change={(v) => setMcpTransport(v as 'http' | 'sse')}
            />
            <Notice error={createMcp.error} />
            <Button type="submit" variant="primary" disabled={createMcp.isPending}>
              添加
            </Button>
          </form>
        </Modal>
      )}

      {confirmRemoveMcp && (
        <Modal title={'删除 ' + confirmRemoveMcp.name} close={() => setConfirmRemoveMcp(null)}>
          <p className="text-sm text-muted-foreground">删除后将解除该 MCP 服务器在所有环境中的绑定</p>
          <Notice error={removeMcp.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmRemoveMcp(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={removeMcp.isPending}
              onClick={() => removeMcp.mutate(confirmRemoveMcp.id)}
            >
              确认删除
            </Button>
          </div>
        </Modal>
      )}
    </section>
  )
}
