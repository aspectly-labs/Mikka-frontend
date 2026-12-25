import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  type SubscriptionActionInput,
  type SubscriptionAttempt,
  type SubscriptionConnection,
  type SubscriptionProvider,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { RefreshCw } from 'lucide-react'
import { Notice } from '../controls'
import {
  providerLabel,
  renderAttemptBanner,
  renderConnectionsList,
  renderModelRouting,
  renderProviderCards,
  type SubPollMutation,
} from './ModelSubscriptionSections'
import { Block, renderConfirmModal, useAction } from './shared'

type ActiveAttempt = {
  provider: SubscriptionProvider
  data: SubscriptionAttempt
}

type SubscriptionActionResult = Awaited<ReturnType<typeof api.subscriptionAction>>

function extractAttempt(
  data: SubscriptionActionResult,
  input: SubscriptionActionInput,
  provider?: SubscriptionProvider,
): ActiveAttempt | null {
  if (
    (input.action !== 'connect' && input.action !== 'reconnect') ||
    !data.connectionId ||
    !data.flow ||
    !data.state ||
    !data.authorizationUrl ||
    !data.revision ||
    !data.expiresAt
  ) {
    return null
  }
  const nextProvider = provider ?? (input.action === 'connect' ? input.provider : 'claude')
  return {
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
  }
}

function useDeviceAttemptPolling(
  activeAttempt: ActiveAttempt | null,
  pollStopped: boolean,
  setAttempt: (next: ActiveAttempt | null) => void,
  poll: SubPollMutation,
) {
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
}

function resolveActiveAttempt(
  localAttempt: ActiveAttempt | null,
  connections: SubscriptionConnection[] | undefined,
): ActiveAttempt | null {
  if (localAttempt) return localAttempt
  const serverAttempt = connections?.find(
    (c) =>
      c.state === 'pending' &&
      c.activeAttempt &&
      Number.isFinite(Date.parse(c.activeAttempt.expiresAt)) &&
      Date.parse(c.activeAttempt.expiresAt) > Date.now(),
  )
  return serverAttempt?.activeAttempt
    ? { provider: serverAttempt.provider, data: serverAttempt.activeAttempt }
    : null
}

export function ModelsPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const client = useQueryClient()
  const [attempt, setAttempt] = useState<ActiveAttempt | null>(null)
  const [pollStopped, setPollStopped] = useState(false)
  const [callbackInput, setCallbackInput] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<SubscriptionConnection | null>(null)
  const orderKey = [scope, 'modelOrder']
  const subsKey = [scope, 'subscriptions']
  const order = useQuery({ queryKey: orderKey, queryFn: ({ signal }) => api.modelOrder(workspaceId, signal) })
  const subs = useQuery({
    queryKey: subsKey,
    queryFn: ({ signal }) => api.subscriptions(workspaceId, signal),
  })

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
      const next = extractAttempt(data, input, provider)
      if (next) {
        setAttempt(next)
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

  const activeAttempt = resolveActiveAttempt(attempt, subs.data?.connections)
  useDeviceAttemptPolling(activeAttempt, pollStopped, setAttempt, poll)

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
            {renderProviderCards(subs.data.providers, workspaceId, act)}
            {activeAttempt &&
              renderAttemptBanner(
                activeAttempt.provider,
                activeAttempt.data,
                poll,
                act,
                callbackInput,
                setCallbackInput,
                setPollStopped,
              )}
            {renderConnectionsList(subs.data.connections, act, setConfirmRemove)}
          </>
        )}
      </Block>

      {confirmRemove &&
        renderConfirmModal(
          '断开 ' + providerLabel(confirmRemove.provider),
          '断开后将停止使用此订阅执行的运行任务并清除连接记录',
          '确认断开',
          act.error,
          act.isPending,
          () => setConfirmRemove(null),
          () =>
            act.mutate({
              input: { action: 'remove', connectionId: confirmRemove.id, revision: confirmRemove.revision },
              intent: 'sub:remove:' + confirmRemove.id + ':' + String(confirmRemove.revision),
            }),
        )}

      {renderModelRouting(order)}
    </section>
  )
}
