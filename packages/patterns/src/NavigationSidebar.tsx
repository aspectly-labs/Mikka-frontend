import { useState, type ComponentProps } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Account, type ThreadRow } from '@mikka/client'
import { Button, Input, DropdownMenu } from '@mikka/ui'
import {
  Bot as BotIcon,
  Settings,
  Inbox,
  GitPullRequest,
  ListTodo,
  SquarePen,
  Clock3,
  Folder,
  Circle,
  CircleAlert,
  CirclePause,
  LoaderCircle,
  ChevronDown,
  Search,
  UserPlus,
  Check,
  LogOut,
  Plus,
  MessagesSquare,
  MoreHorizontal,
  Pin,
  Archive,
  Copy,
  PanelRight,
} from 'lucide-react'
import { Icon, Notice, ThreadLink, useDirectory, type OpenView } from './controls'

export const pages = [
  ['new', '新建线程', SquarePen],
  ['suggestions', '收件箱', Inbox],
  ['tasks', '任务', ListTodo],
  ['pulls', 'PR', GitPullRequest],
  ['threads', '线程', MessagesSquare],
  ['automations', '自动化', Clock3],
  ['environments', '环境', Folder],
] as const

export const phases = { working: '执行中', waiting: '等待回应', idle: '空闲', failed: '失败' }
type MenuItems = ComponentProps<typeof DropdownMenu>['items']

export function Phase({ state }: { state: string }) {
  const Icon =
    state === 'working'
      ? LoaderCircle
      : state === 'waiting'
        ? CirclePause
        : state === 'failed'
          ? CircleAlert
          : Circle
  return <Icon aria-hidden="true" />
}

export function NavigationSidebar({
  scope,
  account,
  bots,
  active,
  open,
  openInSide,
  create,
  createThread,
  switchTo,
  createWorkspace,
  addAccount,
  signOut,
  busy,
}: {
  scope: string
  account: Account
  bots: Bot[]
  active: string
  open: OpenView
  openInSide?: (item: ThreadRow) => void
  create: () => void
  createThread: (environmentId?: string) => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
  busy: boolean
}) {
  const client = useQueryClient()
  const [term, setTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const [stateFilter, setStateFilter] = useState<'all' | 'working' | 'waiting' | 'idle' | 'failed'>('all')
  const [copyStatus, setCopyStatus] = useState('')
  const filters =
    term.trim() || stateFilter !== 'all'
      ? { search: term.trim(), state: stateFilter, pullState: 'all' }
      : undefined
  const directory = useDirectory(scope, filters)
  const threads = directory.error ? [] : (directory.data?.pages.flatMap((page) => page.items) ?? [])
  const current = (key: string) => (active === key ? ('page' as const) : undefined)
  const organize = useMutation({
    mutationFn: ({
      directoryId,
      field,
      value,
    }: {
      directoryId: string
      field: 'pinned' | 'archived'
      value: boolean
    }) => api.setConversationOrganization(directoryId, field, value),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'directory'] }),
  })

  function copyLink(view: string) {
    const url = new URL('/?view=' + encodeURIComponent(view), location.origin).href
    navigator.clipboard.writeText(url).then(
      () => {
        setCopyStatus('已复制链接')
        setTimeout(() => setCopyStatus(''), 1500)
      },
      () => setCopyStatus('复制链接失败'),
    )
  }

  function stateFilterSubmenu(prefix: string): MenuItems[number] {
    const choices: readonly ['all' | 'working' | 'waiting' | 'idle' | 'failed', string][] = [
      ['all', '全部状态'],
      ['working', '执行中'],
      ['waiting', '等待回应'],
      ['idle', '空闲'],
      ['failed', '失败'],
    ]
    return {
      kind: 'submenu',
      id: prefix + ':filter-state',
      label: '按状态筛选',
      items: choices.map(([id, label]) => ({
        kind: 'checkbox',
        id: prefix + ':state:' + id,
        label,
        checked: stateFilter === id,
        closeOnSelect: true,
        onCheckedChange: () => setStateFilter(id),
      })),
    }
  }

  function threadMenuItems(item: ThreadRow): MenuItems {
    const ownerBot = bots.find((b) => b.id === item.botId)
    const sameEnvBots = bots.filter(
      (b) => b.id !== item.botId && (!ownerBot?.environmentId || b.environmentId === ownerBot.environmentId),
    )
    const moveTargets: MenuItems = sameEnvBots.length
      ? sameEnvBots.map((target) => ({
          id: 'move:' + target.id,
          label: target.name + ' · 待后端接入',
          disabled: true,
          action: () => {
            void open('bot:' + target.id)
          },
        }))
      : [
          {
            id: 'move:empty',
            label: '暂无同环境 Bot',
            disabled: true,
            action: create,
          },
        ]
    return [
      {
        kind: 'submenu',
        id: 'open-mode',
        label: (
          <>
            <PanelRight aria-hidden="true" />
            打开方式
          </>
        ),
        items: [
          {
            id: 'open-main',
            label: '在主视图打开',
            action: () => void open(item),
          },
          {
            id: 'open-side',
            label: openInSide ? '在侧边分栏打开' : '侧边分栏（需在对话内）',
            disabled: !openInSide,
            action: () => {
              if (openInSide) openInSide(item)
            },
          },
          {
            id: 'copy-link',
            label: (
              <>
                <Copy aria-hidden="true" />
                复制链接
              </>
            ),
            disabled: !item.threadId,
            action: () => {
              if (item.threadId) copyLink('thread:' + item.threadId)
            },
          },
        ],
      },
      {
        id: 'pin',
        label: (
          <>
            <Pin aria-hidden="true" />
            {item.pinned ? '取消置顶' : '置顶线程'}
          </>
        ),
        disabled: organize.isPending,
        action: () =>
          organize.mutate({ directoryId: item.directoryId, field: 'pinned', value: !item.pinned }),
      },
      stateFilterSubmenu('thread:' + item.directoryId),
      { kind: 'separator', id: 'sep-move' },
      {
        kind: 'submenu',
        id: 'move-bot',
        label: '移动到 Bot',
        items: moveTargets,
      },
      { kind: 'separator', id: 'sep-archive' },
      {
        id: 'archive',
        label: (
          <>
            <Archive aria-hidden="true" />
            归档线程
          </>
        ),
        destructive: true,
        disabled: organize.isPending,
        action: () => organize.mutate({ directoryId: item.directoryId, field: 'archived', value: true }),
      },
    ]
  }

  function botMenuItems(bot: Bot): MenuItems {
    const view = bot.coordinator ? 'home' : 'bot:' + bot.id
    return [
      {
        id: 'open',
        label: '打开 Bot 对话',
        action: () => void open(view),
      },
      {
        id: 'new-thread',
        label: (
          <>
            <SquarePen aria-hidden="true" />
            在当前环境新建线程
          </>
        ),
        action: () => createThread(bot.environmentId ?? undefined),
      },
      {
        id: 'copy-bot-link',
        label: (
          <>
            <Copy aria-hidden="true" />
            复制链接
          </>
        ),
        action: () => copyLink(view),
      },
      { kind: 'separator', id: 'sep-bot-filter' },
      stateFilterSubmenu('bot:' + bot.id),
    ]
  }

  function row(item: ThreadRow) {
    const { title, state, unread, pinned } = item
    return (
      <div key={item.directoryId} className="nav-row flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <ThreadLink
            item={item}
            open={open}
            active={active}
            title={title + ' · ' + (phases[state as keyof typeof phases] ?? state)}
          >
            <Phase state={state} />
            <span className="flex-1 truncate">{title || '工作线程'}</span>
            {pinned && <Pin aria-label="已置顶" />}
            {unread && <span aria-label="未读" className="size-2 rounded-full bg-primary" />}
          </ThreadLink>
        </div>
        <div className="nav-row-more shrink-0">
          <DropdownMenu label="更多线程操作" variant="icon" align="end" items={threadMenuItems(item)}>
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenu>
        </div>
      </div>
    )
  }

  const email = account.accounts[0].email
  const workspaces: MenuItems = account.accounts.flatMap((owner) =>
    owner.choices.map((w) => {
      const selected = owner.id === account.currentAccountId && w.id === account.workspace.id
      return {
        id: JSON.stringify([owner.id, w.id]),
        label: (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{w.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{owner.email}</span>
            </span>
            {selected && <Check aria-label="当前工作区" />}
          </>
        ),
        action: () => {
          if (!selected) switchTo(w.id, owner.id)
        },
      }
    }),
  )

  return (
    <nav aria-label="工作区" className="workspace-nav flex flex-col min-h-0 h-full">
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <DropdownMenu
            label="切换工作区"
            title={account.workspace.name}
            disabled={busy}
            items={[
              ...workspaces,
              { kind: 'separator', id: 'sep-ws' },
              {
                id: 'create',
                label: (
                  <>
                    <Plus />
                    创建工作区
                  </>
                ),
                action: createWorkspace,
              },
              {
                id: 'add',
                label: (
                  <>
                    <UserPlus />
                    添加账号
                  </>
                ),
                action: addAccount,
              },
            ]}
          >
            <span
              aria-hidden="true"
              className="grid place-items-center size-6 shrink-0 rounded-md bg-primary text-primary-foreground text-xs"
            >
              {Array.from(account.workspace.name)[0]?.toUpperCase()}
            </span>
            <span className="line-clamp-2 whitespace-normal wrap-anywhere font-semibold">
              {account.workspace.name}
            </span>
            <ChevronDown />
          </DropdownMenu>
        </div>
        <Icon
          label="搜索线程"
          pressed={searching}
          action={() => {
            setSearching(!searching)
            setTerm('')
          }}
        >
          <Search />
        </Icon>
        <Button
          variant="icon"
          title="收件箱"
          aria-label="收件箱"
          aria-current={current('suggestions')}
          onClick={() => open('suggestions')}
        >
          <Inbox />
        </Button>
      </div>
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
        <div>
          {searching && (
            <Input
              autoFocus
              type="search"
              aria-label="搜索线程"
              placeholder="搜索线程"
              value={term}
              maxLength={120}
              onChange={(e) => setTerm(e.currentTarget.value)}
            />
          )}
          {stateFilter !== 'all' && (
            <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-muted-foreground">
              <span>状态筛选：{phases[stateFilter]}</span>
              <Button onClick={() => setStateFilter('all')}>清除</Button>
            </div>
          )}
          {copyStatus && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              {copyStatus}
            </p>
          )}
          <Notice error={organize.error} />
          {filters ? (
            threads.map(row)
          ) : (
            <>
              <div className="flex justify-between items-center pl-2 mt-3 text-xs font-medium text-muted-foreground">
                <h2>Bot</h2>
                <Icon label="新建 Bot" action={create}>
                  <Plus />
                </Icon>
              </div>
              {bots.map((bot) => (
                <div key={bot.id}>
                  <div className="nav-row flex items-center gap-1">
                    <div className="min-w-0 flex-1">
                      <Button
                        variant="row"
                        aria-current={current(bot.coordinator ? 'home' : 'bot:' + bot.id)}
                        onClick={() => open(bot.coordinator ? 'home' : 'bot:' + bot.id)}
                      >
                        <span className="grid place-items-center size-7 shrink-0 rounded-lg bg-background border">
                          <BotIcon />
                        </span>
                        <span className="truncate font-medium">{bot.name}</span>
                      </Button>
                    </div>
                    <div className="nav-row-more shrink-0">
                      <DropdownMenu
                        label="更多 Bot 操作"
                        variant="icon"
                        align="end"
                        items={botMenuItems(bot)}
                      >
                        <MoreHorizontal aria-hidden="true" />
                      </DropdownMenu>
                    </div>
                  </div>
                  {!directory.error && (
                    <div className="ml-4 pl-1 border-l">
                      {threads.filter((t) => t.botId === bot.id).map(row)}
                    </div>
                  )}
                </div>
              ))}
              <div className="flex justify-between items-center pl-2 mt-4 text-xs font-medium text-muted-foreground">
                <h2>工作线程</h2>
                <Icon label="新建线程" action={() => open('new')}>
                  <Plus />
                </Icon>
              </div>
              {threads.filter((t) => !bots.some((bot) => bot.id === t.botId)).map(row)}
            </>
          )}
          <Notice error={directory.error} retry={directory.refetch} />
          {directory.isPending && <p role="status">正在加载…</p>}
          {directory.hasNextPage && (
            <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
              加载更多
            </Button>
          )}
          {directory.isSuccess &&
            !threads.length &&
            !directory.hasNextPage &&
            (filters ? (
              <p className="p-3 text-muted-foreground">未找到线程</p>
            ) : (
              <Button variant="row" onClick={() => open('new')}>
                <SquarePen />
                开始新线程
              </Button>
            ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between border-t pt-1">
        <DropdownMenu
          label="账号菜单"
          variant="icon"
          side="top"
          disabled={busy}
          items={[
            {
              id: 'settings',
              label: (
                <>
                  <Settings />
                  设置
                </>
              ),
              action: () => open('settings'),
            },
            { kind: 'separator', id: 'sep-account' },
            {
              id: 'logout',
              label: (
                <>
                  <LogOut />
                  退出登录
                </>
              ),
              destructive: true,
              action: signOut,
            },
          ]}
        >
          <span
            aria-hidden="true"
            className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-medium"
          >
            {email[0]?.toUpperCase()}
          </span>
        </DropdownMenu>
        {pages.slice(2).map(([id, title, Symbol]) => (
          <Button
            key={id}
            variant="icon"
            title={title}
            aria-label={title}
            aria-current={current(id)}
            onClick={() => open(id)}
          >
            <Symbol />
          </Button>
        ))}
      </div>
    </nav>
  )
}
