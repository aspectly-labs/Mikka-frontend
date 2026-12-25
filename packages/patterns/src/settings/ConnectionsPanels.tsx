import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  isTrustedSubscriptionUrl,
  type ExecutionAccountKind,
  type SubscriptionActionInput,
  type SubscriptionAttempt,
  type SubscriptionConnection,
  type SubscriptionProvider,
} from '@mikka/client'
import { Button, Input, Modal, Picker } from '@mikka/ui'
import { Check, ChevronDown, Copy, ExternalLink, Monitor, Pause, Play, RefreshCw } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Row, StatCard, useAction } from './shared'

const agentLabel = (id: string) => (id === 'claude_code' ? 'Claude Code' : id === 'codex' ? 'Codex' : id)
const effortLabel = (id: string) =>
  id === 'low'
    ? '低'
    : id === 'medium'
      ? '中'
      : id === 'high'
        ? '高'
        : id === 'xhigh'
          ? '极高'
          : id === 'max'
            ? '最高'
            : id
const providerLabel = (p: SubscriptionProvider) => (p === 'claude' ? 'Claude Max' : 'Codex')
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

const SUB_STATE_LABELS: Record<string, string> = {
  connected: '已连接',
  pending: '等待授权',
  refreshing: '刷新中',
  publication_pending: '同步中',
  reconnect_required: '需要重新连接',
  disconnected: '已断开',
}

const BLOCK_REASON_LABELS: Record<string, string> = {
  checking: '检查中',
  quota: '额度已用尽',
  expired: '授权已过期',
  paused: '已暂停',
  missing: '未连接',
  removed: '已移除',
  modelGone: '模型不可用',
  keyRefused: '密钥被拒绝',
  balance: '余额不足',
  providerUnavailable: '服务暂不可用',
  noDevice: '无在线设备',
  cloudNotConfigured: '云端未配置',
  cloudModelsUnknown: '云端模型未就绪',
  cloudModelNotReported: '云端模型未就绪',
}

function recentMonths() {
  const now = new Date()
  return [0, 1, 2].map((o) => {
    const id = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - o, 1)).toISOString().slice(0, 7)
    return { id, label: id }
  })
}

export function ModelsPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const client = useQueryClient()
  const [attempt, setAttempt] = useState<{
    provider: SubscriptionProvider
    data: SubscriptionAttempt
  } | null>(null)
  const [pollStopped, setPollStopped] = useState(false)
  const [callbackInput, setCallbackInput] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)
  const [copyErr, setCopyErr] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState<SubscriptionConnection | null>(null)
  const orderKey = [scope, 'modelOrder']
  const subsKey = [scope, 'subscriptions']
  const order = useQuery({ queryKey: orderKey, queryFn: ({ signal }) => api.modelOrder(workspaceId, signal) })
  const subs = useQuery({
    queryKey: subsKey,
    queryFn: ({ signal }) => api.subscriptions(workspaceId, signal),
  })

  const serverAttempt = subs.data?.connections.find(
    (c) =>
      c.state === 'pending' &&
      c.activeAttempt &&
      Number.isFinite(Date.parse(c.activeAttempt.expiresAt)) &&
      Date.parse(c.activeAttempt.expiresAt) > Date.now(),
  )
  const activeAttempt =
    attempt ??
    (serverAttempt?.activeAttempt
      ? { provider: serverAttempt.provider, data: serverAttempt.activeAttempt }
      : null)

  const poll = useMutation({
    mutationFn: ({ connectionId, state }: { connectionId: string; state: string }) =>
      api.subscriptionAction({ action: 'poll', connectionId, state }),
    onSuccess: (data) => {
      if (!data.pending) {
        setAttempt(null)
        setPollStopped(false)
        void client.invalidateQueries({ queryKey: subsKey })
        void client.invalidateQueries({ queryKey: orderKey })
      }
    },
    onError: () => setPollStopped(true),
  })

  const act = useAction(
    ({ intent }: { input: SubscriptionActionInput; intent: string; provider?: SubscriptionProvider }) =>
      intent,
    ({ input }, key) => api.subscriptionAction(input, key),
    [subsKey, orderKey],
    (data, { input, provider }) => {
      if (
        (input.action === 'connect' || input.action === 'reconnect') &&
        data.connectionId &&
        data.flow &&
        data.state &&
        data.authorizationUrl &&
        data.revision &&
        data.expiresAt
      ) {
        const nextProvider = provider ?? (input.action === 'connect' ? input.provider : 'claude')
        setAttempt({
          provider: nextProvider,
          data: {
            connectionId: data.connectionId,
            flow: data.flow,
            state: data.state,
            authorizationUrl: data.authorizationUrl,
            revision: data.revision,
            expiresAt: data.expiresAt,
            userCode: data.userCode,
            interval: data.interval,
          },
        })
        setPollStopped(false)
        poll.reset()
        setCallbackInput('')
      } else if (input.action === 'callback') {
        setAttempt(null)
        setCallbackInput('')
      } else if (input.action === 'remove') {
        setConfirmRemove(null)
        if (attempt?.data.connectionId === input.connectionId) setAttempt(null)
      }
    },
  )

  const deviceConnId = activeAttempt?.data.flow === 'device' ? activeAttempt.data.connectionId : ''
  const deviceState = activeAttempt?.data.flow === 'device' ? activeAttempt.data.state : ''
  const deviceExpiresAt = activeAttempt?.data.flow === 'device' ? activeAttempt.data.expiresAt : ''
  const deviceInterval =
    activeAttempt?.data.flow === 'device' ? Math.min(Math.max(activeAttempt.data.interval ?? 5, 5), 60) : 0

  useEffect(() => {
    if (!deviceConnId || !deviceState || !deviceInterval || pollStopped) return
    const expiresMs = Date.parse(deviceExpiresAt)
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      setAttempt(null)
      return
    }
    const timer = setInterval(() => {
      if (Date.now() >= expiresMs) {
        clearInterval(timer)
        setAttempt(null)
        return
      }
      poll.mutate({ connectionId: deviceConnId, state: deviceState })
    }, deviceInterval * 1000)
    return () => clearInterval(timer)
  }, [deviceConnId, deviceState, deviceExpiresAt, deviceInterval, pollStopped])

  const trustedAttemptUrl =
    activeAttempt &&
    isTrustedSubscriptionUrl(
      activeAttempt.data.authorizationUrl,
      activeAttempt.provider,
      activeAttempt.data.flow,
      activeAttempt.data.state,
    )
      ? activeAttempt.data.authorizationUrl
      : null

  return (
    <section className="flex flex-col gap-6">
      <Block
        title="已连接模型订阅"
        action={
          <Button variant="outline" onClick={() => void subs.refetch()}>
            <RefreshCw />
            刷新状态
          </Button>
        }
      >
        <Notice error={subs.error ?? act.error} retry={subs.refetch} />
        {subs.isPending && <p role="status">正在加载订阅连接…</p>}
        {subs.data && !subs.data.enabled && (
          <p className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            当前环境未启用模型订阅托管服务
          </p>
        )}
        {subs.data?.enabled && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {subs.data.providers.map(({ provider, available }) => (
                <div
                  key={provider}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4"
                >
                  <div className="flex flex-col gap-1">
                    <span className="font-medium">{providerLabel(provider)}</span>
                    <span className="text-xs text-muted-foreground">
                      {available ? '支持连接个人订阅' : '暂不可用'}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    disabled={!available || act.isPending}
                    onClick={() =>
                      act.mutate({
                        provider,
                        input: {
                          action: 'connect',
                          workspaceId,
                          provider,
                          ...(provider === 'claude' ? { redirect: 'code' as const } : {}),
                        },
                        intent: 'sub:connect:' + provider,
                      })
                    }
                  >
                    连接 {providerLabel(provider)}
                  </Button>
                </div>
              ))}
            </div>

            {activeAttempt && trustedAttemptUrl && (
              <div role="status" className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">完成 {providerLabel(activeAttempt.provider)} 授权</span>
                  <a
                    href={trustedAttemptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
                  >
                    前往授权
                    <ExternalLink />
                  </a>
                </div>
                {poll.error && <Notice error={poll.error} />}
                {activeAttempt.data.flow === 'device' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">设备验证码</span>
                      <code className="rounded-md bg-muted px-2 py-1 text-sm font-semibold">
                        {activeAttempt.data.userCode}
                      </code>
                      {activeAttempt.data.userCode && (
                        <Button
                          variant="outline"
                          onClick={() => {
                            setCopyErr(false)
                            navigator.clipboard.writeText(activeAttempt.data.userCode!).then(
                              () => {
                                setCopiedCode(true)
                                setTimeout(() => setCopiedCode(false), 1500)
                              },
                              () => setCopyErr(true),
                            )
                          }}
                        >
                          {copiedCode ? <Check /> : <Copy />}
                          {copiedCode ? '已复制' : '复制验证码'}
                        </Button>
                      )}
                      {copyErr && <span className="text-xs text-destructive">复制失败</span>}
                    </div>
                    <Button
                      variant="outline"
                      disabled={poll.isPending}
                      onClick={() => {
                        setPollStopped(false)
                        poll.mutate({
                          connectionId: activeAttempt.data.connectionId,
                          state: activeAttempt.data.state,
                        })
                      }}
                    >
                      检查授权状态
                    </Button>
                  </div>
                ) : (
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault()
                      const val = callbackInput.trim()
                      if (!val || act.isPending) return
                      act.mutate({
                        input: {
                          action: 'callback',
                          connectionId: activeAttempt.data.connectionId,
                          state: activeAttempt.data.state,
                          callbackUrl: val,
                        },
                        intent: 'sub:cb:' + activeAttempt.data.connectionId + ':' + val,
                      })
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <Input
                        name="subscriptionCallback"
                        aria-label="授权回调码或链接"
                        placeholder="粘贴授权完成后返回的授权码或回调链接…"
                        required
                        maxLength={8192}
                        value={callbackInput}
                        onChange={(e) => setCallbackInput(e.currentTarget.value)}
                      />
                    </div>
                    <Button type="submit" variant="primary" disabled={act.isPending}>
                      完成连接
                    </Button>
                  </form>
                )}
              </div>
            )}

            {subs.data.connections.length > 0 && (
              <CardList>
                {subs.data.connections.map((c) => {
                  const needsReconnect =
                    c.state === 'reconnect_required' || c.lastErrorCode === 'acquire_expired'
                  return (
                    <Row
                      key={c.id}
                      title={providerLabel(c.provider) + ' · ' + (c.account || c.id.slice(0, 8))}
                      meta={c.paused ? '已暂停' : (SUB_STATE_LABELS[c.state] ?? '状态异常')}
                    >
                      {needsReconnect && (
                        <Button
                          variant="outline"
                          disabled={act.isPending}
                          onClick={() =>
                            act.mutate({
                              provider: c.provider,
                              input: {
                                action: 'reconnect',
                                connectionId: c.id,
                                revision: c.revision,
                                ...(c.provider === 'claude' ? { redirect: 'code' as const } : {}),
                              },
                              intent: 'sub:reconnect:' + c.id + ':' + String(c.revision),
                            })
                          }
                        >
                          重新连接
                        </Button>
                      )}
                      {c.state === 'connected' && (
                        <Button
                          variant="outline"
                          disabled={act.isPending}
                          onClick={() =>
                            act.mutate({
                              input: { action: 'pause', connectionId: c.id, paused: !c.paused },
                              intent: 'sub:pause:' + c.id + ':' + String(!c.paused),
                            })
                          }
                        >
                          {c.paused ? <Play /> : <Pause />}
                          {c.paused ? '恢复' : '暂停'}
                        </Button>
                      )}
                      <Button disabled={act.isPending} onClick={() => setConfirmRemove(c)}>
                        断开
                      </Button>
                    </Row>
                  )
                })}
              </CardList>
            )}
          </>
        )}
      </Block>

      {confirmRemove && (
        <Modal title={'断开 ' + providerLabel(confirmRemove.provider)} close={() => setConfirmRemove(null)}>
          <p className="text-sm text-muted-foreground">断开后将停止使用此订阅执行的运行任务并清除连接记录</p>
          <Notice error={act.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmRemove(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={act.isPending}
              onClick={() =>
                act.mutate({
                  input: {
                    action: 'remove',
                    connectionId: confirmRemove.id,
                    revision: confirmRemove.revision,
                  },
                  intent: 'sub:remove:' + confirmRemove.id + ':' + String(confirmRemove.revision),
                })
              }
            >
              确认断开
            </Button>
          </div>
        </Modal>
      )}

      <div className="flex flex-col gap-4">
        <Notice error={order.error} retry={order.refetch} />
        {order.isPending && <p role="status">正在加载模型路由…</p>}
        {order.data && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <StatCard
                label="运行位置"
                value={
                  (order.data.location === 'cloud' ? 'Mikka Cloud' : '本地设备') +
                  ' · ' +
                  (order.data.cloudReady ? '云端就绪' : '云端未就绪')
                }
              />
              <StatCard
                label="默认偏好"
                value={
                  agentLabel(order.data.preferredHarness) +
                  ' · 推理强度 ' +
                  effortLabel(order.data.defaultEffort)
                }
              />
            </div>
            <Block title="模型路由">
              {!order.data.entries.length ? (
                <p className="text-muted-foreground">暂无模型条目</p>
              ) : (
                <CardList>
                  {order.data.entries.map((e) => (
                    <Row key={e.id} title={e.model} meta={agentLabel(e.harness)}>
                      <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                        {e.block
                          ? '受限 · ' + (BLOCK_REASON_LABELS[e.block.reason] ?? '暂不可用')
                          : order.data.cloudModels[e.id] === 'ready'
                            ? '云端可用'
                            : '已连接'}
                      </span>
                    </Row>
                  ))}
                </CardList>
              )}
            </Block>
            <Block title={'候选模型 · ' + order.data.candidates.length}>
              <CardList>
                {order.data.candidates.map((c) => (
                  <Row key={c.model + ':' + c.harness} title={c.name}>
                    <span className="text-xs text-muted-foreground">
                      {c.model} · {agentLabel(c.harness)}
                    </span>
                  </Row>
                ))}
              </CardList>
            </Block>
          </>
        )}
      </div>
    </section>
  )
}

export function IntegrationsPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const [slackIntent, setSlackIntent] = useState('')
  const [confirmSlackUninstall, setConfirmSlackUninstall] = useState(false)
  const [linearUrl, setLinearUrl] = useState('')
  const ghKey = [scope, 'github']
  const slackKey = [scope, 'slack']
  const linearKey = [scope, 'linear']

  const github = useQuery({ queryKey: ghKey, queryFn: ({ signal }) => api.githubConnection(signal) })
  const slack = useQuery({
    queryKey: slackKey,
    queryFn: ({ signal }) => api.slackConnection(workspaceId, signal),
  })
  const linear = useQuery({ queryKey: linearKey, queryFn: ({ signal }) => api.linearStatus(signal) })

  const disconnectGh = useAction(
    ({ accountId }: { viewerId: string; accountId: string }) => 'gh:disc:' + accountId,
    ({ viewerId, accountId }, key) => api.disconnectGithub(viewerId, accountId, key),
    [ghKey],
  )
  const slackMut = useAction(
    (op: 'connect' | 'unlink' | 'uninstall') => 'slack:' + op,
    (operation, key) => api.slackAction({ operation, workspaceId, viewerId: slack.data!.viewerId }, key),
    [slackKey],
    (data, operation) => {
      setSlackIntent(data.intent ?? '')
      if (operation === 'uninstall') setConfirmSlackUninstall(false)
    },
  )
  const linearConnect = useAction(
    () => 'linear:connect',
    (_, key) => api.connectLinear(key),
    undefined,
    (data) => setLinearUrl(data.url),
  )
  const linearDisconnect = useAction(
    () => 'linear:disconnect',
    (_, key) => api.disconnectLinear(key),
    [linearKey],
    () => setLinearUrl(''),
  )

  const gh = github.data
  const sl = slack.data
  const ln = linear.data

  return (
    <section className="flex flex-col gap-4">
      <Notice
        error={
          github.error ??
          slack.error ??
          linear.error ??
          disconnectGh.error ??
          slackMut.error ??
          linearConnect.error ??
          linearDisconnect.error
        }
        retry={() => {
          void github.refetch()
          void slack.refetch()
          void linear.refetch()
        }}
      />
      <CardList>
        <Row
          title="GitHub"
          meta={
            github.isPending
              ? '正在检查连接…'
              : gh?.connected
                ? (gh.login || '已连接账号') + ' · ' + gh.repositories.length + ' 个仓库'
                : gh?.configured
                  ? '未连接'
                  : '服务端未配置 GitHub 集成'
          }
        >
          {gh?.connected && gh.githubAccountId && gh.source !== 'cloud' ? (
            <Button
              variant="outline"
              disabled={disconnectGh.isPending}
              onClick={() => disconnectGh.mutate({ viewerId: gh.viewerId, accountId: gh.githubAccountId! })}
            >
              断开 GitHub
            </Button>
          ) : gh?.configured && !gh.connected ? (
            <a
              href={api.githubConnectUrl('/settings?section=integrations&app=github')}
              className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-sm font-medium"
            >
              连接 GitHub
              <ExternalLink />
            </a>
          ) : gh && !gh.configured ? (
            <Button variant="outline" disabled>
              连接 GitHub
            </Button>
          ) : null}
        </Row>

        <Row
          title="Slack"
          meta={
            slack.isPending
              ? '正在检查连接…'
              : sl?.installation?.connected
                ? sl.installation.teamName + ' · 监听 ' + sl.installation.watched.length + ' 个频道'
                : sl?.configured
                  ? '未连接'
                  : '服务端未配置 Slack 集成'
          }
        >
          {sl &&
            (sl.installation?.connected ? (
              <>
                <Button
                  variant="outline"
                  disabled={slackMut.isPending}
                  onClick={() => slackMut.mutate('unlink')}
                >
                  解绑个人账号
                </Button>
                {sl.installation.canUninstall && (
                  <Button disabled={slackMut.isPending} onClick={() => setConfirmSlackUninstall(true)}>
                    卸载工作区 Slack
                  </Button>
                )}
              </>
            ) : (
              <Button
                variant="outline"
                disabled={!sl.configured || slackMut.isPending}
                onClick={() => slackMut.mutate('connect')}
              >
                连接 Slack
              </Button>
            ))}
        </Row>

        <Row
          title="Linear"
          meta={
            linear.isPending
              ? '正在检查状态…'
              : ln?.enabled
                ? '已启用，可发起 OAuth 授权同步任务'
                : '当前环境未启用 Linear 同步'
          }
        >
          {ln && (
            <>
              <Button
                variant="outline"
                disabled={!ln.enabled || linearConnect.isPending}
                onClick={() => linearConnect.mutate(undefined)}
              >
                连接 Linear
              </Button>
              {ln.enabled && (
                <Button
                  disabled={linearDisconnect.isPending}
                  onClick={() => linearDisconnect.mutate(undefined)}
                >
                  断开 Linear
                </Button>
              )}
            </>
          )}
        </Row>
      </CardList>

      {slackIntent && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>Slack 授权会话已就绪，请跳转至 Slack 完成安装</span>
          <a
            href={api.slackConnectUrl(slackIntent)}
            className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
          >
            继续完成 Slack 授权
            <ExternalLink />
          </a>
        </div>
      )}
      {linearUrl.startsWith('https://') && (
        <a
          href={linearUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          打开 Linear 授权页
          <ExternalLink />
        </a>
      )}
      {confirmSlackUninstall && (
        <Modal title="卸载工作区 Slack" close={() => setConfirmSlackUninstall(false)}>
          <p className="text-sm text-muted-foreground">卸载后整个工作区将停止接收 Slack 频道消息与提醒</p>
          <Notice error={slackMut.error} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmSlackUninstall(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={slackMut.isPending}
              onClick={() => slackMut.mutate('uninstall')}
            >
              确认卸载
            </Button>
          </div>
        </Modal>
      )}
    </section>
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
  const use = usage.data
  const billingForbidden = billing.error instanceof ApiError && billing.error.status === 403
  const creditsForbidden = credits.error instanceof ApiError && credits.error.status === 403
  const billingError = billingForbidden ? null : billing.error
  const creditsError = creditsForbidden ? null : credits.error

  const planSummary = bill
    ? bill.entitlementPlan === 'free'
      ? 'Free'
      : planLabel(bill.entitlementPlan) + (bill.live ? ' · 生效中' : ' · 未续费')
    : ''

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

      {bill && (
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
      )}

      <Block
        title="月度用量明细"
        action={
          <Picker label="用量月份" value={month} items={months} change={setMonth}>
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

      {cred && cred.transactions.length > 0 && (
        <Block title="近期额度记录">
          <CardList>
            {cred.transactions.map((tx) => (
              <Row key={tx.id} title={txLabel(tx.type)}>
                <span className="text-xs text-muted-foreground">
                  {tx.date.slice(0, 10)} · {usd(tx.points)}
                </span>
              </Row>
            ))}
          </CardList>
        </Block>
      )}
    </section>
  )
}

export function ComputersPanel({ scope }: { scope: string }) {
  const devices = useQuery({ queryKey: [scope, 'devices'], queryFn: ({ signal }) => api.devices(signal) })
  const deviceAgents = useQuery({
    queryKey: [scope, 'devices', 'agents'],
    queryFn: ({ signal }) => api.deviceAgents(signal),
  })
  return (
    <section className="flex flex-col gap-4">
      <Notice error={devices.error ?? deviceAgents.error} retry={devices.refetch} />
      {devices.isPending && <p role="status">正在加载设备…</p>}
      {devices.data && !devices.data.length && <p className="text-muted-foreground">暂无本地设备</p>}
      {devices.data && devices.data.length > 0 && (
        <CardList>
          {devices.data.map((d) => {
            const agents = (deviceAgents.data ?? []).filter((a) => a.deviceId === d.id)
            const installed = d.harnesses.filter((h) => h.installed).map((h) => agentLabel(h.harness))
            return (
              <Row
                key={d.id}
                title={
                  <span className="inline-flex items-center gap-2">
                    <Monitor aria-hidden="true" />
                    <span>{d.name}</span>
                  </span>
                }
                meta={
                  '已安装：' +
                  (installed.length ? installed.join(' · ') : '无') +
                  (agents.length ? ' · Agent：' + agents.map((a) => a.name).join('、') : '')
                }
              >
                <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                  {d.enabled ? '已启用' : '已禁用'}
                </span>
              </Row>
            )
          })}
        </CardList>
      )}
    </section>
  )
}
