import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type ThreadMachineData,
  type ThreadMachineLifecycleAction,
  type ThreadMachineState,
} from '@mikka/client'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@mikka/ui'
import { Pause, Play, RefreshCw, Server, Zap } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'

const MACHINE_STATE_LABELS: Record<ThreadMachineState, string> = {
  online: '在线',
  offline: '离线',
  starting: '启动中',
  running: '运行中',
  paused: '已暂停',
  restore: '恢复中',
  ended: '已结束',
  error: '异常',
}
const MACHINE_KIND_LABELS = { cloud: '云端沙箱', laptop: '本地设备', server: '服务器' } as const
const SNAPSHOT_STATE_LABELS: Record<string, string> = {
  ready: '已就绪',
  available: '已就绪',
  saved: '已保存',
  capturing: '快照中',
  pending: '等待中',
  failed: '快照失败',
  none: '无快照',
}

export function threadMachineStateLabel(state: ThreadMachineState): string {
  return MACHINE_STATE_LABELS[state]
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 秒'
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0) return minutes > 0 ? hours + ' 小时 ' + minutes + ' 分钟' : hours + ' 小时'
  if (minutes > 0) return minutes + ' 分钟'
  return (total % 60) + ' 秒'
}

export function resolveSandboxLifecycleAction(
  state: ThreadMachineState,
): ThreadMachineLifecycleAction | null {
  if (state === 'running') return 'pause'
  if (state === 'paused') return 'resume'
  return null
}

function MachineStateBadge({ state }: { state: ThreadMachineState }) {
  const label = threadMachineStateLabel(state)
  if (state === 'running' || state === 'online')
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-success">
        {label}
      </span>
    )
  if (state === 'starting' || state === 'restore')
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-working">
        {label}
      </span>
    )
  if (state === 'paused')
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-status-attention">
        {label}
      </span>
    )
  if (state === 'error')
    return (
      <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-destructive">
        {label}
      </span>
    )
  return (
    <span className="shrink-0 rounded-md border bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">
      {label}
    </span>
  )
}

function useSandboxActions({
  scope,
  threadId,
  latestRunId,
  machineRunId,
  serverKeepAwake,
}: {
  scope: string
  threadId?: string
  latestRunId?: string
  machineRunId?: string
  serverKeepAwake?: boolean
}) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const machineKey = [scope, 'threadMachine', machineRunId]
  const machineDetailKey = [scope, 'threadMachineDetail', machineRunId]
  const gitStatusKey = [scope, 'threadGitStatus', machineRunId]
  const scopeKey = (threadId ?? '') + ':' + (latestRunId ?? '')
  const [keepAwakeOverride, setKeepAwakeOverride] = useState<boolean | null>(null)
  const [prevScope, setPrevScope] = useState(scopeKey)
  const [prevServer, setPrevServer] = useState(serverKeepAwake)
  if (scopeKey !== prevScope || serverKeepAwake !== prevServer) {
    setPrevScope(scopeKey)
    setPrevServer(serverKeepAwake)
    setKeepAwakeOverride(null)
  }

  const rerun = useMutation({
    mutationFn: async (runId: string) => {
      const intent = 'setup_rerun:' + runId
      const result = await api.threadMachineAction(runId, { action: 'setup_rerun' }, intents.keyFor(intent))
      intents.clear(intent)
      return result
    },
    onSettled: () => client.invalidateQueries({ queryKey: machineKey }),
  })
  const lifecycle = useMutation({
    mutationFn: async ({ runId, action }: { runId: string; action: ThreadMachineLifecycleAction }) => {
      const intent = 'machine_lifecycle:' + runId + ':' + action
      const result = await api.threadMachineLifecycle(runId, action, intents.keyFor(intent))
      intents.clear(intent)
      return { action, result }
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: machineKey })
      void client.invalidateQueries({ queryKey: machineDetailKey })
      void client.invalidateQueries({ queryKey: gitStatusKey })
    },
  })
  const keepAwakeToggle = useMutation({
    mutationFn: async ({ runId, next }: { runId: string; next: boolean }) => {
      const intent = 'machine_keep_awake:' + runId + ':' + String(next)
      const ok = await api.threadMachineKeepAwake(runId, next, intents.keyFor(intent))
      intents.clear(intent)
      return { next, ok }
    },
    onSuccess: ({ next, ok }) => {
      if (ok === true) setKeepAwakeOverride(next)
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: machineDetailKey })
      void client.invalidateQueries({ queryKey: machineKey })
    },
  })

  const resetRerun = rerun.reset
  const resetLifecycle = lifecycle.reset
  const resetKeepAwake = keepAwakeToggle.reset
  useEffect(() => {
    resetRerun()
    resetLifecycle()
    resetKeepAwake()
  }, [threadId, latestRunId, resetRerun, resetLifecycle, resetKeepAwake])

  const statusMessage = lifecycle.isSuccess
    ? !lifecycle.data.result
      ? '未能更新沙箱状态'
      : lifecycle.data.action === 'pause'
        ? '沙箱已暂停'
        : '沙箱已恢复'
    : keepAwakeToggle.isSuccess
      ? keepAwakeToggle.data.ok !== true
        ? '当前沙箱暂不支持保持唤醒'
        : keepAwakeToggle.data.next
          ? '已开启保持唤醒'
          : '已关闭保持唤醒'
      : rerun.isSuccess
        ? 'exitCode' in rerun.data
          ? rerun.data.exitCode === 0
            ? '配置重新运行成功'
            : '配置运行结束（退出码 ' + rerun.data.exitCode + '）'
          : '已提交环境配置更新'
        : null

  return {
    keepAwake: keepAwakeOverride ?? serverKeepAwake ?? false,
    rerun,
    lifecycle,
    keepAwakeToggle,
    statusMessage,
  }
}

type SandboxActions = ReturnType<typeof useSandboxActions>

function ThreadMachineControls({
  machine,
  runId,
  detailPending,
  actions,
}: {
  machine: ThreadMachineData
  runId: string
  detailPending: boolean
  actions: SandboxActions
}) {
  const { keepAwake, rerun, lifecycle, keepAwakeToggle, statusMessage } = actions
  const hasSetupCommand = Boolean(machine.setup?.command?.trim())
  const lifecycleAction = resolveSandboxLifecycleAction(machine.state)
  return (
    <div
      data-slot="thread-machine-controls"
      data-keep-awake={keepAwake ? 'true' : 'false'}
      className="flex flex-col gap-2 border-t pt-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {lifecycleAction && (
          <Button
            variant="outline"
            disabled={lifecycle.isPending || keepAwakeToggle.isPending || rerun.isPending}
            onClick={() => {
              rerun.reset()
              keepAwakeToggle.reset()
              lifecycle.mutate({ runId, action: lifecycleAction })
            }}
          >
            {lifecycleAction === 'pause' ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
            {lifecycle.isPending
              ? lifecycleAction === 'pause'
                ? '正在暂停沙箱…'
                : '正在恢复沙箱…'
              : lifecycleAction === 'pause'
                ? '暂停沙箱'
                : '恢复沙箱'}
          </Button>
        )}
        <Button
          variant="outline"
          aria-pressed={keepAwake}
          disabled={
            keepAwakeToggle.isPending ||
            lifecycle.isPending ||
            detailPending ||
            machine.state === 'ended' ||
            machine.state === 'error'
          }
          onClick={() => {
            rerun.reset()
            lifecycle.reset()
            keepAwakeToggle.mutate({ runId, next: !keepAwake })
          }}
        >
          <Zap aria-hidden="true" />
          {keepAwakeToggle.isPending ? '正在更新…' : '保持唤醒'}
        </Button>
      </div>
      <Button
        variant="outline"
        disabled={rerun.isPending || lifecycle.isPending || machine.state !== 'running' || !hasSetupCommand}
        onClick={() => {
          lifecycle.reset()
          keepAwakeToggle.reset()
          rerun.mutate(runId)
        }}
      >
        <RefreshCw aria-hidden="true" />
        {rerun.isPending ? '正在重新运行配置…' : '重新运行配置'}
      </Button>
      {!hasSetupCommand ? (
        <p className="text-xs text-muted-foreground">当前环境未配置初始化脚本</p>
      ) : (
        machine.state !== 'running' && (
          <p className="text-xs text-muted-foreground">仅运行中的云端环境支持重新运行配置</p>
        )
      )}
      <Notice error={lifecycle.error} />
      <Notice error={keepAwakeToggle.error} />
      <Notice error={rerun.error} />
      {statusMessage && (
        <p role="status" className="text-xs text-foreground">
          {statusMessage}
        </p>
      )}
    </div>
  )
}

function ThreadMachineCard({
  machine,
  runId,
  detailPending,
  actions,
}: {
  machine: ThreadMachineData
  runId: string
  detailPending: boolean
  actions: SandboxActions
}) {
  return (
    <div data-slot="thread-machine-card" className="flex flex-col gap-3 rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {machine.environment?.name || MACHINE_KIND_LABELS[machine.kind]}
        </span>
        <MachineStateBadge state={machine.state} />
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">沙箱 ID</dt>
          <dd className="truncate font-mono text-foreground">{machine.sandboxId || '—'}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">运行时长</dt>
          <dd className="tabular-nums text-foreground">{formatUptime(machine.uptimeSeconds)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">快照状态</dt>
          <dd className="text-foreground">
            {machine.snapshot?.state
              ? (SNAPSHOT_STATE_LABELS[machine.snapshot.state] ?? machine.snapshot.state)
              : '无快照'}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">环境类型</dt>
          <dd className="truncate text-foreground">
            {machine.templateKind || MACHINE_KIND_LABELS[machine.kind]}
          </dd>
        </div>
      </dl>
      {machine.setup?.command && (
        <div className="flex flex-col gap-1 border-t pt-2 text-xs">
          <span className="text-muted-foreground">配置脚本</span>
          <code className="block truncate rounded bg-muted px-2 py-1 text-foreground">
            {machine.setup.command}
          </code>
        </div>
      )}
      <ThreadMachineControls
        machine={machine}
        runId={runId}
        detailPending={detailPending}
        actions={actions}
      />
    </div>
  )
}

export function SandboxInspector({
  scope,
  threadId,
  latestRunId,
  owned,
  active,
  footer,
}: {
  scope: string
  threadId?: string
  latestRunId?: string
  owned: boolean
  active: boolean
  footer?: ReactNode
}) {
  const client = useQueryClient()
  const machineRunId = latestRunId ?? threadId
  const enabled = owned && Boolean(machineRunId) && active
  const machineQuery = useQuery({
    queryKey: [scope, 'threadMachine', machineRunId],
    queryFn: ({ signal }) => api.threadMachine(machineRunId!, signal),
    enabled,
    retry: false,
  })
  const machineDetailQuery = useQuery({
    queryKey: [scope, 'threadMachineDetail', machineRunId],
    queryFn: ({ signal }) => api.threadMachineDetail(machineRunId!, signal),
    enabled,
    retry: false,
  })
  const serverKeepAwake = !machineDetailQuery.error ? machineDetailQuery.data?.keepAwake : undefined
  const actions = useSandboxActions({ scope, threadId, latestRunId, machineRunId, serverKeepAwake })
  return (
    <section data-slot="inspector-setup" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Server aria-hidden="true" />
          <h3>运行环境</h3>
        </div>
        {owned && machineRunId && (
          <Icon
            label="刷新环境状态"
            action={() => {
              void machineQuery.refetch()
              void machineDetailQuery.refetch()
              void client.refetchQueries({ queryKey: [scope, 'threadGitStatus', machineRunId] })
            }}
            disabled={machineQuery.isFetching || machineDetailQuery.isFetching}
          >
            <RefreshCw aria-hidden="true" />
          </Icon>
        )}
      </div>
      {!owned ? (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          非本人线程，暂不支持查看云端环境
        </p>
      ) : (
        <>
          <Notice error={machineQuery.error} retry={machineQuery.refetch} />
          {!machineQuery.error && (
            <Notice error={machineDetailQuery.error} retry={machineDetailQuery.refetch} />
          )}
          {machineQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              正在读取环境状态…
            </p>
          )}
          {!machineQuery.error && machineQuery.data === null && (
            <div
              data-slot="thread-machine-empty"
              className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
            >
              此线程未挂载云端环境
            </div>
          )}
          {!machineQuery.error && machineQuery.data && machineRunId && (
            <ThreadMachineCard
              machine={machineQuery.data}
              runId={machineRunId}
              detailPending={machineDetailQuery.isPending}
              actions={actions}
            />
          )}
          {footer}
        </>
      )}
    </section>
  )
}
