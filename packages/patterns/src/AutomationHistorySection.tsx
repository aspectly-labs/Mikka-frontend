import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { api, type Account } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { Notice, type OpenView } from './controls'
import { OccurrenceStatusBadge } from './PlanningBadges'
import { formatOccurrenceDuration, formatShortTimestamp, occurrenceReceipt } from './schedule'

export function AutomationHistorySection({
  scope,
  account,
  scheduleId,
  open,
}: {
  scope: string
  account: Account
  scheduleId: string
  open: OpenView
}) {
  const { t } = useTranslation('planning')
  const workspace = account.workspace.id
  const history = useQuery({
    queryKey: [scope, 'automationHistory', scheduleId],
    gcTime: 0,
    queryFn: ({ signal }) => api.automationHistory(scheduleId, workspace, signal),
    retry: false,
  })
  const occurrences = history.isSuccess ? history.data.occurrences : []
  const refreshLabel = t('Refresh history')
  return (
    <div data-slot="automation-history" className="flex flex-col gap-2 border-t pt-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-xs font-semibold text-muted-foreground">{t('Execution history')}</h3>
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
      {occurrences.map((occ) => {
        const duration = formatOccurrenceDuration(occ.started_at, occ.finished_at)
        const receipt = occurrenceReceipt(occ.result, account.currentAccountId)
        const view = receipt?.view
        const meta = [
          duration ? t('Duration {{duration}}', { duration }) : '',
          occ.attempts > 1 ? t('{{count, number}} attempts', { count: occ.attempts }) : '',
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
              <OccurrenceStatusBadge status={occ.status} result={occ.result} />
              <span className="tabular-nums text-muted-foreground">
                {formatShortTimestamp(occ.started_at ?? occ.due_at)}
              </span>
            </div>
            {meta && <p className="text-muted-foreground">{meta}</p>}
            {receipt && view ? (
              <Button variant="row" onClick={() => void open(view)}>
                <span className="truncate">{receipt.title}</span>
                <ArrowUpRight aria-hidden="true" />
              </Button>
            ) : (
              receipt && <p className="text-foreground">{receipt.title}</p>
            )}
            {occ.error && <p className="text-destructive">{occ.error}</p>}
          </div>
        )
      })}
    </div>
  )
}
