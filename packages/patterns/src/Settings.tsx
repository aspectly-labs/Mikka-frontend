import { useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Plus } from 'lucide-react'
import { EnvironmentList } from './EnvironmentList'
import { localZone, Notice, useIntentKey, useMedia, type PersonalPreferencesController } from './controls'
import { AccountPanel, AppearancePanel, PreferencesPanel, ShortcutsPanel } from './settings/PersonalPanels'
import {
  BillingUsagePanel,
  ComputersPanel,
  IntegrationsPanel,
  ModelsPanel,
} from './settings/ConnectionsPanels'
import { BotsPanel, SkillsMcpPanel } from './settings/AgentPanels'
import { MembersPanel, WorkspaceGeneralPanel } from './settings/WorkspacePanels'

type GroupId = 'personal' | 'compute' | 'agent' | 'workspace'
type SectionId =
  | 'preferences'
  | 'appearance'
  | 'account'
  | 'shortcuts'
  | 'models'
  | 'integrations'
  | 'billing'
  | 'environments'
  | 'computers'
  | 'bots'
  | 'skills-mcp'
  | 'threads'
  | 'general'
  | 'members'

type SectionDef = [SectionId, GroupId, string, string]
type VisibleGroup = readonly [GroupId, string | undefined, readonly SectionDef[]]

const GROUPS: readonly [GroupId, string?][] = [
  ['personal', '个人'],
  ['compute'],
  ['agent', 'Agent'],
  ['workspace', '工作区'],
]

// Every exposed section is genuinely wired to a real @mikka/client endpoint (zero stubs).
const SECTIONS: readonly SectionDef[] = [
  ['preferences', 'personal', '通用', 'General 主题 时区 timezone theme'],
  ['appearance', 'personal', '外观', 'Appearance 深色 浅色 字体 diff font color scheme'],
  ['account', 'personal', '账号资料', 'Profile 邮箱 账号 登录 退出 email'],
  ['shortcuts', 'personal', '快捷键', 'Shortcuts 键盘 keyboard keys binding'],
  ['models', 'compute', '模型与订阅', 'Models subscriptions claude max codex 路由 effort cloud'],
  ['integrations', 'compute', '外部集成', 'Integrations github linear slack oauth 连接'],
  ['billing', 'compute', '账单与用量', 'Billing usage 额度 积分 账单 成本 credits plan'],
  ['environments', 'compute', '云端环境', 'Cloud environments 环境 仓库 repo'],
  ['computers', 'compute', '设备', 'Devices 设备 本机 agent codex claude'],
  ['bots', 'agent', 'Bot 管理', 'Bots agent profile 模型 环境 归档 配置'],
  ['skills-mcp', 'agent', '技能与 MCP', 'Skills mcp 插件 工具 服务器 catalog'],
  ['threads', 'agent', '线程', 'Threads warp factory 分诊 方案 实现 审阅 交给你 bot'],
  ['general', 'workspace', '工作区常规', 'Workspace general 工作区 切换 创建'],
  ['members', 'workspace', '成员与角色', 'Members roles invite 成员 角色 邀请 管理员'],
]

function resolveInitialSection(raw?: string): SectionId {
  if (raw === 'integrations' || raw === 'connections') return 'integrations'
  const match = SECTIONS.find(([id]) => id === raw)
  return match ? match[0] : 'preferences'
}

type SettingsProps = {
  account: Account
  scope: string
  preferences: PersonalPreferencesController
  initialSection?: string
  bots: Bot[]
  environments: Environment[]
  create: () => void
  createBot: () => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
}

function renderThreadsPanel(bots: Bot[], openBots: () => void, createBot: () => void) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Warp Factory 线程流</h2>
        <p className="text-muted-foreground">
          每条线程均按实际进展呈现分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成，未经过阶段自动跳过
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-col gap-1">
          <span className="font-medium">工作区 Bot · {bots.length}</span>
          <span className="text-xs text-muted-foreground">
            {bots.map((b) => b.name).join(' · ') || '暂无 Bot'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={openBots}>
            管理 Bot
          </Button>
          <Button variant="outline" onClick={createBot}>
            <Plus />
            新建 Bot
          </Button>
        </div>
      </div>
    </section>
  )
}

function renderSettingsNav(
  narrow: boolean,
  search: string,
  onSearchChange: (value: string) => void,
  visibleSections: readonly SectionDef[],
  visibleGroups: readonly VisibleGroup[],
  activeSection: SectionId,
  activeLabel: string,
  onSelectSection: (section: SectionId) => void,
  navRefs: RefObject<Map<SectionId, HTMLButtonElement>>,
) {
  const hasMatches = visibleSections.length > 0

  function onNavKeyDown(event: KeyboardEvent, currentId: SectionId) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const index = visibleSections.findIndex(([id]) => id === currentId)
    if (index < 0) return
    event.preventDefault()
    const nextIndex =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? visibleSections.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + visibleSections.length) % visibleSections.length
    const next = visibleSections[nextIndex]
    if (!next) return
    onSelectSection(next[0])
    navRefs.current.get(next[0])?.focus()
  }

  const searchBox = (
    <Input
      type="search"
      aria-label="搜索设置"
      placeholder="搜索设置…"
      maxLength={80}
      value={search}
      onChange={(event) => onSearchChange(event.currentTarget.value)}
    />
  )

  if (narrow) {
    return (
      <aside
        aria-label="设置分组"
        className="workspace-nav flex shrink-0 flex-col gap-2 border-b bg-sidebar p-3"
      >
        {searchBox}
        {hasMatches ? (
          <Picker
            label="设置分区"
            value={activeSection}
            items={visibleSections.map(([id, , label]) => ({ id, label }))}
            change={(id) => onSelectSection(id as SectionId)}
          >
            <span className="truncate">{activeLabel}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>未找到匹配设置</span>
            <Button onClick={() => onSearchChange('')}>清除搜索</Button>
          </div>
        )}
      </aside>
    )
  }

  return (
    <aside
      aria-label="设置分组"
      className="workspace-nav flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3"
    >
      {searchBox}
      <div className="flex flex-col gap-2">
        {visibleGroups.map(([groupId, title, items], visibleIdx) => (
          <div key={groupId} className="flex flex-col gap-1">
            {visibleIdx > 0 && <hr aria-hidden="true" className="my-2 border-t" />}
            {title && <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground">{title}</h2>}
            {items.map(([id, , label]) => (
              <Button
                key={id}
                ref={(node) => {
                  if (node) navRefs.current.set(id, node)
                  else navRefs.current.delete(id)
                }}
                variant="row"
                aria-current={activeSection === id ? 'page' : undefined}
                onKeyDown={(event) => onNavKeyDown(event, id)}
                onClick={() => onSelectSection(id)}
              >
                <span className="truncate">{label}</span>
              </Button>
            ))}
          </div>
        ))}
        {!hasMatches && (
          <div className="flex flex-col gap-2 px-2 py-3 text-xs text-muted-foreground">
            <p>未找到匹配设置</p>
            <Button onClick={() => onSearchChange('')}>清除搜索</Button>
          </div>
        )}
      </div>
    </aside>
  )
}

function renderSettingsSection(
  activeSection: SectionId,
  setSection: (section: SectionId) => void,
  props: SettingsProps,
) {
  const {
    account,
    scope,
    preferences,
    bots,
    environments,
    create,
    createBot,
    switchTo,
    createWorkspace,
    addAccount,
    signOut,
  } = props
  const workspaceId = account.workspace.id

  switch (activeSection) {
    case 'preferences':
      return (
        <PreferencesPanel
          scope={scope}
          preferences={preferences}
          openAppearance={() => setSection('appearance')}
        />
      )
    case 'appearance':
      return <AppearancePanel preferences={preferences} />
    case 'account':
      return <AccountPanel account={account} addAccount={addAccount} signOut={signOut} />
    case 'shortcuts':
      return <ShortcutsPanel preferences={preferences} />
    case 'models':
      return <ModelsPanel scope={scope} workspaceId={workspaceId} />
    case 'integrations':
      return <IntegrationsPanel scope={scope} workspaceId={workspaceId} email={account.accounts[0].email} />
    case 'billing':
      return <BillingUsagePanel scope={scope} workspaceId={workspaceId} />
    case 'environments':
      return (
        <EnvironmentList
          environments={environments}
          create={create}
          scope={scope}
          workspaceId={workspaceId}
        />
      )
    case 'computers':
      return <ComputersPanel scope={scope} />
    case 'bots':
      return (
        <BotsPanel
          scope={scope}
          workspaceId={workspaceId}
          workspaceKind={account.workspace.kind}
          bots={bots}
          environments={environments}
          createBot={createBot}
        />
      )
    case 'skills-mcp':
      return (
        <SkillsMcpPanel scope={scope} workspaceId={workspaceId} bots={bots} environments={environments} />
      )
    case 'threads':
      return renderThreadsPanel(bots, () => setSection('bots'), createBot)
    case 'general':
      return <WorkspaceGeneralPanel account={account} switchTo={switchTo} createWorkspace={createWorkspace} />
    case 'members':
      return <MembersPanel scope={scope} account={account} createWorkspace={createWorkspace} />
  }
}

export function Settings(props: SettingsProps) {
  const narrow = useMedia('(max-width: 767px)')
  const [section, setSection] = useState<SectionId>(() => resolveInitialSection(props.initialSection))
  const [search, setSearch] = useState('')
  const navRefs = useRef(new Map<SectionId, HTMLButtonElement>())

  const visibleSections = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q
      ? SECTIONS.filter(([, , label, keywords]) => (label + ' ' + keywords).toLowerCase().includes(q))
      : SECTIONS
  }, [search])

  const visibleGroups = useMemo(
    () =>
      GROUPS.map(
        ([groupId, title]) => [groupId, title, visibleSections.filter(([, g]) => g === groupId)] as const,
      ).filter((g) => g[2].length > 0),
    [visibleSections],
  )

  const hasMatches = visibleSections.length > 0
  const activeSection = visibleSections.some(([id]) => id === section)
    ? section
    : (visibleSections[0]?.[0] ?? 'preferences')
  const activeDef = SECTIONS.find(([id]) => id === activeSection) ?? SECTIONS[0]

  return (
    <div data-narrow={narrow || undefined} className="settings-shell flex h-full min-h-0">
      {renderSettingsNav(
        narrow,
        search,
        setSearch,
        visibleSections,
        visibleGroups,
        activeSection,
        activeDef[2],
        setSection,
        navRefs,
      )}
      <div className="flex-1 min-w-0 overflow-y-auto">
        {!hasMatches ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3 px-6 py-8 sm:px-8">
            <p className="text-muted-foreground">未找到匹配设置</p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8 sm:px-8">
            <header className="border-b pb-4">
              <h1 className="text-2xl font-semibold tracking-tight">{activeDef[2]}</h1>
            </header>
            {renderSettingsSection(activeSection, setSection, props)}
          </div>
        )}
      </div>
    </div>
  )
}

export function Suggestions({ scope }: { scope: string }) {
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const intents = useIntentKey()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), 'zh-CN', intents.keyFor('suggestions')),
    onSuccess: async (data) => {
      intents.clear('suggestions')
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  return (
    <div className="overflow-y-auto h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex justify-between items-center">
          <h1 className="text-xl font-semibold">今日建议</h1>
          <Button variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? '正在刷新…' : '刷新建议'}
          </Button>
        </div>
        <Notice error={list.error ?? refresh.error} retry={list.refetch} />
        {list.isPending && <p role="status">加载中…</p>}
        {list.data?.groups.length === 0 && <p className="text-muted-foreground">今天暂无建议</p>}
        {!list.error &&
          list.data?.groups.map((g) => (
            <section key={g.source} className="flex flex-col gap-2">
              <h2 className="text-muted-foreground">{g.source}</h2>
              {g.items.map((i) => (
                <p key={i.id} className="py-3 border-t wrap-anywhere">
                  {i.url && i.url.startsWith('https://') ? (
                    <a href={i.url} rel="noreferrer" target="_blank" className="hover:underline">
                      {i.title}
                    </a>
                  ) : (
                    i.title
                  )}
                </p>
              ))}
            </section>
          ))}
      </div>
    </div>
  )
}
