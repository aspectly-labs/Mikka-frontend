import { useState } from 'react'
import type { api, SubscriptionConnection } from '@mikka/client'
import { Button, Disclosure, Input, SegmentedControl } from '@mikka/ui'
import { Building2, Cpu, KeyRound, Search } from 'lucide-react'
import { modelAccountSuffixes } from '../accountLabels'
import { workerKey } from '../ModelPicker'
import { Notice } from '../controls'
import { AgentBrandMark, agentLabel, harnessBrand, providerBrand } from '../ProviderMark'
import {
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

type Candidate = ModelOrderData['candidates'][number]
type Entry = ModelOrderData['entries'][number] & Pick<Candidate, 'name' | 'accountLabel'>

export type ProviderModelGroup = {
  harness: string
  label: string
  subscriptionConnected: boolean
  entries: Entry[]
  candidates: ModelOrderData['candidates']
}

const modelKey = (item: Pick<Candidate, 'model' | 'harness' | 'source'>) =>
  item.harness + ':' + workerKey(item)

export function groupModelsByProvider(
  order: ModelOrderData,
  connections: readonly SubscriptionConnection[] = [],
): ProviderModelGroup[] {
  const map = new Map<string, ProviderModelGroup>()
  const ensure = (harness: string) => {
    const existing = map.get(harness)
    if (existing) return existing
    const created: ProviderModelGroup = {
      harness,
      label: agentLabel(harness),
      subscriptionConnected: false,
      entries: [],
      candidates: [],
    }
    map.set(harness, created)
    return created
  }
  const offers = new Map(order.candidates.map((item) => [modelKey(item), item]))
  for (const entry of order.entries) {
    const group = ensure(entry.harness)
    const offer = offers.get(modelKey(entry))
    group.entries.push({ ...entry, name: offer?.name || entry.model, accountLabel: offer?.accountLabel })
    const { source } = entry
    if (source.kind === 'subscription') {
      group.subscriptionConnected ||= connections.some(
        (c) =>
          c.id === source.connectionId &&
          c.provider === entry.provider &&
          c.state === 'connected' &&
          !c.paused,
      )
    }
  }
  for (const cand of offers.values()) ensure(cand.harness).candidates.push(cand)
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
  gatewayNotConfigured: 'Model gateway not configured',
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
            <span
              aria-hidden="true"
              className="models-provider-tile flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
            >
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
            <span
              aria-hidden="true"
              className="models-provider-tile flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
            >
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

function ModelLabel({ item }: { item: Candidate | Entry }) {
  return (
    <div className="models-row-label flex min-w-0 flex-col gap-0.5">
      <span className="inline-flex items-center gap-2 text-sm font-medium text-foreground wrap-anywhere">
        <AgentBrandMark brand={providerBrand(item.provider)} />
        {item.name}
      </span>
      <span className="text-xs text-muted-foreground wrap-anywhere">
        {item.accountLabel}
        {item.name !== item.model && (
          <>
            {' '}
            · <code>{item.model}</code>
          </>
        )}
      </span>
    </div>
  )
}

function ProviderModelCard({
  t,
  group,
  data,
}: {
  t: SettingsT
  group: ProviderModelGroup
  data: ModelOrderData
}) {
  const readyCount = group.entries.filter((entry) => !entry.block).length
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
              <span
                aria-hidden="true"
                className="models-provider-tile flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
              >
                <AgentBrandMark brand={harnessBrand(group.harness)} size="md" />
              </span>
              <span className="truncate text-sm font-medium text-foreground">{group.label}</span>
              <StatusPill tone="neutral">
                {t('{{ready, number}}/{{total, number}} ready', {
                  ready: readyCount,
                  total: group.entries.length,
                })}
              </StatusPill>
            </span>
            {group.subscriptionConnected && (
              <StatusPill tone="success" dot>
                {t('Subscription connected')}
              </StatusPill>
            )}
          </span>
        }
      >
        <div className="flex flex-col divide-y border-t">
          {group.entries.map((entry) => {
            const onCloud =
              data.location === 'cloud' && data.cloudReady && data.cloudModels[entry.id] === 'ready'
            const tone: Tone = entry.block ? 'attention' : onCloud ? 'success' : 'working'
            const badge = entry.block
              ? t('Blocked · {{reason}}', { reason: blockReasonLabel(entry.block.reason, t) })
              : onCloud
                ? t('Available on cloud')
                : t('Local device')
            return (
              <div
                key={entry.id}
                data-off={entry.block ? 'true' : undefined}
                className="models-row flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <ModelLabel item={entry} />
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

export function filterModels(group: ProviderModelGroup, needle: string, t: SettingsT) {
  const suffix = modelAccountSuffixes([...group.entries, ...group.candidates])
  const shown = new Set(group.entries.map(workerKey))
  function labelled<T extends Entry | Candidate>(item: T) {
    const type = item.source.kind === 'api_key' ? t('API key') : t('Subscription')
    const accountLabel = [type, item.accountLabel].filter(Boolean).join(' · ') + suffix(item)
    return { ...item, accountLabel }
  }
  const matches = (item: Candidate | Entry) =>
    [item.model, item.name, item.accountLabel, group.label].join(' ').toLowerCase().includes(needle)
  return {
    ...group,
    entries: group.entries.map(labelled).filter(matches),
    candidates: group.candidates
      .filter((item) => !shown.has(workerKey(item)))
      .map(labelled)
      .filter(matches),
  }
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

  const visible = routingGroups
    .filter((group) => harnessFilter === 'all' || group.harness === harnessFilter)
    .map((group) => filterModels(group, needle, t))
  const filteredGroups = visible.filter((group) => group.entries.length)
  const extraCandidates = visible.flatMap((group) => group.candidates)

  return (
    <>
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
                      ...routingGroups.map((g) => ({
                        value: g.harness,
                        label: g.label,
                        icon: <AgentBrandMark brand={harnessBrand(g.harness)} />,
                      })),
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
            {!filteredGroups.length && !extraCandidates.length ? (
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
                  <ProviderModelCard key={group.harness} t={t} group={group} data={data} />
                ))}
              </div>
            )}
          </div>
        )}
      </Block>
      {extraCandidates.length > 0 && (
        <Block title={t('Available models · {{count, number}}', { count: extraCandidates.length })}>
          <CardList>
            {extraCandidates.map((c) => (
              <div
                key={modelKey(c)}
                className="flex min-h-14 flex-wrap items-center justify-between gap-2 px-4 py-2.5"
              >
                <ModelLabel item={c} />
                <StatusPill tone="neutral">{agentLabel(c.harness)}</StatusPill>
              </div>
            ))}
          </CardList>
        </Block>
      )}
    </>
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
                {data.location === 'cloud' && (
                  <StatusPill tone={data.cloudReady ? 'success' : 'attention'} dot>
                    {data.cloudReady ? t('Cloud ready') : t('Cloud not ready')}
                  </StatusPill>
                )}
              </Row>
              <Row
                title={t('Default agent')}
                meta={
                  <span className="inline-flex items-center gap-1.5">
                    <AgentBrandMark brand={harnessBrand(data.preferredHarness)} />
                    {t('{{agent}} · {{effort}} effort', {
                      agent: agentLabel(data.preferredHarness),
                      effort: effortLabel(data.defaultEffort, t),
                    })}
                  </span>
                }
              />
            </CardList>
          </Block>
          <ModelRoutingDirectory t={t} data={data} routingGroups={groupModelsByProvider(data, connections)} />
        </>
      )}
    </div>
  )
}
