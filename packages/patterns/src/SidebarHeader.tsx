import type { ComponentProps } from 'react'
import type { Account } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import {
  Check,
  ChevronDown,
  Clock3,
  Folder,
  GitPullRequest,
  Inbox,
  ListFilter,
  ListTodo,
  LogOut,
  MessagesSquare,
  Plus,
  Search,
  Settings,
  SquarePen,
  UserPlus,
} from 'lucide-react'
import { Icon, type OpenView } from './controls'

export const pages = [
  ['new', '新建线程', SquarePen],
  ['inbox', '收件箱', Inbox],
  ['suggestions', '今日建议', Clock3],
  ['tasks', '任务', ListTodo],
  ['pulls', 'PR', GitPullRequest],
  ['threads', '线程', MessagesSquare],
  ['automations', '自动化', Clock3],
  ['environments', '环境', Folder],
] as const

export type StateFilter = 'all' | 'working' | 'waiting' | 'idle' | 'failed'
type MenuItems = ComponentProps<typeof DropdownMenu>['items']

function buildWorkspaceMenuItems(
  account: Account,
  switchTo: (workspace: string, account: string) => void,
  createWorkspace: () => void,
  addAccount: () => void,
): MenuItems {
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
              {owner.server && (
                <span className="block truncate text-xs" title={owner.server.url}>
                  {owner.server.url}
                </span>
              )}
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
  return [
    ...workspaces,
    { kind: 'separator', id: 'sep-ws' },
    { id: 'create', icon: <Plus />, label: '创建工作区', action: createWorkspace },
    { id: 'add', icon: <UserPlus />, label: '添加账号', action: addAccount },
  ]
}

function buildFilterMenuItems(
  stateFilter: StateFilter,
  onStateFilterChange: (next: StateFilter) => void,
): MenuItems {
  return [
    {
      kind: 'group',
      id: 'state-filter-group',
      label: '线程状态',
      items: [
        {
          kind: 'radio-group',
          id: 'state-filter-radio',
          value: stateFilter,
          onValueChange: (next) => onStateFilterChange(next as StateFilter),
          items: [
            { id: 'all', label: '全部状态' },
            { id: 'working', label: '执行中' },
            { id: 'waiting', label: '等待回应' },
            { id: 'idle', label: '空闲' },
            { id: 'failed', label: '失败' },
          ],
        },
      ],
    },
  ]
}

export function renderSidebarHeader(
  account: Account,
  active: string,
  busy: boolean,
  searching: boolean,
  stateFilter: StateFilter,
  onToggleSearch: () => void,
  onStateFilterChange: (next: StateFilter) => void,
  open: OpenView,
  switchTo: (workspace: string, account: string) => void,
  createWorkspace: () => void,
  addAccount: () => void,
  pending: number,
) {
  return (
    <div className="flex items-center">
      <div className="min-w-0 flex-1">
        <DropdownMenu
          label="切换工作区"
          title={account.workspace.name}
          disabled={busy}
          items={buildWorkspaceMenuItems(account, switchTo, createWorkspace, addAccount)}
        >
          <span
            aria-hidden="true"
            className="grid place-items-center size-6 shrink-0 rounded-md bg-primary text-primary-foreground text-xs"
          >
            {Array.from(account.workspace.name)[0]?.toUpperCase()}
          </span>
          <span className="min-w-0 truncate font-semibold">{account.workspace.name}</span>
          <ChevronDown aria-hidden="true" />
        </DropdownMenu>
      </div>
      <Icon label="搜索线程" pressed={searching} action={onToggleSearch}>
        <Search />
      </Icon>
      <DropdownMenu
        label="按状态筛选"
        variant="icon"
        align="end"
        items={buildFilterMenuItems(stateFilter, onStateFilterChange)}
      >
        <ListFilter aria-hidden="true" />
      </DropdownMenu>
      <Button
        variant={pending ? 'ghost' : 'icon'}
        title={pending ? `收件箱 · ${pending} 项待处理` : '收件箱'}
        aria-label="收件箱"
        aria-current={active === 'inbox' ? 'page' : undefined}
        onClick={() => open('inbox')}
      >
        <Inbox />
        {pending > 0 && <span className="text-xs">{pending}</span>}
      </Button>
    </div>
  )
}

export function renderSidebarFooter(
  email: string,
  active: string,
  busy: boolean,
  open: OpenView,
  signOut: () => void,
) {
  return (
    <div className="flex flex-wrap items-center justify-between border-t pt-1">
      <DropdownMenu
        label="账号菜单"
        variant="icon"
        side="top"
        disabled={busy}
        items={[
          { id: 'settings', icon: <Settings />, label: '设置', action: () => open('settings') },
          { kind: 'separator', id: 'sep-account' },
          { id: 'logout', icon: <LogOut />, label: '退出登录', destructive: true, action: signOut },
        ]}
      >
        <span
          aria-hidden="true"
          className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-medium"
        >
          {email[0]?.toUpperCase()}
        </span>
      </DropdownMenu>
      {pages.slice(3).map(([id, title, Symbol]) => (
        <Button
          key={id}
          variant="icon"
          title={title}
          aria-label={title}
          aria-current={active === id ? 'page' : undefined}
          onClick={() => open(id)}
        >
          <Symbol />
        </Button>
      ))}
    </div>
  )
}
