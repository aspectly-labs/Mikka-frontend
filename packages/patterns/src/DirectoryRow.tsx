import type { ThreadContext } from './directoryProjection'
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

function WorkStatusBadge({ state }: { state: UserWorkStatus }) {
  const label = workStatusLabels()[state]
  const body = (
    <>
      <Phase state={state} />
      <span className="sr-only">{label}</span>
    </>
  )
  if (state === 'working')
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        title={label}
        className="directory-status inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-status-working/10 text-status-working"
      >
        {body}
      </span>
    )
  if (state === 'needs_you')
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        title={label}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-status-attention/10 text-status-attention"
      >
        {body}
      </span>
    )
  if (state === 'blocked')
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        title={label}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-diff-remove-bg text-diff-remove-fg"
      >
        {body}
      </span>
    )
  if (state === 'done')
    return (
      <span
        data-slot="thread-status-badge"
        data-state={state}
        title={label}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-diff-add-bg text-diff-add-fg"
      >
        {body}
      </span>
    )
  return (
    <span
      data-slot="thread-status-badge"
      data-state={state}
      title={label}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"
    >
      {body}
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

function DirectoryBadges({ pulls, botName }: { pulls: NonNullable<ThreadRow['pulls']>; botName?: string }) {
  const pullLabels = pullStateLabels()
  if (!pulls.length && !botName) return null
  const botBadge = botName && (
    <span
      data-slot="directory-bot-badge"
      title={botName}
      className="hidden max-w-56 shrink-0 items-center rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground sm:flex"
    >
      <span className="truncate">{botName}</span>
    </span>
  )
  if (!pulls.length) {
    return (
      <div data-slot="directory-badges" className="hidden shrink-0 items-center gap-1.5 sm:flex">
        {botBadge}
      </div>
    )
  }
  return (
    <div
      data-slot="directory-badges"
      className="order-last flex w-full min-w-0 flex-wrap items-center gap-1.5 pb-2 pl-8 sm:order-none sm:w-auto sm:max-w-1/2 sm:justify-end sm:pb-0 sm:pl-0"
    >
      {pulls.map((p) => {
        const num = /\/pull\/(\d+)\/?$/.exec(p.url)![1]
        const pullLabel = pullLabels[p.state]
        return (
          <a
            key={p.url}
            data-slot="directory-pull"
            data-state={p.state}
            className="inline-flex min-h-6 min-w-0 max-w-full items-center gap-1 rounded-full border bg-background px-2 py-0.5 text-xs font-medium text-foreground hover:bg-muted"
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            title={p.title ? `${p.title} (${pullLabel})` : pullLabel}
          >
            <PullStateIcon state={p.state} />
            <span className="truncate tabular-nums">PR #{num}</span>
            <span data-slot="pull-state-badge" data-state={p.state} className="sr-only">
              {pullLabel}
            </span>
            {p.title && <span className="sr-only">{p.title}</span>}
          </a>
        )
      })}
      {botBadge}
    </div>
  )
}

function DirectoryIndicators({ pinned, unread }: { pinned?: boolean; unread: boolean }) {
  const { t } = useTranslation('shell')
  if (!pinned && !unread) {
    return (
      <div data-slot="directory-indicators" aria-hidden="true" className="hidden w-7 shrink-0 sm:block" />
    )
  }
  return (
    <div data-slot="directory-indicators" className="flex shrink-0 items-center justify-end gap-1.5 sm:w-7">
      {pinned ? (
        <span
          data-slot="directory-pinned"
          className="inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground"
          title={t('Pinned')}
        >
          <Pin aria-hidden="true" />
          <span className="sr-only">{t('Pinned')}</span>
        </span>
      ) : (
        <span aria-hidden="true" className="hidden size-3.5 shrink-0 sm:inline-flex" />
      )}
      {unread ? (
        <span
          data-slot="directory-unread"
          className="inline-flex size-2 shrink-0 items-center justify-center"
          title={t('Unread')}
        >
          <span aria-hidden="true" className="size-1.5 rounded-full bg-status-working" />
          <span className="sr-only">{t('Unread')}</span>
        </span>
      ) : (
        <span aria-hidden="true" className="hidden size-2 shrink-0 sm:inline-flex" />
      )}
    </div>
  )
}

export function DirectoryRow({
  item,
  context,
  pulls,
  pullFilter,
  botName,
  time,
  open,
  organize,
  onCopyLink,
}: {
  item: ThreadRow
  context?: ThreadContext
  pulls: boolean
  pullFilter: PullFilter
  botName?: string
  time: (at: string) => ReactNode
  open: OpenView
  organize: OrganizeState
  onCopyLink: (view: string) => void
}) {
  const { t } = useTranslation('shell')
  const name = item.title || t('Work thread')
  const title = context ? name + ' · ' + context.label : name
  const visiblePulls =
    item.pulls?.filter((p) => !pulls || pullFilter === 'linked' || p.state === pullFilter) ?? []

  return (
    <div
      data-slot="directory-row"
      data-pinned={item.pinned ? 'true' : undefined}
      className="directory-row flex min-h-11 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 hover:bg-muted/50 sm:flex-nowrap"
    >
      <div className="min-w-0 flex-1">
        <ThreadLink item={item} open={open} title={title}>
          <WorkStatusBadge state={item.workStatus} />
          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{name}</span>
          {context && (
            <span className="max-w-1/2 truncate text-xs text-muted-foreground">{context.short}</span>
          )}
        </ThreadLink>
      </div>
      <DirectoryBadges pulls={visiblePulls} botName={context?.label === botName ? undefined : botName} />
      <DirectoryIndicators pinned={item.pinned} unread={item.unread} />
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
