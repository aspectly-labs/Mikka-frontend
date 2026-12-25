import { useRef, useState } from 'react'
import { useMutation, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type Account,
  type Bot,
  type Environment,
  type Schedule,
  type TaskCursor,
} from '@mikka/client'
import { Button, Modal, Input, Picker } from '@mikka/ui'
import { Plus, ChevronDown, Play, Pause } from 'lucide-react'
import { Notice } from './controls'
import { agents } from './NewThread'

type PlanningProps = { scope: string; account: Account; bots: Bot[]; environments: Environment[] }
const categories = {
  backlog: '待规划',
  todo: '待办',
  doing: '进行中',
  review: '待审查',
  done: '已完成',
  canceled: '已取消',
  duplicate: '重复',
}
const stage = { active: '已启用', paused: '已暂停', cancelled: '已取消', completed: '已完成' }

function CreatePlan({
  account,
  scope,
  bots,
  environments,
  automation,
  close,
}: PlanningProps & { automation: boolean; close: () => void }) {
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [bot, setBot] = useState('none')
  const [env, setEnv] = useState('default')
  const [agent, setAgent] = useState('codex')
  const [prompt, setPrompt] = useState('')
  const [time, setTime] = useState('')
  const [requestId, reset] = useState(() => crypto.randomUUID())
  const workspace = account.workspace.id
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const assignee = bot === 'none' ? null : bot
  const create = useMutation({
    mutationFn: async () => {
      if (automation) {
        await api.createSchedule(workspace, requestId, {
          title: title.trim(),
          prompt: prompt.trim(),
          botId: assignee,
          agent: agent === 'codex' ? 'codex' : 'claude_code',
          environmentId: env === 'default' ? undefined : env,
          time,
          timezone,
        })
      } else await api.createTask(workspace, requestId, title.trim(), assignee ?? undefined)
    },
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, automation ? 'schedules' : 'tasks'] }),
  })
  const disabled = create.isPending
  function edit(value: string, set: (v: string) => void) {
    set(value)
    reset(crypto.randomUUID())
    create.reset()
  }
  const chooseBot = automation ? '默认 Bot' : '不指派'
  return (
    <Modal title={automation ? '新建自动化' : '新建任务'} close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!disabled && title.trim() && (!automation || prompt.trim()))
            create.mutate(undefined, { onSuccess: close })
        }}
      >
        <label>
          标题
          <Input
            value={title}
            disabled={disabled}
            required
            maxLength={200}
            onChange={(e) => edit(e.currentTarget.value, setTitle)}
          />
        </label>
        {automation && (
          <label>
            工作内容
            <Input
              value={prompt}
              disabled={disabled}
              required
              maxLength={8000}
              onChange={(e) => edit(e.currentTarget.value, setPrompt)}
            />
          </label>
        )}
        <div className="flex items-center justify-between gap-3">
          交给 Bot
          <Picker
            label="交给 Bot"
            disabled={disabled}
            value={bot}
            items={[{ id: 'none', label: chooseBot }, ...bots.map((b) => ({ id: b.id, label: b.name }))]}
            change={(id) => edit(id, setBot)}
          >
            <span className="truncate">{bots.find((b) => b.id === bot)?.name ?? chooseBot}</span>
            <ChevronDown />
          </Picker>
        </div>
        {automation && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Picker
                label="执行 Agent"
                disabled={disabled}
                value={agent}
                items={agents}
                change={(id) => edit(id, setAgent)}
              >
                {agents.find((a) => a.id === agent)?.label}
                <ChevronDown />
              </Picker>
              <Picker
                label="环境"
                value={env}
                disabled={disabled}
                items={[
                  { id: 'default', label: '默认环境' },
                  ...environments.map((e) => ({ id: e.id, label: e.name })),
                ]}
                change={(id) => edit(id, setEnv)}
              >
                <span className="truncate">{environments.find((e) => e.id === env)?.name ?? '默认环境'}</span>
                <ChevronDown />
              </Picker>
            </div>
            <label>
              每天运行时间 · {timezone}
              <Input
                type="time"
                value={time}
                disabled={disabled}
                onChange={(e) => edit(e.currentTarget.value, setTime)}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              {time ? '每天新建任务' : '仅手动运行，每次新建任务'}
            </p>
          </>
        )}
        <Notice error={create.error} />
        <Button
          variant="primary"
          type="submit"
          disabled={disabled || !title.trim() || (automation && !prompt.trim())}
        >
          {disabled ? '正在创建…' : '创建'}
        </Button>
      </form>
    </Modal>
  )
}

export function Planning({
  scope,
  account,
  bots,
  environments,
  automation,
}: PlanningProps & { automation?: ReturnType<typeof useScheduleActions> }) {
  const [create, setCreate] = useState(false)
  return (
    <div className="overflow-y-auto h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{automation ? '自动化' : '任务'}</h1>
          <Button variant="outline" onClick={() => setCreate(true)}>
            <Plus />
            {automation ? '新建自动化' : '新建任务'}
          </Button>
        </div>
        {automation ? (
          <Schedules scope={scope} account={account} change={automation} />
        ) : (
          <Tasks scope={scope} workspace={account.workspace.id} />
        )}
        {create && (
          <CreatePlan
            scope={scope}
            account={account}
            bots={bots}
            environments={environments}
            automation={!!automation}
            close={() => setCreate(false)}
          />
        )}
      </div>
    </div>
  )
}

function TaskDetail({ scope, id, close }: { scope: string; id: string; close: () => void }) {
  const detail = useQuery({
    queryKey: [scope, 'tasks', id],
    queryFn: ({ signal }) => api.taskDetail(id, signal),
  })
  const task = detail.data?.issue
  return (
    <Modal side="right" title="任务详情" close={close}>
      <Notice error={detail.error} retry={detail.refetch} />
      {detail.isPending && <p role="status">加载中…</p>}
      {detail.isSuccess && task && (
        <div className="flex flex-col gap-4 wrap-anywhere">
          <p className="text-muted-foreground">
            {task.issuedIdentifier} {categories[task.status]}
          </p>
          <h2 className="text-lg font-semibold">{task.title}</h2>
          <p>负责人　{task.metadata.assignee?.name ?? '未指派'}</p>
          {task.metadata.delegate && <p>执行者　{task.metadata.delegate.name}</p>}
          {task.content && <p className="whitespace-pre-wrap">{task.content}</p>}
        </div>
      )}
    </Modal>
  )
}

function Tasks({ scope, workspace }: { scope: string; workspace: string }) {
  const [selected, select] = useState<string>()
  const client = useQueryClient()
  const queryKey = [scope, 'tasks']
  const list = useInfiniteQuery({
    queryKey,
    initialPageParam: null as TaskCursor,
    queryFn: ({ signal, pageParam }) => api.tasks(workspace, pageParam, signal),
    getNextPageParam: (p) => p.next ?? undefined,
  })
  const states = useQuery({
    queryKey: [scope, 'states'],
    queryFn: ({ signal }) => api.states(workspace, signal),
  })
  const move = useMutation({
    mutationFn: ({
      id,
      revision,
      stateId,
      status,
    }: {
      id: string
      revision: number
      stateId: string
      status: string
    }) => api.moveTask(id, revision, stateId, status),
    onSettled: () => client.invalidateQueries({ queryKey }),
  })
  if (list.error || states.error)
    return (
      <Notice
        error={list.error ?? states.error}
        retry={() => {
          void list.refetch()
          void states.refetch()
        }}
      />
    )
  if (!list.data || !states.data) return <p role="status">加载中…</p>
  if (list.data.pages.some((page) => page.reset))
    return <Button onClick={() => void client.resetQueries({ queryKey })}>任务已变更，重新加载</Button>
  const options = states.data.states.map((s) => ({
    id: s.id,
    label: s.name || categories[s.category],
    status: s.category,
    default: s.isDefault,
  }))
  const rows = list.data.pages.flatMap((p) => p.items)
  return (
    <>
      <Notice error={move.error} />
      {selected && <TaskDetail scope={scope} id={selected} close={() => select(undefined)} />}
      {!rows.length && <p className="text-muted-foreground">暂无任务</p>}
      {rows.map((t) => {
        const state = options.find((s) =>
          t.stateId ? s.id === t.stateId : s.status === t.status && s.default,
        )
        return (
          <div className="flex items-center gap-2 border-b pb-2" key={t.id}>
            <div className="flex-1 min-w-0 wrap-anywhere">
              <Button variant="row" onClick={() => select(t.id)}>
                <span className="min-w-0 whitespace-normal">
                  <span className="block text-xs text-muted-foreground">{t.issuedIdentifier}</span>
                  {t.title}
                </span>
              </Button>
            </div>
            {state && t.canSteer ? (
              <Picker
                label={'任务状态 ' + t.title}
                disabled={move.isPending}
                value={state.id}
                items={options}
                change={(id) => {
                  const next = options.find((s) => s.id === id)
                  if (next && id !== state.id)
                    move.mutate({ id: t.id, revision: t.revision, stateId: id, status: next.status })
                }}
              >
                <span className="truncate">{state.label}</span>
                <ChevronDown />
              </Picker>
            ) : (
              (state?.label ?? categories[t.status])
            )}
          </div>
        )
      })}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </>
  )
}

// The server checks the current version before looking up a run by schedule
// and request ID. Keep only the ID when the outcome is uncertain.
export function useScheduleActions(scope: string, workspace: string) {
  const client = useQueryClient()
  const unresolved = useRef(new Map<string, string>())
  const storageKey = (id: string) => scope + ':manual-run:' + id
  function clear(id: string, requestId: string) {
    if (unresolved.current.get(id) !== requestId) return
    unresolved.current.delete(id)
    try {
      sessionStorage.removeItem(storageKey(id))
    } catch {
      /* Storage can be disabled by the browser. */
    }
  }
  const change = useMutation({
    mutationFn: ({ item, requestId }: { item: Schedule; requestId?: string; retry?: boolean }) =>
      api.changeSchedule(workspace, item, requestId),
    onSuccess: (_, { item, requestId }) => {
      if (requestId) clear(item.id, requestId)
    },
    onError: (error, { item, requestId, retry }) => {
      // A rejected retry cannot rule out success of an earlier attempt.
      if (requestId && !retry && error instanceof ApiError && error.code === 'scheduleVersionConflict')
        clear(item.id, requestId)
    },
    onSettled: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  function run(item: Schedule) {
    let prior = unresolved.current.get(item.id)
    try {
      prior ??= sessionStorage.getItem(storageKey(item.id)) ?? undefined
    } catch {
      /* Use the in-memory record. */
    }
    const requestId = prior ?? crypto.randomUUID()
    unresolved.current.set(item.id, requestId)
    try {
      sessionStorage.setItem(storageKey(item.id), requestId)
    } catch {
      /* Keep the ID in memory when storage is unavailable. */
    }
    change.mutate({ item, requestId, retry: !!prior })
  }
  return { ...change, run }
}

function Schedules({
  account,
  scope,
  change,
}: {
  account: Account
  scope: string
  change: ReturnType<typeof useScheduleActions>
}) {
  const workspace = account.workspace.id
  const queryKey = [scope, 'schedules']
  const list = useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.schedules(workspace, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  })
  if (list.error) return <Notice error={list.error} retry={list.refetch} />
  if (!list.data) return <p role="status">加载中…</p>
  const rows = list.data.pages.flatMap((p) => p.schedules)
  return (
    <>
      <Notice error={change.error} />
      {change.isSuccess && change.variables.requestId && <p role="status">已提交运行请求</p>}
      {!rows.length && <p className="text-muted-foreground">暂无自动化</p>}
      {rows.map((s) => {
        const active = s.status === 'active'
        return (
          <div className="flex flex-wrap items-center gap-2 border-b pb-2" key={s.id}>
            <div className="flex-1 min-w-36 wrap-anywhere">
              {s.definition.title}
              <p className="text-xs text-muted-foreground">
                {stage[s.status]}
                {active && s.next_at
                  ? ' · 下次 ' + new Date(s.next_at).toLocaleString()
                  : s.definition.timing.kind === 'manual'
                    ? ' · 手动运行'
                    : ''}
              </p>
            </div>
            {s.owner_id === account.currentAccountId && (active || s.status === 'paused') && (
              <>
                {active && (
                  <Button disabled={change.isPending} onClick={() => change.run(s)}>
                    <Play />
                    立即运行
                  </Button>
                )}
                <Button disabled={change.isPending} onClick={() => change.mutate({ item: s })}>
                  {active ? (
                    <>
                      <Pause />
                      暂停
                    </>
                  ) : (
                    '恢复'
                  )}
                </Button>
              </>
            )}
          </div>
        )
      })}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </>
  )
}
