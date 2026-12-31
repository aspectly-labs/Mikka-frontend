import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { i18n } from '@mikka/i18n'
import { api, type Detail, type ThreadMachineLifecycleAction, type ThreadMachineState } from '@mikka/client'
import { useEffect, useState, type ReactNode } from 'react'
import { RefreshCw, Server } from 'lucide-react'
import { Icon, Notice, useIntentKey } from './controls'
import {
  MACHINE_STATE_KEYS,
  ThreadMachineCard,
  formatUptime,
  resolveSandboxLifecycleAction,
} from './SandboxMachineCard'
import { SandboxTerminalStream } from './SandboxTerminalStream'

export { formatUptime, resolveSandboxLifecycleAction }

const ti = i18n.getFixedT(null, 'inspector')

export function threadMachineStateLabel(state: ThreadMachineState): string {
  return ti(MACHINE_STATE_KEYS[state])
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

export function SandboxInspector({
  scope,
  threadId,
  latestRunId,
  owned,
  active,
  chunks,
  threadRunning = false,
  footer,
}: {
  scope: string
  threadId: string
  latestRunId: string
  owned: boolean
  active: boolean
  chunks?: Detail['chunks']
  threadRunning?: boolean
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
          {chunks && (
            <SandboxTerminalStream chunks={chunks} latestRunId={latestRunId} threadRunning={threadRunning} />
          )}
          {footer}
        </>
      )}
    </section>
  )
}
