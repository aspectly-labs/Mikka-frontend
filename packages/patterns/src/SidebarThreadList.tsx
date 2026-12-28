import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadRow } from '@mikka/client'
import { Button, DropdownMenu, Input } from '@mikka/ui'
import {
  Archive,
  Check,
  Circle,
  CircleAlert,
  CirclePause,
  Copy,
  LoaderCircle,
  MoreHorizontal,
  PanelRight,
  Pin,
  SquarePen,
} from 'lucide-react'
import { Notice, ThreadLink, type OpenView, type useDirectory } from './controls'
import { ThreadFilter, workStatusLabels, type StateFilter } from './SidebarHeader'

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
        : state === 'needs_you' || state === 'blocked' || state === 'failed'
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
  sidebar?: { open: OpenView; openInSide?: (item: ThreadRow) => void },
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
  if (sidebar)
    items.unshift({
      kind: 'submenu',
      id: 'open-mode',
      icon: <PanelRight />,
      label: t('Open in'),
      items: [
        { id: 'open-main', label: t('Main pane'), action: () => void sidebar.open(item) },
        {
          id: 'open-side',
          label: t('Side pane'),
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

function useActivityTime() {
  const { t, i18n } = useTranslation('shell')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(timer)
  }, [])
  const format = useMemo(() => {
    const unit = (unit: string) =>
      new Intl.NumberFormat(i18n.language, { style: 'unit', unit, unitDisplay: 'narrow' })
    return {
      minutes: unit('minute'),
      hours: unit('hour'),
      day: new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }),
      full: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }),
    }
  }, [i18n.language])
  return (at: string) => {
    const date = Date.parse(at)
    const minutes = Math.floor((now - date) / 60000)
    const label =
      minutes < 1
        ? t('Now')
        : minutes < 60
          ? format.minutes.format(minutes)
          : minutes < 1440
            ? format.hours.format(Math.floor(minutes / 60))
            : format.day.format(date)
    return (
      <time className="shrink-0 text-xs text-muted-foreground" dateTime={at} title={format.full.format(date)}>
        {label}
      </time>
    )
  }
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

type SidebarListProps = {
  threads: ThreadRow[]
  active: string
  searching: boolean
  term: string
  stateFilter: StateFilter
  hasFilters: boolean
  copyStatus: string
  organize: OrganizeState
  directory: DirectoryState
  onTermChange: (next: string) => void
  setStateFilter: (next: StateFilter) => void
  toggleSearch: () => void
  open: OpenView
  openInSide?: (item: ThreadRow) => void
  startThread: () => void
  copyLink: (view: string) => void
}

function SidebarThreadRow({
  item,
  active,
  statuses,
  time,
  organize,
  open,
  openInSide,
  copyLink,
}: {
  item: ThreadRow
  active: string
  statuses: ReturnType<typeof workStatusLabels>
  time: (at: string) => ReactNode
  organize: OrganizeState
  open: OpenView
  openInSide?: (item: ThreadRow) => void
  copyLink: (view: string) => void
}) {
  const { t } = useTranslation('shell')
  const { title, workStatus, unread, pinned, taskTitle, identifier, at, pulls } = item
  const label = title || t('Work thread')
  const status = statuses[workStatus]
  const description =
    workStatus === 'done' && ((taskTitle !== title && taskTitle) || pulls?.[0]?.title || identifier)
  return (
    <SidebarRow
      label={t('More thread actions')}
      items={buildThreadMenuItems(item, organize, copyLink, { open, openInSide })}
    >
      <ThreadLink
        item={item}
        open={open}
        active={active}
        label={label}
        title={[label, status, description, pinned && t('Pinned'), unread && t('Unread')]
          .filter(Boolean)
          .join(' · ')}
      >
        <span data-state={workStatus} className="inline-flex shrink-0 items-center text-muted-foreground">
          <Phase state={workStatus} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-center gap-1.5">
            <span className="flex-1 truncate font-medium">{label}</span>
            {pinned && <Pin aria-label={t('Pinned')} />}
            {unread ? (
              <span role="img" aria-label={t('Unread')} className="size-1.5 rounded-full bg-status-working" />
            ) : (
              at && time(at)
            )}
          </span>
          <span data-state={workStatus} className="truncate text-xs text-muted-foreground">
            {description || status}
          </span>
        </span>
      </ThreadLink>
    </SidebarRow>
  )
}

export function SidebarThreadList(props: SidebarListProps) {
  const { t } = useTranslation('shell')
  const {
    threads,
    active,
    searching,
    term,
    stateFilter,
    hasFilters,
    copyStatus,
    organize,
    directory,
    onTermChange,
    setStateFilter,
    toggleSearch,
    open,
    openInSide,
    copyLink,
  } = props
  const time = useActivityTime()
  const statuses = workStatusLabels()
  const renderRow = (item: ThreadRow) => (
    <SidebarThreadRow
      key={item.directoryId}
      item={item}
      active={active}
      statuses={statuses}
      time={time}
      organize={organize}
      open={open}
      openInSide={openInSide}
      copyLink={copyLink}
    />
  )
  const pinnedRows = hasFilters ? [] : threads.filter((item) => item.pinned)
  const recentRows = hasFilters ? threads : threads.filter((item) => !item.pinned)
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      {!hasFilters && pinnedRows.length > 0 && (
        <>
          <div className="flex items-center pl-2 mt-3">
            <h2 className="flex-1 text-xs font-medium text-muted-foreground">{t('Pinned')}</h2>
          </div>
          {pinnedRows.map(renderRow)}
        </>
      )}
      <ThreadFilter value={stateFilter} change={setStateFilter} searching={searching} toggle={toggleSearch} />
      {searching && (
        <Input
          autoFocus
          type="search"
          aria-label={t('Search threads')}
          placeholder={t('Search threads')}
          value={term}
          maxLength={120}
          onChange={(event) => onTermChange(event.currentTarget.value)}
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
      {recentRows.map(renderRow)}
      <Notice error={directory.error} retry={directory.refetch} />
      {directory.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {directory.hasNextPage && (
        <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
          {t('Load more')}
        </Button>
      )}
      {directory.isSuccess &&
        !threads.length &&
        !directory.hasNextPage &&
        (hasFilters ? (
          <p className="p-3 text-muted-foreground">{t('No threads found')}</p>
        ) : (
          <Button variant="row" onClick={props.startThread}>
            <SquarePen />
            {t('Start a thread')}
          </Button>
        ))}
    </div>
  )
}
