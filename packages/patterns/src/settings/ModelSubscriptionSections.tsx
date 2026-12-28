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
import { agentLabel, Block, CardList, CopyButton, Row, StatCard, type SettingsT } from './shared'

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

function effortLabel(id: string, t: SettingsT) {
  if (id === 'low') return t('Low')
  if (id === 'medium') return t('Medium')
  if (id === 'high') return t('High')
  if (id === 'xhigh') return t('Extra high')
  if (id === 'max') return t('Max')
  return id
}

const SUB_STATE_KEYS = {
  connected: 'Connected',
  pending: 'Awaiting authorization',
  refreshing: 'Refreshing',
  publication_pending: 'Syncing',
  reconnect_required: 'Reconnect required',
  disconnected: 'Disconnected',
} as const

const BLOCK_REASON_KEYS = {
  checking: 'Checking',
  quota: 'Quota exhausted',
  expired: 'Authorization expired',
  paused: 'Paused',
  missing: 'Not connected',
  removed: 'Removed',
  keyRefused: 'Key rejected',
  balance: 'Insufficient balance',
  providerUnavailable: 'Service unavailable',
  noDevice: 'No online device',
  cloudNotConfigured: 'Cloud not configured',
  cloudModelsUnknown: 'Cloud models not ready',
  cloudModelNotReported: 'Cloud models not ready',
} as const

const subStateLabel = (state: string, t: SettingsT) =>
  Object.hasOwn(SUB_STATE_KEYS, state)
    ? t(SUB_STATE_KEYS[state as keyof typeof SUB_STATE_KEYS])
    : t('Status error')

const blockReasonLabel = (reason: string, t: SettingsT) =>
  reason === 'modelGone'
    ? t('Model unavailable', { ns: 'threads' })
    : Object.hasOwn(BLOCK_REASON_KEYS, reason)
      ? t(BLOCK_REASON_KEYS[reason as keyof typeof BLOCK_REASON_KEYS])
      : t('Unavailable')

export function renderProviderCards(
  t: SettingsT,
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
              {available ? t('Personal subscription supported') : t('Unavailable')}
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
            {t('Connect {{provider}}', { provider: providerLabel(provider) })}
          </Button>
        </div>
      ))}
    </div>
  )
}

export function renderAttemptBanner(
  t: SettingsT,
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
        <span className="font-medium">
          {t('Authorize {{provider}}', { provider: providerLabel(provider) })}
        </span>
        <a
          href={attempt.authorizationUrl}
          target="_blank"
          rel="noreferrer"
          className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
        >
          {t('Continue to authorize')}
          <ExternalLink />
        </a>
      </div>
      {poll.error && <Notice error={poll.error} />}
      {attempt.flow === 'device' ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{t('Device code')}</span>
            <code className="rounded-md bg-muted px-2 py-1 text-sm font-semibold">{attempt.userCode}</code>
            {attempt.userCode && <CopyButton text={attempt.userCode} label={t('Copy code')} />}
          </div>
          <Button
            variant="outline"
            disabled={poll.isPending}
            onClick={() => {
              setPollStopped(false)
              poll.mutate({ connectionId: attempt.connectionId, state: attempt.state })
            }}
          >
            {t('Check status')}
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
              aria-label={t('Authorization code or callback URL')}
              placeholder={t('Paste auth code or callback URL…')}
              required
              maxLength={8192}
              value={callbackInput}
              onChange={(e) => setCallbackInput(e.currentTarget.value)}
            />
          </div>
          <Button type="submit" variant="primary" disabled={act.isPending}>
            {t('Finish connecting')}
          </Button>
        </form>
      )}
    </div>
  )
}

export function renderConnectionsList(
  t: SettingsT,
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
            meta={c.paused ? t('Paused') : subStateLabel(c.state, t)}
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
                {t('Reconnect')}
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
                {c.paused ? t('Resume') : t('Pause')}
              </Button>
            )}
            <Button disabled={act.isPending} onClick={() => setConfirmRemove(c)}>
              {t('Disconnect', { ns: 'auth' })}
            </Button>
          </Row>
        )
      })}
    </CardList>
  )
}

export function renderModelRouting(
  t: SettingsT,
  order: {
    data: ModelOrderData | undefined
    error: unknown
    isPending: boolean
    refetch: () => unknown
  },
) {
  const data = order.data
  return (
    <div className="flex flex-col gap-4">
      <Notice error={order.error} retry={order.refetch} />
      {order.isPending && <p role="status">{t('Loading model routing…')}</p>}
      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard
              label={t('Execution location')}
              value={
                (data.location === 'cloud' ? 'Mikka Cloud' : t('Local device')) +
                ' · ' +
                (data.cloudReady ? t('Cloud ready') : t('Cloud not ready'))
              }
            />
            <StatCard
              label={t('Defaults')}
              value={t('{{agent}} · {{effort}} effort', {
                agent: agentLabel(data.preferredHarness),
                effort: effortLabel(data.defaultEffort, t),
              })}
            />
          </div>
          <Block title={t('Model routing')}>
            {!data.entries.length ? (
              <p className="text-muted-foreground">{t('No model entries')}</p>
            ) : (
              <CardList>
                {data.entries.map((e) => (
                  <Row key={e.id} title={e.model} meta={agentLabel(e.harness)}>
                    <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                      {e.block
                        ? t('Blocked · {{reason}}', { reason: blockReasonLabel(e.block.reason, t) })
                        : data.cloudModels[e.id] === 'ready'
                          ? t('Available on cloud')
                          : t('Connected')}
                    </span>
                  </Row>
                ))}
              </CardList>
            )}
          </Block>
          <Block title={t('Available models · {{count, number}}', { count: data.candidates.length })}>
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
