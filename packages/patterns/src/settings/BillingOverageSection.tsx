import { useId, useState } from 'react'
import { api, type CreditBilling, type OveragePolicy } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ShieldCheck } from 'lucide-react'
import { Notice } from '../controls'
import { formatUsdCents } from './billingMath'
import { Block, IconTile, StatusPill, useAction, type SettingsT } from './shared'

const txLabel = (kind: string, t: SettingsT) =>
  kind === 'subscription'
    ? t('Plan credits')
    : kind === 'topup'
      ? t('Credit top-up')
      : kind === 'refund'
        ? t('Refund')
        : t('Verification credit')

export function parseUsdCapPoints(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\$/, '')
  if (!cleaned || !/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null
  const points = Math.round(Number(cleaned) * 100)
  return Number.isSafeInteger(points) && points > 0 && points <= 100_000_000 ? points : null
}

type OverageAction = 'save' | 'enable' | 'disable'

export function overageUpdate(
  current: Pick<OveragePolicy, 'enabled' | 'revision' | 'monthlyCapPoints'>,
  draft: string,
  action: OverageAction,
) {
  const expectedRevision = current.revision
  if (action === 'disable')
    return { enabled: false, monthlyCapPoints: current.monthlyCapPoints, expectedRevision }
  const monthlyCapPoints = parseUsdCapPoints(draft)
  if (monthlyCapPoints === null) return null
  return { enabled: action === 'enable' || current.enabled, monthlyCapPoints, expectedRevision }
}

export function BillingOverageCard({
  t,
  scope,
  workspaceId,
  overage,
  canEdit,
  disabled,
}: {
  t: SettingsT
  scope: string
  workspaceId: string
  overage: OveragePolicy
  canEdit: boolean
  disabled: boolean
}) {
  const errorId = useId()
  const defaultDraft =
    overage.monthlyCapPoints !== null && overage.monthlyCapPoints > 0
      ? (overage.monthlyCapPoints / 100).toFixed(2)
      : '20.00'
  const [draftState, setDraftState] = useState<{ rev: number; value: string } | null>(null)
  const capDraft = draftState?.rev === overage.revision ? draftState.value : defaultDraft
  const [validationError, setValidationError] = useState('')

  const save = useAction(
    (input: { enabled: boolean; monthlyCapPoints: number | null; expectedRevision: number }) =>
      'overage:' + JSON.stringify(input),
    (policy, key) => api.saveBillingOverage(workspaceId, policy, key),
    [[scope, 'billing']],
    () => {
      setValidationError('')
      setDraftState(null)
    },
  )

  const submitCap = (action: OverageAction) => {
    if (!canEdit || disabled || save.isPending) return
    const policy = overageUpdate(overage, capDraft, action)
    if (!policy) {
      setValidationError(t('Enter a monthly overage cap above $0.'))
      return
    }
    setValidationError('')
    save.mutate(policy)
  }

  return (
    <div data-slot="overage-card" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <IconTile tone={overage.enabled ? 'attention' : 'neutral'}>
            <ShieldCheck />
          </IconTile>
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-medium">{t('Overage protection')}</h2>
              <StatusPill tone={overage.enabled ? 'attention' : 'neutral'} dot>
                {overage.enabled && overage.monthlyCapPoints !== null
                  ? t('Overage on · Cap {{cap}}', { cap: formatUsdCents(overage.monthlyCapPoints) })
                  : t('Overage off')}
              </StatusPill>
            </div>
            <p className="text-xs text-muted-foreground">
              {overage.enabled && overage.remainingOveragePoints !== null
                ? t('{{spent}} overage used · {{remaining}} left', {
                    spent: formatUsdCents(overage.spentOveragePoints),
                    remaining: formatUsdCents(overage.remainingOveragePoints),
                  })
                : t('Saving a cap leaves overage off until you enable it.')}
            </p>
          </div>
        </div>
        {canEdit && (
          <Button
            variant="outline"
            disabled={disabled || save.isPending}
            onClick={() => submitCap(overage.enabled ? 'disable' : 'enable')}
          >
            {overage.enabled ? t('Disable overage') : t('Enable overage')}
          </Button>
        )}
      </div>

      {canEdit && (
        <OverageCapForm
          t={t}
          capDraft={capDraft}
          errorId={validationError ? errorId : undefined}
          disabled={disabled || save.isPending}
          onChange={(next) => {
            setDraftState({ rev: overage.revision, value: next })
            setValidationError('')
          }}
          onSubmit={() => submitCap('save')}
        />
      )}
      {validationError && (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {validationError}
        </p>
      )}
      <Notice error={save.error} />
    </div>
  )
}

function OverageCapForm({
  t,
  capDraft,
  errorId,
  disabled,
  onChange,
  onSubmit,
}: {
  t: SettingsT
  capDraft: string
  errorId?: string
  disabled: boolean
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  return (
    <form
      className="flex flex-wrap items-end gap-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <label className="grid flex-1 gap-1 text-xs font-medium min-w-44">
        {t('Monthly overage cap (USD)')}
        <Input
          name="monthlyCapUsd"
          disabled={disabled}
          maxLength={12}
          placeholder="20.00"
          aria-describedby={errorId}
          value={capDraft}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </label>
      <Button type="submit" variant="outline" disabled={disabled}>
        {t('Save cap')}
      </Button>
    </form>
  )
}

export function CreditLedgerTable({
  t,
  transactions,
}: {
  t: SettingsT
  transactions: CreditBilling['transactions']
}) {
  if (!transactions.length) return null
  return (
    <Block title={t('Recent credit activity')}>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b bg-muted/50 text-muted-foreground">
              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {t('Date')}
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {t('Activity')}
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {t('Amount')}
              </th>
              <th scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                {t('Status')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {transactions.map((tx) => (
              <tr key={tx.id}>
                <td className="px-3 py-2.5 tabular-nums text-muted-foreground">{tx.date.slice(0, 10)}</td>
                <td className="px-3 py-2.5 font-medium text-foreground">{txLabel(tx.type, t)}</td>
                <td className="px-3 py-2.5 font-medium tabular-nums text-foreground">
                  {formatUsdCents(tx.points)}
                </td>
                <td className="px-3 py-2.5">
                  <StatusPill tone="success">{t('Succeeded')}</StatusPill>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Block>
  )
}
