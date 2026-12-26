import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Account, type Bot, type Environment, type Schedule } from '@mikka/client'
import { Button, Input, Modal, Textarea } from '@mikka/ui'
import { Check, Clock3, Pause, Pin, Play, RefreshCw, Trash2 } from 'lucide-react'
import { Notice } from './controls'
import { AutomationStatusBadge, OccurrenceStatusBadge } from './PlanningBadges'
import {
  buildAutomationUpdateDefinition,
  canEditAutomationPrompt,
  extractOccurrenceTask,
  formatAutomationTiming,
  formatOccurrenceDuration,
  formatShortTimestamp,
  getAutomationPrompt,
  useAutomationDetailActions,
  type useScheduleActions,
} from './schedule'

const EACH_RUN_LABELS: Record<NonNullable<Schedule['definition']['eachRun']>, string> = {
  new_task: '每次新建任务',
  same_task: '复用同一任务',
  existing_thread: '追加到指定线程',
}

function useAutomationDetailState(scope: string, account: Account, scheduleId: string) {
  const workspace = account.workspace.id
  const detail = useQuery({
    queryKey: [scope, 'automationDetail', scheduleId],
    queryFn: ({ signal }) => api.automationDetail(scheduleId, workspace, signal),
    retry: false,
    gcTime: 0,
  })
  const item = detail.isSuccess ? detail.data.automation : null
  const history = useQuery({
    queryKey: [scope, 'automationHistory', scheduleId],
    enabled: !!item,
    gcTime: 0,
    queryFn: ({ signal }) => api.automationHistory(scheduleId, workspace, signal),
    retry: false,
  })
  const actions = useAutomationDetailActions(scope, workspace, scheduleId)
  const [draft, setDraft] = useState<{
    baseVersion: number
    basePrompt: string
    title: string
    prompt: string
  } | null>(null)
  const [savedMessage, setSavedMessage] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  if (!item) return { detail, item }
  const serverTitle = item.definition.title
  const serverPrompt = getAutomationPrompt(item.definition)
  const promptEditable = canEditAutomationPrompt(item.definition)
  const isOwner = item.owner_id === account.currentAccountId
  const editable = isOwner && !item.deleted && (item.status === 'active' || item.status === 'paused')
  const activeDraft =
    draft && draft.baseVersion === item.version && draft.basePrompt === serverPrompt ? draft : null
  const currentTitle = activeDraft ? activeDraft.title : serverTitle
  const currentPrompt = activeDraft ? activeDraft.prompt : serverPrompt
  const dirty =
    currentTitle.trim() !== serverTitle.trim() ||
    (promptEditable && currentPrompt.trim() !== serverPrompt.trim())
  const canSave =
    editable &&
    dirty &&
    currentTitle.trim().length > 0 &&
    (!promptEditable || currentPrompt.trim().length > 0)
  const setEditor = (next: { title: string; prompt: string }) => {
    actions.update.reset()
    setSavedMessage('')
    setDraft({ baseVersion: item.version, basePrompt: serverPrompt, ...next })
  }
  return {
    detail,
    history,
    actions,
    item,
    isOwner,
    editable,
    promptEditable,
    serverPrompt,
    currentTitle,
    currentPrompt,
    dirty,
    canSave,
    savedMessage,
    setSavedMessage,
    confirmDelete,
    setConfirmDelete,
    setEditor,
    clearDraft: () => setDraft(null),
  }
}

type DetailState = Extract<ReturnType<typeof useAutomationDetailState>, { item: Schedule }>

function AutomationHeaderActions({
  s,
  change,
}: {
  s: DetailState
  change: ReturnType<typeof useScheduleActions>
}) {
  const { item } = s
  const active = item.status === 'active'
  const runAction = (fn: () => void) => () => {
    s.setSavedMessage('')
    fn()
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <AutomationStatusBadge status={item.status} />
          {item.owner_name && (
            <span className="text-xs text-muted-foreground">创建者 · {item.owner_name}</span>
          )}
        </div>
        <Button
          variant="outline"
          aria-pressed={Boolean(item.pinned)}
          disabled={s.actions.pin.isPending}
          onClick={runAction(() => s.actions.pin.mutate(!item.pinned))}
        >
          <Pin aria-hidden="true" />
          {item.pinned ? '取消置顶' : '置顶'}
        </Button>
      </div>
      {item.disabled_reason && (
        <div
          role="status"
          className="rounded-lg border border-status-attention bg-background px-3 py-2 text-xs text-status-attention"
        >
          已暂停原因：{item.disabled_reason}
        </div>
      )}
      {s.isOwner && (active || item.status === 'paused') && (
        <div className="flex flex-wrap items-center gap-2">
          {active && (
            <Button variant="primary" disabled={change.isPending} onClick={runAction(() => change.run(item))}>
              <Play aria-hidden="true" />
              立即运行
            </Button>
          )}
          <Button
            variant="outline"
            disabled={change.isPending}
            onClick={runAction(() => change.mutate({ item }))}
          >
            {active && <Pause aria-hidden="true" />}
            {active ? '暂停' : '恢复'}
          </Button>
        </div>
      )}
      <Notice error={change.error ?? s.actions.pin.error} />
      {change.isSuccess && change.variables.requestId && change.variables.item.id === item.id && (
        <p role="status" className="text-xs text-status-success">
          已提交运行请求
        </p>
      )}
    </>
  )
}

function AutomationScheduleInfo({
  item,
  bots,
  environments,
}: {
  item: Schedule
  bots: Bot[]
  environments: Environment[]
}) {
  const taskDef = item.definition.task
  const botName =
    taskDef?.kind === 'dispatch_task'
      ? taskDef.botId
        ? (bots.find((b) => b.id === taskDef.botId)?.name ?? '指定 Bot')
        : '默认 Bot'
      : null
  const envName = item.definition.environmentId
    ? (environments.find((e) => e.id === item.definition.environmentId)?.name ?? '指定环境')
    : '默认环境'
  const agentLabel =
    taskDef?.agent === 'codex' ? 'Codex' : taskDef?.agent === 'claude_code' ? 'Claude Code' : null
  const rows: [string, string][] = [
    ['时区', item.definition.timezone],
    ['下次运行', item.status === 'active' && item.next_at ? formatShortTimestamp(item.next_at) : '未排期'],
    ...(botName ? ([['执行 Bot', botName]] as [string, string][]) : []),
    ...(agentLabel ? ([['执行 Agent', agentLabel]] as [string, string][]) : []),
    ...(taskDef?.kind === 'dispatch_task' ? ([['环境', envName]] as [string, string][]) : []),
    ...(item.definition.eachRun
      ? ([['运行方式', EACH_RUN_LABELS[item.definition.eachRun]]] as [string, string][])
      : []),
  ]
  return (
    <div
      data-slot="automation-schedule-info"
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">触发计划</span>
        <span className="inline-flex items-center gap-1 font-medium text-foreground">
          <Clock3 aria-hidden="true" />
          {formatAutomationTiming(item.definition)}
        </span>
      </div>
      {rows.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">{label}</span>
          <span className="truncate tabular-nums text-foreground">{value}</span>
        </div>
      ))}
    </div>
  )
}

function AutomationEditorForm({ s }: { s: DetailState }) {
  const { update } = s.actions
  const submit = () =>
    update.mutate(
      {
        version: s.item.version,
        definition: buildAutomationUpdateDefinition(s.item, {
          title: s.currentTitle,
          prompt: s.currentPrompt,
        }),
      },
      {
        onSuccess: () => {
          s.clearDraft()
          s.setSavedMessage('已保存更改')
        },
      },
    )
  return (
    <form
      data-slot="automation-editor"
      className="flex flex-col gap-3 rounded-lg border bg-card p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (s.canSave && !update.isPending) submit()
      }}
    >
      <h3 className="text-xs font-semibold text-muted-foreground">编辑配置</h3>
      <label className="grid gap-1 text-xs font-medium text-muted-foreground">
        标题
        <Input
          aria-label="自动化标题"
          required
          maxLength={200}
          disabled={update.isPending}
          value={s.currentTitle}
          onChange={(e) => s.setEditor({ title: e.currentTarget.value, prompt: s.currentPrompt })}
        />
      </label>
      {s.promptEditable && (
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          工作内容
          <Textarea
            aria-label="自动化工作内容"
            rows={4}
            required
            maxLength={8000}
            disabled={update.isPending}
            value={s.currentPrompt}
            onChange={(e) => s.setEditor({ title: s.currentTitle, prompt: e.currentTarget.value })}
          />
        </label>
      )}
      <Notice error={update.error} />
      {s.savedMessage && (
        <p role="status" className="inline-flex items-center gap-1 text-xs text-status-success">
          <Check aria-hidden="true" />
          {s.savedMessage}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {s.dirty && (
          <Button
            variant="outline"
            disabled={update.isPending}
            onClick={() => {
              update.reset()
              s.clearDraft()
            }}
          >
            重置
          </Button>
        )}
        <Button variant="primary" type="submit" disabled={!s.canSave || update.isPending}>
          {update.isPending ? '保存中…' : '保存更改'}
        </Button>
      </div>
    </form>
  )
}

function AutomationHistorySection({ history }: { history: DetailState['history'] }) {
  const occurrences = history.isSuccess ? history.data.occurrences : []
  return (
    <div data-slot="automation-history" className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-muted-foreground">运行历史</h3>
          {history.isSuccess && (
            <span className="text-xs text-muted-foreground">{occurrences.length} 条</span>
          )}
        </div>
        <Button
          variant="icon"
          aria-label="刷新运行历史"
          title="刷新运行历史"
          disabled={history.isFetching}
          onClick={() => void history.refetch()}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      <Notice error={history.error} retry={history.refetch} />
      {history.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          正在加载运行历史…
        </p>
      )}
      {history.isSuccess && !occurrences.length && (
        <p className="text-xs text-muted-foreground">暂无运行记录</p>
      )}
      {occurrences.map((occ) => {
        const duration = formatOccurrenceDuration(occ.started_at, occ.finished_at)
        const dispatched = extractOccurrenceTask(occ.result)
        const meta = [
          duration ? '耗时 ' + duration : '',
          occ.attempts > 1 ? '尝试 ' + occ.attempts + ' 次' : '',
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <div
            key={occ.id}
            data-slot="automation-history-item"
            className="flex flex-col gap-1.5 rounded-lg border bg-card p-2.5 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <OccurrenceStatusBadge status={occ.status} />
              <span className="tabular-nums text-muted-foreground">
                {formatShortTimestamp(occ.started_at ?? occ.due_at)}
              </span>
            </div>
            {meta && <p className="text-muted-foreground">{meta}</p>}
            {dispatched && (
              <p className="text-foreground">
                {dispatched.identifier ? dispatched.identifier + ' · ' : ''}
                {dispatched.title}
              </p>
            )}
            {occ.error && <p className="text-destructive">{occ.error}</p>}
          </div>
        )
      })}
    </div>
  )
}

function AutomationDeleteSection({ s, close }: { s: DetailState; close: () => void }) {
  const { remove } = s.actions
  const toggleConfirm = (next: boolean) => () => {
    remove.reset()
    s.setConfirmDelete(next)
  }
  return (
    <div data-slot="automation-delete-section" className="border-t pt-3">
      {!s.confirmDelete ? (
        <Button variant="outline" disabled={remove.isPending} onClick={toggleConfirm(true)}>
          <Trash2 aria-hidden="true" />
          删除自动化
        </Button>
      ) : (
        <div
          data-slot="automation-delete-confirm"
          role="region"
          aria-label="确认删除自动化"
          className="flex flex-col gap-2.5 rounded-lg border border-destructive bg-card p-3"
        >
          <p className="text-xs text-foreground">
            删除后将停止「{s.item.definition.title}」的后续运行，确认继续删除？
          </p>
          <Notice error={remove.error} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" disabled={remove.isPending} onClick={toggleConfirm(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={remove.isPending}
              onClick={() => remove.mutate(s.item.version, { onSuccess: close })}
            >
              {remove.isPending ? '删除中…' : '确认删除'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function AutomationDetailDrawer(p: {
  scope: string
  account: Account
  bots: Bot[]
  environments: Environment[]
  scheduleId: string
  change: ReturnType<typeof useScheduleActions>
  close: () => void
}) {
  const s = useAutomationDetailState(p.scope, p.account, p.scheduleId)
  return (
    <Modal side="right" title="自动化详情" close={p.close}>
      <div data-slot="automation-detail" className="flex flex-col gap-4 wrap-anywhere">
        <Notice error={s.detail.error} retry={s.detail.refetch} />
        {s.detail.isPending && <p role="status">加载中…</p>}
        {s.detail.isSuccess && !s.item && (
          <p className="text-sm text-muted-foreground">该自动化已不存在或已被删除</p>
        )}
        {s.item && (
          <>
            <AutomationHeaderActions s={s} change={p.change} />
            <AutomationScheduleInfo item={s.item} bots={p.bots} environments={p.environments} />
            {s.editable ? (
              <AutomationEditorForm s={s} />
            ) : (
              <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-3">
                <h2 className="text-sm font-semibold text-foreground">{s.item.definition.title}</h2>
                {s.serverPrompt && (
                  <p className="whitespace-pre-wrap text-xs text-muted-foreground">{s.serverPrompt}</p>
                )}
              </div>
            )}
            <AutomationHistorySection history={s.history} />
            {s.isOwner && !s.item.deleted && <AutomationDeleteSection s={s} close={p.close} />}
          </>
        )}
      </div>
    </Modal>
  )
}
