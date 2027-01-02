import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type BillingUsageSummary,
  type BillingView,
  type CreditBilling,
  type ExecutionAccountKind,
  type WorkspaceUsage,
} from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { AlertTriangle, ChevronDown } from 'lucide-react'
import { Notice } from '../controls'
import { BillingOverageCard, CreditLedgerTable } from './BillingOverageSection'
import {
  buildBotUsageRows,
  buildSpendCurveModel,
  buildUsageBreakdown,
  formatUsdCents,
  type SpendCurveModel,
} from './billingMath'
import { BotUsageList, UsageBreakdownBar } from './BillingBreakdownCards'
import { BillingSpendExplorer } from './BillingUsageChart'
import {
  Block,
  CardList,
  Row,
  SettingsSkeleton,
  StatCard,
  StatusPill,
  useAction,
  type SettingsT,
} from './shared'

const planLabel = (p: string) => (p === 'enterprise' ? 'Enterprise' : p === 'pro' ? 'Pro' : 'Free')
const dur = (sec: number, t: SettingsT) =>
  sec < 60
    ? t('{{count, number}}s', { count: sec })
    : t('{{count, number}} min', { count: Math.round(sec / 60) })

const ACCOUNT_KIND_KEYS = {
  api_key: 'API key',
  subscription: 'Connected subscription',
  native_login: 'Native sign-in',
  local_device: 'Local device',
  e2b: 'E2B cloud sandbox',
  cloudflare_sponsored: 'Cloudflare hosted',
} as const satisfies Record<ExecutionAccountKind, string>

export function formatAttributionTitle(
  account: Pick<NonNullable<WorkspaceUsage['executionAccounts']>[number], 'lane' | 'kind'>,
  t: SettingsT,
) {
  if (account.lane === 'model' && account.kind === 'subscription') return t('Connected subscription')
  return (account.lane === 'model' ? t('Model') : t('Runtime')) + ' · ' + t(ACCOUNT_KIND_KEYS[account.kind])
}

function recentMonths() {
  const now = new Date()
  return [0, 1, 2].map((o) => {
    const id = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - o, 1)).toISOString().slice(0, 7)
    return { id, label: id }
  })
}

export function formatSpendStatusText(curve: SpendCurveModel, t: SettingsT) {
  if (curve.tone === 'over' && curve.effectiveCapPoints !== null) {
    return t('Monthly cap {{cap}} reached', { cap: formatUsdCents(curve.effectiveCapPoints) })
  }
  if (curve.tone === 'attention' && curve.effectiveCapPoints !== null) {
    return t('Projected {{projected}} — approaching {{cap}} cap', {
      projected: formatUsdCents(curve.projectedMonthEndPoints),
      cap: formatUsdCents(curve.effectiveCapPoints),
    })
  }
  if (curve.spentPoints === 0) return t('No credit spend recorded yet this month')
  return t('On track for {{projected}} by month end', {
    projected: formatUsdCents(curve.projectedMonthEndPoints),
  })
}

function BillingOverviewHero({
  t,
  locale,
  bill,
  cred,
  billingUsage,
  month,
}: {
  t: SettingsT
  locale: string
  bill: BillingView
  cred: CreditBilling
  billingUsage: BillingUsageSummary | undefined
  month: string
}) {
  const headingId = useId()
  const curve = buildSpendCurveModel({ billing: bill, billingUsage, month })
  const planSummary =
    bill.entitlementPlan === 'free'
      ? 'Free'
      : t(bill.live ? '{{plan}} · Active' : '{{plan}} · Not renewing', {
          plan: planLabel(bill.entitlementPlan),
        })
  const planTone = bill.entitlementPlan === 'free' ? 'neutral' : bill.live ? 'success' : 'attention'
  const planAmount =
    formatUsdCents(bill.planPoints ?? 0) +
    (bill.planPointsLimit ? ' / ' + formatUsdCents(bill.planPointsLimit) : '')
  const includedPercent =
    curve.planLimitPoints > 0 ? Math.round((curve.spentPoints / curve.planLimitPoints) * 100) : null
  const heroMetaParts = [
    bill.currentPeriodEnd ? t('Ends {{date}}', { date: bill.currentPeriodEnd.slice(0, 10) }) : '',
    bill.overage?.enabled && bill.overage.monthlyCapPoints !== null
      ? t('Overage on · Cap {{cap}}', { cap: formatUsdCents(bill.overage.monthlyCapPoints) })
      : '',
  ].filter(Boolean)

  return (
    <section
      data-slot="billing-hero"
      data-tone={curve.tone}
      aria-labelledby={headingId}
      className="tone-border flex flex-col overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-col gap-4 p-5 pb-4">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id={headingId} className="text-xs font-medium text-muted-foreground">
              {t('Spent this month')}
            </h2>
            <StatusPill tone={planTone} dot>
              {planSummary}
            </StatusPill>
          </div>
          <p className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="text-3xl font-medium tracking-tight tabular-nums text-foreground">
              {formatUsdCents(curve.spentPoints)}
            </span>
            {curve.planLimitPoints > 0 && includedPercent !== null && (
              <span className="text-sm tabular-nums text-muted-foreground">
                {t('of {{limit}} included credit · {{percent}}%', {
                  limit: formatUsdCents(curve.planLimitPoints),
                  percent: includedPercent,
                })}
              </span>
            )}
          </p>
          <p
            data-tone={curve.tone === 'calm' ? undefined : curve.tone}
            className="billing-status tone-text flex items-center gap-1.5 text-xs text-muted-foreground"
          >
            {curve.tone !== 'calm' && <AlertTriangle aria-hidden="true" />}
            <span>{formatSpendStatusText(curve, t)}</span>
          </p>
        </div>

        <BillingSpendExplorer model={curve} t={t} locale={locale} />
      </div>

      <dl data-slot="billing-stats-strip" className="grid grid-cols-2 border-t sm:grid-cols-4">
        <div className="flex min-w-0 flex-col gap-0.5 px-4 py-3">
          <dt className="truncate text-xs text-muted-foreground">{t('Available credits')}</dt>
          <dd className="truncate text-sm font-medium tabular-nums text-foreground">
            {formatUsdCents(cred.balancePoints)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-l px-4 py-3">
          <dt className="truncate text-xs text-muted-foreground">{t('Plan left')}</dt>
          <dd className="truncate text-sm font-medium tabular-nums text-foreground">{planAmount}</dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-t px-4 py-3 sm:border-t-0 sm:border-l">
          <dt className="truncate text-xs text-muted-foreground">{t('Top-up credits')}</dt>
          <dd className="truncate text-sm font-medium tabular-nums text-foreground">
            {formatUsdCents(bill.purchasedPoints)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 border-t border-l px-4 py-3 sm:border-t-0">
          <dt className="truncate text-xs text-muted-foreground">{t('Active members')}</dt>
          <dd className="truncate text-sm font-medium tabular-nums text-foreground">{bill.members}</dd>
        </div>
      </dl>

      {heroMetaParts.length > 0 && (
        <p className="border-t bg-muted/30 px-5 py-2 text-xs text-muted-foreground">
          {heroMetaParts.join(' · ')}
        </p>
      )}
    </section>
  )
}

function renderMonthlyUsage(
  t: SettingsT,
  month: string,
  months: { id: string; label: string }[],
  onMonthChange: (next: string) => void,
  usage: UseQueryResult<WorkspaceUsage>,
  billingUsage: BillingUsageSummary | undefined,
  denied: boolean,
) {
  const use = usage.isSuccess && (!denied || usage.data.scope === 'own') ? usage.data : undefined
  const breakdown = use
    ? buildUsageBreakdown({ billingUsage: denied ? undefined : billingUsage, workspaceUsage: use })
    : null
  const botRows = use ? buildBotUsageRows(use.bots) : []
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
      {usage.isPending && <SettingsSkeleton label={t('Loading monthly usage')} variant="rows" count={2} />}
      {use && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard label={t('Threads this month')} value={use.totals.threads} />
            <StatCard label={t('Total runtime')} value={dur(use.totals.seconds, t)} />
          </div>
          {breakdown && <UsageBreakdownBar breakdown={breakdown} t={t} />}
          {botRows.length > 0 && (
            <Block title={t('By Bot')}>
              <BotUsageList rows={botRows} t={t} />
            </Block>
          )}
          {use.executionAccounts && use.executionAccounts.length > 0 && (
            <Block title={t('Model and runtime attribution')}>
              <CardList>
                {use.executionAccounts.map((a) => (
                  <Row key={a.id} title={formatAttributionTitle(a, t)} meta={a.ownerName}>
                    <span className="text-xs tabular-nums text-muted-foreground">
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
            { amount: formatUsdCents(amountCents), credit: formatUsdCents(includedCreditCents) },
          )
          const intro =
            offer?.planId === plan.id && Date.parse(offer.endsAt) > Date.now()
              ? ' · ' +
                t(
                  offer.introInterval === 'week'
                    ? 'First week {{amount}}, includes {{credit}} credit'
                    : 'First month {{amount}}, includes {{credit}} credit',
                  {
                    amount: formatUsdCents(offer.introAmountCents),
                    credit: formatUsdCents(offer.introCreditCents),
                  },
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
  const { t, i18n } = useTranslation('settings')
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
          meta={t('1:1 plan credits. List prices apply to billable model and cloud machine usage.')}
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
      {billing.isPending && <SettingsSkeleton label={t('Loading billing overview')} variant="hero" />}
      {account && (
        <BillingOverviewHero
          t={t}
          locale={i18n.language}
          bill={account.billing}
          cred={account.credits}
          billingUsage={account.usage}
          month={account.usage?.month ?? months[0].id}
        />
      )}
      {bill &&
        (!bill.configured ? (
          <p>{t('Billing is disabled on this server.')}</p>
        ) : !manage ? (
          <p>{t('Billing is read-only.')}</p>
        ) : !purchase ? (
          <p>{t('Manage billing in your organization billing workspace.')}</p>
        ) : null)}
      {account && bill?.configured && bill.overage && (
        <BillingOverageCard
          t={t}
          scope={scope}
          workspaceId={workspaceId}
          overage={bill.overage}
          canEdit={Boolean(account.canManageRecharge)}
          disabled={busy}
        />
      )}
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
      {renderMonthlyUsage(t, month, months, setMonth, usage, account?.usage, denied)}
      {account && <CreditLedgerTable t={t} transactions={account.credits.transactions} />}
    </section>
  )
}
