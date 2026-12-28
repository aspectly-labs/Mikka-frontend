import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type BillingView,
  type CreditBilling,
  type ExecutionAccountKind,
  type WorkspaceUsage,
} from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Row, StatCard, useAction, type SettingsT } from './shared'

const planLabel = (p: string) => (p === 'enterprise' ? 'Enterprise' : p === 'pro' ? 'Pro' : 'Free')
const usd = (pts: number) => '$' + (pts / 100).toFixed(2)
const dur = (sec: number, t: SettingsT) =>
  sec < 60
    ? t('{{count, number}}s', { count: sec })
    : t('{{count, number}} min', { count: Math.round(sec / 60) })
const txLabel = (kind: string, t: SettingsT) =>
  kind === 'subscription'
    ? t('Plan credits')
    : kind === 'topup'
      ? t('Credit top-up')
      : kind === 'refund'
        ? t('Refund')
        : t('Verification credit')

const ACCOUNT_KIND_KEYS = {
  api_key: 'API key',
  subscription: 'Model subscription',
  native_login: 'Native sign-in',
  local_device: 'Local device',
  e2b: 'E2B cloud sandbox',
  cloudflare_sponsored: 'Cloudflare hosted',
} as const satisfies Record<ExecutionAccountKind, string>

function recentMonths() {
  const now = new Date()
  return [0, 1, 2].map((o) => {
    const id = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - o, 1)).toISOString().slice(0, 7)
    return { id, label: id }
  })
}

function renderBillingSummary(t: SettingsT, bill: BillingView, cred: CreditBilling) {
  const planSummary =
    bill.entitlementPlan === 'free'
      ? 'Free'
      : t(bill.live ? '{{plan}} · Active' : '{{plan}} · Not renewing', {
          plan: planLabel(bill.entitlementPlan),
        })
  const planAmount =
    usd(bill.planPoints ?? 0) + (bill.planPointsLimit ? ' / ' + usd(bill.planPointsLimit) : '')
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <StatCard
        label={t('Current plan')}
        value={planSummary}
        sub={
          t('{{count, number}} active members', { count: bill.members }) +
          (bill.currentPeriodEnd
            ? ' · ' + t('Ends {{date}}', { date: bill.currentPeriodEnd.slice(0, 10) })
            : '')
        }
      />
      <StatCard
        label={t('Available credits')}
        value={usd(cred.balancePoints)}
        sub={
          t('Plan {{amount}}', { amount: planAmount }) +
          ' · ' +
          t('Top-up {{amount}}', { amount: usd(bill.purchasedPoints) })
        }
      />
    </div>
  )
}

function renderMonthlyUsage(
  t: SettingsT,
  month: string,
  months: { id: string; label: string }[],
  onMonthChange: (next: string) => void,
  usage: UseQueryResult<WorkspaceUsage>,
  denied: boolean,
) {
  const use = usage.isSuccess && (!denied || usage.data.scope === 'own') ? usage.data : undefined
  return (
    <Block
      title={use?.scope === 'own' ? t('Personal usage') : t('Monthly usage')}
      action={
        <Picker label={t('Usage month')} value={month} items={months} change={onMonthChange}>
          <span>{month}</span>
          <ChevronDown />
        </Picker>
      }
    >
      <Notice error={usage.error} retry={usage.refetch} />
      {usage.isPending && <p role="status">{t('Loading usage…')}</p>}
      {use && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard label={t('Threads this month')} value={use.totals.threads} />
            <StatCard label={t('Total runtime')} value={dur(use.totals.seconds, t)} />
          </div>
          {use.bots.length > 0 && (
            <Block title={t('By Bot')}>
              <CardList>
                {use.bots.map((r) => (
                  <Row key={r.id} title={r.name}>
                    <span className="text-xs text-muted-foreground">
                      {t('{{count, number}} threads', { count: r.threads })} · {dur(r.seconds, t)}
                    </span>
                  </Row>
                ))}
              </CardList>
            </Block>
          )}
          {use.executionAccounts && use.executionAccounts.length > 0 && (
            <Block title={t('Model and runtime attribution')}>
              <CardList>
                {use.executionAccounts.map((a) => (
                  <Row
                    key={a.id}
                    title={
                      (a.lane === 'model' ? t('Model') : t('Runtime')) + ' · ' + t(ACCOUNT_KIND_KEYS[a.kind])
                    }
                    meta={a.ownerName}
                  >
                    <span className="text-xs text-muted-foreground">
                      {t('{{count, number}} executions', { count: a.runs })} · {dur(a.seconds, t)}
                    </span>
                  </Row>
                ))}
              </CardList>
            </Block>
          )}
        </>
      )}
    </Block>
  )
}

function renderCreditTransactions(t: SettingsT, transactions: CreditBilling['transactions']) {
  if (!transactions.length) return null
  return (
    <Block title={t('Recent credit activity')}>
      <CardList>
        {transactions.map((tx) => (
          <Row key={tx.id} title={txLabel(tx.type, t)}>
            <span className="text-xs text-muted-foreground">
              {tx.date.slice(0, 10)} · {usd(tx.points)}
            </span>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

type BillingOperation = Parameters<typeof api.billingSession>[1]

function renderOffers(
  t: SettingsT,
  bill: BillingView,
  prices: Awaited<ReturnType<typeof api.billingCatalog>>,
  busy: boolean,
  select: (value: BillingOperation) => void,
) {
  const plans =
    !bill.live && bill.resourceCheckoutAvailable
      ? prices.plans.filter((p) => p.active && p.stripePriceId)
      : []
  const amounts = prices.creditConversion.topUpAmountsUsd
  return (
    <Block title={t('Plans and top-ups')}>
      {!bill.live && !plans.length && <p>{t('No plans available.')}</p>}
      <CardList>
        {plans.map((plan) => {
          const { stripePriceId, name, seatModel, amountCents, includedCreditCents } = plan
          const offer = prices.activeOffer
          const rate = t(
            seatModel === 'per_seat'
              ? '{{amount}}/seat/month, includes {{credit}} credit'
              : '{{amount}}/workspace/month, includes {{credit}} credit',
            { amount: usd(amountCents), credit: usd(includedCreditCents) },
          )
          const intro =
            offer?.planId === plan.id && Date.parse(offer.endsAt) > Date.now()
              ? ' · ' +
                t(
                  offer.introInterval === 'week'
                    ? 'First week {{amount}}, includes {{credit}} credit'
                    : 'First month {{amount}}, includes {{credit}} credit',
                  { amount: usd(offer.introAmountCents), credit: usd(offer.introCreditCents) },
                )
              : ''
          return (
            stripePriceId && (
              <Row key={stripePriceId} title={name} meta={rate + intro}>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => select({ action: 'checkout', priceId: stripePriceId })}
                >
                  {t('Subscribe to {{name}}', { name })}
                </Button>
              </Row>
            )
          )
        })}
        {amounts.length > 0 && (
          <Row title={t('Top up credits')} meta={t('Top-ups expire after 12 months')}>
            {amounts.map((amount) => (
              <Button
                key={amount}
                variant="outline"
                disabled={busy}
                onClick={() => select({ action: 'topup', amount })}
              >
                {t('Add USD {{amount}}', { amount })}
              </Button>
            ))}
          </Row>
        )}
      </CardList>
      <p className="text-xs text-muted-foreground">{t('Prices in USD. Final total shown at checkout.')}</p>
    </Block>
  )
}

export function BillingUsagePanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('settings')
  const months = recentMonths()
  const [month, setMonth] = useState(months[0].id)

  const billing = useQuery({
    queryKey: [scope, 'billing'],
    gcTime: 0,
    queryFn: ({ signal }) => api.billing(workspaceId, signal),
    retry: false,
  })
  const usage = useQuery({
    queryKey: [scope, 'usage', month],
    gcTime: 0,
    queryFn: ({ signal }) => api.usage(workspaceId, month, signal),
  })
  const payment = useAction(
    (operation: BillingOperation) => JSON.stringify(operation),
    (operation, key) => api.billingSession(workspaceId, operation, key),
  )
  const view = billing.isSuccess ? billing.data : undefined
  const purchase = view?.billing.configured && view.canManagePayments && view.canPurchasePlatform
  const catalog = useQuery({
    queryKey: [scope, 'billing', 'catalog'],
    queryFn: ({ signal }) => api.billingCatalog(workspaceId, signal),
    enabled: Boolean(purchase),
    gcTime: 0,
    retry: false,
  })
  const errors = [billing.error, payment.error, purchase && catalog.error]
  const denied = [...errors, usage.error].some(
    (error) => error instanceof ApiError && (error.status === 401 || error.status === 403),
  )
  const account = denied ? undefined : view
  const bill = account?.billing
  const manage = bill?.configured && account?.canManagePayments
  const prices = purchase && catalog.isSuccess && catalog.data.configured ? catalog.data : undefined
  const portal = payment.variables?.action === 'portal'
  const showLink = portal
    ? manage && bill.hasCustomer
    : prices &&
      bill &&
      (payment.variables?.action === 'topup' || (!bill.live && bill.resourceCheckoutAvailable))
  const busy = payment.isPending || billing.isFetching || catalog.isFetching || usage.isFetching

  return (
    <section className="flex flex-col gap-6">
      <CardList>
        <Row
          title={t('Pass-through pricing')}
          meta={t('1:1 plan credits. Models and machines billed at list price.')}
        >
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              await Promise.all([billing.refetch(), usage.refetch(), purchase && catalog.refetch()])
              payment.reset()
            }}
          >
            {t('Refresh billing')}
          </Button>
          {manage && bill.hasCustomer && (
            <Button variant="outline" disabled={busy} onClick={() => payment.mutate({ action: 'portal' })}>
              {t('Manage billing and invoices')}
            </Button>
          )}
        </Row>
      </CardList>

      {denied && <p>{t('Billing requires workspace admin access')}</p>}
      <Notice error={!denied && errors.find(Boolean)} />
      {billing.isPending && <p role="status">{t('Loading billing and balance…')}</p>}
      {account && renderBillingSummary(t, account.billing, account.credits)}
      {bill &&
        (!bill.configured ? (
          <p>{t('Billing is disabled on this server.')}</p>
        ) : !manage ? (
          <p>{t('Billing is read-only.')}</p>
        ) : !purchase ? (
          <p>{t('Manage billing in your organization billing workspace.')}</p>
        ) : null)}
      {prices && bill && renderOffers(t, bill, prices, busy, payment.mutate)}
      {payment.data && showLink && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>{t('Link ready')}</span>
          <a href={payment.data.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {portal ? t('Open billing portal') : t('Continue to checkout')}
          </a>
        </div>
      )}
      {renderMonthlyUsage(t, month, months, setMonth, usage, denied)}
      {account && renderCreditTransactions(t, account.credits.transactions)}
    </section>
  )
}
