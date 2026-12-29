import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ThreadRow, UserWorkStatus } from '@mikka/client'
import { DropdownMenu } from '@mikka/ui'
import { GitMerge, GitPullRequest, MoreHorizontal, Pin } from 'lucide-react'
import { pullStateLabels, workStatusLabels } from './SidebarHeader'
import { buildThreadMenuItems, Phase, type OrganizeState } from './SidebarThreadList'
import { ThreadLink, type OpenView } from './controls'

export type PullState = keyof ReturnType<typeof pullStateLabels>
export type PullFilter = 'linked' | PullState

function pullNumber(url: string) {
  return /\/pull\/(\d+)\/?$/.exec(url)?.[1]
}

function WorkStatusBadge({ state }: { state: UserWorkStatus }) {
  const label = workStatusLabels()[state]
  return (
    <span
      data-slot="thread-status-badge"
      data-state={state}
      title={label}
      className="directory-status inline-flex shrink-0 items-center justify-center rounded-md"
    >
      <Phase state={state} />
      <span className="sr-only">{label}</span>
    </span>
  )
}

function PullStateIcon({ state }: { state: PullState }) {
  if (state === 'open')
    return (
      <span className="inline-flex shrink-0 items-center text-status-success">
        <GitPullRequest aria-hidden="true" />
      </span>
    )
  if (state === 'merged')
    return (
      <span className="inline-flex shrink-0 items-center text-status-working">
        <GitMerge aria-hidden="true" />
      </span>
    )
  if (state === 'closed')
    return (
      <span className="inline-flex shrink-0 items-center text-destructive">
        <GitPullRequest aria-hidden="true" />
      </span>
    )
  return (
    <span className="inline-flex shrink-0 items-center text-muted-foreground">
      <GitPullRequest aria-hidden="true" />
    </span>
  )
}

export function DirectoryRow({
  item,
  pulls,
  pullFilter,
  botName,
  time,
  open,
  organize,
  onCopyLink,
}: {
  item: ThreadRow
  pulls: boolean
  pullFilter: PullFilter
  botName?: string
  time: (at: string) => ReactNode
  open: OpenView
  organize: OrganizeState
  onCopyLink: (view: string) => void
}) {
  const { t } = useTranslation('shell')
  const title = item.title || t('Work thread')
  const pullLabels = pullStateLabels()
  const visiblePulls =
    item.pulls?.filter(
      (p) =>
        p.url.startsWith('https://github.com/') &&
        (!pulls || pullFilter === 'linked' || p.state === pullFilter),
    ) ?? []
  const hasMeta = visiblePulls.length > 0 || Boolean(botName) || Boolean(item.pinned) || item.unread

  return (
    <div
      data-slot="directory-row"
      data-pinned={item.pinned ? 'true' : undefined}
      className="directory-row flex min-h-11 min-w-0 items-center gap-2"
    >
      <div className="min-w-0 flex-1">
        <ThreadLink item={item} open={open}>
          <WorkStatusBadge state={item.workStatus} />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{title}</span>
        </ThreadLink>
      </div>
      {hasMeta && (
        <div className="flex shrink-0 items-center gap-1.5">
          {item.unread && (
            <span className="inline-flex shrink-0 items-center" title={t('Unread')}>
              <span aria-hidden="true" className="size-1.5 rounded-full bg-status-working" />
              <span className="sr-only">{t('Unread')}</span>
            </span>
          )}
          {item.pinned && (
            <span className="inline-flex shrink-0 items-center text-muted-foreground" title={t('Pinned')}>
              <Pin aria-hidden="true" />
              <span className="sr-only">{t('Pinned')}</span>
            </span>
          )}
          {visiblePulls.map((p) => {
            const num = pullNumber(p.url)
            const pullLabel = pullLabels[p.state]
            return (
              <a
                key={p.url}
                data-slot="directory-pull"
                data-state={p.state}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-xs font-medium text-foreground hover:bg-muted"
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                title={p.title ? `${p.title} (${pullLabel})` : pullLabel}
              >
                <PullStateIcon state={p.state} />
                <span className="whitespace-nowrap tabular-nums">
                  {num ? `PR #${num}` : p.title || p.url}
                </span>
                <span data-slot="pull-state-badge" data-state={p.state} className="sr-only">
                  {pullLabel}
                </span>
                {num && p.title && <span className="sr-only">{p.title}</span>}
              </a>
            )
          })}
          {botName && (
            <span
              data-slot="directory-bot-badge"
              title={botName}
              className="hidden max-w-36 shrink-0 items-center rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground sm:flex"
            >
              <span className="truncate">{botName}</span>
            </span>
          )}
        </div>
      )}
      {item.at && time(item.at)}
      <div className="directory-row-more shrink-0">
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
  )
}
