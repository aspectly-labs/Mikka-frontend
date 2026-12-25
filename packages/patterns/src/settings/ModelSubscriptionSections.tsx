import {
  isTrustedSubscriptionUrl,
  type api,
  type SubscriptionActionInput,
  type SubscriptionAttempt,
  type SubscriptionConnection,
  type SubscriptionProvider,
  type SubscriptionsView,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ExternalLink, Pause, Play } from 'lucide-react'
import { Notice } from '../controls'
import { agentLabel, Block, CardList, CopyButton, Row, StatCard } from './shared'

export type ModelOrderData = Awaited<ReturnType<typeof api.modelOrder>>

export type SubActMutation = {
  isPending: boolean
  error: unknown
  mutate: (arg: { input: SubscriptionActionInput; intent: string; provider?: SubscriptionProvider }) => void
}

export type SubPollMutation = {
  isPending: boolean
  error: Error | null
  mutate: (arg: { connectionId: string; state: string }) => void
}

export const providerLabel = (p: SubscriptionProvider) => (p === 'claude' ? 'Claude Max' : 'Codex')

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

export function renderProviderCards(
  providers: SubscriptionsView['providers'],
  workspaceId: string,
  act: SubActMutation,
) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {providers.map(({ provider, available }) => (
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
  )
}

export function renderAttemptBanner(
  provider: SubscriptionProvider,
  attempt: SubscriptionAttempt,
  poll: SubPollMutation,
  act: SubActMutation,
  callbackInput: string,
  setCallbackInput: (value: string) => void,
  setPollStopped: (stopped: boolean) => void,
) {
  if (!isTrustedSubscriptionUrl(attempt.authorizationUrl, provider, attempt.flow, attempt.state)) return null
  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">完成 {providerLabel(provider)} 授权</span>
        <a
          href={attempt.authorizationUrl}
          target="_blank"
          rel="noreferrer"
          className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
        >
          前往授权
          <ExternalLink />
        </a>
      </div>
      {poll.error && <Notice error={poll.error} />}
      {attempt.flow === 'device' ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">设备验证码</span>
            <code className="rounded-md bg-muted px-2 py-1 text-sm font-semibold">{attempt.userCode}</code>
            {attempt.userCode && <CopyButton text={attempt.userCode} label="复制验证码" />}
          </div>
          <Button
            variant="outline"
            disabled={poll.isPending}
            onClick={() => {
              setPollStopped(false)
              poll.mutate({ connectionId: attempt.connectionId, state: attempt.state })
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
                connectionId: attempt.connectionId,
                state: attempt.state,
                callbackUrl: val,
              },
              intent: 'sub:cb:' + attempt.connectionId + ':' + val,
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
  )
}

export function renderConnectionsList(
  connections: SubscriptionConnection[],
  act: SubActMutation,
  setConfirmRemove: (connection: SubscriptionConnection) => void,
) {
  if (!connections.length) return null
  return (
    <CardList>
      {connections.map((c) => {
        const needsReconnect = c.state === 'reconnect_required' || c.lastErrorCode === 'acquire_expired'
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
  )
}

export function renderModelRouting(order: {
  data: ModelOrderData | undefined
  error: unknown
  isPending: boolean
  refetch: () => unknown
}) {
  const data = order.data
  return (
    <div className="flex flex-col gap-4">
      <Notice error={order.error} retry={order.refetch} />
      {order.isPending && <p role="status">正在加载模型路由…</p>}
      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard
              label="运行位置"
              value={
                (data.location === 'cloud' ? 'Mikka Cloud' : '本地设备') +
                ' · ' +
                (data.cloudReady ? '云端就绪' : '云端未就绪')
              }
            />
            <StatCard
              label="默认偏好"
              value={agentLabel(data.preferredHarness) + ' · 推理强度 ' + effortLabel(data.defaultEffort)}
            />
          </div>
          <Block title="模型路由">
            {!data.entries.length ? (
              <p className="text-muted-foreground">暂无模型条目</p>
            ) : (
              <CardList>
                {data.entries.map((e) => (
                  <Row key={e.id} title={e.model} meta={agentLabel(e.harness)}>
                    <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                      {e.block
                        ? '受限 · ' + (BLOCK_REASON_LABELS[e.block.reason] ?? '暂不可用')
                        : data.cloudModels[e.id] === 'ready'
                          ? '云端可用'
                          : '已连接'}
                    </span>
                  </Row>
                ))}
              </CardList>
            )}
          </Block>
          <Block title={'候选模型 · ' + data.candidates.length}>
            <CardList>
              {data.candidates.map((c) => (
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
  )
}
