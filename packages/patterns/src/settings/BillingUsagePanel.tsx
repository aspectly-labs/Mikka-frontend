import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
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

function renderBillingSummary(bill: BillingView, cred: CreditBilling | undefined) {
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
        value={usd(cred?.balancePoints ?? (bill.planPoints ?? 0) + bill.purchasedPoints)}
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
  usage: { data: WorkspaceUsage | undefined; error: unknown; isPending: boolean; refetch: () => unknown },
) {
  const use = usage.data
  return (
    <Block
      title="月度用量明细"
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

export function BillingUsagePanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const months = recentMonths()
  const [month, setMonth] = useState(months[0].id)
  const [portalUrl, setPortalUrl] = useState('')

  const billing = useQuery({
    queryKey: [scope, 'billing'],
    queryFn: ({ signal }) => api.billing(workspaceId, signal),
    retry: false,
  })
  const credits = useQuery({
    queryKey: [scope, 'credits'],
    queryFn: ({ signal }) => api.creditBilling(workspaceId, signal),
    retry: false,
  })
  const usage = useQuery({
    queryKey: [scope, 'usage', month],
    queryFn: ({ signal }) => api.usage(workspaceId, month, signal),
  })
  const portal = useAction(
    () => 'billing:portal',
    (_, key) => api.openBillingPortal(workspaceId, location.href, key),
    undefined,
    (data) => setPortalUrl(data.url),
  )

  const bill = billing.data
  const cred = credits.data
  const billingForbidden = billing.error instanceof ApiError && billing.error.status === 403
  const creditsForbidden = credits.error instanceof ApiError && credits.error.status === 403
  const billingError = billingForbidden ? null : billing.error
  const creditsError = creditsForbidden ? null : credits.error

  return (
    <section className="flex flex-col gap-6">
      <CardList>
        <Row title="按成本透明计费" meta="套餐包含等值可用额度，模型与云端机器均按官方原价结算">
          {bill?.configured && bill.hasCustomer && (
            <Button variant="outline" disabled={portal.isPending} onClick={() => portal.mutate(undefined)}>
              管理账单与发票
            </Button>
          )}
        </Row>
      </CardList>

      {(billingForbidden || creditsForbidden) && (
        <p className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
          账单管理仅限工作区管理员查看，下方为您当前工作区的个人用量明细
        </p>
      )}
      <Notice error={billingError ?? creditsError ?? portal.error} retry={billing.refetch} />
      {portalUrl.startsWith('https://') && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>账单门户链接已生成</span>
          <a href={portalUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">
            打开账单门户
          </a>
        </div>
      )}
      {(billing.isPending || credits.isPending) && <p role="status">正在加载账单与余额…</p>}

      {bill && renderBillingSummary(bill, cred)}
      {renderMonthlyUsage(month, months, setMonth, usage)}
      {cred && renderCreditTransactions(cred.transactions)}
    </section>
  )
}
