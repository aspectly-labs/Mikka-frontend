import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import type { McpCatalogEntry } from '@mikka/client'
import { Button, Input } from '@mikka/ui'
import { Check, Compass, Search } from 'lucide-react'
import { Notice } from '../controls'
import { pluginsApi } from './pluginsClient'
import { EmptyStateCard, IconTile, SettingsSkeleton, StatusPill, useAction } from './shared'

export function McpRegistrySection({
  scope,
  installedUrls,
  invalidateKeys,
}: {
  scope: string
  installedUrls: Set<string>
  invalidateKeys: readonly (readonly unknown[])[]
}) {
  const { t } = useTranslation('settings')
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState<string | undefined>()
  const [extraEntries, setExtraEntries] = useState<McpCatalogEntry[]>([])

  const trimmed = query.trim()
  const catalog = useQuery({
    queryKey: [scope, 'mcpCatalog', trimmed, cursor ?? ''],
    queryFn: ({ signal }) => pluginsApi.mcpCatalog(trimmed, cursor, signal),
  })

  const install = useAction(
    ({ name, remoteIndex }: { name: string; remoteIndex: number }) =>
      'mcp:cat:' + name + ':' + String(remoteIndex),
    ({ name, remoteIndex }, key) => pluginsApi.installCatalogMcp(name, remoteIndex, key),
    invalidateKeys,
  )

  const currentEntries = catalog.data?.entries ?? []
  const entries = cursor ? [...extraEntries, ...currentEntries] : currentEntries

  return (
    <div data-slot="mcp-registry" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Search aria-hidden="true" />
        <Input
          type="search"
          aria-label={t('Search MCP Registry…')}
          placeholder={t('Search MCP Registry…')}
          maxLength={80}
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value)
            setCursor(undefined)
            setExtraEntries([])
          }}
        />
      </div>
      <Notice
        error={catalog.error ?? install.error}
        retry={() => {
          install.reset()
          void catalog.refetch()
        }}
      />
      {catalog.isPending && !entries.length ? (
        <SettingsSkeleton label={t('Loading skills and MCP')} variant="cards" count={2} />
      ) : !entries.length ? (
        <EmptyStateCard icon={<Compass />} title={t('No matching MCP servers')} />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {entries.map((entry) => {
            const remote = entry.remotes[0]
            const installed = Boolean(remote && installedUrls.has(remote.url))
            return (
              <article
                key={entry.name + ':' + entry.version}
                data-slot="mcp-registry-card"
                className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <IconTile tone={installed ? 'success' : 'working'}>
                        <Compass />
                      </IconTile>
                      <span className="font-medium text-foreground wrap-anywhere">{entry.name}</span>
                    </div>
                    {entry.version && <StatusPill>{entry.version}</StatusPill>}
                  </div>
                  {entry.description && (
                    <p className="text-xs text-muted-foreground wrap-anywhere">{entry.description}</p>
                  )}
                  {remote && (
                    <span className="font-mono text-xs text-muted-foreground wrap-anywhere">
                      {remote.transport.toUpperCase() + ' · ' + remote.url}
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-end border-t pt-3">
                  <Button
                    variant="outline"
                    disabled={!remote || installed || install.isPending}
                    onClick={() => remote && install.mutate({ name: entry.name, remoteIndex: remote.index })}
                  >
                    {installed && <Check />}
                    {!remote ? t('Unavailable') : installed ? t('Installed') : t('Install')}
                  </Button>
                </div>
              </article>
            )
          })}
        </div>
      )}
      {catalog.data?.nextCursor && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            disabled={catalog.isFetching}
            onClick={() => {
              setExtraEntries(entries)
              setCursor(catalog.data?.nextCursor ?? undefined)
            }}
          >
            {t('Load more')}
          </Button>
        </div>
      )}
    </div>
  )
}
