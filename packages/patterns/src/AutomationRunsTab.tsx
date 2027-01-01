import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  errorCodeMessage,
  loadAutomationsApi,
  type Account,
  type AutomationOccurrenceTrigger,
  type Schedule,
  type WebhookBatch,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowUpRight, Globe, RefreshCw } from 'lucide-react'
import { formatGithubRepository } from './AutomationTriggerModel'
import { localizeBuiltInEvent } from './AutomationsTable'
import { Notice, useIntentKey, type OpenView } from './controls'
import { OccurrenceStatusBadge } from './PlanningBadges'
import { StatusPill, type Tone } from './settings/shared'
import {
  formatOccurrenceDuration,
  formatShortTimestamp,
  occurrenceReceipt,
  usePlanningSelection,
} from './schedule'

type Occurrence = Awaited<ReturnType<typeof api.automationHistory>>['occurrences'][number]

const BATCH_TONE: Record<WebhookBatch['status'], Tone> = {
  collecting: 'working',
  queued: 'success',
  cancelled: 'neutral',
}

function triggerLabel(trigger: AutomationOccurrenceTrigger | null | undefined): string | null {
  if (!trigger) return null
  if ('webhook' in trigger) return 'Webhook'
  const ev = trigger.event
  if (ev.source === 'composio') return ev.toolkit
  const action = localizeBuiltInEvent(ev.event)
  if (ev.source === 'linear') return ['Linear', action, ev.identifier].filter(Boolean).join(' · ')
  if (ev.source === 'slack') return ['Slack', action, ev.channel].join(' · ')
  const repo = formatGithubRepository(ev.repository)
  return ['GitHub', action, ev.number ? repo + '#' + ev.number : repo].join(' · ')
}

function BatchStatus({ batch }: { batch: WebhookBatch }) {
  const { t } = useTranslation('planning')
  if (batch.status === 'queued' && batch.runStatus !== 'pending')
    return <OccurrenceStatusBadge status={batch.runStatus} />
  const label =
    batch.status === 'collecting'
      ? t('Collecting')
      : batch.status === 'queued'
        ? t('Queued')
        : t('Cancelled', { ns: 'factory' })
  return <StatusPill tone={BATCH_TONE[batch.status]}>{label}</StatusPill>
}

function PendingBatchesSection(p: { scope: string; workspace: string; item: Schedule; canManage: boolean }) {
  const { t } = useTranslation('planning')
  const { scope, workspace, item, canManage } = p
  const client = useQueryClient()
  const intents = useIntentKey()
  const batches = useQuery({
    queryKey: [scope, 'automationBatches', item.id],
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) =>
      (await loadAutomationsApi()).automationsApi.listBatches(
        workspace,
        { scheduleId: item.id, limit: 10 },
        signal,
      ),
  })
  const op = useMutation({
    mutationFn: async ({
      kind,
      batchId,
      version,
    }: {
      kind: 'flush' | 'cancel'
      batchId: string
      version: number
    }) => {
      const { automationsApi } = await loadAutomationsApi()
      const key = intents.keyFor(kind + ':' + batchId + ':' + version)
      const input = { scheduleId: item.id, batchId, version }
      return kind === 'flush'
        ? automationsApi.flushBatch(workspace, input, key)
        : automationsApi.cancelBatch(workspace, input, key)
    },
    onSuccess: (_, vars) => intents.clear(vars.kind + ':' + vars.batchId + ':' + vars.version),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'automationBatches', item.id] }),
        client.invalidateQueries({ queryKey: [scope, 'automationDetail', item.id] }),
        client.invalidateQueries({ queryKey: [scope, 'automationHistory', item.id] }),
      ]),
  })
  const rows = batches.isSuccess ? batches.data.batches : []
  if (!batches.isPending && !batches.error && !rows.length) return null
  const refreshLabel = t('Refresh batches')
  return (
    <section data-slot="automation-webhook-batches" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">{t('Webhook batches')}</h2>
        <Button
          variant="icon"
          aria-label={refreshLabel}
          title={refreshLabel}
          disabled={batches.isFetching}
          onClick={() => void batches.refetch()}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      <Notice error={batches.error || op.error} retry={batches.error ? batches.refetch : undefined} />
      {batches.isPending && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('Loading…')}
        </p>
      )}
      {rows.map((batch) => {
        const when =
          batch.status === 'collecting' && formatShortTimestamp(batch.dispatchAfter ?? batch.due_at)
        return (
          <div
            key={batch.id}
            data-slot="webhook-batch-item"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-xs"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Globe aria-hidden="true" />
              <BatchStatus batch={batch} />
              <span className="font-medium tabular-nums text-foreground">
                {t('{{count, number}} requests', { count: batch.requestCount })}
              </span>
              {when && (
                <span className="tabular-nums text-muted-foreground">
                  {t('Scheduled {{time}}', { time: when })}
                </span>
              )}
            </div>
            {batch.failure && (
              <p className="text-destructive wrap-anywhere">
                {errorCodeMessage(batch.failure) ?? batch.failure}
              </p>
            )}
            {batch.status === 'collecting' && canManage && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="destructive"
                  disabled={op.isPending}
                  onClick={() => op.mutate({ kind: 'cancel', batchId: batch.id, version: item.version })}
                >
                  {t('Cancel batch')}
                </Button>
                <Button
                  variant="outline"
                  disabled={op.isPending}
                  onClick={() => op.mutate({ kind: 'flush', batchId: batch.id, version: item.version })}
                >
                  {t('Run now')}
                </Button>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

function OccurrenceRow(p: {
  occ: Occurrence
  currentAccountId: string
  open: OpenView
  openTask: (id: string) => void
}) {
  const { t } = useTranslation('planning')
  const { occ } = p
  const duration = formatOccurrenceDuration(occ.started_at, occ.finished_at)
  const receipt = occurrenceReceipt(occ.result, p.currentAccountId)
  const src = triggerLabel(occ.trigger)
  const meta = [
    src ?? '',
    duration ? t('Duration {{duration}}', { duration }) : '',
    occ.attempts > 1 ? t('{{count, number}} attempts', { count: occ.attempts }) : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div data-slot="automation-history-item" className="flex flex-col gap-1.5 px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-auto items-center gap-2">
          <OccurrenceStatusBadge status={occ.status} result={occ.result} />
          {receipt && (
            <Button
              variant="row"
              onClick={() => {
                if (receipt.view) void p.open(receipt.view)
                else p.openTask(receipt.taskId)
              }}
            >
              <span className="truncate">{receipt.title}</span>
              <ArrowUpRight aria-hidden="true" />
            </Button>
          )}
        </div>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {formatShortTimestamp(occ.started_at ?? occ.due_at)}
        </span>
      </div>
      {occ.result && 'text' in occ.result && (
        <p className="whitespace-pre-wrap wrap-anywhere text-foreground">{occ.result.text}</p>
      )}
      {meta && <p className="wrap-anywhere text-muted-foreground">{meta}</p>}
      {occ.error && (
        <p className="wrap-anywhere text-destructive">{errorCodeMessage(occ.error) ?? occ.error}</p>
      )}
    </div>
  )
}

export function AutomationRunsTab(p: {
  scope: string
  account: Account
  item: Schedule
  canViewBatches: boolean
  canManage: boolean
  open: OpenView
}) {
  const { t } = useTranslation('planning')
  const { scope, account, item, canViewBatches, canManage, open } = p
  const workspace = account.workspace.id
  const [, openTask] = usePlanningSelection('issue', 'home')
  const history = useQuery({
    queryKey: [scope, 'automationHistory', item.id],
    gcTime: 0,
    queryFn: ({ signal }) => api.automationHistory(item.id, workspace, signal),
    retry: false,
  })
  const occurrences = history.isSuccess ? history.data.occurrences : []
  const succeeded = occurrences.filter((o) => o.status === 'succeeded').length
  const running = occurrences.filter((o) => o.status === 'running' || o.status === 'pending').length
  const failed = occurrences.filter((o) => o.status === 'failed').length
  const metrics = [
    [t('Total'), occurrences.length],
    [t('Succeeded'), succeeded],
    [t('Running'), running],
    [t('Failed', { ns: 'shell' }), failed],
  ] as const
  const refreshLabel = t('Refresh history')

  return (
    <div className="flex flex-col gap-6">
      {history.isSuccess && (
        <div data-slot="automation-runs-summary" className="flex flex-wrap gap-3">
          {metrics.map(([label, value]) => (
            <div
              key={label}
              className="flex min-w-28 flex-1 flex-col gap-1 rounded-xl border bg-card px-4 py-2"
            >
              <span className="text-xs text-muted-foreground">{label}</span>
              <span className="text-2xl font-semibold tabular-nums text-foreground">{value}</span>
            </div>
          ))}
        </div>
      )}

      {item.definition.webhook && canViewBatches && (
        <PendingBatchesSection scope={scope} workspace={workspace} item={item} canManage={canManage} />
      )}

      <section data-slot="automation-history" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">{t('Recent executions')}</h2>
            {history.isSuccess && (
              <span className="text-xs text-muted-foreground">
                {t('{{count, number}} items', { count: occurrences.length })}
              </span>
            )}
          </div>
          <Button
            variant="icon"
            aria-label={refreshLabel}
            title={refreshLabel}
            disabled={history.isFetching}
            onClick={() => void history.refetch()}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
        <Notice error={history.error} retry={history.refetch} />
        {history.isPending && (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Loading history…')}
          </p>
        )}
        {history.isSuccess && !occurrences.length && (
          <p className="text-xs text-muted-foreground">{t('No executions yet')}</p>
        )}
        {occurrences.length > 0 && (
          <div className="flex flex-col divide-y rounded-xl border bg-card">
            {occurrences.map((occ) => (
              <OccurrenceRow
                key={occ.id}
                occ={occ}
                currentAccountId={account.currentAccountId}
                open={open}
                openTask={openTask}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
