import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import type { TelegramStatus } from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { Check, ExternalLink, MoreHorizontal, Plus, Send } from 'lucide-react'
import { Notice } from '../controls'
import { pluginsApi } from './pluginsClient'
import { useAction } from './shared'

function TelegramActions({
  data,
  connectPending,
  disconnectPending,
  onConnect,
  onDisconnect,
}: {
  data: TelegramStatus
  connectPending: boolean
  disconnectPending: boolean
  onConnect: () => void
  onDisconnect: () => void
}) {
  const { t } = useTranslation('settings')
  if (data.connected) {
    return (
      <div className="flex shrink-0 items-center gap-1">
        <span className="integration-menu">
          <DropdownMenu
            variant="icon"
            align="end"
            label={t('Telegram')}
            disabled={disconnectPending}
            items={[
              {
                id: 'disconnect',
                label: t('Disconnect Telegram'),
                destructive: true,
                action: onDisconnect,
              },
            ]}
          >
            <MoreHorizontal />
          </DropdownMenu>
        </span>
        <span
          className="integration-connected inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"
          title={t('Connected')}
        >
          <Check aria-hidden="true" />
          <span className="sr-only">{t('Connected')}</span>
        </span>
      </div>
    )
  }
  return (
    <div className="flex shrink-0 items-center gap-1">
      <span className="integration-toggle">
        <Button
          variant="icon"
          aria-label={t('Connect Telegram')}
          title={data.configured ? t('Connect Telegram') : t('Telegram not configured')}
          disabled={!data.configured || connectPending}
          onClick={onConnect}
        >
          <Plus />
        </Button>
      </span>
    </div>
  )
}

export function TelegramCard({
  scope,
  category,
  query,
}: {
  scope: string
  category: 'all' | 'code_issues' | 'messaging' | 'connected'
  query: string
}) {
  const { t } = useTranslation('settings')
  const [connectLink, setConnectLink] = useState<{ link: string; expiresAt: string } | null>(null)
  const statusKey = [scope, 'telegram'] as const
  const status = useQuery({
    queryKey: statusKey,
    queryFn: ({ signal }) => pluginsApi.telegramStatus(signal),
  })
  const startConnect = useAction(
    () => 'telegram:connect',
    (_, key) => pluginsApi.createTelegramConnectLink(key),
    undefined,
    (data) => setConnectLink(data),
  )
  const disconnect = useAction(
    () => 'telegram:disconnect',
    (_, key) => pluginsApi.disconnectTelegram(key),
    [statusKey],
    () => setConnectLink(null),
  )

  const data = status.data
  const connected = Boolean(data?.connected)
  if (category === 'code_issues' || (category === 'connected' && !connected)) return null
  const needle = query.trim().toLowerCase()
  const haystack =
    'telegram messaging chat bot ' + (data?.telegramUserName ?? '') + ' ' + (data?.botUsername ?? '')
  if (needle && !haystack.toLowerCase().includes(needle)) return null

  const meta = connected
    ? data?.telegramUserName
      ? '@' + data.telegramUserName
      : t('Connected account')
    : data && !data.configured
      ? t('Telegram not configured')
      : t('Receive alerts and chat from Telegram')
  const tileTone = connected ? 'success' : data?.configured === false ? 'neutral' : 'working'

  return (
    <div data-slot="telegram-integration" className="flex flex-col gap-2">
      <article data-slot="integration-card" className="flex flex-col gap-1.5">
        <div className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/50">
          <span
            aria-hidden="true"
            data-slot="icon-tile"
            data-tone={tileTone}
            className="integration-logo flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
          >
            <Send />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="truncate text-sm font-medium text-foreground">{t('Telegram')}</h3>
              {data?.configured === false && (
                <span className="shrink-0 text-xs text-status-attention">{t('Unavailable')}</span>
              )}
            </div>
            {status.isPending ? (
              <div aria-busy="true" className="flex items-center">
                <span role="status" className="sr-only">
                  {t('Loading integration status')}
                </span>
                <span
                  aria-hidden="true"
                  className="settings-skeleton-bar block h-3 w-36 rounded-md bg-muted"
                />
              </div>
            ) : (
              <p className="truncate text-xs text-muted-foreground" title={meta}>
                {meta}
              </p>
            )}
          </div>
          {data && (
            <TelegramActions
              data={data}
              connectPending={startConnect.isPending}
              disconnectPending={disconnect.isPending}
              onConnect={() => startConnect.mutate(undefined)}
              onDisconnect={() => disconnect.mutate(undefined)}
            />
          )}
        </div>
        <Notice
          error={status.error ?? startConnect.error ?? disconnect.error}
          retry={() => {
            startConnect.reset()
            disconnect.reset()
            void status.refetch()
          }}
        />
      </article>
      {connectLink && !connected && (
        <TelegramConnectBanner link={connectLink.link} expiresAt={connectLink.expiresAt} />
      )}
    </div>
  )
}

function TelegramConnectBanner({ link, expiresAt }: { link: string; expiresAt: string }) {
  const { t, i18n } = useTranslation('settings')
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
    >
      <span className="text-muted-foreground">
        {t('Expires {{date}}', { date: new Date(expiresAt).toLocaleTimeString(i18n.language) })}
      </span>
      <a
        href={link}
        target="_blank"
        rel="noreferrer"
        className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
      >
        {t('Open Telegram')}
        <ExternalLink />
      </a>
    </div>
  )
}
