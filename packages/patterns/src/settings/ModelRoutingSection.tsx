import { useState } from 'react'
import type { api, SubscriptionConnection, SubscriptionProvider } from '@mikka/client'
import { Button, Disclosure, Input, SegmentedControl } from '@mikka/ui'
import { Building2, Cpu, KeyRound, Search, Sparkles } from 'lucide-react'
import { Notice } from '../controls'
import {
  agentLabel,
  Block,
  CardList,
  EmptyStateCard,
  Row,
  SettingsSkeleton,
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
      <div data-slot="credential-boundaries">
        <CardList>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
            <span aria-hidden="true" className="models-provider-tile">
              <KeyRound />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">{t('Personal credentials')}</span>
                <StatusPill tone="working">{t('Personal')}</StatusPill>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('Personal subscriptions and API keys serve only your own threads.')}
              </p>
            </div>
          </div>
          <div className="flex min-h-14 items-center gap-3 px-4 py-2.5">
            <span aria-hidden="true" className="models-provider-tile">
              <Building2 />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">{t('Workspace credentials')}</span>
                <StatusPill tone="neutral">{t('Workspace', { ns: 'personal' })}</StatusPill>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('Workspace API keys and Mikka credits serve team threads in this workspace.')}
              </p>
            </div>
          </div>
        </CardList>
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
  const readyCount = group.entries.filter((entry) => !entry.block).length
  const nameBySlug = new Map(group.candidates.map((c) => [c.model, c.name]))
  return (
    <article
      data-slot="provider-model-card"
      className="models-provider-card overflow-hidden rounded-xl border bg-card"
    >
      <Disclosure
        defaultOpen
        trigger={
          <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2 pr-1">
            <span className="flex min-w-0 items-center gap-2.5">
              <span aria-hidden="true" className="models-provider-tile">
                {group.provider === 'claude' ? <Sparkles /> : <Cpu />}
              </span>
              <span className="truncate text-sm font-medium text-foreground">{group.label}</span>
              <StatusPill tone="neutral">
                {t('{{ready, number}}/{{total, number}} ready', {
                  ready: readyCount,
                  total: group.entries.length,
                })}
              </StatusPill>
            </span>
            <StatusPill tone={group.subscriptionConnected ? 'success' : 'working'} dot>
              {group.subscriptionConnected ? t('Subscription connected') : t('Cloud credits')}
            </StatusPill>
          </span>
        }
      >
        <div className="flex flex-col divide-y border-t">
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
            const displayName = nameBySlug.get(entry.model) ?? entry.model
            return (
              <div
                key={entry.id}
                data-off={entry.block ? 'true' : undefined}
                className="models-row flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <div className="models-row-label flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground wrap-anywhere">{displayName}</span>
                  {displayName !== entry.model && (
                    <code className="text-xs text-muted-foreground wrap-anywhere">{entry.model}</code>
                  )}
                </div>
                <StatusPill tone={tone} dot>
                  {badge}
                </StatusPill>
              </div>
            )
          })}
        </div>
      </Disclosure>
    </article>
  )
}

function ModelRoutingDirectory({
  t,
  data,
  routingGroups,
}: {
  t: SettingsT
  data: ModelOrderData
  routingGroups: readonly ProviderModelGroup[]
}) {
  const [harnessFilter, setHarnessFilter] = useState('all')
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()

  const filteredGroups = routingGroups
    .filter((group) => harnessFilter === 'all' || group.harness === harnessFilter)
    .map((group) => {
      if (!needle) return group
      const nameBySlug = new Map(group.candidates.map((c) => [c.model, c.name]))
      return {
        ...group,
        entries: group.entries.filter((entry) => {
          const hay = (
            entry.model +
            ' ' +
            (nameBySlug.get(entry.model) ?? '') +
            ' ' +
            group.label
          ).toLowerCase()
          return hay.includes(needle)
        }),
      }
    })
    .filter((group) => group.entries.length > 0)

  return (
    <Block title={t('Model routing')}>
      {!routingGroups.length ? (
        <EmptyStateCard icon={<Cpu />} title={t('No model entries')} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {routingGroups.length > 1 && (
              <div className="max-w-full overflow-x-auto">
                <SegmentedControl
                  label={t('Filter models')}
                  value={harnessFilter}
                  onValueChange={setHarnessFilter}
                  options={[
                    { value: 'all', label: t('All') },
                    ...routingGroups.map((g) => ({ value: g.harness, label: g.label })),
                  ]}
                />
              </div>
            )}
            <div className="w-full sm:w-56">
              <Input
                type="search"
                aria-label={t('Filter models')}
                placeholder={t('Search models…')}
                maxLength={80}
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </div>
          </div>
          {!filteredGroups.length ? (
            <EmptyStateCard
              icon={<Search />}
              title={t('No models match this filter')}
              action={
                <Button
                  variant="outline"
                  onClick={() => {
                    setHarnessFilter('all')
                    setQuery('')
                  }}
                >
                  {t('Clear filters')}
                </Button>
              }
            />
          ) : (
            <div data-slot="provider-model-groups" className="flex flex-col gap-2.5">
              {filteredGroups.map((group) => (
                <ProviderModelCard key={group.harness} t={t} group={group} cloudModels={data.cloudModels} />
              ))}
            </div>
          )}
        </div>
      )}
    </Block>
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
  const shownModels = data ? new Set(data.entries.map((entry) => entry.harness + ':' + entry.model)) : null
  const extraCandidates =
    data && shownModels ? data.candidates.filter((c) => !shownModels.has(c.harness + ':' + c.model)) : []
  return (
    <div className="flex flex-col gap-5">
      <Notice error={order.error} retry={order.refetch} />
      {order.isPending && <SettingsSkeleton label={t('Loading model routing')} variant="rows" count={3} />}
      {data && (
        <>
          <Block title={t('Defaults')}>
            <CardList>
              <Row
                title={t('Execution location')}
                meta={data.location === 'cloud' ? 'Mikka Cloud' : t('Local device')}
              >
                <StatusPill tone={data.cloudReady ? 'success' : 'attention'} dot>
                  {data.cloudReady ? t('Cloud ready') : t('Cloud not ready')}
                </StatusPill>
              </Row>
              <Row
                title={t('Default agent')}
                meta={t('{{agent}} · {{effort}} effort', {
                  agent: agentLabel(data.preferredHarness),
                  effort: effortLabel(data.defaultEffort, t),
                })}
              />
            </CardList>
          </Block>
          <ModelRoutingDirectory t={t} data={data} routingGroups={routingGroups} />
          {extraCandidates.length > 0 && (
            <Block title={t('Available models · {{count, number}}', { count: extraCandidates.length })}>
              <CardList>
                {extraCandidates.map((c) => (
                  <div
                    key={c.model + ':' + c.harness}
                    className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-sm font-medium text-foreground wrap-anywhere">{c.name}</span>
                      <code className="text-xs text-muted-foreground wrap-anywhere">{c.model}</code>
                    </div>
                    <StatusPill tone="neutral">{agentLabel(c.harness)}</StatusPill>
                  </div>
                ))}
              </CardList>
            </Block>
          )}
        </>
      )}
    </div>
  )
}
