import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type InboxItem } from '@mikka/client'
import { Button, Kbd, Picker, SegmentedControl } from '@mikka/ui'
import { ListFilter, Sparkles } from 'lucide-react'
import { localZone, Notice, useIntentKey } from './controls'
import {
  factoryStageLabel,
  formatRelativeInboxTime,
  INBOX_ATTENTION_BADGE,
  INBOX_PENDING_ATTENTION_KINDS,
  inboxBlockReasonLabel,
  inboxCompletionLabel,
  inboxItemKey,
  inboxSourceLabel,
  resolveInboxAttentionKind,
  type InboxAttentionFilter,
} from './FactoryProjection'
import { AgentBrandMark, serviceNames } from './ProviderMark'
import { InboxKindGlyph } from './InboxDetailViews'

export type MasterTab = 'open' | 'done'

function InboxRow({
  item,
  tab,
  selected,
  unread,
  sending,
  onSelect,
}: {
  item: InboxItem
  tab: MasterTab
  selected: boolean
  unread: boolean
  sending: boolean
  onSelect: () => void
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const kind = resolveInboxAttentionKind(item)
  const at = item.completion?.at ?? item.occurredAt
  const context =
    tab === 'done'
      ? inboxCompletionLabel(item)
      : (inboxBlockReasonLabel(item.reason) ??
        (item.factoryStage ? factoryStageLabel(item.factoryStage) : inboxSourceLabel(item.source)))
  const title = item.question || item.title || t('Untitled thread')
  const thread = item.question && item.title !== item.question && item.title

  return (
    <li data-slot="inbox-item" data-sending={sending || undefined} className="inbox-row">
      <Button
        variant="row"
        aria-pressed={selected}
        title={thread ? `${thread} · ${title}` : title}
        onClick={onSelect}
      >
        <span className="flex w-full min-w-0 items-start gap-3">
          <span className="inbox-row-glyph flex h-5 w-4 shrink-0 items-center justify-center">
            <InboxKindGlyph kind={kind} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-normal text-foreground" dir="auto">
              {title}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
              <span className="min-w-0 truncate" dir="auto">
                {thread || context}
              </span>
              {at && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="shrink-0 tabular-nums">{formatRelativeInboxTime(at, i18n.language)}</span>
                </>
              )}
            </span>
          </span>
          <span
            aria-hidden="true"
            data-slot="inbox-unread-dot"
            data-on={unread || undefined}
            className="inbox-dot shrink-0"
          />
        </span>
      </Button>
    </li>
  )
}

function InboxListHeader({
  tab,
  kindFilter,
  openCount,
  onTabChange,
  onFilterChange,
  onOpenSuggestions,
}: {
  tab: MasterTab
  kindFilter: InboxAttentionFilter
  openCount: number
  onTabChange: (next: MasterTab) => void
  onFilterChange: (next: InboxAttentionFilter) => void
  onOpenSuggestions: () => void
}) {
  const { t } = useTranslation(['shell', 'factory'])
  return (
    <header className="inbox-list-head flex h-12 shrink-0 items-center justify-between gap-2 border-b px-3">
      <h1 className="flex min-w-0 items-baseline gap-2 text-sm font-medium text-foreground">
        <span>{t('Inbox')}</span>
        {openCount > 0 && (
          <span data-slot="inbox-open-count" className="font-normal tabular-nums text-muted-foreground">
            {openCount}
          </span>
        )}
      </h1>
      <div className="flex shrink-0 items-center gap-1">
        <SegmentedControl
          label={t('Inbox filter')}
          value={tab}
          options={[
            { value: 'open', label: t('Open', { ns: 'factory' }) },
            { value: 'done', label: t('Done', { ns: 'factory' }) },
          ]}
          onValueChange={(next) => onTabChange(next as MasterTab)}
        />
        {tab === 'open' && (
          <span
            className="inbox-filter-wrap relative inline-flex"
            data-filtered={kindFilter !== 'all' ? 'true' : undefined}
          >
            <Picker
              label={t('Filter by attention type', { ns: 'factory' })}
              value={kindFilter}
              items={[
                { id: 'all', label: t('All', { ns: 'factory' }) },
                ...INBOX_PENDING_ATTENTION_KINDS.map((id) => ({
                  id,
                  label: t(INBOX_ATTENTION_BADGE[id].label, { ns: 'factory' }),
                })),
                { id: 'snoozed', label: t('Snoozed') },
              ]}
              change={(next) => onFilterChange(next as InboxAttentionFilter)}
            >
              <ListFilter aria-hidden="true" />
            </Picker>
          </span>
        )}
        <Button
          variant="icon"
          aria-label={t('View today’s suggestions')}
          title={t('View today’s suggestions')}
          onClick={onOpenSuggestions}
        >
          <Sparkles aria-hidden="true" />
        </Button>
      </div>
    </header>
  )
}

function InboxShortcuts({ navigate, optionCount }: { navigate: boolean; optionCount: number }) {
  const { t } = useTranslation(['shell', 'factory'])
  const lastKey = Math.min(optionCount, 9)
  return (
    <div
      data-slot="inbox-shortcuts"
      data-navigate={navigate || undefined}
      className="hidden sm:flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground pointer-coarse:hidden"
    >
      {navigate && (
        <span className="inline-flex items-center gap-1">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
          {t('Navigate', { ns: 'factory' })}
        </span>
      )}
      {lastKey > 0 && (
        <span data-inbox-key="1" className="inline-flex items-center gap-1">
          <Kbd>1</Kbd>
          {lastKey > 1 && (
            <>
              <span aria-hidden="true">–</span>
              <Kbd>{String(lastKey)}</Kbd>
            </>
          )}
          {t('Pick', { ns: 'factory' })}
        </span>
      )}
      <span data-inbox-key="L" className="inline-flex items-center gap-1">
        <Kbd>L</Kbd>
        {t('Later', { ns: 'factory' })}
      </span>
      <span data-inbox-key="R" className="inline-flex items-center gap-1">
        <Kbd>R</Kbd>
        {t('Reply')}
      </span>
    </div>
  )
}

export function InboxListPane(p: {
  narrow: boolean
  tab: MasterTab
  kindFilter: InboxAttentionFilter
  openCount: number
  items: InboxItem[]
  optionCount: number
  activeKey: string | null
  readKeys: ReadonlySet<string>
  sendingKey: string | null
  error: unknown
  isPending: boolean
  isSuccess: boolean
  isFetching: boolean
  hasNextPage: boolean
  onRefetch: () => void
  onFetchNext: () => void
  onTabChange: (next: MasterTab) => void
  onFilterChange: (next: InboxAttentionFilter) => void
  onSelect: (key: string) => void
  onOpenSuggestions: () => void
}) {
  const { t } = useTranslation(['shell', 'factory'])
  return (
    <aside
      data-slot="inbox-list-pane"
      tabIndex={-1}
      data-narrow={p.narrow || undefined}
      aria-label={t('Inbox items', { ns: 'factory' })}
      className="inbox-list-pane flex min-h-0 min-w-0 w-72 shrink-0 flex-col border-r"
    >
      <InboxListHeader
        tab={p.tab}
        kindFilter={p.kindFilter}
        openCount={p.openCount}
        onTabChange={p.onTabChange}
        onFilterChange={p.onFilterChange}
        onOpenSuggestions={p.onOpenSuggestions}
      />
      <div data-scroll-restoration-id="inbox" className="capy-scroll min-h-0 flex-1 px-2 pt-1.5 pb-4">
        <Notice error={p.error} retry={p.onRefetch} />
        {p.isPending && (
          <p role="status" className="px-3 py-2.5 text-xs text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        )}
        {p.isSuccess && p.items.length === 0 && !p.hasNextPage && (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">
            {p.tab === 'open'
              ? t('Nothing waiting on you', { ns: 'factory' })
              : t('Nothing done yet', { ns: 'factory' })}
          </p>
        )}
        {p.isSuccess && p.items.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {p.items.map((item) => {
              const itemKey = inboxItemKey(item)
              return (
                <InboxRow
                  key={itemKey}
                  item={item}
                  tab={p.tab}
                  selected={p.activeKey === itemKey}
                  unread={p.tab === 'open' && !p.readKeys.has(itemKey)}
                  sending={p.sendingKey === itemKey}
                  onSelect={() => p.onSelect(itemKey)}
                />
              )
            })}
          </ul>
        )}
        {p.hasNextPage && (
          <div className="px-1 pt-2">
            <Button disabled={p.isFetching} onClick={p.onFetchNext}>
              {t('Load more')}
            </Button>
          </div>
        )}
      </div>
      <InboxShortcuts navigate={p.items.length > 1} optionCount={p.optionCount} />
    </aside>
  )
}

export function InboxSuggestions({ scope }: { scope: string }) {
  const { t, i18n } = useTranslation('shell')
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const intents = useIntentKey()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), i18n.language, intents.keyFor('suggestions')),
    onSuccess: async (data) => {
      intents.clear('suggestions')
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  return (
    <div className="capy-scroll h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-semibold">{t('Today’s suggestions')}</h1>
          <Button variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? t('Refreshing…') : t('Refresh suggestions')}
          </Button>
        </div>
        <Notice
          error={list.error ?? refresh.error}
          retry={list.error ? list.refetch : () => refresh.mutate()}
        />
        {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
        {list.data?.groups.length === 0 && (
          <p className="text-muted-foreground">{t('No suggestions today')}</p>
        )}
        {!list.error &&
          list.data?.groups.map((g) => (
            <section key={g.source} className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 text-muted-foreground">
                <AgentBrandMark brand={g.source} />
                {serviceNames[g.source]}
              </h2>
              {g.items.map((i) => (
                <p key={i.id} className="border-t py-3 wrap-anywhere">
                  {i.url && i.url.startsWith('https://') ? (
                    <a href={i.url} rel="noreferrer" target="_blank" className="hover:underline">
                      {i.title}
                    </a>
                  ) : (
                    i.title
                  )}
                </p>
              ))}
            </section>
          ))}
      </div>
    </div>
  )
}
