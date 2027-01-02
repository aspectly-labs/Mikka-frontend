import {
  isTrustedSubscriptionUrl,
  type SubscriptionActionInput,
  type SubscriptionAttempt,
  type SubscriptionConnection,
  type SubscriptionProvider,
  type SubscriptionsView,
} from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { ExternalLink, KeyRound, Pause, Play } from 'lucide-react'
import { accountSuffixes } from '../accountLabels'
import { Notice } from '../controls'
import { AgentBrandMark } from '../ProviderMark'
import { CardList, CopyButton, EmptyStateCard, StatusPill, type SettingsT, type Tone } from './shared'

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

const SUB_STATE_KEYS = {
  connected: 'Connected',
  pending: 'Awaiting authorization',
  refreshing: 'Refreshing',
  publication_pending: 'Syncing',
  reconnect_required: 'Reconnect required',
  disconnected: 'Disconnected',
} as const

const subStateLabel = (state: string, t: SettingsT) =>
  Object.hasOwn(SUB_STATE_KEYS, state)
    ? t(SUB_STATE_KEYS[state as keyof typeof SUB_STATE_KEYS])
    : t('Status error')

const subStateTone = (state: string, paused: boolean): Tone => {
  if (paused || state === 'pending' || state === 'refreshing' || state === 'publication_pending')
    return 'attention'
  if (state === 'connected') return 'success'
  if (state === 'reconnect_required') return 'destructive'
  return 'neutral'
}

export function renderProviderCards(
  t: SettingsT,
  providers: SubscriptionsView['providers'],
  connections: readonly SubscriptionConnection[],
  workspaceId: string,
  act: SubActMutation,
) {
  return (
    <div data-slot="subscription-providers-grid">
      <CardList>
        {providers.map(({ provider, available }) => {
          const activeCount = connections.filter(
            (c) => c.provider === provider && c.state === 'connected',
          ).length
          const pillTone: Tone = activeCount > 0 ? 'success' : available ? 'neutral' : 'attention'
          const pillText =
            activeCount > 0
              ? t('{{count, number}} connected', { count: activeCount })
              : available
                ? t('Not connected')
                : t('Unavailable')
          return (
            <div
              key={provider}
              data-slot="subscription-provider-card"
              className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2.5"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="models-provider-tile flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
                >
                  <AgentBrandMark brand={provider} size="md" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{providerLabel(provider)}</span>
                    <StatusPill tone={pillTone} dot>
                      {pillText}
                    </StatusPill>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {available ? t('Personal subscription supported') : t('Unavailable')}
                  </span>
                </div>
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
          )
        })}
      </CardList>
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

export type DisconnectTarget = Pick<SubscriptionConnection, 'id' | 'revision'> & { label: string }

export function renderConnectionsList(
  t: SettingsT,
  connections: SubscriptionConnection[],
  act: SubActMutation,
  setConfirmRemove: (connection: DisconnectTarget) => void,
) {
  if (!connections.length) {
    return <EmptyStateCard icon={<KeyRound />} title={t('No connected subscriptions yet')} />
  }
  const account = (c: SubscriptionConnection) =>
    providerLabel(c.provider) + ' · ' + (c.account || c.id.slice(0, 8))
  const suffix = accountSuffixes(connections, account, (c) => c.id)
  return (
    <CardList>
      {connections.map((c) => {
        const name = account(c) + suffix(c)
        const needsReconnect = c.state === 'reconnect_required' || c.lastErrorCode === 'acquire_expired'
        const label = c.paused ? t('Paused') : subStateLabel(c.state, t)
        return (
          <div
            key={c.id}
            role="group"
            aria-label={name}
            className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-4 py-2.5"
          >
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="models-provider-tile flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
              >
                <AgentBrandMark brand={c.provider} size="md" />
              </span>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground wrap-anywhere">{name}</span>
                <StatusPill tone={subStateTone(c.state, c.paused)} dot>
                  {label}
                </StatusPill>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
              <Button
                disabled={act.isPending}
                onClick={() => setConfirmRemove({ id: c.id, revision: c.revision, label: name })}
              >
                {t('Disconnect', { ns: 'auth' })}
              </Button>
            </div>
          </div>
        )
      })}
    </CardList>
  )
}
