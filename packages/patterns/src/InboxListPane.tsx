import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type InboxItem } from '@mikka/client'
import { Button, Kbd, Picker, SegmentedControl } from '@mikka/ui'
import { ChevronDown, Sparkles } from 'lucide-react'
import { localZone, Notice, useIntentKey } from './controls'
import {
  factoryStageLabel,
  formatRelativeInboxTime,
  INBOX_ATTENTION_BADGE,
  INBOX_PENDING_ATTENTION_KINDS,
  inboxBlockReasonLabel,
  inboxItemKey,
  resolveInboxAttentionKind,
  type InboxAttentionFilter,
} from './FactoryProjection'
import { InboxKindGlyph } from './InboxItemForms'

export type MasterTab = 'open' | 'done'

function InboxRow({
  item,
  tab,
  selected,
  onSelect,
}: {
  item: InboxItem
  tab: MasterTab
  selected: boolean
  onSelect: () => void
}) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const kind = resolveInboxAttentionKind(item)
  const at = item.completion?.at ?? item.occurredAt
  const context =
    inboxBlockReasonLabel(item.reason) ??
    (item.factoryStage ? factoryStageLabel(item.factoryStage) : item.source)
  const subline = at ? context + ' · ' + formatRelativeInboxTime(at, i18n.language) : context

  return (
    <li data-slot="inbox-item">
      <Button variant="row" aria-pressed={selected} onClick={onSelect}>
        <span className="flex w-full min-w-0 items-start gap-2.5 py-1.5">
          <span className="mt-1 inline-flex shrink-0">
            <InboxKindGlyph kind={kind} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-sm font-medium text-foreground">
              {item.title || t('Untitled thread')}
            </span>
            <span className="truncate text-xs text-muted-foreground">{subline}</span>
          </span>
          {tab === 'open' && (
            <span
              aria-hidden="true"
              data-slot="inbox-unread-dot"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-status-working"
            />
          )}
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
  const filterLabel =
    kindFilter === 'all'
      ? t('All', { ns: 'factory' })
      : kindFilter === 'snoozed'
        ? t('Snoozed')
        : t(INBOX_ATTENTION_BADGE[kindFilter].label, { ns: 'factory' })

  return (
    <div className="flex shrink-0 flex-col gap-2.5 border-b px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="text-base font-semibold">{t('Inbox')}</h1>
          {openCount > 0 && (
            <span
              data-slot="inbox-open-count"
              className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
            >
              {openCount}
            </span>
          )}
        </div>
        <Button
          variant="icon"
          aria-label={t('View today’s suggestions')}
          title={t('View today’s suggestions')}
          onClick={onOpenSuggestions}
        >
          <Sparkles aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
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
            <span className="truncate">{filterLabel}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        )}
      </div>
    </div>
  )
}

export function InboxListPane(p: {
  narrow: boolean
  tab: MasterTab
  kindFilter: InboxAttentionFilter
  openCount: number
  items: InboxItem[]
  activeKey: string | null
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
  const content = (
    <>
      <InboxListHeader
        tab={p.tab}
        kindFilter={p.kindFilter}
        openCount={p.openCount}
        onTabChange={p.onTabChange}
        onFilterChange={p.onFilterChange}
        onOpenSuggestions={p.onOpenSuggestions}
      />
      <div className="capy-scroll flex-1 min-h-0 p-2">
        <Notice error={p.error} retry={p.onRefetch} />
        {p.isPending && (
          <p role="status" className="px-2 py-3 text-xs text-muted-foreground">
            {t('Loading…', { ns: 'common' })}
          </p>
        )}
        {p.isSuccess && p.items.length === 0 && !p.hasNextPage && (
          <p className="px-2 py-3 text-xs text-muted-foreground">{t('No items')}</p>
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
                  onSelect={() => p.onSelect(itemKey)}
                />
              )
            })}
          </ul>
        )}
        {p.hasNextPage && (
          <div className="pt-2">
            <Button disabled={p.isFetching} onClick={p.onFetchNext}>
              {t('Load more')}
            </Button>
          </div>
        )}
      </div>
      <div
        data-slot="inbox-shortcuts"
        className="hidden sm:flex shrink-0 items-center gap-3 border-t px-3 py-2 text-xs text-muted-foreground pointer-coarse:hidden"
      >
        <span className="inline-flex items-center gap-1">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
          {t('Navigate', { ns: 'factory' })}
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>L</Kbd>
          {t('Later', { ns: 'factory' })}
        </span>
        <span className="inline-flex items-center gap-1">
          <Kbd>R</Kbd>
          {t('Reply')}
        </span>
      </div>
    </>
  )

  if (p.narrow) {
    return (
      <aside
        data-slot="inbox-list-pane"
        aria-label={t('Inbox items', { ns: 'factory' })}
        className="flex w-full flex-col min-h-0"
      >
        {content}
      </aside>
    )
  }
  return (
    <aside
      data-slot="inbox-list-pane"
      aria-label={t('Inbox items', { ns: 'factory' })}
      className="flex w-full max-w-84 shrink-0 flex-col border-r min-h-0"
    >
      {content}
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
        <Notice error={list.error ?? refresh.error} retry={list.refetch} />
        {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
        {list.data?.groups.length === 0 && (
          <p className="text-muted-foreground">{t('No suggestions today')}</p>
        )}
        {!list.error &&
          list.data?.groups.map((g) => (
            <section key={g.source} className="flex flex-col gap-2">
              <h2 className="text-muted-foreground">{g.source}</h2>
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
