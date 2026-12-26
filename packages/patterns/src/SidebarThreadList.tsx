import type { ComponentProps } from 'react'
import type { Bot, ThreadRow } from '@mikka/client'
import { Button, DropdownMenu, Input } from '@mikka/ui'
import {
  Archive,
  Bot as BotIcon,
  Circle,
  CircleAlert,
  CirclePause,
  Copy,
  LoaderCircle,
  MoreHorizontal,
  PanelRight,
  Pin,
  Plus,
  SquarePen,
} from 'lucide-react'
import { Icon, Notice, ThreadLink, type OpenView, type useDirectory } from './controls'
import type { StateFilter } from './SidebarHeader'

export const phases = { working: '执行中', waiting: '等待回应', idle: '空闲', failed: '失败' }
type MenuItems = ComponentProps<typeof DropdownMenu>['items']
export type OrganizeInput = { directoryId: string; field: 'pinned' | 'archived'; value: boolean }
export type OrganizeState = { error: unknown; isPending: boolean; mutate: (input: OrganizeInput) => void }
type DirectoryState = ReturnType<typeof useDirectory>['query']

export function Phase({ state }: { state: string }) {
  const Symbol =
    state === 'working'
      ? LoaderCircle
      : state === 'waiting'
        ? CirclePause
        : state === 'failed'
          ? CircleAlert
          : Circle
  return <Symbol aria-hidden="true" />
}

export function buildThreadMenuItems(
  item: ThreadRow,
  organize: OrganizeState,
  copyLink: (view: string) => void,
  sidebar?: { open: OpenView; openInSide?: (item: ThreadRow) => void },
): MenuItems {
  const copy = {
    id: 'copy-link',
    icon: <Copy />,
    label: '复制链接',
    disabled: !item.threadId,
    action: () => {
      if (item.threadId) copyLink('thread:' + item.threadId)
    },
  }
  const pin = {
    id: 'pin',
    icon: <Pin />,
    label: item.pinned ? '取消置顶' : sidebar ? '置顶线程' : '置顶',
    disabled: organize.isPending,
    action: () => organize.mutate({ directoryId: item.directoryId, field: 'pinned', value: !item.pinned }),
  }
  const items: MenuItems = sidebar ? [copy, pin] : [pin, copy]
  if (sidebar)
    items.unshift({
      kind: 'submenu',
      id: 'open-mode',
      icon: <PanelRight />,
      label: '打开方式',
      items: [
        { id: 'open-main', label: '主视图打开', action: () => void sidebar.open(item) },
        {
          id: 'open-side',
          label: '侧边分栏打开',
          disabled: !sidebar.openInSide,
          action: () => sidebar.openInSide?.(item),
        },
      ],
    })
  return [
    ...items,
    { kind: 'separator', id: 'sep-archive' },
    {
      id: 'archive',
      icon: <Archive />,
      label: sidebar ? '归档线程' : '归档',
      destructive: true,
      disabled: organize.isPending,
      action: () => organize.mutate({ directoryId: item.directoryId, field: 'archived', value: true }),
    },
  ]
}

function buildBotMenuItems(
  bot: Bot,
  open: OpenView,
  createThread: (environmentId?: string) => void,
  copyLink: (view: string) => void,
): MenuItems {
  const view = bot.coordinator ? 'home' : 'bot:' + bot.id
  return [
    { id: 'open', icon: <BotIcon />, label: '打开 Bot 聊天', action: () => void open(view) },
    {
      id: 'new-thread',
      icon: <SquarePen />,
      label: '新建线程',
      action: () => createThread(bot.environmentId ?? undefined),
    },
    { id: 'copy-bot-link', icon: <Copy />, label: '复制链接', action: () => copyLink(view) },
  ]
}

function renderThreadRow(
  item: ThreadRow,
  active: string,
  open: OpenView,
  openInSide: ((item: ThreadRow) => void) | undefined,
  organize: OrganizeState,
  copyLink: (view: string) => void,
) {
  const { title, state, unread, pinned } = item
  return (
    <div key={item.directoryId} className="nav-row flex items-center">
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
        <DropdownMenu
          label="更多线程操作"
          variant="icon"
          align="end"
          items={buildThreadMenuItems(item, organize, copyLink, { open, openInSide })}
        >
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenu>
      </div>
    </div>
  )
}

function renderUnfilteredTree(
  bots: Bot[],
  threads: ThreadRow[],
  active: string,
  hasDirectoryError: boolean,
  open: OpenView,
  create: () => void,
  createThread: (environmentId?: string) => void,
  copyLink: (view: string) => void,
  row: (item: ThreadRow) => ReturnType<typeof renderThreadRow>,
) {
  return (
    <>
      <div className="flex justify-between items-center pl-2 mt-3 text-xs font-medium text-muted-foreground">
        <h2>Bot</h2>
        <Icon label="新建 Bot" action={create}>
          <Plus />
        </Icon>
      </div>
      {bots.map((bot) => {
        const view = bot.coordinator ? 'home' : 'bot:' + bot.id
        return (
          <div key={bot.id}>
            <div className="nav-row flex items-center">
              <div className="min-w-0 flex-1">
                <Button
                  variant="row"
                  aria-current={active === view ? 'page' : undefined}
                  onClick={() => open(view)}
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
                  items={buildBotMenuItems(bot, open, createThread, copyLink)}
                >
                  <MoreHorizontal aria-hidden="true" />
                </DropdownMenu>
              </div>
            </div>
            {!hasDirectoryError && (
              <div className="ml-4 pl-1 border-l">{threads.filter((t) => t.botId === bot.id).map(row)}</div>
            )}
          </div>
        )
      })}
      <div className="flex justify-between items-center pl-2 mt-4 text-xs font-medium text-muted-foreground">
        <h2>工作线程</h2>
        <Icon label="新建线程" action={() => open('new')}>
          <Plus />
        </Icon>
      </div>
      {threads.filter((t) => !bots.some((bot) => bot.id === t.botId)).map(row)}
    </>
  )
}

export function renderSidebarThreadList(
  bots: Bot[],
  threads: ThreadRow[],
  active: string,
  searching: boolean,
  term: string,
  stateFilter: StateFilter,
  hasFilters: boolean,
  copyStatus: string,
  organize: OrganizeState,
  directory: DirectoryState,
  onTermChange: (next: string) => void,
  onClearStateFilter: () => void,
  open: OpenView,
  openInSide: ((item: ThreadRow) => void) | undefined,
  create: () => void,
  createThread: (environmentId?: string) => void,
  copyLink: (view: string) => void,
) {
  const row = (item: ThreadRow) => renderThreadRow(item, active, open, openInSide, organize, copyLink)
  return (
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
            onChange={(e) => onTermChange(e.currentTarget.value)}
          />
        )}
        {stateFilter !== 'all' && (
          <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-muted-foreground">
            <span>状态筛选：{phases[stateFilter]}</span>
            <Button onClick={onClearStateFilter}>清除</Button>
          </div>
        )}
        {copyStatus && (
          <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
            {copyStatus}
          </p>
        )}
        <Notice error={organize.error} />
        {hasFilters
          ? threads.map(row)
          : renderUnfilteredTree(
              bots,
              threads,
              active,
              Boolean(directory.error),
              open,
              create,
              createThread,
              copyLink,
              row,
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
          (hasFilters ? (
            <p className="p-3 text-muted-foreground">未找到线程</p>
          ) : (
            <Button variant="row" onClick={() => open('new')}>
              <SquarePen />
              开始新线程
            </Button>
          ))}
      </div>
    </div>
  )
}
