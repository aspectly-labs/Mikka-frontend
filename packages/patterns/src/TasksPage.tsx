import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type IssuePriority, type TaskCursor } from '@mikka/client'
import { Button, Input, Modal, Picker, SegmentedControl } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import { TaskDetailDrawer, useTaskMove } from './TaskDetailDrawer'
import { TaskPriorityBadge } from './PlanningBadges'
import {
  localizedOption,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  normalizeTaskPriority,
  resolveTaskState,
  type StateOption,
  type TaskListRow,
  usePlanningSelection,
} from './schedule'

const pt = i18n.getFixedT(null, 'planning')

export type TaskStatusFilter = 'all' | 'todo' | 'doing' | 'review' | 'done'
export type TaskPriorityFilter = 'all' | IssuePriority

export const TASK_STATUS_FILTER_OPTIONS: { value: TaskStatusFilter; label: string }[] = [
  localizedOption('value', 'all', () => pt('All')),
  localizedOption('value', 'todo', () => pt('To do')),
  localizedOption('value', 'doing', () => i18n.t('In progress', { ns: 'factory' })),
  localizedOption('value', 'review', () => pt('In review')),
  localizedOption('value', 'done', () => pt('Done')),
]

export const TASK_PRIORITY_FILTER_OPTIONS: { id: TaskPriorityFilter; label: string }[] = [
  localizedOption('id', 'all', () => pt('All priorities')),
  ...(['urgent', 'high', 'normal', 'low'] as const).map((id) =>
    localizedOption('id', id, () => TASK_PRIORITY_LABELS[id]),
  ),
]

export function taskPriorityLabel(priority?: IssuePriority | null): string {
  return TASK_PRIORITY_LABELS[normalizeTaskPriority(priority)]
}

export function priorityFilterLabel(filter: TaskPriorityFilter): string {
  return filter === 'all' ? pt('All priorities') : TASK_PRIORITY_LABELS[filter]
}

export function filterTasks<
  T extends Pick<TaskListRow, 'title' | 'issuedIdentifier' | 'status' | 'priority'>,
>(items: T[], filters: { search: string; status: TaskStatusFilter; priority: TaskPriorityFilter }): T[] {
  const query = filters.search.trim().toLowerCase()
  return items.filter((item) => {
    if (filters.status !== 'all' && item.status !== filters.status) return false
    if (filters.priority !== 'all' && normalizeTaskPriority(item.priority) !== filters.priority) return false
    if (!query) return true
    return ((item.issuedIdentifier ?? '') + ' ' + item.title).toLowerCase().includes(query)
  })
}

export function CreateTaskModal({
  scope,
  workspace,
  bots,
  close,
}: {
  scope: string
  workspace: string
  bots: Bot[]
  close: () => void
}) {
  const { t } = useTranslation('threads')
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [bot, setBot] = useState('none')
  const [requestId, reset] = useState(() => crypto.randomUUID())
  const create = useMutation({
    mutationFn: () => api.createTask(workspace, requestId, title.trim(), bot === 'none' ? undefined : bot),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'tasks'] }),
  })
  const edit = (value: string, set: (v: string) => void) => {
    set(value)
    reset(crypto.randomUUID())
    create.reset()
  }
  return (
    <Modal title={t('New task')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!create.isPending && title.trim()) create.mutate(undefined, { onSuccess: close })
        }}
      >
        <label className="grid gap-1.5">
          {t('Title')}
          <Input
            value={title}
            disabled={create.isPending}
            required
            maxLength={200}
            onChange={(e) => edit(e.currentTarget.value, setTitle)}
          />
        </label>
        <div className="flex items-center justify-between gap-3">
          {t('Assign to bot')}
          <Picker
            label={t('Assign to bot')}
            disabled={create.isPending}
            value={bot}
            items={[
              { id: 'none', label: t('Unassigned') },
              ...bots.map((b) => ({ id: b.id, label: b.name })),
            ]}
            change={(id) => edit(id, setBot)}
          >
            <span className="truncate">{bots.find((b) => b.id === bot)?.name ?? t('Unassigned')}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <Notice error={create.error} />
        <Button variant="primary" type="submit" disabled={create.isPending || !title.trim()}>
          {create.isPending ? t('Creating…') : t('Create')}
        </Button>
      </form>
    </Modal>
  )
}

function TasksToolbar(props: {
  search: string
  statusFilter: TaskStatusFilter
  priorityFilter: TaskPriorityFilter
  totalCount: number
  matchedCount: number
  hasActiveFilter: boolean
  onSearch: (next: string) => void
  onStatus: (next: TaskStatusFilter) => void
  onPriority: (next: TaskPriorityFilter) => void
}) {
  const { t } = useTranslation('planning')
  return (
    <div data-slot="tasks-toolbar" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1">
          <Input
            type="search"
            aria-label={t('Search tasks')}
            placeholder={t('Search task title or ID')}
            maxLength={120}
            value={props.search}
            onChange={(e) => props.onSearch(e.currentTarget.value)}
          />
        </div>
        <Picker
          label={t('Filter priority')}
          value={props.priorityFilter}
          items={TASK_PRIORITY_FILTER_OPTIONS.map(({ id, label }) => ({ id, label }))}
          change={(next) => props.onPriority(next as TaskPriorityFilter)}
        >
          <span className="truncate">{priorityFilterLabel(props.priorityFilter)}</span>
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label={t('Filter tasks by status')}
            value={props.statusFilter}
            onValueChange={(next) => props.onStatus(next as TaskStatusFilter)}
            options={TASK_STATUS_FILTER_OPTIONS.map(({ value, label }) => ({ value, label }))}
          />
        </div>
        <span data-slot="tasks-count" className="text-xs text-muted-foreground">
          {props.hasActiveFilter
            ? t('{{matched, number}} / {{total, number}} matched', {
                matched: props.matchedCount,
                total: props.totalCount,
              })
            : t('{{count, number}} total', { count: props.totalCount })}
        </span>
      </div>
    </div>
  )
}

function TasksEmpty({
  hasAny,
  hasNextPage,
  onClear,
}: {
  hasAny: boolean
  hasNextPage: boolean
  onClear: () => void
}) {
  const { t } = useTranslation('planning')
  if (!hasAny) {
    return (
      <div data-slot="tasks-empty" className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">
        {t('No tasks')}
      </div>
    )
  }
  return (
    <div
      data-slot="tasks-empty"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4"
    >
      <p className="text-sm text-muted-foreground">
        {hasNextPage ? t('No loaded tasks match') : t('No matching tasks')}
      </p>
      <Button variant="outline" onClick={onClear}>
        {t('Clear filters')}
      </Button>
    </div>
  )
}

function TaskRow(props: {
  task: TaskListRow
  state?: StateOption
  options: StateOption[]
  moving: boolean
  onSelect: () => void
  onMove: (next: StateOption) => void
}) {
  const { t } = useTranslation('planning')
  const { task, state, options } = props
  return (
    <div data-slot="task-row" className="flex flex-wrap items-center gap-2 border-b pb-2">
      <div className="min-w-40 flex-1 wrap-anywhere">
        <Button variant="row" onClick={props.onSelect}>
          <span className="min-w-0 whitespace-normal">
            {task.issuedIdentifier && (
              <span className="mr-2 font-mono text-xs text-muted-foreground">{task.issuedIdentifier} </span>
            )}
            <span className="font-medium text-foreground">{task.title}</span>
          </span>
        </Button>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <TaskPriorityBadge priority={task.priority} />
        {state && task.canSteer ? (
          <Picker
            label={t('Task status {{title}}', { title: task.title })}
            disabled={props.moving}
            value={state.id}
            items={options}
            change={(id) => {
              const next = options.find((s) => s.id === id)
              if (next && id !== state.id) props.onMove(next)
            }}
          >
            <span className="truncate">{state.label}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        ) : (
          <span className="text-xs text-muted-foreground">
            {state?.label ?? TASK_STATUS_LABELS[task.status]}
          </span>
        )}
      </div>
    </div>
  )
}

export function useTaskStates(scope: string, workspace: string, enabled = true) {
  useTranslation('planning')
  return useQuery({
    queryKey: [scope, 'states'],
    queryFn: ({ signal }) => api.states(workspace, signal),
    enabled,
    select: ({ states }): StateOption[] =>
      states.map((s) => ({
        id: s.id,
        label: s.name || TASK_STATUS_LABELS[s.category],
        status: s.category,
        default: s.isDefault,
      })),
  })
}

export function TasksPage({ scope, workspace, open }: { scope: string; workspace: string; open?: OpenView }) {
  const { t } = useTranslation('planning')
  const [selected, select] = usePlanningSelection('issue')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('all')
  const [priorityFilter, setPriorityFilter] = useState<TaskPriorityFilter>('all')
  const client = useQueryClient()
  const queryKey = [scope, 'tasks']
  const list = useInfiniteQuery({
    queryKey,
    initialPageParam: null as TaskCursor,
    queryFn: ({ signal, pageParam }) => api.tasks(workspace, pageParam, signal),
    getNextPageParam: (p) => p.next ?? undefined,
  })
  const states = useTaskStates(scope, workspace)
  const move = useTaskMove(scope)
  if (list.error || states.error) {
    return (
      <Notice
        error={list.error ?? states.error}
        retry={() => {
          void list.refetch()
          void states.refetch()
        }}
      />
    )
  }
  if (!list.data || !states.data) return <p role="status">{t('Loading…')}</p>
  if (list.data.pages.some((page) => page.reset)) {
    return (
      <Button onClick={() => void client.resetQueries({ queryKey })}>{t('Tasks updated. Reload')}</Button>
    )
  }
  const options = states.data
  const rows: TaskListRow[] = list.data.pages.flatMap((p) => p.items)
  const hasActiveFilter = Boolean(search.trim()) || statusFilter !== 'all' || priorityFilter !== 'all'
  const filteredRows = filterTasks(rows, { search, status: statusFilter, priority: priorityFilter })
  return (
    <>
      <TasksToolbar
        search={search}
        statusFilter={statusFilter}
        priorityFilter={priorityFilter}
        totalCount={rows.length}
        matchedCount={filteredRows.length}
        hasActiveFilter={hasActiveFilter}
        onSearch={setSearch}
        onStatus={setStatusFilter}
        onPriority={setPriorityFilter}
      />
      <Notice error={move.error} />
      {selected && (
        <TaskDetailDrawer
          key={selected}
          scope={scope}
          workspace={workspace}
          id={selected}
          states={options}
          listTask={rows.find((item) => item.id === selected)}
          open={open}
          close={() => select(undefined)}
        />
      )}
      {!filteredRows.length && (
        <TasksEmpty
          hasAny={rows.length > 0}
          hasNextPage={Boolean(list.hasNextPage)}
          onClear={() => {
            setSearch('')
            setStatusFilter('all')
            setPriorityFilter('all')
          }}
        />
      )}
      {filteredRows.map((row) => (
        <TaskRow
          key={row.id}
          task={row}
          state={resolveTaskState(options, row.stateId, row.status)}
          options={options}
          moving={move.isPending}
          onSelect={() => select(row.id)}
          onMove={(next) =>
            move.mutate({ id: row.id, revision: row.revision, stateId: next.id, status: next.status })
          }
        />
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          {t('Load more', { ns: 'shell' })}
        </Button>
      )}
    </>
  )
}
