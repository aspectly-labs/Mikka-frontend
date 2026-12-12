import { useState } from 'react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { api, type Bot, type Account, type Cursor } from '@mikka/client'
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
  ChevronsUpDown,
  UserPlus,
  Check,
  LogOut,
  Plus,
  MessagesSquare,
} from 'lucide-react'
import { Icon, Notice } from './controls'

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
  open: (view: string) => void
  create: () => void
  switchTo: (workspace: string, account: string) => void
  createWorkspace: () => void
  addAccount: () => void
  signOut: () => void
  busy: boolean
}) {
  const [term, setTerm] = useState('')
  const directory = useInfiniteQuery({
    queryKey: [scope, 'directory'],
    initialPageParam: null as Cursor,
    queryFn: ({ pageParam, signal }) => api.directory(pageParam, signal),
    getNextPageParam: (p) => p.cursor ?? undefined,
  })
  const search = useQuery({
    queryKey: [scope, 'search', term],
    enabled: !!term.trim(),
    queryFn: ({ signal }) => api.findThreads(account.workspace.id, term.trim(), signal),
  })
  const threads =
    directory.data?.pages.flatMap((page) =>
      page.items
        .filter((item) => item.kind === 'run')
        .map((item) => ({ ...item, id: item.threadId ?? item.id })),
    ) ?? []
  const current = (key: string) => (active === key ? ('page' as const) : undefined)
  function row(id: string, title: string, state = 'idle') {
    const view = 'thread:' + id
    return (
      <Button
        key={view}
        variant="row"
        onClick={() => open(view)}
        aria-current={current(view)}
        title={title + ' · ' + (phases[state as keyof typeof phases] ?? state)}
      >
        <Phase state={state} />
        <span className="truncate">{title || '工作线程'}</span>
      </Button>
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
  function pageLink([id, title, Symbol]: (typeof pages)[number]) {
    return (
      <Button key={id} variant="row" aria-current={current(id)} onClick={() => open(id)}>
        <Symbol />
        {title}
      </Button>
    )
  }
  return (
    <nav aria-label="工作区" className="flex flex-col gap-2 min-h-0 h-full">
      <DropdownMenu
        label="切换工作区"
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
      <div className="flex flex-col flex-1 min-h-0 overflow-y-auto">
        {pages.slice(0, 2).map(pageLink)}
        <div className="mt-3 flex-1">
          <Input
            type="search"
            aria-label="搜索线程"
            placeholder="搜索线程"
            value={term}
            maxLength={120}
            onChange={(e) => setTerm(e.currentTarget.value)}
          />
          {term.trim() ? (
            <>
              <Notice error={search.error} />
              {search.isFetching && <p role="status">搜索中…</p>}
              {search.data
                ?.filter((t) => t.kind === 'thread' && t.conversationKind !== 'chat')
                .map((t) => row(t.id, t.title))}
              {search.data?.length === 0 && <p className="p-3 text-muted-foreground">未找到线程</p>}
            </>
          ) : (
            <>
              <div className="flex justify-between items-center pl-3 mt-3 text-xs text-muted-foreground">
                <h2>Bot 聊天</h2>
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
                    <BotIcon />
                    <span className="truncate">{bot.name}</span>
                  </Button>
                  {!directory.error && (
                    <div className="ml-4 pl-1 border-l">
                      {threads.filter((t) => t.botId === bot.id).map((t) => row(t.id, t.title, t.state))}
                    </div>
                  )}
                </div>
              ))}
              <h2 className="px-3 mt-4 mb-2 text-xs text-muted-foreground">工作线程</h2>
              <Notice error={directory.error} retry={directory.refetch} />
              {!directory.error &&
                threads
                  .filter((t) => !bots.some((bot) => bot.id === t.botId))
                  .map((t) => row(t.id, t.title, t.state))}
              {directory.isPending && <p role="status">正在加载…</p>}
              {directory.hasNextPage && (
                <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
                  加载更多
                </Button>
              )}
              {directory.isSuccess && !threads.length && !directory.hasNextPage && (
                <p className="px-3 text-muted-foreground">暂无线程</p>
              )}
            </>
          )}
        </div>
        <div className="pt-2 mt-4 border-t">{pages.slice(2).map(pageLink)}</div>
      </div>
      <div className="border-t pt-2">
        <DropdownMenu
          label="账号菜单"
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
          <span className="flex-1 truncate">{email}</span>
          <ChevronsUpDown />
        </DropdownMenu>
      </div>
    </nav>
  )
}
