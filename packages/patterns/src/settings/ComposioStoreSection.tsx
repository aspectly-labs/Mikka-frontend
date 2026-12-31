import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import type { ComposioAccount, ComposioCategory, ComposioStoreApp } from '@mikka/client'
import { Button, Input, Picker, SegmentedControl } from '@mikka/ui'
import { Blocks, ChevronDown, Search } from 'lucide-react'
import { Notice } from '../controls'
import { ComposioAppModal } from './ComposioAppModal'
import { isSafeHttpsUrl, pluginsApi } from './pluginsClient'
import { TelegramCard } from './TelegramCard'
import { Block, EmptyStateCard, IconTile, SettingsSkeleton, StatusPill } from './shared'

type StoreTab = 'popular' | 'latest' | 'all' | 'connected'
const PAGE_SIZE = 24

function filterApps(
  apps: ComposioStoreApp[],
  popular: string[],
  latest: string[],
  categoryApps: Set<string> | null,
  connectedSet: Set<string>,
  tab: StoreTab,
  query: string,
) {
  const byId = new Map(apps.map((app) => [app.id, app]))
  let ordered: ComposioStoreApp[]
  if (tab === 'popular' && popular.length) {
    ordered = popular.map((id) => byId.get(id)).filter((a): a is ComposioStoreApp => Boolean(a))
  } else if (tab === 'latest' && latest.length) {
    ordered = latest.map((id) => byId.get(id)).filter((a): a is ComposioStoreApp => Boolean(a))
  } else {
    ordered = apps
  }
  const needle = query.trim().toLowerCase()
  return ordered.filter((app) => {
    if (tab === 'connected' && !connectedSet.has(app.id)) return false
    if (categoryApps && !categoryApps.has(app.id)) return false
    if (!needle) return true
    return (app.name + ' ' + app.id + ' ' + app.description).toLowerCase().includes(needle)
  })
}

function StoreAppCard({
  app,
  accountCount,
  onOpen,
}: {
  app: ComposioStoreApp
  accountCount: number
  onOpen: () => void
}) {
  const { t } = useTranslation('settings')
  const connected = accountCount > 0
  return (
    <article
      data-slot="composio-app-card"
      className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <IconTile tone={connected ? 'success' : 'neutral'}>
            {isSafeHttpsUrl(app.iconUrl) ? (
              <img src={app.iconUrl} alt="" aria-hidden="true" className="size-5 rounded-md" />
            ) : (
              <Blocks />
            )}
          </IconTile>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate font-medium text-foreground">{app.name}</span>
            {app.categories[0] && (
              <span className="truncate text-xs text-muted-foreground">{app.categories[0].name}</span>
            )}
          </div>
        </div>
        {connected ? (
          <StatusPill tone="success" dot>
            {t('Connected')}
          </StatusPill>
        ) : app.connect === 'none' ? (
          <StatusPill tone="neutral">{t('No auth required')}</StatusPill>
        ) : app.connect === 'credentials' ? (
          <StatusPill tone="working">{t('Credentials')}</StatusPill>
        ) : null}
      </div>
      {app.description && (
        <p className="truncate text-xs text-muted-foreground" title={app.description}>
          {app.description}
        </p>
      )}
      <div className="flex items-center justify-end border-t pt-3">
        <Button variant="outline" onClick={onOpen}>
          {connected ? t('Manage') : t('Connect')}
        </Button>
      </div>
    </article>
  )
}

function StoreFilterToolbar({
  tab,
  categoryId,
  categories,
  search,
  onTab,
  onCategory,
  onSearch,
}: {
  tab: StoreTab
  categoryId: string
  categories: ComposioCategory[]
  search: string
  onTab: (next: StoreTab) => void
  onCategory: (id: string) => void
  onSearch: (q: string) => void
}) {
  const { t } = useTranslation('settings')
  const items = [{ id: 'all', label: t('All') }, ...categories.map((c) => ({ id: c.id, label: c.name }))]
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label={t('App store')}
          value={tab}
          onValueChange={(next) => onTab(next as StoreTab)}
          options={[
            { value: 'popular', label: t('Popular') },
            { value: 'latest', label: t('Latest') },
            { value: 'all', label: t('All') },
            { value: 'connected', label: t('Connected') },
          ]}
        />
        {categories.length > 0 && (
          <Picker label={t('Category')} value={categoryId} items={items} change={onCategory}>
            <span className="truncate">{items.find((i) => i.id === categoryId)?.label ?? t('All')}</span>
            <ChevronDown />
          </Picker>
        )}
      </div>
      <div className="w-full sm:w-64">
        <Input
          type="search"
          aria-label={t('Search apps…')}
          placeholder={t('Search apps…')}
          maxLength={80}
          value={search}
          onChange={(e) => onSearch(e.currentTarget.value)}
        />
      </div>
    </div>
  )
}

function StoreResultsGrid({
  visibleApps,
  limit,
  accountsByToolkit,
  hasActiveFilters,
  onClearFilters,
  onOpen,
  onLoadMore,
}: {
  visibleApps: ComposioStoreApp[]
  limit: number
  accountsByToolkit: Map<string, ComposioAccount[]>
  hasActiveFilters: boolean
  onClearFilters: () => void
  onOpen: (target: { id: string; name: string }) => void
  onLoadMore: () => void
}) {
  const { t } = useTranslation('settings')
  if (!visibleApps.length) {
    return (
      <EmptyStateCard
        icon={<Search />}
        title={t('No matching apps')}
        action={
          hasActiveFilters ? (
            <Button variant="outline" onClick={onClearFilters}>
              {t('Clear filters')}
            </Button>
          ) : undefined
        }
      />
    )
  }
  return (
    <>
      <div data-slot="composio-store-grid" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibleApps.slice(0, limit).map((app) => (
          <StoreAppCard
            key={app.id}
            app={app}
            accountCount={accountsByToolkit.get(app.id)?.length ?? 0}
            onOpen={() => onOpen({ id: app.id, name: app.name })}
          />
        ))}
      </div>
      {visibleApps.length > limit && (
        <div className="flex justify-center">
          <Button variant="outline" onClick={onLoadMore}>
            {t('Load more')}
          </Button>
        </div>
      )}
    </>
  )
}

function groupAccountsByToolkit(accounts: readonly ComposioAccount[]) {
  const map = new Map<string, ComposioAccount[]>()
  for (const acc of accounts) {
    const list = map.get(acc.toolkit) ?? []
    list.push(acc)
    map.set(acc.toolkit, list)
  }
  return map
}

export function ComposioStoreSection({
  scope,
  parentCategory,
  parentQuery,
}: {
  scope: string
  parentCategory: 'all' | 'code_issues' | 'messaging' | 'connected'
  parentQuery: string
}) {
  const { t } = useTranslation('settings')
  const [tab, setTab] = useState<StoreTab>('popular')
  const [categoryId, setCategoryId] = useState('all')
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [selected, setSelected] = useState<{ id: string; name: string } | null>(null)

  const catalog = useQuery({
    queryKey: [scope, 'composioCatalog'],
    queryFn: ({ signal }) => pluginsApi.composioCatalog(signal),
  })
  const accounts = useQuery({
    queryKey: [scope, 'composio'],
    queryFn: ({ signal }) => pluginsApi.composioAccounts(signal),
  })

  const accountsByToolkit = useMemo(
    () => groupAccountsByToolkit(accounts.data?.accounts ?? []),
    [accounts.data],
  )
  const connectedSet = useMemo(() => new Set(accountsByToolkit.keys()), [accountsByToolkit])
  const categoryApps = useMemo(() => {
    const found = categoryId === 'all' ? undefined : catalog.data?.categories.find((c) => c.id === categoryId)
    return found ? new Set(found.apps) : null
  }, [catalog.data, categoryId])

  const effectiveQuery = search.trim() || parentQuery.trim()
  const effectiveTab: StoreTab =
    parentCategory === 'connected' ? 'connected' : effectiveQuery && tab !== 'connected' ? 'all' : tab
  const visibleApps = useMemo(
    () =>
      filterApps(
        catalog.data?.apps ?? [],
        catalog.data?.popular ?? [],
        catalog.data?.latest ?? [],
        categoryApps,
        connectedSet,
        effectiveTab,
        effectiveQuery,
      ),
    [catalog.data, categoryApps, connectedSet, effectiveTab, effectiveQuery],
  )
  const resetPage = () => setLimit(PAGE_SIZE)

  return (
    <div data-slot="integrations-extensions" className="flex flex-col gap-6 pt-2">
      <TelegramCard scope={scope} category={parentCategory} query={parentQuery} />
      <Block
        title={t('App store')}
        action={
          connectedSet.size > 0 ? (
            <StatusPill tone="success" dot>
              {t('{{count, number}} connected', { count: connectedSet.size })}
            </StatusPill>
          ) : undefined
        }
      >
        <Notice
          error={catalog.error ?? accounts.error}
          retry={() => {
            void catalog.refetch()
            void accounts.refetch()
          }}
        />
        {catalog.isPending ? (
          <SettingsSkeleton label={t('Loading integration status')} variant="cards" count={2} />
        ) : catalog.data && !catalog.data.configured ? (
          <EmptyStateCard icon={<Blocks />} title={t('App store not configured')} />
        ) : catalog.data ? (
          <div className="flex flex-col gap-3">
            <StoreFilterToolbar
              tab={tab}
              categoryId={categoryId}
              categories={catalog.data.categories}
              search={search}
              onTab={(next) => (setTab(next), resetPage())}
              onCategory={(id) => (setCategoryId(id), resetPage())}
              onSearch={(q) => (setSearch(q), resetPage())}
            />
            <StoreResultsGrid
              visibleApps={visibleApps}
              limit={limit}
              accountsByToolkit={accountsByToolkit}
              hasActiveFilters={Boolean(search || categoryId !== 'all' || tab !== 'all')}
              onClearFilters={() => {
                setSearch('')
                setCategoryId('all')
                setTab('all')
              }}
              onOpen={setSelected}
              onLoadMore={() => setLimit((n) => n + PAGE_SIZE)}
            />
          </div>
        ) : null}
      </Block>
      {selected && (
        <ComposioAppModal
          scope={scope}
          toolkit={selected.id}
          appName={selected.name}
          accounts={accountsByToolkit.get(selected.id) ?? []}
          callbackReady={Boolean(accounts.data?.callbackVerifierConfigured)}
          close={() => setSelected(null)}
        />
      )}
    </div>
  )
}
