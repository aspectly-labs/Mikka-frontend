import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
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

const ti = i18n.getFixedT(null, 'inspector')

const MACHINE_STATE_KEYS = {
  online: 'Online',
  offline: 'Offline',
  starting: 'Starting',
  running: 'Running',
  paused: 'Paused',
  restore: 'Restoring',
  ended: 'Ended',
  error: 'Error',
} as const satisfies Record<ThreadMachineState, string>

const MACHINE_KIND_KEYS = { cloud: 'Cloud sandbox', laptop: 'Local device', server: 'Server' } as const
const SNAPSHOT_STATE_KEYS = {
  ready: 'Ready',
  available: 'Ready',
  saved: 'Saved',
  capturing: 'Capturing',
  failed: 'Snapshot failed',
  none: 'No snapshot',
} as const

function snapshotStateLabel(state?: string | null): string {
  if (!state) return ti('No snapshot')
  if (state === 'pending') return i18n.t('Pending', { ns: 'factory' })
  return Object.hasOwn(SNAPSHOT_STATE_KEYS, state)
    ? ti(SNAPSHOT_STATE_KEYS[state as keyof typeof SNAPSHOT_STATE_KEYS])
    : state
}

export function threadMachineStateLabel(state: ThreadMachineState): string {
  return ti(MACHINE_STATE_KEYS[state])
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return ti('{{seconds}}s', { seconds: 0 })
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  if (hours > 0)
    return minutes > 0 ? ti('{{hours}}h {{minutes}}m', { hours, minutes }) : ti('{{hours}}h', { hours })
  if (minutes > 0) return ti('{{minutes}}m', { minutes })
  return ti('{{seconds}}s', { seconds: total % 60 })
}

export function resolveSandboxLifecycleAction(
  state: ThreadMachineState,
): ThreadMachineLifecycleAction | null {
  if (state === 'running') return 'pause'
  if (state === 'paused') return 'resume'
  return null
}

function MachineStateBadge({ state }: { state: ThreadMachineState }) {
  const { t } = useTranslation('inspector')
  const label = t(MACHINE_STATE_KEYS[state])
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

function formatSandboxStatus(
  lifecycle: { isSuccess: boolean; data?: { action: ThreadMachineLifecycleAction; result: unknown } },
  keepAwakeToggle: { isSuccess: boolean; data?: { next: boolean; ok: unknown } },
  rerun: { isSuccess: boolean; data?: { exitCode?: number } | object },
): string | null {
  if (lifecycle.isSuccess && lifecycle.data) {
    if (!lifecycle.data.result) return ti('Unable to update sandbox status')
    return ti(lifecycle.data.action === 'pause' ? 'Sandbox paused' : 'Sandbox resumed')
  }
  if (keepAwakeToggle.isSuccess && keepAwakeToggle.data) {
    if (keepAwakeToggle.data.ok !== true) return ti('Keep awake unsupported')
    return ti(keepAwakeToggle.data.next ? 'Keep awake enabled' : 'Keep awake disabled')
  }
  if (rerun.isSuccess && rerun.data) {
    if ('exitCode' in rerun.data && typeof rerun.data.exitCode === 'number')
      return rerun.data.exitCode === 0
        ? ti('Setup rerun succeeded')
        : ti('Setup exited with code {{code}}', { code: rerun.data.exitCode })
    return ti('Environment setup update submitted')
  }
  return null
}

function useSandbox(scope: string, threadId: string, latestRunId: string, enabled: boolean) {
  useTranslation('inspector')
  const client = useQueryClient()
  const intents = useIntentKey()
  const machineKey = [scope, 'threadMachine', latestRunId]
  const machineDetailKey = [scope, 'threadMachineDetail', latestRunId]
  const gitStatusKey = [scope, 'threadGitStatus', latestRunId]
  const machineQuery = useQuery({
    queryKey: machineKey,
    queryFn: ({ signal }) => api.threadMachine(latestRunId, signal),
    enabled,
    retry: false,
  })
  const machineDetailQuery = useQuery({
    queryKey: machineDetailKey,
    queryFn: ({ signal }) => api.threadMachineDetail(latestRunId, signal),
    enabled,
    retry: false,
  })
  const serverKeepAwake = !machineDetailQuery.error ? machineDetailQuery.data?.keepAwake : undefined
  const scopeKey = threadId + ':' + latestRunId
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

  return {
    machineQuery,
    machineDetailQuery,
    refresh() {
      void machineQuery.refetch()
      void machineDetailQuery.refetch()
      void client.refetchQueries({ queryKey: gitStatusKey })
    },
    actions: {
      keepAwake: keepAwakeOverride ?? serverKeepAwake ?? false,
      rerun,
      lifecycle,
      keepAwakeToggle,
      statusMessage: formatSandboxStatus(lifecycle, keepAwakeToggle, rerun),
    },
  }
}

type SandboxActions = ReturnType<typeof useSandbox>['actions']
type MachineCardProps = {
  machine: ThreadMachineData
  runId: string
  detailPending: boolean
  actions: SandboxActions
}

function ThreadMachineControls({ machine, runId, detailPending, actions }: MachineCardProps) {
  const { t } = useTranslation('inspector')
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
                ? t('Pausing sandbox…')
                : t('Resuming sandbox…')
              : lifecycleAction === 'pause'
                ? t('Pause sandbox')
                : t('Resume sandbox')}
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
          {keepAwakeToggle.isPending ? t('Updating…') : t('Keep awake')}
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
        {rerun.isPending ? t('Rerunning setup…') : t('Rerun setup')}
      </Button>
      {!hasSetupCommand ? (
        <p className="text-xs text-muted-foreground">{t('No setup script configured')}</p>
      ) : (
        machine.state !== 'running' && (
          <p className="text-xs text-muted-foreground">{t('Start sandbox to rerun setup')}</p>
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

function ThreadMachineCard({ machine, runId, detailPending, actions }: MachineCardProps) {
  const { t } = useTranslation('inspector')
  return (
    <div data-slot="thread-machine-card" className="flex flex-col gap-3 rounded-lg border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-medium text-foreground">
          {machine.environment?.name || t(MACHINE_KIND_KEYS[machine.kind])}
        </span>
        <MachineStateBadge state={machine.state} />
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Sandbox ID')}</dt>
          <dd className="truncate font-mono text-foreground">{machine.sandboxId || '—'}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Uptime')}</dt>
          <dd className="tabular-nums text-foreground">{formatUptime(machine.uptimeSeconds)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Snapshot')}</dt>
          <dd className="text-foreground">{snapshotStateLabel(machine.snapshot?.state)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-muted-foreground">{t('Environment type')}</dt>
          <dd className="truncate text-foreground">
            {machine.templateKind || t(MACHINE_KIND_KEYS[machine.kind])}
          </dd>
        </div>
      </dl>
      {machine.setup?.command && (
        <div className="flex flex-col gap-1 border-t pt-2 text-xs">
          <span className="text-muted-foreground">{t('Setup script')}</span>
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
  threadId: string
  latestRunId: string
  owned: boolean
  active: boolean
  footer?: ReactNode
}) {
  const { t } = useTranslation('inspector')
  const { machineQuery, machineDetailQuery, actions, refresh } = useSandbox(
    scope,
    threadId,
    latestRunId,
    owned && Boolean(latestRunId) && active,
  )
  return (
    <section data-slot="inspector-setup" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <Server aria-hidden="true" />
          <h3>{t('Runtime environment')}</h3>
        </div>
        {owned && latestRunId && (
          <Icon
            label={t('Refresh environment status')}
            action={refresh}
            disabled={machineQuery.isFetching || machineDetailQuery.isFetching}
          >
            <RefreshCw aria-hidden="true" />
          </Icon>
        )}
      </div>
      {!owned ? (
        <p className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground">
          {t('Cloud environment is owner-only')}
        </p>
      ) : (
        <>
          <Notice error={machineQuery.error} retry={machineQuery.refetch} />
          {!machineQuery.error && (
            <Notice error={machineDetailQuery.error} retry={machineDetailQuery.refetch} />
          )}
          {machineQuery.isPending && (
            <p role="status" className="text-xs text-muted-foreground">
              {t('Loading environment status…')}
            </p>
          )}
          {!machineQuery.error && machineQuery.data === null && (
            <div
              data-slot="thread-machine-empty"
              className="rounded-lg border bg-card p-4 text-center text-xs text-muted-foreground"
            >
              {t('No cloud environment attached')}
            </div>
          )}
          {!machineQuery.error && machineQuery.data && latestRunId && (
            <ThreadMachineCard
              machine={machineQuery.data}
              runId={latestRunId}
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
