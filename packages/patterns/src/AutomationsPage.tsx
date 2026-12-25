import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type Schedule } from '@mikka/client'
import { Button, Input, Modal, Picker, SegmentedControl, Textarea } from '@mikka/ui'
import { ChevronDown, Pause, Pin, Play } from 'lucide-react'
import { Notice } from './controls'
import { agents } from './NewThread'
import { AutomationDetailDrawer } from './AutomationDetailDrawer'
import {
  AUTOMATION_STATUS_FILTER_OPTIONS,
  automationRowSubtitle,
  filterAutomations,
  type AutomationStatusFilter,
  type useScheduleActions,
} from './schedule'

function CreateAutomationFields(props: {
  agent: string
  env: string
  time: string
  timezone: string
  environments: Environment[]
  disabled: boolean
  onAgent: (next: string) => void
  onEnv: (next: string) => void
  onTime: (next: string) => void
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Picker
          label="执行 Agent"
          disabled={props.disabled}
          value={props.agent}
          items={agents}
          change={props.onAgent}
        >
          {agents.find((a) => a.id === props.agent)?.label}
          <ChevronDown aria-hidden="true" />
        </Picker>
        <Picker
          label="环境"
          value={props.env}
          disabled={props.disabled}
          items={[
            { id: 'default', label: '默认环境' },
            ...props.environments.map((e) => ({ id: e.id, label: e.name })),
          ]}
          change={props.onEnv}
        >
          <span className="truncate">
            {props.environments.find((e) => e.id === props.env)?.name ?? '默认环境'}
          </span>
          <ChevronDown aria-hidden="true" />
        </Picker>
      </div>
      <label className="grid gap-1.5">
        每天运行时间 · {props.timezone}
        <Input
          type="time"
          value={props.time}
          disabled={props.disabled}
          onChange={(e) => props.onTime(e.currentTarget.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">
        {props.time ? '每天新建任务' : '仅手动运行，每次新建任务'}
      </p>
    </>
  )
}

export function CreateAutomationModal({
  scope,
  workspace,
  bots,
  environments,
  close,
}: {
  scope: string
  workspace: string
  bots: Bot[]
  environments: Environment[]
  close: () => void
}) {
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [bot, setBot] = useState('none')
  const [env, setEnv] = useState('default')
  const [agent, setAgent] = useState('codex')
  const [time, setTime] = useState('')
  const [requestId, reset] = useState(() => crypto.randomUUID())
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const create = useMutation({
    mutationFn: () =>
      api.createSchedule(workspace, requestId, {
        title: title.trim(),
        prompt: prompt.trim(),
        botId: bot === 'none' ? null : bot,
        agent: agent === 'codex' ? 'codex' : 'claude_code',
        environmentId: env === 'default' ? undefined : env,
        time,
        timezone,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
  })
  const edit = (value: string, set: (v: string) => void) => {
    set(value)
    reset(crypto.randomUUID())
    create.reset()
  }
  return (
    <Modal title="新建自动化" close={close}>
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          if (!create.isPending && title.trim() && prompt.trim())
            create.mutate(undefined, { onSuccess: close })
        }}
      >
        <label className="grid gap-1.5">
          标题
          <Input
            value={title}
            disabled={create.isPending}
            required
            maxLength={200}
            onChange={(e) => edit(e.currentTarget.value, setTitle)}
          />
        </label>
        <label className="grid gap-1.5">
          工作内容
          <Textarea
            rows={3}
            value={prompt}
            disabled={create.isPending}
            required
            maxLength={8000}
            onChange={(e) => edit(e.currentTarget.value, setPrompt)}
          />
        </label>
        <div className="flex items-center justify-between gap-3">
          交给 Bot
          <Picker
            label="交给 Bot"
            disabled={create.isPending}
            value={bot}
            items={[{ id: 'none', label: '默认 Bot' }, ...bots.map((b) => ({ id: b.id, label: b.name }))]}
            change={(id) => edit(id, setBot)}
          >
            <span className="truncate">{bots.find((b) => b.id === bot)?.name ?? '默认 Bot'}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
        <CreateAutomationFields
          agent={agent}
          env={env}
          time={time}
          timezone={timezone}
          environments={environments}
          disabled={create.isPending}
          onAgent={(v) => edit(v, setAgent)}
          onEnv={(v) => edit(v, setEnv)}
          onTime={(v) => edit(v, setTime)}
        />
        <Notice error={create.error} />
        <Button
          variant="primary"
          type="submit"
          disabled={create.isPending || !title.trim() || !prompt.trim()}
        >
          {create.isPending ? '正在创建…' : '创建'}
        </Button>
      </form>
    </Modal>
  )
}

function AutomationsToolbar(props: {
  search: string
  statusFilter: AutomationStatusFilter
  totalCount: number
  matchedCount: number
  hasActiveFilter: boolean
  onSearch: (next: string) => void
  onStatus: (next: AutomationStatusFilter) => void
}) {
  return (
    <div data-slot="automations-toolbar" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-40 flex-1">
          <Input
            type="search"
            aria-label="搜索自动化"
            placeholder="搜索自动化标题或内容"
            maxLength={120}
            value={props.search}
            onChange={(e) => props.onSearch(e.currentTarget.value)}
          />
        </div>
        <div className="max-w-full overflow-x-auto">
          <SegmentedControl
            label="按状态筛选自动化"
            value={props.statusFilter}
            onValueChange={(next) => props.onStatus(next as AutomationStatusFilter)}
            options={AUTOMATION_STATUS_FILTER_OPTIONS}
          />
        </div>
      </div>
      <div className="flex items-center justify-end">
        <span data-slot="automations-count" className="text-xs text-muted-foreground">
          {props.hasActiveFilter
            ? `匹配 ${props.matchedCount} / ${props.totalCount} 条`
            : `共 ${props.totalCount} 条`}
        </span>
      </div>
    </div>
  )
}

function AutomationRow({
  item,
  currentAccountId,
  change,
  onSelect,
}: {
  item: Schedule
  currentAccountId: string
  change: ReturnType<typeof useScheduleActions>
  onSelect: () => void
}) {
  const active = item.status === 'active'
  return (
    <div data-slot="automation-row" className="flex flex-wrap items-center gap-2 border-b pb-2">
      <div className="min-w-36 flex-1 wrap-anywhere">
        <Button variant="row" onClick={onSelect}>
          <span className="min-w-0 flex-1 whitespace-normal">
            <span className="flex flex-wrap items-center gap-1.5 font-medium text-foreground">
              {item.pinned && (
                <span
                  data-slot="automation-pinned-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground"
                >
                  <Pin aria-hidden="true" />
                  已置顶
                </span>
              )}
              <span>{item.definition.title}</span>
            </span>
            <span className="block text-xs text-muted-foreground">{automationRowSubtitle(item)}</span>
          </span>
        </Button>
      </div>
      {item.owner_id === currentAccountId && (active || item.status === 'paused') && (
        <div className="flex shrink-0 items-center gap-2">
          {active && (
            <Button disabled={change.isPending} onClick={() => change.run(item)}>
              <Play aria-hidden="true" />
              立即运行
            </Button>
          )}
          <Button disabled={change.isPending} onClick={() => change.mutate({ item })}>
            {active ? (
              <>
                <Pause aria-hidden="true" />
                暂停
              </>
            ) : (
              '恢复'
            )}
          </Button>
        </div>
      )}
    </div>
  )
}

export function AutomationsPage({
  account,
  scope,
  bots,
  environments,
  change,
}: {
  account: Account
  scope: string
  bots: Bot[]
  environments: Environment[]
  change: ReturnType<typeof useScheduleActions>
}) {
  const workspace = account.workspace.id
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<AutomationStatusFilter>('all')
  const [selected, setSelected] = useState<Schedule>()
  const list = useInfiniteQuery({
    queryKey: [scope, 'schedules'],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.schedules(workspace, pageParam, signal),
    getNextPageParam: (p) => p.nextCursor ?? undefined,
  })
  if (list.error) return <Notice error={list.error} retry={list.refetch} />
  if (!list.data) return <p role="status">加载中…</p>
  const rows = list.data.pages.flatMap((p) => p.schedules)
  const hasActiveFilter = Boolean(search.trim()) || statusFilter !== 'all'
  const filteredRows = filterAutomations(rows, { search, status: statusFilter })
  const activeSelected = selected ? (rows.find((r) => r.id === selected.id) ?? selected) : undefined
  return (
    <>
      <AutomationsToolbar
        search={search}
        statusFilter={statusFilter}
        totalCount={rows.length}
        matchedCount={filteredRows.length}
        hasActiveFilter={hasActiveFilter}
        onSearch={setSearch}
        onStatus={setStatusFilter}
      />
      <Notice error={change.error} />
      {change.isSuccess && change.variables.requestId && <p role="status">已提交运行请求</p>}
      {activeSelected && (
        <AutomationDetailDrawer
          key={activeSelected.id}
          scope={scope}
          account={account}
          bots={bots}
          environments={environments}
          schedule={activeSelected}
          change={change}
          close={() => setSelected(undefined)}
        />
      )}
      {!rows.length ? (
        <div
          data-slot="automations-empty"
          className="rounded-lg border bg-card p-4 text-sm text-muted-foreground"
        >
          暂无自动化
        </div>
      ) : !filteredRows.length ? (
        <div
          data-slot="automations-empty"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-4"
        >
          <p className="text-sm text-muted-foreground">
            {list.hasNextPage ? '当前已加载自动化中无匹配项' : '没有符合筛选条件的自动化'}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setSearch('')
              setStatusFilter('all')
            }}
          >
            清除筛选
          </Button>
        </div>
      ) : null}
      {filteredRows.map((s) => (
        <AutomationRow
          key={s.id}
          item={s}
          currentAccountId={account.currentAccountId}
          change={change}
          onSelect={() => setSelected(s)}
        />
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </>
  )
}
