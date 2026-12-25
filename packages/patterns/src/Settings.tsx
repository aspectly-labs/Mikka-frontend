import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment } from '@mikka/client'
import { Button, Input, Picker, Tabs } from '@mikka/ui'
import { ChevronDown, Globe, LogOut, Monitor, Plus, UserPlus, Check } from 'lucide-react'
import { EnvironmentList } from './Directory'
import { localZone, Notice, useDisplayPreferences, useMedia, type ChatFont, type DiffView } from './controls'

type GroupId = 'personal' | 'compute' | 'agent' | 'workspace'
type SectionId =
  | 'preferences'
  | 'appearance'
  | 'account'
  | 'shortcuts'
  | 'notifications'
  | 'security'
  | 'privacy'
  | 'models'
  | 'environments'
  | 'computers'
  | 'connections'
  | 'developer'
  | 'threads'
  | 'instructions'
  | 'git'
  | 'general'
  | 'members'
  | 'billing'

type SectionDef = [SectionId, GroupId, string, string, string, string?, boolean?]

const GROUPS: readonly [GroupId, string?][] = [
  ['personal', '个人'],
  ['compute'],
  ['agent', 'Agent'],
  ['workspace', '工作区'],
]

const SECTIONS: readonly SectionDef[] = [
  ['preferences', 'personal', '通用', 'General', '主题 时区 timezone theme'],
  ['appearance', 'personal', '外观', 'Appearance', '深色 浅色 字体 font diff 分栏 统一'],
  ['account', 'personal', '账号资料', 'Profile', '邮箱 账号 登录 退出 email'],
  ['shortcuts', 'personal', '快捷键', 'Shortcuts', '键盘 keyboard keys'],
  [
    'notifications',
    'personal',
    '通知',
    'Notifications',
    '推送 提醒',
    '推送开关待通知 RPC 接入后启用，不提供虚假开关。',
  ],
  ['security', 'personal', '安全', 'Security', '密码 会话', '通行密钥与会话管理暂未绑定，可在账号资料退出。'],
  [
    'privacy',
    'personal',
    '数据与隐私',
    'Data and privacy',
    '导出 归档',
    '数据导出与清理接口暂未绑定到当前前端。',
  ],
  ['models', 'compute', '模型与订阅', 'Models and subscriptions', '模型 订阅 路由 effort cloud local'],
  ['environments', 'compute', '云端环境', 'Cloud environments', '环境 仓库 repo'],
  ['computers', 'compute', '设备', 'Devices', '设备 本机 harness'],
  [
    'connections',
    'compute',
    '连接器与 MCP',
    'Connectors and MCP',
    'mcp 连接器 集成',
    '连接器与 MCP 配置接口暂未绑定。',
  ],
  ['developer', 'compute', 'API', 'API', '密钥 token', 'API Key 管理暂未绑定，浏览器不保存私钥。'],
  ['threads', 'agent', '线程与工作流', 'Threads', 'warp factory 分诊 方案 实现 审阅 交给你 bot'],
  [
    'instructions',
    'agent',
    '指令与技能',
    'Instructions',
    '指令 技能 skills',
    '指令与技能编辑暂未绑定，Bot 命令可在输入框输入 / 查看。',
  ],
  [
    'git',
    'agent',
    'Git 与 PR',
    'Git and pull requests',
    'git pr 合并 merge',
    'Agent 不自动合并 PR，请在线程右侧上下文栏审阅合并。',
  ],
  ['general', 'workspace', '工作区常规', 'Workspace general', '工作区 切换 创建'],
  ['members', 'workspace', '成员', 'Members', '成员 团队 team', '成员邀请与角色管理暂未绑定。', true],
  [
    'billing',
    'workspace',
    '计费与用量',
    'Billing and usage',
    '计费 用量 额度',
    '账单与用量明细接口暂未绑定。',
  ],
]

const SHORTCUT_ROWS: readonly [string, string][] = [
  ['Enter / Shift+Enter', '发送消息 / 换行'],
  ['/ · @', '命令菜单 · 提及 Bot'],
  ['ArrowLeft / Right', '切换标签页或子菜单'],
  ['Shift + Arrow', '调整标签页顺序'],
  ['Delete · Shift+F10', '关闭标签页 · 上下文菜单'],
  ['Escape', '逐级关闭子菜单或弹窗'],
]

export function Settings({
  account,
  scope,
  appearance,
  bots,
  environments,
  create,
  createBot,
  switchTo,
  createWorkspace,
  addAccount,
  signOut,
}: {
  account: Account
  scope: string
  appearance: ReactNode
  bots: Bot[]
  environments: Environment[]
  create: () => void
  createBot: () => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
}) {
  const narrow = useMedia('(max-width: 767px)')
  const [section, setSection] = useState<SectionId>('preferences')
  const [search, setSearch] = useState('')
  const navRefs = useRef(new Map<SectionId, HTMLButtonElement>())
  const prefs = useDisplayPreferences()
  const key = [scope, 'zone']
  const client = useQueryClient()
  const zone = useQuery({ queryKey: key, queryFn: ({ signal }) => api.timeZone(signal) })
  const save = useMutation({
    mutationFn: ({ next, intentKey }: { next: string; intentKey: string }) => api.setZone(next, intentKey),
    onSuccess: async (data) => {
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  const order = useQuery({
    queryKey: [scope, 'modelOrder'],
    queryFn: ({ signal }) => api.modelOrder(account.workspace.id, signal),
    enabled: section === 'models',
  })
  const devices = useQuery({
    queryKey: [scope, 'devices'],
    queryFn: ({ signal }) => api.devices(signal),
    enabled: section === 'computers',
  })
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
    enabled: section === 'computers',
  })

  const personalWorkspace = account.workspace.kind === 'personal'
  const visibleSections = useMemo(() => {
    const q = search.trim().toLowerCase()
    return SECTIONS.filter(([, , label, english, keywords, , teamOnly]) => {
      if (teamOnly && personalWorkspace) return false
      if (!q) return true
      return (label + ' ' + english + ' ' + keywords).toLowerCase().includes(q)
    })
  }, [personalWorkspace, search])

  const activeSection = visibleSections.some(([id]) => id === section)
    ? section
    : (visibleSections[0]?.[0] ?? 'preferences')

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
    setSection(next[0])
    navRefs.current.get(next[0])?.focus()
  }

  const value = zone.data?.source === 'manual' ? (zone.data.timeZone ?? 'auto') : 'auto'
  const zoneItems = [
    { id: 'auto', label: '自动 · ' + localZone() },
    ...Array.from(new Set(['UTC', ...Intl.supportedValuesOf('timeZone')])).map((id) => ({ id, label: id })),
  ]

  const activeDef = SECTIONS.find(([id]) => id === activeSection) ?? SECTIONS[0]
  const readonlyNote = activeDef[5]
  const workspaces = account.accounts.flatMap((owner) =>
    owner.choices.map((w) => ({
      ownerId: owner.id,
      email: owner.email,
      workspace: w,
      selected: owner.id === account.currentAccountId && w.id === account.workspace.id,
    })),
  )

  const searchBox = (
    <Input
      type="search"
      aria-label="搜索设置"
      placeholder="搜索设置…"
      maxLength={80}
      value={search}
      onChange={(event) => setSearch(event.currentTarget.value)}
    />
  )
  const navList = narrow ? (
    <aside
      aria-label="设置分组"
      className="workspace-nav flex shrink-0 flex-col gap-2 border-b bg-sidebar p-3"
    >
      {searchBox}
      <Picker
        label="设置分区"
        value={activeSection}
        items={visibleSections.map(([id, , label]) => ({ id, label }))}
        change={(id) => setSection(id as SectionId)}
      >
        <span className="truncate">{activeDef[2]}</span>
        <ChevronDown />
      </Picker>
    </aside>
  ) : (
    <aside
      aria-label="设置分组"
      className="workspace-nav flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-r bg-sidebar p-3"
    >
      {searchBox}
      <div className="flex flex-col gap-2">
        {GROUPS.map(([groupId, title], idx) => {
          const items = visibleSections.filter(([, g]) => g === groupId)
          if (!items.length) return null
          return (
            <div key={groupId} className="flex flex-col gap-1">
              {idx > 0 && <hr aria-hidden="true" className="my-2 border-t" />}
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
                  onClick={() => setSection(id)}
                >
                  <span className="truncate">{label}</span>
                </Button>
              ))}
            </div>
          )
        })}
        {!visibleSections.length && <p className="px-2 py-3 text-xs text-muted-foreground">未找到匹配设置</p>}
      </div>
    </aside>
  )

  return (
    <div data-narrow={narrow || undefined} className="settings-shell flex h-full min-h-0">
      {navList}
      <div className="flex-1 min-w-0 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-8 sm:px-8">
          <header className="flex flex-col gap-1 border-b pb-4">
            <h1 className="text-2xl font-semibold tracking-tight">{activeDef[2]}</h1>
            <p className="text-xs text-muted-foreground">{activeDef[3]}</p>
          </header>

          {activeSection === 'preferences' && (
            <section className="flex flex-col divide-y">
              <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                <h2 className="font-medium">外观</h2>
                {appearance}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                <h2 className="font-medium">时区</h2>
                {zone.data && (
                  <Picker
                    label="时区"
                    value={value}
                    items={zoneItems}
                    disabled={save.isPending}
                    change={(next) => save.mutate({ next, intentKey: crypto.randomUUID() })}
                  >
                    <Globe />
                    <span className="truncate">{value === 'auto' ? zoneItems[0].label : value}</span>
                    <ChevronDown />
                  </Picker>
                )}
                {zone.isPending && (
                  <div role="status" className="h-9 w-40 rounded-lg bg-muted motion-safe:animate-pulse">
                    <span className="sr-only">正在加载时区</span>
                  </div>
                )}
                <Notice error={zone.error} retry={zone.refetch} />
                <Notice error={save.error} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 py-5">
                <div className="flex flex-col gap-1">
                  <h2 className="font-medium">字体与差异视图</h2>
                  <p className="text-xs text-muted-foreground">
                    {prefs.chatFont === 'mono'
                      ? '等宽字体'
                      : prefs.chatFont === 'serif'
                        ? '衬线体'
                        : '默认无衬线'}{' '}
                    · {prefs.diffView === 'split' ? '分栏对比' : '统一视图'}
                  </p>
                </div>
                <Button variant="outline" onClick={() => setSection('appearance')}>
                  外观设置
                </Button>
              </div>
            </section>
          )}

          {activeSection === 'appearance' && (
            <section className="flex flex-col gap-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
                <h2 className="font-medium">色彩模式</h2>
                {appearance}
              </div>
              <div className="flex flex-col gap-3 border-b pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-medium">聊天消息字体</h2>
                  <Tabs
                    label="聊天消息字体"
                    value={prefs.chatFont}
                    change={(next) => prefs.setChatFont(next as ChatFont)}
                    items={[
                      { id: 'sans', label: '默认无衬线' },
                      { id: 'mono', label: '等宽字体' },
                      { id: 'serif', label: '衬线体' },
                    ]}
                  />
                </div>
                <div className="message rounded-xl border bg-card p-3 text-sm">
                  预览：Warp Factory 已完成分诊与实现检查，等待提交 PR 审阅。
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-medium">差异视图</h2>
                  <Tabs
                    label="差异视图"
                    value={prefs.diffView}
                    change={(next) => prefs.setDiffView(next as DiffView)}
                    items={[
                      { id: 'unified', label: '统一视图' },
                      { id: 'split', label: '分栏对比' },
                    ]}
                  />
                </div>
                <div
                  data-diff-view={prefs.diffView}
                  className="diff-grid rounded-xl border bg-card p-3 text-xs"
                >
                  <div className="rounded-md bg-muted p-2 text-foreground">- 变更前：单层静态菜单</div>
                  <div className="rounded-md bg-muted p-2 text-foreground">+ 变更后：二三级嵌套子菜单</div>
                </div>
              </div>
            </section>
          )}

          {activeSection === 'account' && (
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
                <p className="font-medium wrap-anywhere">{account.accounts[0].email}</p>
                <p className="text-xs text-muted-foreground wrap-anywhere">
                  {account.currentAccountId} · 已关联 {account.accounts.length} 个账号
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" onClick={addAccount}>
                  <UserPlus />
                  添加账号
                </Button>
                <Button onClick={signOut}>
                  <LogOut />
                  退出登录
                </Button>
              </div>
            </section>
          )}

          {activeSection === 'shortcuts' && (
            <section className="flex flex-col divide-y rounded-xl border bg-card">
              {SHORTCUT_ROWS.map(([keys, desc]) => (
                <div key={keys} className="flex items-center justify-between gap-4 px-4 py-3 text-sm">
                  <span>{desc}</span>
                  <code className="rounded-md bg-muted px-2 py-1 text-xs">{keys}</code>
                </div>
              ))}
            </section>
          )}

          {activeSection === 'models' && (
            <section className="flex flex-col gap-4">
              <Notice error={order.error} retry={order.refetch} />
              {order.isPending && <p role="status">正在加载模型与订阅…</p>}
              {order.data && (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
                      <span className="text-xs text-muted-foreground">执行位置</span>
                      <span className="font-medium">
                        {order.data.location === 'cloud' ? 'Mikka Cloud' : '本地设备'} ·{' '}
                        {order.data.cloudReady ? '云端就绪' : '云端未就绪'}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
                      <span className="text-xs text-muted-foreground">默认偏好</span>
                      <span className="font-medium">
                        {order.data.preferredHarness} · {order.data.defaultEffort}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2">
                    <h2 className="text-sm font-medium">已连接订阅与模型路由</h2>
                    {!order.data.entries.length && <p className="text-muted-foreground">暂无模型条目</p>}
                    {order.data.entries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-medium wrap-anywhere">{entry.model}</span>
                          <span className="text-xs text-muted-foreground">{entry.harness}</span>
                        </div>
                        <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                          {entry.block
                            ? '受限 · ' + entry.block.reason
                            : order.data.cloudModels[entry.id] === 'ready'
                              ? '云端可用'
                              : '已连接'}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2">
                    <h2 className="text-sm font-medium">候选模型（{order.data.candidates.length}）</h2>
                    <div className="flex flex-col divide-y rounded-xl border bg-card">
                      {order.data.candidates.map((c) => (
                        <div
                          key={c.model + ':' + c.harness}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                        >
                          <span className="font-medium">{c.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {c.model} · {c.harness}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>
          )}

          {activeSection === 'environments' && (
            <EnvironmentList environments={environments} create={create} />
          )}

          {activeSection === 'computers' && (
            <section className="flex flex-col gap-4">
              <Notice error={devices.error ?? deviceAgents.error} retry={devices.refetch} />
              {devices.isPending && <p role="status">正在加载设备…</p>}
              {devices.data && !devices.data.length && <p className="text-muted-foreground">暂无本地设备</p>}
              {devices.data?.map((device) => {
                const agents = (deviceAgents.data ?? []).filter((a) => a.deviceId === device.id)
                const installed = device.harnesses.filter((h) => h.installed).map((h) => h.harness)
                return (
                  <article key={device.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-medium">
                        <Monitor aria-hidden="true" />
                        <span>{device.name}</span>
                      </div>
                      <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                        {device.enabled ? '已启用' : '已禁用'}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      执行器：{installed.length ? installed.join(' · ') : '无'}
                      {agents.length ? ' · Agent：' + agents.map((a) => a.name).join('、') : ''}
                    </p>
                  </article>
                )
              })}
            </section>
          )}

          {activeSection === 'threads' && (
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-2 rounded-xl border bg-card p-4">
                <h2 className="font-medium">Warp Factory 统一线程流</h2>
                <p className="text-muted-foreground">
                  每条线程均收敛进入分诊 → 方案 → 实现 → 审阅 → 交给你 → 完成，未经过阶段自动跳过。
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
                <div className="flex flex-col gap-1">
                  <span className="font-medium">工作区 Bot（{bots.length}）</span>
                  <span className="text-xs text-muted-foreground">
                    {bots.map((b) => b.name).join(' · ') || '暂无 Bot'}
                  </span>
                </div>
                <Button variant="outline" onClick={createBot}>
                  <Plus />
                  新建 Bot
                </Button>
              </div>
            </section>
          )}

          {activeSection === 'general' && (
            <section className="flex flex-col gap-4">
              <div className="flex flex-col gap-1 rounded-xl border bg-card p-4">
                <p className="font-medium">{account.workspace.name}</p>
                <p className="text-xs text-muted-foreground">
                  {account.workspace.kind === 'team' ? '团队工作区' : '个人工作区'} · {account.workspace.id}
                </p>
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">切换工作区</h2>
                  <Button variant="outline" onClick={createWorkspace}>
                    <Plus />
                    创建工作区
                  </Button>
                </div>
                <div className="flex flex-col gap-1 rounded-xl border bg-card p-2">
                  {workspaces.map(({ ownerId, email, workspace: ws, selected }) => (
                    <Button
                      key={ownerId + ':' + ws.id}
                      variant="row"
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => {
                        if (!selected) switchTo(ws.id, ownerId)
                      }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{ws.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">{email}</span>
                      </span>
                      {selected && <Check aria-label="当前工作区" />}
                    </Button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {readonlyNote && (
            <section className="flex flex-col gap-2 rounded-xl border bg-card p-4">
              <p className="text-muted-foreground">{readonlyNote}</p>
              <p className="text-xs text-muted-foreground">状态：只读概览 · 写入接口暂未绑定</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

export function Suggestions({ scope }: { scope: string }) {
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), 'zh-CN'),
    onSuccess: async (data) => {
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
