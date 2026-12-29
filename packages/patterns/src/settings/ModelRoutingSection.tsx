import type { api, SubscriptionConnection, SubscriptionProvider } from '@mikka/client'
import { Building2, Cpu, KeyRound, Sparkles } from 'lucide-react'
import { Notice } from '../controls'
import {
  agentLabel,
  Block,
  EmptyStateCard,
  IconTile,
  SettingsSkeleton,
  StatCard,
  StatusPill,
  type SettingsT,
  type Tone,
} from './shared'

export type ModelOrderData = Awaited<ReturnType<typeof api.modelOrder>>

export type ProviderModelGroup = {
  harness: string
  provider: SubscriptionProvider | null
  label: string
  subscriptionConnected: boolean
  entries: ModelOrderData['entries']
  candidates: ModelOrderData['candidates']
}

function harnessToProvider(harness: string): SubscriptionProvider | null {
  if (harness === 'claude_code' || harness === 'claude') return 'claude'
  if (harness === 'codex') return 'codex'
  return null
}

export function groupModelsByProvider(
  order: ModelOrderData,
  connections: readonly SubscriptionConnection[] = [],
): ProviderModelGroup[] {
  const map = new Map<string, ProviderModelGroup>()
  const ensure = (harness: string) => {
    const existing = map.get(harness)
    if (existing) return existing
    const provider = harnessToProvider(harness)
    const subscriptionConnected = Boolean(
      provider && connections.some((c) => c.provider === provider && c.state === 'connected' && !c.paused),
    )
    const created: ProviderModelGroup = {
      harness,
      provider,
      label: agentLabel(harness),
      subscriptionConnected,
      entries: [],
      candidates: [],
    }
    map.set(harness, created)
    return created
  }
  for (const entry of order.entries) ensure(entry.harness).entries.push(entry)
  for (const cand of order.candidates) ensure(cand.harness).candidates.push(cand)
  return [...map.values()]
}

function effortLabel(id: string, t: SettingsT) {
  if (id === 'low') return t('Low')
  if (id === 'medium') return t('Medium')
  if (id === 'high') return t('High')
  if (id === 'xhigh') return t('Extra high')
  if (id === 'max') return t('Max')
  return id
}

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

const blockReasonLabel = (reason: string, t: SettingsT) =>
  reason === 'modelGone'
    ? t('Model unavailable', { ns: 'threads' })
    : Object.hasOwn(BLOCK_REASON_KEYS, reason)
      ? t(BLOCK_REASON_KEYS[reason as keyof typeof BLOCK_REASON_KEYS])
      : t('Unavailable')

export function renderCredentialBoundaries(t: SettingsT) {
  return (
    <Block title={t('Credential boundaries')}>
      <div data-slot="credential-boundaries" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
          <IconTile tone="working">
            <KeyRound />
          </IconTile>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-foreground">{t('Personal credentials')}</span>
              <StatusPill tone="working">{t('Personal')}</StatusPill>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('Personal subscriptions and API keys serve only your own threads.')}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-xl border bg-card p-4">
          <IconTile tone="neutral">
            <Building2 />
          </IconTile>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-foreground">{t('Workspace credentials')}</span>
              <StatusPill tone="neutral">{t('Workspace', { ns: 'personal' })}</StatusPill>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('Workspace API keys and Mikka credits serve team threads in this workspace.')}
            </p>
          </div>
        </div>
      </div>
    </Block>
  )
}

function ProviderModelCard({
  t,
  group,
  cloudModels,
}: {
  t: SettingsT
  group: ProviderModelGroup
  cloudModels: Record<string, string>
}) {
  return (
    <article data-slot="provider-model-card" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex items-start justify-between gap-2 border-b pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconTile tone={group.subscriptionConnected ? 'success' : 'working'}>
            {group.provider === 'claude' ? <Sparkles /> : <Cpu />}
          </IconTile>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="text-sm font-medium text-foreground">{group.label}</span>
            <span className="text-xs text-muted-foreground">
              {t('{{count, number}} models', { count: group.entries.length })}
            </span>
          </div>
        </div>
        <StatusPill tone={group.subscriptionConnected ? 'success' : 'working'} dot>
          {group.subscriptionConnected ? t('Subscription connected') : t('Cloud credits')}
        </StatusPill>
      </div>
      <div className="flex flex-col gap-2">
        {group.entries.map((entry) => {
          const tone: Tone = entry.block
            ? 'attention'
            : cloudModels[entry.id] === 'ready'
              ? 'success'
              : 'working'
          const badge = entry.block
            ? t('Blocked · {{reason}}', { reason: blockReasonLabel(entry.block.reason, t) })
            : cloudModels[entry.id] === 'ready'
              ? t('Available on cloud')
              : t('Connected')
          return (
            <div key={entry.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <code className="rounded-md bg-muted px-2 py-0.5 text-foreground wrap-anywhere">
                {entry.model}
              </code>
              <StatusPill tone={tone} dot>
                {badge}
              </StatusPill>
            </div>
          )
        })}
      </div>
    </article>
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
  connections: readonly SubscriptionConnection[] = [],
) {
  const data = order.data
  const routingGroups = data
    ? groupModelsByProvider(data, connections).filter((g) => g.entries.length > 0)
    : []
  return (
    <div className="flex flex-col gap-4">
      <Notice error={order.error} retry={order.refetch} />
      {order.isPending && <SettingsSkeleton label={t('Loading model routing')} variant="cards" count={2} />}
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
            {!routingGroups.length ? (
              <EmptyStateCard icon={<Cpu />} title={t('No model entries')} />
            ) : (
              <div data-slot="provider-model-groups" className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {routingGroups.map((group) => (
                  <ProviderModelCard key={group.harness} t={t} group={group} cloudModels={data.cloudModels} />
                ))}
              </div>
            )}
          </Block>
          <Block title={t('Available models · {{count, number}}', { count: data.candidates.length })}>
            {!data.candidates.length ? (
              <EmptyStateCard icon={<Cpu />} title={t('No model entries')} />
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.candidates.map((c) => (
                  <div
                    key={c.model + ':' + c.harness}
                    className="flex items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3"
                  >
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-sm font-medium text-foreground wrap-anywhere">{c.name}</span>
                      <span className="text-xs text-muted-foreground wrap-anywhere">{c.model}</span>
                    </div>
                    <StatusPill tone="neutral">{agentLabel(c.harness)}</StatusPill>
                  </div>
                ))}
              </div>
            )}
          </Block>
        </>
      )}
    </div>
  )
}
