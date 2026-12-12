import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { api, type Bot, type Account, type Cursor, type ThreadRow } from '@mikka/client'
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
} from 'lucide-react'
import { Icon, Notice, ThreadLink, type OpenView } from './controls'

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
  create,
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
  create: () => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
  busy: boolean
}) {
  const [term, setTerm] = useState('')
  const [searching, setSearching] = useState(false)
  const filters = term.trim() ? { search: term.trim(), state: 'all', pullState: 'all' } : undefined
  const directory = useInfiniteQuery({
    queryKey: [scope, 'directory', filters],
    initialPageParam: null as Cursor,
    queryFn: ({ pageParam, signal }) => api.directory(pageParam, signal, filters),
    getNextPageParam: (p) => p.cursor ?? undefined,
  })
  const threads = directory.error ? [] : (directory.data?.pages.flatMap((page) => page.items) ?? [])
  const current = (key: string) => (active === key ? ('page' as const) : undefined)
  function row(item: ThreadRow) {
    const { title, state, unread } = item
    return (
      <ThreadLink
        key={item.directoryId}
        item={item}
        open={open}
        active={active}
        title={title + ' · ' + (phases[state as keyof typeof phases] ?? state)}
      >
        <Phase state={state} />
        <span className="flex-1 truncate">{title || '工作线程'}</span>
        {unread && <span aria-label="未读" className="size-2 rounded-full bg-primary" />}
      </ThreadLink>
    )
  }
  const email = account.accounts[0].email
  const workspaces = account.accounts.flatMap((owner) =>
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
            <span className="truncate font-semibold">{account.workspace.name}</span>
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
          {filters ? (
            threads.map(row)
          ) : (
            <>
              <div className="flex justify-between items-center pl-2 mt-3 text-xs font-medium">
                <h2>Bots</h2>
                <Icon label="新建 Bot" action={create}>
                  <Plus />
                </Icon>
              </div>
              {bots.map((bot) => (
                <div key={bot.id}>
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
                  {!directory.error && (
                    <div className="ml-4 pl-1 border-l">
                      {threads.filter((t) => t.botId === bot.id).map(row)}
                    </div>
                  )}
                </div>
              ))}
              <div className="flex justify-between items-center pl-2 mt-4 text-xs font-medium">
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
      <div className="flex items-center justify-between border-t pt-1">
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
            {
              id: 'logout',
              label: (
                <>
                  <LogOut />
                  退出登录
                </>
              ),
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
