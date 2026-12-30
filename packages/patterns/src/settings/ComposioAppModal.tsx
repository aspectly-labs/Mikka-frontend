import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { isDesktop, type ComposioAccount, type ComposioAppDetail, type ComposioAppTool } from '@mikka/client'
import { Button, Modal, SectionTabs } from '@mikka/ui'
import { Blocks, ExternalLink, Link2 } from 'lucide-react'
import { Notice } from '../controls'
import { ConnectedAccountsBlock, CredentialFormSection } from './ComposioAppSections'
import { isSafeHttpsUrl, pluginsApi } from './pluginsClient'
import { IconTile, SettingsSkeleton, StatusPill, useAction } from './shared'

function ToolList({ items, emptyLabel }: { items: ComposioAppTool[]; emptyLabel: string }) {
  if (!items.length) return <p className="text-xs text-muted-foreground">{emptyLabel}</p>
  return (
    <div className="flex max-h-64 flex-col divide-y overflow-y-auto rounded-xl border bg-card">
      {items.map((tool) => (
        <div key={tool.slug} className="flex flex-col gap-0.5 px-3 py-2">
          <span className="text-xs font-medium text-foreground wrap-anywhere">{tool.name}</span>
          {tool.description && (
            <span className="text-xs text-muted-foreground wrap-anywhere">{tool.description}</span>
          )}
        </div>
      ))}
    </div>
  )
}

function AppHeaderMeta({ detail }: { detail: ComposioAppDetail }) {
  const { t } = useTranslation('settings')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <IconTile tone="working">
          {isSafeHttpsUrl(detail.iconUrl) ? (
            <img src={detail.iconUrl} alt="" aria-hidden="true" className="size-5 rounded-md" />
          ) : (
            <Blocks />
          )}
        </IconTile>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">{detail.name}</span>
            {detail.version && <StatusPill>{detail.version}</StatusPill>}
            {detail.categories.slice(0, 2).map((cat) => (
              <StatusPill key={cat.id}>{cat.name}</StatusPill>
            ))}
          </div>
          {detail.description && <p className="text-xs text-muted-foreground">{detail.description}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs">
        {isSafeHttpsUrl(detail.website) && (
          <a
            href={detail.website}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline"
          >
            {t('Website')}
            <ExternalLink />
          </a>
        )}
        {isSafeHttpsUrl(detail.auth.guideUrl) && (
          <a
            href={detail.auth.guideUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 hover:underline"
          >
            {t('Setup guide')}
            <ExternalLink />
          </a>
        )}
      </div>
    </div>
  )
}

function AuthConnectBlock({
  toolkit,
  detail,
  callbackReady,
  desktopUrl,
  replaceId,
  accountsKey,
  oauthPending,
  onOAuth,
  onCredsConnected,
}: {
  toolkit: string
  detail: ComposioAppDetail
  callbackReady: boolean
  desktopUrl: string
  replaceId?: string
  accountsKey: readonly unknown[]
  oauthPending: boolean
  onOAuth: () => void
  onCredsConnected: () => void
}) {
  const { t } = useTranslation('settings')
  const kind = detail.auth.kind
  return (
    <>
      {kind === 'managed' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3">
          <StatusPill tone={callbackReady ? 'working' : 'attention'}>
            {callbackReady ? 'OAuth' : t('Unavailable')}
          </StatusPill>
          <Button variant="primary" disabled={!callbackReady || oauthPending} onClick={onOAuth}>
            <Link2 />
            {t('Connect')}
          </Button>
        </div>
      )}
      {desktopUrl && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>{t('Desktop handoff ready')}</span>
          <a
            href={desktopUrl}
            target="_blank"
            rel="noreferrer"
            className="btn inline-flex items-center gap-1 rounded-lg border px-3 py-1 font-medium"
          >
            {t('Open in browser')}
            <ExternalLink />
          </a>
        </div>
      )}
      {kind === 'credentials' && (
        <CredentialFormSection
          toolkit={toolkit}
          forms={detail.auth.forms}
          replaceAccountId={replaceId}
          accountsKey={accountsKey}
          onConnected={onCredsConnected}
        />
      )}
      {kind === 'none' && <StatusPill tone="success">{t('No auth required')}</StatusPill>}
      {kind === 'oauthSetupRequired' && <StatusPill tone="attention">{t('OAuth setup required')}</StatusPill>}
      {kind === 'unsupported' && <StatusPill tone="neutral">{t('Unsupported')}</StatusPill>}
    </>
  )
}

export function ComposioAppModal({
  scope,
  toolkit,
  appName,
  accounts,
  callbackReady,
  close,
}: {
  scope: string
  toolkit: string
  appName: string
  accounts: ComposioAccount[]
  callbackReady: boolean
  close: () => void
}) {
  const { t } = useTranslation('settings')
  const [toolTab, setToolTab] = useState('read')
  const [replaceId, setReplaceId] = useState<string | undefined>()
  const [desktopUrl, setDesktopUrl] = useState('')
  const accountsKey = [scope, 'composio'] as const

  const detail = useQuery({
    queryKey: [scope, 'composioDetail', toolkit],
    queryFn: ({ signal }) => pluginsApi.composioAppDetail(toolkit, signal),
  })

  const oauthConnect = useAction(
    (target: { toolkit: string } | { accountId: string }) => 'comp:oauth:' + JSON.stringify(target),
    (target, key) => {
      if (isDesktop()) {
        const returnState = crypto.randomUUID().replace(/-/g, '') + '0123456789a'
        return pluginsApi
          .createComposioConnectIntent(
            { ...target, loopback: { returnTo: 'http://127.0.0.1:48123/composio/callback', returnState } },
            key,
          )
          .then((res) => ({ desktopUrl: res.url, redirectUrl: '' }))
      }
      return pluginsApi
        .connectComposio({ ...target, returnTo: '/settings?section=integrations' }, key)
        .then((res) => ({ desktopUrl: '', redirectUrl: res.redirectUrl }))
    },
    undefined,
    (res) => {
      if (res.redirectUrl) location.assign(res.redirectUrl)
      if (res.desktopUrl) setDesktopUrl(res.desktopUrl)
    },
  )

  const data = detail.data
  return (
    <Modal title={data?.name ?? appName} closeLabel={t('Close', { ns: 'shell' })} close={close}>
      <div data-slot="composio-app-modal" className="flex flex-col gap-4">
        <Notice error={detail.error ?? oauthConnect.error} retry={detail.refetch} />
        {detail.isPending && (
          <SettingsSkeleton label={t('Loading integration status')} variant="rows" count={2} />
        )}
        {data && (
          <>
            <AppHeaderMeta detail={data} />
            <ConnectedAccountsBlock
              accounts={accounts}
              accountsKey={accountsKey}
              onReconnect={(accountId) => {
                if (data.auth.kind === 'credentials') setReplaceId(accountId)
                else oauthConnect.mutate({ accountId })
              }}
            />
            <AuthConnectBlock
              toolkit={toolkit}
              detail={data}
              callbackReady={callbackReady}
              desktopUrl={desktopUrl}
              replaceId={replaceId}
              accountsKey={accountsKey}
              oauthPending={oauthConnect.isPending}
              onOAuth={() => oauthConnect.mutate({ toolkit })}
              onCredsConnected={() => setReplaceId(undefined)}
            />
            <SectionTabs
              label={t('Tools')}
              value={toolTab}
              onValueChange={setToolTab}
              items={[
                {
                  value: 'read',
                  label: t('Read tools · {{count, number}}', { count: data.tools.read.length }),
                  content: <ToolList items={data.tools.read} emptyLabel={t('No tools listed')} />,
                },
                {
                  value: 'write',
                  label: t('Write tools · {{count, number}}', { count: data.tools.write.length }),
                  content: <ToolList items={data.tools.write} emptyLabel={t('No tools listed')} />,
                },
              ]}
            />
          </>
        )}
      </div>
    </Modal>
  )
}
