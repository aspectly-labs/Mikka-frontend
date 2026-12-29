import { useTranslation } from 'react-i18next'
import type { ThreadRow } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { GitPullRequest, MoreHorizontal, Pin } from 'lucide-react'
import { pullState } from './ContextPanel'
import { phases } from './SidebarHeader'
import { buildThreadMenuItems, Phase, type OrganizeState } from './SidebarThreadList'
import { ThreadLink, type OpenView } from './controls'

function StateBadge(
  props: { pull: true; state: keyof typeof pullState } | { pull?: false; state: ThreadRow['state'] },
) {
  const { pull, state } = props
  const label = pull ? pullState[state] : phases()[state]
  const slot = pull ? 'pull-state-badge' : 'thread-status-badge'
  if (state === (pull ? 'open' : 'working'))
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-working bg-background px-2 py-0.5 text-xs font-medium text-status-working"
      >
        {label}
      </span>
    )
  if (state === (pull ? 'closed' : 'failed'))
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  if (pull && state === 'merged')
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  if (!pull && state === 'waiting')
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-attention bg-background px-2 py-0.5 text-xs font-medium text-status-attention"
      >
        {label}
      </span>
    )
  return (
    <span
      data-slot={slot}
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
  organize,
  onCopyLink,
}: {
  item: ThreadRow
  pulls: boolean
  filter: string
  open: OpenView
  organize: OrganizeState
  onCopyLink: (view: string) => void
}) {
  const { t } = useTranslation('planning')
  const title = item.title || t('Work thread', { ns: 'shell' })
  const pinnedLabel = t('Pinned', { ns: 'shell' })
  const unreadLabel = t('Unread', { ns: 'shell' })
  const visiblePulls =
    item.pulls?.filter(
      (p) => p.url.startsWith('https://github.com/') && (!pulls || filter === 'linked' || p.state === filter),
    ) ?? []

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
              <span className="inline-flex shrink-0 items-center text-muted-foreground" title={pinnedLabel}>
                <Pin aria-hidden="true" />
                <span className="sr-only">{pinnedLabel}</span>
              </span>
            )}
            {item.unread && (
              <span className="inline-flex shrink-0 items-center" title={unreadLabel}>
                <span aria-hidden="true" className="size-2 rounded-full bg-primary" />
                <span className="sr-only">{unreadLabel}</span>
              </span>
            )}
            <StateBadge state={item.state} />
          </ThreadLink>
        </div>
        <div className="shrink-0">
          <DropdownMenu
            label={t('More actions {{title}}', { title })}
            variant="icon"
            align="end"
            items={buildThreadMenuItems(item, organize, onCopyLink)}
          >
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
          <StateBadge pull state={p.state} />
        </a>
      ))}
    </div>
  )
}
