import { threadContexts, type ThreadContext } from './directoryProjection'
import { useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadRow, UserWorkStatus } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import {
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  CircleAlert,
  CirclePause,
  Copy,
  ListFilter,
  LoaderCircle,
  MoreHorizontal,
  Pin,
} from 'lucide-react'
import { Notice, ThreadLink, type OpenView, type useDirectory } from './controls'
import { workStatusLabels, type StateFilter } from './SidebarHeader'

type MenuItems = ComponentProps<typeof DropdownMenu>['items']
export type OrganizeInput = { directoryId: string; field: 'pinned' | 'archived'; value: boolean }
export type OrganizeState = { error: unknown; isPending: boolean; mutate: (input: OrganizeInput) => void }
type DirectoryState = ReturnType<typeof useDirectory>['query']

export function Phase({ state }: { state: UserWorkStatus }) {
  const Symbol =
    state === 'working'
      ? LoaderCircle
      : state === 'waiting'
        ? CirclePause
        : state === 'needs_you' || state === 'blocked'
          ? CircleAlert
          : state === 'archived'
            ? Archive
            : state === 'done'
              ? Check
              : Circle
  return <Symbol aria-hidden="true" />
}

export function buildThreadMenuItems(
  item: ThreadRow,
  organize: OrganizeState,
  copyLink: (view: string) => void,
  sidebar = false,
): MenuItems {
  const t = i18n.getFixedT(null, 'shell')
  const archived = item.workStatus === 'archived'
  const copy = {
    id: 'copy-link',
    icon: <Copy />,
    label: t('Copy link'),
    action: () => copyLink('thread:' + item.threadId),
  }
  const pin = {
    id: 'pin',
    icon: <Pin />,
    label: item.pinned ? t('Unpin') : sidebar ? t('Pin thread') : t('Pin'),
    disabled: organize.isPending,
    action: () => organize.mutate({ directoryId: item.directoryId, field: 'pinned', value: !item.pinned }),
  }
  const items: MenuItems = sidebar ? [copy, pin] : [pin, copy]
  return [
    ...items,
    { kind: 'separator', id: 'sep-archive' },
    {
      id: 'archive',
      icon: <Archive />,
      label: archived
        ? sidebar
          ? t('Unarchive thread')
          : t('Unarchive')
        : sidebar
          ? t('Archive thread')
          : t('Archive'),
      destructive: !archived,
      disabled: organize.isPending,
      action: () => organize.mutate({ directoryId: item.directoryId, field: 'archived', value: !archived }),
    },
  ]
}

function SidebarRow({ children, label, items }: { children: ReactNode; label: string; items: MenuItems }) {
  return (
    <div className="nav-row flex items-center">
      <div className="min-w-0 flex-1">{children}</div>
      <div className="nav-row-more shrink-0">
        <DropdownMenu label={label} variant="icon" align="end" items={items}>
          <MoreHorizontal aria-hidden="true" />
        </DropdownMenu>
      </div>
    </div>
  )
}

function SectionHeading({
  title,
  open,
  toggle,
  actions,
}: {
  title: string
  open: boolean
  toggle: () => void
  actions?: ReactNode
}) {
  return (
    <div className="mt-2 flex items-center">
      <h2 className="min-w-0 flex-1">
        <Button variant="row" aria-expanded={open} onClick={toggle}>
          <span className="inline-flex shrink-0 items-center text-muted-foreground">
            {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </span>
          <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
        </Button>
      </h2>
      {actions}
    </div>
  )
}

type SidebarListProps = {
  factories: { id: string; name: string }[]
  threads: ThreadRow[]
  active: string
  stateFilter: StateFilter
  hasFilters: boolean
  copyStatus: string
  organize: OrganizeState
  directory: DirectoryState
  setStateFilter: (next: StateFilter) => void
  open: OpenView
  copyLink: (view: string) => void
}

function SidebarThreadRow({
  item,
  context,
  active,
  statuses,
  organize,
  open,
  copyLink,
}: {
  item: ThreadRow
  context?: ThreadContext
  active: string
  statuses: ReturnType<typeof workStatusLabels>
  organize: OrganizeState
  open: OpenView
  copyLink: (view: string) => void
}) {
  const { t } = useTranslation('shell')
  const { title, workStatus, unread, pinned } = item
  const name = title || t('Work thread')
  const label = context ? name + ' · ' + context.label : name
  const status = statuses[workStatus]
  return (
    <SidebarRow label={t('More thread actions')} items={buildThreadMenuItems(item, organize, copyLink, true)}>
      <ThreadLink
        item={item}
        open={open}
        active={active}
        label={label}
        title={[label, status, pinned && t('Pinned'), unread && t('Unread')].filter(Boolean).join(' · ')}
      >
        <span className="min-w-0 flex-1 truncate">
          {unread ? <strong className="font-medium">{name}</strong> : name}
        </span>
        {context && <span className="max-w-1/2 truncate text-xs text-muted-foreground">{context.short}</span>}
        {workStatus === 'working' ? (
          <span
            role="img"
            aria-label={status}
            data-slot="sidebar-row-working"
            className="inline-flex shrink-0 items-center text-status-working animate-spin"
          >
            <LoaderCircle aria-hidden="true" />
          </span>
        ) : workStatus === 'needs_you' || workStatus === 'blocked' ? (
          <span
            role="img"
            aria-label={unread ? status + ' · ' + t('Unread') : status}
            data-slot="sidebar-row-attention"
            className="inline-flex shrink-0 items-center text-status-attention"
          >
            <Phase state={workStatus} />
          </span>
        ) : (
          unread && (
            <span
              role="img"
              aria-label={t('Unread')}
              data-slot="sidebar-row-unread"
              className="size-1.5 shrink-0 rounded-full bg-status-working"
            />
          )
        )}
      </ThreadLink>
    </SidebarRow>
  )
}

export function SidebarThreadList(props: SidebarListProps) {
  const { t } = useTranslation('shell')
  const {
    threads,
    active,
    stateFilter,
    hasFilters,
    copyStatus,
    organize,
    directory,
    setStateFilter,
    open,
    copyLink,
  } = props
  const [pinnedOpen, setPinnedOpen] = useState(true)
  const [recentsOpen, setRecentsOpen] = useState(true)
  const statuses = workStatusLabels()
  const contexts = threadContexts(threads, props.factories)
  const renderRow = (item: ThreadRow) => (
    <SidebarThreadRow
      key={item.directoryId}
      item={item}
      context={contexts.get(item.threadId)}
      active={active}
      statuses={statuses}
      organize={organize}
      open={open}
      copyLink={copyLink}
    />
  )
  const pinnedRows = hasFilters ? [] : threads.filter((item) => item.pinned)
  const recentRows = hasFilters ? threads : threads.filter((item) => !item.pinned)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {!hasFilters && pinnedRows.length > 0 && (
        <>
          <SectionHeading title={t('Pinned')} open={pinnedOpen} toggle={() => setPinnedOpen((v) => !v)} />
          {pinnedOpen && pinnedRows.map(renderRow)}
        </>
      )}
      {(recentRows.length > 0 || hasFilters || directory.hasNextPage) && (
        <SectionHeading
          title={t('Recents')}
          open={recentsOpen}
          toggle={() => setRecentsOpen((v) => !v)}
          actions={
            <DropdownMenu
              label={t('Filter by status')}
              title={t('Filter by status')}
              variant="icon"
              align="end"
              items={[
                {
                  kind: 'group',
                  id: 'state-filter-group',
                  label: t('Thread status'),
                  items: [
                    {
                      kind: 'radio-group',
                      id: 'state-filter-radio',
                      value: stateFilter,
                      onValueChange: (next) => setStateFilter(next as StateFilter),
                      items: Object.entries({ all: t('All'), ...statuses }).map(([id, label]) => ({
                        id,
                        label,
                      })),
                    },
                  ],
                },
              ]}
            >
              <ListFilter aria-hidden="true" />
            </DropdownMenu>
          }
        />
      )}
      {stateFilter !== 'all' && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-muted-foreground">
          <span>{t('Status: {{status}}', { status: statuses[stateFilter] })}</span>
          <Button onClick={() => setStateFilter('all')}>{t('Clear')}</Button>
        </div>
      )}
      {copyStatus && (
        <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
          {copyStatus}
        </p>
      )}
      <Notice error={organize.error} />
      {recentsOpen && (
        <>
          {recentRows.map(renderRow)}
          <Notice error={directory.error} retry={directory.refetch} />
          {directory.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
          {directory.hasNextPage && (
            <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
              {t('Load more')}
            </Button>
          )}
          {hasFilters && directory.isSuccess && !threads.length && !directory.hasNextPage && (
            <p className="p-3 text-muted-foreground">{t('No threads found')}</p>
          )}
        </>
      )}
    </div>
  )
}
