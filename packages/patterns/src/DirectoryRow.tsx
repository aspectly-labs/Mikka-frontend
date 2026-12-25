import type { ComponentProps } from 'react'
import type { ThreadRow } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { Archive, Copy, GitPullRequest, MoreHorizontal, Pin } from 'lucide-react'
import { pullState } from './ContextPanel'
import { Phase, phases } from './NavigationSidebar'
import { ThreadLink, type OpenView } from './controls'

type MenuItems = ComponentProps<typeof DropdownMenu>['items']

export function ThreadStateBadge({ state }: { state: string }) {
  const label = phases[state as keyof typeof phases] ?? state
  if (state === 'working') {
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  }
  if (state === 'waiting') {
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  }
  if (state === 'failed') {
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  }
  return (
    <span
      data-slot="thread-status-badge"
      data-state={state}
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground"
    >
      {label}
    </span>
  )
}

export function PullStateBadge({ state }: { state: keyof typeof pullState }) {
  const label = pullState[state]
  if (state === 'open') {
    return (
      <span
        data-slot="pull-state-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  }
  if (state === 'merged') {
    return (
      <span
        data-slot="pull-state-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  }
  if (state === 'closed') {
    return (
      <span
        data-slot="pull-state-badge"
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  }
  return (
    <span
      data-slot="pull-state-badge"
      data-state={state}
      className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground"
    >
      {label}
    </span>
  )
}

export function DirectoryRow({
  item,
  pulls,
  filter,
  open,
  pending,
  onPin,
  onArchive,
  onCopyLink,
}: {
  item: ThreadRow
  pulls: boolean
  filter: string
  open: OpenView
  pending: boolean
  onPin: (item: ThreadRow) => void
  onArchive: (item: ThreadRow) => void
  onCopyLink: (threadId: string) => void
}) {
  const title = item.title || '工作线程'
  const visiblePulls =
    item.pulls?.filter(
      (p) => p.url.startsWith('https://github.com/') && (!pulls || filter === 'linked' || p.state === filter),
    ) ?? []

  const menuItems: MenuItems = [
    {
      id: 'pin',
      icon: <Pin />,
      label: item.pinned ? '取消置顶' : '置顶',
      disabled: pending,
      action: () => onPin(item),
    },
    {
      id: 'copy-link',
      icon: <Copy />,
      label: '复制链接',
      disabled: !item.threadId,
      action: () => {
        if (item.threadId) onCopyLink(item.threadId)
      },
    },
    { kind: 'separator', id: 'sep-archive' },
    {
      id: 'archive',
      icon: <Archive />,
      label: '归档',
      destructive: true,
      disabled: pending,
      action: () => onArchive(item),
    },
  ]

  return (
    <div
      data-slot="directory-row"
      data-pinned={item.pinned ? 'true' : undefined}
      className="flex flex-col gap-1 rounded-xl border bg-card p-1.5"
    >
      <div className="flex min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">
          <ThreadLink item={item} open={open}>
            <Phase state={item.state} />
            <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
            {item.pinned && (
              <span className="inline-flex shrink-0 items-center text-muted-foreground" title="已置顶">
                <Pin aria-hidden="true" />
                <span className="sr-only">已置顶</span>
              </span>
            )}
            {item.unread && (
              <span className="inline-flex shrink-0 items-center" title="未读">
                <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                <span className="sr-only">未读</span>
              </span>
            )}
            <ThreadStateBadge state={item.state} />
          </ThreadLink>
        </div>
        <div className="shrink-0">
          <DropdownMenu label={'更多操作 ' + title} variant="icon" align="end" items={menuItems}>
            <MoreHorizontal aria-hidden="true" />
          </DropdownMenu>
        </div>
      </div>
      {visiblePulls.map((p) => (
        <a
          key={p.url}
          data-slot="directory-pull"
          className="flex min-w-0 items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          href={p.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <GitPullRequest aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{p.title || p.url}</span>
          <PullStateBadge state={p.state} />
        </a>
      ))}
    </div>
  )
}
