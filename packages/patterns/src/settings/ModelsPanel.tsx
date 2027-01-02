import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { loadI18nNamespace } from '@mikka/i18n'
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
import { renderCredentialBoundaries, renderModelRouting } from './ModelRoutingSection'
import {
  type DisconnectTarget,
  renderAttemptBanner,
  renderConnectionsList,
  renderProviderCards,
  type SubPollMutation,
} from './ModelSubscriptionSections'
import { Block, renderConfirmModal, SettingsSkeleton, StatusPill, useAction } from './shared'

const ModelApiKeysSection = lazy(() =>
  Promise.all([import('./ModelApiKeysSection'), loadI18nNamespace('settings-plugins')]).then(([m]) => ({
    default: m.ModelApiKeysSection,
  })),
)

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

function renderModelsPanelConfirm(
  t: ReturnType<typeof useTranslation<'settings'>>['t'],
  confirmRemove: DisconnectTarget,
  act: {
    error: unknown
    isPending: boolean
    mutate: (arg: { input: SubscriptionActionInput; intent: string }) => void
  },
  onClose: () => void,
) {
  return renderConfirmModal(
    t('Disconnect {{server}}', { ns: 'auth', server: confirmRemove.label }),
    t('Disconnecting stops active tasks on this subscription.'),
    t('Confirm disconnect', { ns: 'auth' }),
    act.error,
    act.isPending,
    onClose,
    () =>
      act.mutate({
        input: { action: 'remove', connectionId: confirmRemove.id, revision: confirmRemove.revision },
        intent: 'sub:remove:' + confirmRemove.id + ':' + String(confirmRemove.revision),
      }),
  )
}

export function ModelsPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const { t } = useTranslation('settings')
  const client = useQueryClient()
  const [attempt, setAttempt] = useState<ActiveAttempt | null>(null)
  const [pollStopped, setPollStopped] = useState(false)
  const [callbackInput, setCallbackInput] = useState('')
  const [confirmRemove, setConfirmRemove] = useState<DisconnectTarget | null>(null)
  const orderKey = [scope, 'modelOrder']
  const subsKey = [scope, 'subscriptions']
  const modelQueries = [subsKey, orderKey, [scope, 'models'], [scope, 'threadModels']]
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
        for (const queryKey of modelQueries) void client.invalidateQueries({ queryKey })
      }
    },
    onError: () => setPollStopped(true),
  })

  const act = useAction(
    ({ intent }: { input: SubscriptionActionInput; intent: string; provider?: SubscriptionProvider }) =>
      intent,
    ({ input }, key) => api.subscriptionAction(input, key),
    modelQueries,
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
  const connections = subs.data?.connections ?? []

  return (
    <section className="flex flex-col gap-6">
      <Block
        title={t('Connected subscriptions')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="working">{t('Personal')}</StatusPill>
            <Button variant="outline" onClick={() => void subs.refetch()}>
              <RefreshCw />
              {t('Refresh status')}
            </Button>
          </div>
        }
      >
        <p className="text-xs text-muted-foreground">
          {t('Serves your own threads only · $0 model charge on Mikka balance')}
        </p>
        <Notice error={subs.error ?? act.error} retry={subs.refetch} />
        {subs.isPending && <SettingsSkeleton label={t('Loading subscriptions')} variant="rows" count={2} />}
        {subs.data && !subs.data.enabled && (
          <p className="rounded-xl border bg-card p-4 text-xs text-muted-foreground">
            {t('Subscription hosting is disabled')}
          </p>
        )}
        {subs.data?.enabled && (
          <>
            {renderProviderCards(t, subs.data.providers, connections, workspaceId, act)}
            {activeAttempt &&
              renderAttemptBanner(
                t,
                activeAttempt.provider,
                activeAttempt.data,
                poll,
                act,
                callbackInput,
                setCallbackInput,
                setPollStopped,
              )}
            {renderConnectionsList(t, connections, act, setConfirmRemove)}
          </>
        )}
      </Block>
      {confirmRemove && renderModelsPanelConfirm(t, confirmRemove, act, () => setConfirmRemove(null))}
      <Suspense fallback={null}>
        <ModelApiKeysSection scope={scope} workspaceId={workspaceId} />
      </Suspense>
      {renderCredentialBoundaries(t)}
      {renderModelRouting(t, order, connections)}
    </section>
  )
}
