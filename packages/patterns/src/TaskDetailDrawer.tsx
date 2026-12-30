import { useTranslation } from 'react-i18next'
import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, type IssuePriority, type IssueStatus } from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { Check, ChevronDown, ExternalLink, Pencil } from 'lucide-react'
import { Notice, useIntentKey, type OpenView } from './controls'
import { taskQuery } from './conversationQueries'
import { SemanticPill, TaskFactoryStageBadge, TaskPriorityBadge } from './PlanningBadges'
import {
  TASK_PRIORITY_ITEMS,
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  canSaveTaskTitle,
  normalizeTaskPriority,
  resolveTaskState,
  summarizeIssueThread,
  type StateOption,
  type TaskListRow,
} from './schedule'

type TaskDetailData = Awaited<ReturnType<typeof api.taskDetail>>
type TaskIssue = TaskDetailData['issue']
type TaskStatusKey = 'Changes saved' | 'Priority updated' | 'Task status updated'

function refreshTasks(client: QueryClient, scope: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: [scope, 'tasks'] }),
    client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
  ])
}

type TaskMove = Pick<TaskListRow, 'id' | 'revision' | 'status'> & { stateId: string }

export function useTaskMove(scope: string, onMoved?: () => void) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const key = (v: TaskMove) => `move:${v.id}:${v.revision}:${v.stateId}`
  return useMutation({
    mutationFn: (v: TaskMove) => api.moveTask(v.id, v.revision, v.stateId, v.status, intents.keyFor(key(v))),
    onSuccess: (_, v) => {
      intents.clear(key(v))
      onMoved?.()
    },
    onSettled: () => refreshTasks(client, scope),
  })
}

function useTaskMutations(ctx: {
  scope: string
  workspace: string
  id: string
  stateId: string | null
  priority: IssuePriority
  onStatus: (m: TaskStatusKey) => void
  onSaved: () => void
}) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const detailKey = [ctx.scope, 'tasks', ctx.id]
  const patch = (fn: (issue: TaskIssue) => TaskIssue) =>
    client.setQueryData(detailKey, (prev: TaskDetailData | undefined) =>
      prev ? { issue: fn(prev.issue) } : prev,
    )
  const save = useMutation({
    mutationFn: (v: { title: string; status: IssueStatus; revision: number }) =>
      api.saveTask(
        {
          id: ctx.id,
          revision: v.revision,
          workspaceId: ctx.workspace,
          title: v.title.trim(),
          status: v.status,
          stateId: ctx.stateId,
          priority: ctx.priority,
        },
        intents.keyFor(`save:${ctx.id}:${v.revision}:${v.title.trim()}`),
      ),
    onSuccess: (res, v) => {
      intents.clear(`save:${ctx.id}:${v.revision}:${v.title.trim()}`)
      patch((prev) => ({
        ...prev,
        ...res.issue,
        stateId: res.issue.stateId ?? prev.stateId,
        content: prev.content,
        metadata: res.issue.metadata ?? prev.metadata,
      }))
      ctx.onSaved()
      ctx.onStatus('Changes saved')
      void refreshTasks(client, ctx.scope)
    },
  })
  const changePriority = useMutation({
    mutationFn: (v: { nextPriority: IssuePriority; revision: number }) =>
      api.changeTaskPriority(
        ctx.id,
        v.nextPriority,
        v.revision,
        intents.keyFor(`priority:${ctx.id}:${v.revision}:${v.nextPriority}`),
      ),
    onSuccess: (res, v) => {
      intents.clear(`priority:${ctx.id}:${v.revision}:${v.nextPriority}`)
      patch((prev) => ({ ...prev, priority: res.issue.priority, revision: res.issue.revision }))
      ctx.onStatus('Priority updated')
      void refreshTasks(client, ctx.scope)
    },
  })
  const move = useTaskMove(ctx.scope, () => ctx.onStatus('Task status updated'))
  return { save, changePriority, move }
}

type TaskMutations = ReturnType<typeof useTaskMutations>

function PropRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

function TaskTitleEditor(p: {
  task: TaskIssue
  draftTitle: string
  mutations: TaskMutations
  onChange: (n: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation('planning')
  const pending = p.mutations.save.isPending || p.mutations.move.isPending
  const canSave = canSaveTaskTitle(p.task.title, p.draftTitle)
  return (
    <form
      data-slot="task-editor"
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave && !pending)
          p.mutations.save.mutate({ title: p.draftTitle, status: p.task.status, revision: p.task.revision })
      }}
    >
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
        {t('Title', { ns: 'threads' })}
        <Input
          aria-label={t('Task title')}
          required
          maxLength={200}
          disabled={pending}
          value={p.draftTitle}
          onChange={(e) => p.onChange(e.currentTarget.value)}
        />
      </label>
      <Notice error={p.mutations.save.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" disabled={pending} onClick={p.onCancel}>
          {t('Cancel', { ns: 'common' })}
        </Button>
        <Button variant="primary" type="submit" disabled={!canSave || pending}>
          {p.mutations.save.isPending ? t('Saving…') : t('Save changes')}
        </Button>
      </div>
    </form>
  )
}

function TaskPropertiesCard(p: {
  task: TaskIssue
  priority: IssuePriority
  states: StateOption[]
  currentState?: StateOption
  canSteer: boolean
  mutations: TaskMutations
  clearStatus: () => void
}) {
  const { t } = useTranslation('planning')
  const { task, priority, states, currentState, canSteer, mutations, clearStatus } = p
  return (
    <div data-slot="task-properties" className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 text-sm">
      <PropRow label={t('Status')}>
        {currentState && canSteer ? (
          <Picker
            label={t('Task detail status')}
            disabled={mutations.move.isPending}
            value={currentState.id}
            items={states}
            change={(nextId) => {
              const next = states.find((s) => s.id === nextId)
              if (next && nextId !== currentState.id) {
                clearStatus()
                mutations.move.mutate({
                  id: task.id,
                  stateId: next.id,
                  status: next.status,
                  revision: task.revision,
                })
              }
            }}
          >
            <span className="truncate">{currentState.label}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        ) : (
          <span className="text-xs font-medium text-foreground">
            {currentState?.label ?? TASK_STATUS_LABELS[task.status]}
          </span>
        )}
      </PropRow>
      <PropRow label={t('Priority')}>
        {canSteer ? (
          <Picker
            label={t('Task priority')}
            disabled={mutations.changePriority.isPending || mutations.move.isPending}
            value={priority}
            items={TASK_PRIORITY_ITEMS.map(({ id, label }) => ({ id, label }))}
            change={(next) => {
              if (next !== priority) {
                clearStatus()
                mutations.changePriority.mutate({
                  nextPriority: next as IssuePriority,
                  revision: task.revision,
                })
              }
            }}
          >
            <span className="truncate">{TASK_PRIORITY_LABELS[priority]}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        ) : (
          <TaskPriorityBadge priority={priority} />
        )}
      </PropRow>
      <PropRow label={t('Assignee')}>
        <span className="truncate text-xs font-medium text-foreground">
          {task.metadata.assignee?.name ?? t('Unassigned')}
        </span>
      </PropRow>
      {task.metadata.delegate && (
        <PropRow label={t('Delegate')}>
          <span className="truncate text-xs font-medium text-foreground">{task.metadata.delegate.name}</span>
        </PropRow>
      )}
      <Notice error={mutations.move.error ?? mutations.changePriority.error} />
    </div>
  )
}

function TaskLinkedThreads({
  scope,
  id,
  open,
  botId,
}: {
  scope: string
  id: string
  open?: OpenView
  botId?: string
}) {
  const { t } = useTranslation('planning')
  const threads = useQuery({
    queryKey: [scope, 'issueThreads', id],
    queryFn: ({ signal }) => api.issueThreads(id, signal),
    retry: false,
  })
  const items =
    threads.data?.threads.filter(
      (item) => !botId || !item.ownedByCurrentUser || item.detail?.botId === botId,
    ) ?? []
  return (
    <div data-slot="task-threads" className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted-foreground">{t('Linked threads')}</h3>
        {threads.isSuccess && (
          <span className="text-xs text-muted-foreground">
            {t('{{count, number}} items', { count: items.length })}
          </span>
        )}
      </div>
      <Notice error={threads.error} retry={threads.refetch} />
      {threads.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading linked threads…')}
        </p>
      )}
      {threads.isSuccess && !items.length && (
        <p className="text-xs text-muted-foreground">{t('No linked threads')}</p>
      )}
      {items.map((item) => {
        const s = summarizeIssueThread(item)
        const pill = <SemanticPill label={s.statusLabel} tone={s.tone} />
        const { view } = s
        if (view && open) {
          return (
            <div
              key={item.id}
              data-slot="task-thread-item"
              className="flex items-center justify-between gap-2 rounded-lg border bg-card py-1 pe-2.5"
            >
              <div className="min-w-0 flex-1">
                <Button variant="row" onClick={() => void open(view)}>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.title}</span>
                  <ExternalLink aria-hidden="true" />
                </Button>
              </div>
              {pill}
            </div>
          )
        }
        return (
          <div
            key={item.id}
            data-slot="task-thread-item"
            className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-2"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{s.title}</p>
              {!item.ownedByCurrentUser && (
                <p className="text-xs text-muted-foreground">{t('Teammate thread · Owner only')}</p>
              )}
            </div>
            {pill}
          </div>
        )
      })}
    </div>
  )
}

export function TaskDetailDrawer(p: {
  scope: string
  workspace: string
  id: string
  states: StateOption[]
  botId?: string
  resolved?: boolean
  listTask?: TaskListRow
  open?: OpenView
  close: () => void
}) {
  const { t } = useTranslation('planning')
  const { scope, workspace, id, states, listTask, open, close } = p
  const [draftTitle, setDraftTitle] = useState<string | null>(null)
  const [statusKey, setStatusKey] = useState<TaskStatusKey | null>(null)
  const detail = useQuery({ ...taskQuery(scope, id), enabled: !p.resolved })
  const presentation = useQuery({
    queryKey: [scope, 'taskPresentation', id],
    queryFn: ({ signal }) => api.taskPresentationForIssue(workspace, id, signal),
    retry: false,
  })
  const task = detail.data?.issue
  const priority = normalizeTaskPriority(task?.priority ?? listTask?.priority)
  const stateId = task?.stateId !== undefined ? task.stateId : (listTask?.stateId ?? null)
  const canSteer = task?.canSteer ?? listTask?.canSteer ?? false
  const currentState = task ? resolveTaskState(states, stateId, task.status) : undefined
  const mutations = useTaskMutations({
    scope,
    workspace,
    id,
    stateId,
    priority,
    onStatus: setStatusKey,
    onSaved: () => setDraftTitle(null),
  })

  return (
    <Modal side="right" title={t('Task details')} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <div data-slot="task-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice error={detail.error} retry={detail.refetch} />
        {detail.isPending && <p role="status">{t('Loading…')}</p>}
        {detail.isSuccess && task && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {task.issuedIdentifier && (
                  <span className="font-mono text-xs font-medium text-muted-foreground">
                    {task.issuedIdentifier}
                  </span>
                )}
                <TaskFactoryStageBadge
                  presentation={presentation.data}
                  loading={presentation.isPending}
                  failed={presentation.isError}
                />
              </div>
              {canSteer && draftTitle === null && (
                <Button
                  variant="outline"
                  onClick={() => {
                    mutations.save.reset()
                    setStatusKey(null)
                    setDraftTitle(task.title)
                  }}
                >
                  <Pencil aria-hidden="true" />
                  {t('Edit')}
                </Button>
              )}
            </div>
            {draftTitle !== null ? (
              <TaskTitleEditor
                task={task}
                draftTitle={draftTitle}
                mutations={mutations}
                onChange={(next) => {
                  mutations.save.reset()
                  setDraftTitle(next)
                }}
                onCancel={() => {
                  mutations.save.reset()
                  setDraftTitle(null)
                }}
              />
            ) : (
              <h2 className="text-base font-semibold text-foreground">{task.title}</h2>
            )}
            <div data-slot="task-description" className="flex flex-col gap-1">
              {task.content ? (
                <p className="whitespace-pre-wrap text-sm text-muted-foreground">{task.content}</p>
              ) : (
                <p className="text-xs text-muted-foreground">{t('No description')}</p>
              )}
              <p className="text-xs text-muted-foreground">{t('Managed in collaborative doc')}</p>
            </div>
            {statusKey && (
              <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
                <Check aria-hidden="true" />
                {t(statusKey)}
              </p>
            )}
            <TaskPropertiesCard
              task={task}
              priority={priority}
              states={states}
              currentState={currentState}
              canSteer={canSteer}
              mutations={mutations}
              clearStatus={() => setStatusKey(null)}
            />
            <TaskLinkedThreads scope={scope} id={id} open={open} botId={p.botId} />
          </>
        )}
      </div>
    </Modal>
  )
}
