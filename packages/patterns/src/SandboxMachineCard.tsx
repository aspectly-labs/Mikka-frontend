import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import type { ThreadMachineData, ThreadMachineLifecycleAction, ThreadMachineState } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Pause, Play, RefreshCw, Zap } from 'lucide-react'
import { Notice } from './controls'

const ti = i18n.getFixedT(null, 'inspector')

export const MACHINE_STATE_KEYS = {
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

export type SandboxMachineActions = {
  keepAwake: boolean
  rerun: {
    isPending: boolean
    error: unknown
    mutate: (runId: string) => void
    reset: () => void
  }
  lifecycle: {
    isPending: boolean
    error: unknown
    mutate: (input: { runId: string; action: ThreadMachineLifecycleAction }) => void
    reset: () => void
  }
  keepAwakeToggle: {
    isPending: boolean
    error: unknown
    mutate: (input: { runId: string; next: boolean }) => void
    reset: () => void
  }
  statusMessage: string | null
}

type MachineCardProps = {
  machine: ThreadMachineData
  runId: string
  detailPending: boolean
  actions: SandboxMachineActions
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

export function ThreadMachineCard({ machine, runId, detailPending, actions }: MachineCardProps) {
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
