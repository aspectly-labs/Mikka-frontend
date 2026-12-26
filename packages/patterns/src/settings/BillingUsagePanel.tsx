import { useState } from 'react'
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
import { Block, CardList, Row, StatCard, useAction } from './shared'

const planLabel = (p: string) => (p === 'enterprise' ? 'Enterprise' : p === 'pro' ? 'Pro' : 'Free')
const usd = (pts: number) => '$' + (pts / 100).toFixed(2)
const dur = (sec: number) => (sec < 60 ? sec + ' 秒' : Math.round(sec / 60) + ' 分钟')
const txLabel = (t: string) =>
  t === 'subscription' ? '套餐额度' : t === 'topup' ? '额度充值' : t === 'refund' ? '退款' : '验证额度'

const ACCOUNT_KIND_LABELS: Record<ExecutionAccountKind, string> = {
  api_key: 'API 密钥',
  subscription: '模型订阅',
  native_login: '原生登录',
  local_device: '本地设备',
  e2b: 'E2B 云端沙箱',
  cloudflare_sponsored: 'Cloudflare 托管环境',
}

function recentMonths() {
  const now = new Date()
  return [0, 1, 2].map((o) => {
    const id = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - o, 1)).toISOString().slice(0, 7)
    return { id, label: id }
  })
}

function renderBillingSummary(bill: BillingView, cred: CreditBilling) {
  const planSummary =
    bill.entitlementPlan === 'free'
      ? 'Free'
      : planLabel(bill.entitlementPlan) + (bill.live ? ' · 生效中' : ' · 未续费')
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <StatCard
        label="当前方案"
        value={planSummary}
        sub={
          '活跃成员 ' +
          bill.members +
          ' 人' +
          (bill.currentPeriodEnd ? ' · 周期截止 ' + bill.currentPeriodEnd.slice(0, 10) : '')
        }
      />
      <StatCard
        label="可用额度余额"
        value={usd(cred.balancePoints)}
        sub={
          '套餐余量 ' +
          usd(bill.planPoints ?? 0) +
          (bill.planPointsLimit ? ' / ' + usd(bill.planPointsLimit) : '') +
          ' · 充值余额 ' +
          usd(bill.purchasedPoints)
        }
      />
    </div>
  )
}

function renderMonthlyUsage(
  month: string,
  months: { id: string; label: string }[],
  onMonthChange: (next: string) => void,
  usage: UseQueryResult<WorkspaceUsage>,
  denied: boolean,
) {
  const use = usage.isSuccess && (!denied || usage.data.scope === 'own') ? usage.data : undefined
  return (
    <Block
      title={use?.scope === 'own' ? '个人用量明细' : '月度用量明细'}
      action={
        <Picker label="用量月份" value={month} items={months} change={onMonthChange}>
          <span>{month}</span>
          <ChevronDown />
        </Picker>
      }
    >
      <Notice error={usage.error} retry={usage.refetch} />
      {usage.isPending && <p role="status">正在加载用量明细…</p>}
      {use && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard label="本月线程数" value={use.totals.threads} />
            <StatCard label="累计运行时长" value={dur(use.totals.seconds)} />
          </div>
          {use.bots.length > 0 && (
            <Block title="按 Bot 统计">
              <CardList>
                {use.bots.map((r) => (
                  <Row key={r.id} title={r.name}>
                    <span className="text-xs text-muted-foreground">
                      {r.threads} 条线程 · {dur(r.seconds)}
                    </span>
                  </Row>
                ))}
              </CardList>
            </Block>
          )}
          {use.executionAccounts && use.executionAccounts.length > 0 && (
            <Block title="模型与运行时归属">
              <CardList>
                {use.executionAccounts.map((a) => (
                  <Row
                    key={a.id}
                    title={(a.lane === 'model' ? '模型' : '运行时') + ' · ' + ACCOUNT_KIND_LABELS[a.kind]}
                    meta={a.ownerName}
                  >
                    <span className="text-xs text-muted-foreground">
                      {a.runs} 次执行 · {dur(a.seconds)}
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

function renderCreditTransactions(transactions: CreditBilling['transactions']) {
  if (!transactions.length) return null
  return (
    <Block title="近期额度记录">
      <CardList>
        {transactions.map((tx) => (
          <Row key={tx.id} title={txLabel(tx.type)}>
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
    <Block title="订阅与充值">
      {!bill.live && !plans.length && <p>暂无可订阅的方案。</p>}
      <CardList>
        {plans.map((plan) => {
          const { stripePriceId, name, seatModel, amountCents, includedCreditCents } = plan
          const offer = prices.activeOffer
          const unit = seatModel === 'per_seat' ? '每席位' : '每工作区'
          const rate = `${unit}每月 ${usd(amountCents)}，含 ${usd(includedCreditCents)} 额度`
          const intro =
            offer?.planId === plan.id && Date.parse(offer.endsAt) > Date.now()
              ? ` · 首${offer.introInterval === 'week' ? '周' : '月'} ${usd(offer.introAmountCents)}，含 ${usd(offer.introCreditCents)} 额度`
              : ''
          return (
            stripePriceId && (
              <Row key={stripePriceId} title={name} meta={rate + intro}>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => select({ action: 'checkout', priceId: stripePriceId })}
                >
                  订阅 {name}
                </Button>
              </Row>
            )
          )
        })}
        {amounts.length > 0 && (
          <Row title="充值额度" meta="充值额度自购买起 12 个月内有效">
            {amounts.map((amount) => (
              <Button
                key={amount}
                variant="outline"
                disabled={busy}
                onClick={() => select({ action: 'topup', amount })}
              >
                充值 USD {amount}
              </Button>
            ))}
          </Row>
        )}
      </CardList>
      <p className="text-xs text-muted-foreground">价格以美元计，实际席位、优惠及税费以结算页面为准。</p>
    </Block>
  )
}

export function BillingUsagePanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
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
        <Row title="按成本透明计费" meta="套餐包含等值可用额度，模型与云端机器均按官方原价结算">
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              await Promise.all([billing.refetch(), usage.refetch(), purchase && catalog.refetch()])
              payment.reset()
            }}
          >
            刷新账单
          </Button>
          {manage && bill.hasCustomer && (
            <Button variant="outline" disabled={busy} onClick={() => payment.mutate({ action: 'portal' })}>
              管理账单与发票
            </Button>
          )}
        </Row>
      </CardList>

      {denied && <p>账单管理仅限工作区管理员查看</p>}
      <Notice error={!denied && errors.find(Boolean)} />
      {billing.isPending && <p role="status">正在加载账单与余额…</p>}
      {account && renderBillingSummary(account.billing, account.credits)}
      {bill &&
        (!bill.configured ? (
          <p>当前服务器未启用付款。</p>
        ) : !manage ? (
          <p>当前账单为只读。</p>
        ) : !purchase ? (
          <p>请前往组织的付款工作区订阅或充值。</p>
        ) : null)}
      {prices && bill && renderOffers(bill, prices, busy, payment.mutate)}
      {payment.data && showLink && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>链接已生成</span>
          <a href={payment.data.url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            {portal ? '打开账单门户' : '前往结算'}
          </a>
        </div>
      )}
      {renderMonthlyUsage(month, months, setMonth, usage, denied)}
      {account && renderCreditTransactions(account.credits.transactions)}
    </section>
  )
}
