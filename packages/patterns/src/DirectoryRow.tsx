import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThreadRow, UserWorkStatus } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { GitPullRequest, MoreHorizontal, Pin } from 'lucide-react'
import { pullStateLabels, workStatusLabels } from './SidebarHeader'
import { buildThreadMenuItems, Phase, type OrganizeState } from './SidebarThreadList'
import { ThreadLink, type OpenView } from './controls'

type PullState = keyof ReturnType<typeof pullStateLabels>

function WorkStatusIcon({ state }: { state: UserWorkStatus }) {
  if (state === 'working')
    return (
      <span className="inline-flex shrink-0 items-center text-status-working">
        <Phase state={state} />
      </span>
    )
  if (state === 'needs_you')
    return (
      <span className="inline-flex shrink-0 items-center text-status-attention">
        <Phase state={state} />
      </span>
    )
  if (state === 'blocked')
    return (
      <span className="inline-flex shrink-0 items-center text-destructive">
        <Phase state={state} />
      </span>
    )
  if (state === 'done')
    return (
      <span className="inline-flex shrink-0 items-center text-status-success">
        <Phase state={state} />
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center text-muted-foreground">
      <Phase state={state} />
    </span>
  )
}

function StateBadge(props: { pull: true; state: PullState } | { pull?: false; state: UserWorkStatus }) {
  const { pull, state } = props
  const label = pull ? pullStateLabels()[state] : workStatusLabels()[state]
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
  if (state === (pull ? 'closed' : 'blocked'))
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-destructive bg-background px-2 py-0.5 text-xs font-medium text-destructive"
      >
        {label}
      </span>
    )
  if (state === (pull ? 'merged' : 'done'))
    return (
      <span
        data-slot={slot}
        data-state={state}
        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-status-success bg-background px-2 py-0.5 text-xs font-medium text-status-success"
      >
        {label}
      </span>
    )
  if (!pull && state === 'needs_you')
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
  botName,
  time,
  open,
  organize,
  onCopyLink,
}: {
  item: ThreadRow
  pulls: boolean
  filter: string
  botName?: string
  time: (at: string) => ReactNode
  open: OpenView
  organize: OrganizeState
  onCopyLink: (view: string) => void
}) {
  const { t } = useTranslation('shell')
  const title = item.title || t('Work thread')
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
            <WorkStatusIcon state={item.workStatus} />
            <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
            {botName && (
              <span
                data-slot="directory-bot-badge"
                className="hidden shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground sm:flex"
              >
                {botName}
              </span>
            )}
            {item.pinned && (
              <span className="inline-flex shrink-0 items-center text-muted-foreground" title={t('Pinned')}>
                <Pin aria-hidden="true" />
                <span className="sr-only">{t('Pinned')}</span>
              </span>
            )}
            {item.unread && (
              <span className="inline-flex shrink-0 items-center" title={t('Unread')}>
                <span aria-hidden="true" className="size-1.5 rounded-full bg-status-working" />
                <span className="sr-only">{t('Unread')}</span>
              </span>
            )}
            {item.at && time(item.at)}
            <StateBadge state={item.workStatus} />
          </ThreadLink>
        </div>
        <div className="shrink-0">
          <DropdownMenu
            label={t('More actions for {{title}}', { title })}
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
