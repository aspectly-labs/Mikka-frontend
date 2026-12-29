import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearch } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import {
  api,
  isDesktop,
  selectedWebServer,
  openDesktopIntegration,
  type LinearStatus,
  type SlackConnection,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { Notice } from '../controls'
import { CardList, renderConfirmModal, Row, useAction, type SettingsT } from './shared'

type Mut<T> = { isPending: boolean; mutate: (arg: T) => void }

type Handoff = Mut<'github' | 'slack'> | undefined

function GitHubRow({
  scope,
  workspaceId,
  handoff,
}: {
  scope: string
  workspaceId: string
  handoff: Handoff
}) {
  const { t } = useTranslation('settings')
  const ghKey = [scope, 'github']
  const github = useQuery({ queryKey: ghKey, queryFn: ({ signal }) => api.githubConnection(signal) })
  const connect = useAction(
    () => 'github:connect',
    (_, key) => api.githubHandoff(key),
    undefined,
    (address) => location.assign(address),
  )
  const disconnectGh = useAction(
    ({ accountId }: { viewerId: string; accountId: string }) => 'gh:disc:' + accountId,
    ({ viewerId, accountId }, key) => api.disconnectGithub(viewerId, accountId, key),
    [ghKey],
  )
  const error = github.error ?? disconnectGh.error ?? connect.error
  if (error)
    return (
      <Notice
        error={error}
        retry={() => {
          connect.reset()
          disconnectGh.reset()
          void github.refetch()
        }}
      />
    )
  const gh = github.data
  const meta = github.isPending
    ? t('Checking connection…')
    : gh?.connected
      ? (gh.login || t('Connected account')) +
        ' · ' +
        t('{{count, number}} repositories', { count: gh.repositories.length })
      : gh?.configured
        ? t('Not connected')
        : t('GitHub not configured')

  return (
    <Row title="GitHub" meta={meta}>
      {gh?.connected && gh.githubAccountId && gh.source !== 'cloud' ? (
        <Button
          variant="outline"
          disabled={disconnectGh.isPending}
          onClick={() => disconnectGh.mutate({ viewerId: gh.viewerId, accountId: gh.githubAccountId! })}
        >
          {t('Disconnect GitHub')}
        </Button>
      ) : gh?.configured && !gh.connected ? (
        handoff || selectedWebServer() ? (
          <Button
            variant="outline"
            disabled={handoff?.isPending || connect.isPending}
            onClick={() => (handoff ? handoff.mutate('github') : connect.mutate(undefined))}
          >
            {t('Connect GitHub')} <ExternalLink />
          </Button>
        ) : (
          <a
            href={api.githubConnectUrl(workspaceId)}
            className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-sm font-medium"
          >
            {t('Connect GitHub')}
            <ExternalLink />
          </a>
        )
      ) : gh && !gh.configured ? (
        <Button variant="outline" disabled>
          {t('Connect GitHub')}
        </Button>
      ) : null}
    </Row>
  )
}

function renderSlackRow(
  t: SettingsT,
  slack: { isPending: boolean; data: SlackConnection | undefined },
  slackMut: Mut<'connect' | 'unlink' | 'uninstall'>,
  setConfirmSlackUninstall: (open: boolean) => void,
  handoff: Handoff,
  outcome: string | undefined,
) {
  const sl = slack.data
  const meta = slack.isPending
    ? t('Checking connection…')
    : sl?.installation?.connected
      ? sl.installation.teamName +
        ' · ' +
        t('Watching {{count, number}} channels', { count: sl.installation.watched.length })
      : sl?.configured
        ? t('Not connected')
        : t('Slack not configured')

  return (
    <Row
      title="Slack"
      meta={
        <>
          {meta}{' '}
          {outcome === 'failed' && (
            <span role="alert">{t('Slack connection failed. Check account and retry.')}</span>
          )}
          {outcome === 'cancelled' && <span role="status">{t('Slack authorization cancelled')}</span>}
          {outcome === 'connected' && sl?.installation?.connected && (
            <span role="status">{t('Slack connected')}</span>
          )}
        </>
      }
    >
      {sl &&
        (sl.installation?.connected ? (
          <>
            <Button variant="outline" disabled={slackMut.isPending} onClick={() => slackMut.mutate('unlink')}>
              {t('Unlink account')}
            </Button>
            {sl.installation.canUninstall && (
              <Button disabled={slackMut.isPending} onClick={() => setConfirmSlackUninstall(true)}>
                {t('Uninstall workspace Slack')}
              </Button>
            )}
          </>
        ) : (
          <Button
            variant="outline"
            disabled={!sl.configured || slackMut.isPending || handoff?.isPending}
            onClick={() => (handoff ? handoff.mutate('slack') : slackMut.mutate('connect'))}
          >
            {t('Connect Slack')}
          </Button>
        ))}
    </Row>
  )
}

function renderLinearRow(
  t: SettingsT,
  linear: { isPending: boolean; data: LinearStatus | undefined },
  linearConnect: Mut<undefined>,
  linearDisconnect: Mut<undefined>,
) {
  const ln = linear.data
  const meta = linear.isPending
    ? t('Checking status…')
    : ln?.enabled
      ? t('Enabled for OAuth task sync')
      : t('Linear sync is disabled')

  return (
    <Row title="Linear" meta={meta}>
      {ln && (
        <>
          <Button
            variant="outline"
            disabled={!ln.enabled || linearConnect.isPending}
            onClick={() => linearConnect.mutate(undefined)}
          >
            {t('Connect Linear')}
          </Button>
          {ln.enabled && (
            <Button disabled={linearDisconnect.isPending} onClick={() => linearDisconnect.mutate(undefined)}>
              {t('Disconnect Linear')}
            </Button>
          )}
        </>
      )}
    </Row>
  )
}

function GitHubIntent({ token, email, handoff }: { token: string; email: string; handoff: Handoff }) {
  const { t } = useTranslation('settings')
  const query = useQuery({
    queryKey: ['githubIntent', token, email],
    queryFn: ({ signal }) => api.githubIntent(token, signal),
    gcTime: 0,
  })
  if (query.error) return <Notice error={query.error} retry={() => void query.refetch()} />
  const intent = query.data
  if (intent?.state === 'waiting')
    return (
      <Row title="GitHub" meta={email}>
        <Button
          disabled={handoff?.isPending}
          onClick={() => (handoff ? handoff.mutate('github') : location.assign(api.githubResumeUrl(token)))}
        >
          {t('Continue connecting GitHub')}
        </Button>
      </Row>
    )
  return (
    <Row
      title="GitHub"
      meta={
        !intent
          ? t('Checking connection…')
          : intent.state === 'otherAccount'
            ? t('Switch to {{account}}', { account: intent.appAccount })
            : intent.state === 'started'
              ? t('Authorization started')
              : t('Link expired')
      }
    />
  )
}

function renderIntegrationLinks(t: SettingsT, slackIntent: string, linearUrl: string) {
  return (
    <>
      {slackIntent && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>{t('Slack auth ready. Finish installing in Slack.')}</span>
          <a
            href={api.slackConnectUrl(slackIntent)}
            className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
          >
            {t('Continue to Slack')}
            <ExternalLink />
          </a>
        </div>
      )}
      {linearUrl.startsWith('https://') && (
        <a
          href={linearUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          {t('Open Linear authorization')}
          <ExternalLink />
        </a>
      )}
    </>
  )
}

export function IntegrationsPanel({
  scope,
  workspaceId,
  email,
}: {
  scope: string
  workspaceId: string
  email: string
}) {
  const { t } = useTranslation('settings')
  const search = useSearch({ strict: false }) as { app?: string; installation?: string }
  const outcome = search.app === 'slack' ? search.installation : undefined
  const { token, failed, hasIntent } = api.githubReturn(location.search)
  const browser = useMutation({
    mutationFn: (app: 'github' | 'slack') => openDesktopIntegration(app, workspaceId, token),
  })
  const handoff = isDesktop() ? browser : undefined
  const [slackIntent, setSlackIntent] = useState('')
  const [confirmSlackUninstall, setConfirmSlackUninstall] = useState(false)
  const [linearUrl, setLinearUrl] = useState('')
  const slackKey = [scope, 'slack']
  const linearKey = [scope, 'linear']

  const slack = useQuery({
    queryKey: slackKey,
    queryFn: ({ signal }) => api.slackConnection(workspaceId, signal),
  })
  const linear = useQuery({ queryKey: linearKey, queryFn: ({ signal }) => api.linearStatus(signal) })

  const slackMut = useAction(
    (op: 'connect' | 'unlink' | 'uninstall') => 'slack:' + op,
    (operation, key) => api.slackAction({ operation, workspaceId, viewerId: slack.data!.viewerId }, key),
    [slackKey],
    (data, operation) => {
      setSlackIntent(data.intent ?? '')
      if (operation === 'uninstall') setConfirmSlackUninstall(false)
    },
  )
  const linearConnect = useAction(
    () => 'linear:connect',
    (_, key) => api.connectLinear(key),
    undefined,
    (data) => setLinearUrl(data.url),
  )
  const linearDisconnect = useAction(
    () => 'linear:disconnect',
    (_, key) => api.disconnectLinear(key),
    [linearKey],
    () => setLinearUrl(''),
  )

  return (
    <section className="flex flex-col gap-4">
      <Notice
        error={
          browser.error ??
          slack.error ??
          linear.error ??
          slackMut.error ??
          linearConnect.error ??
          linearDisconnect.error
        }
        retry={() => {
          browser.reset()
          void slack.refetch()
          void linear.refetch()
        }}
      />
      {failed && <p role="alert">{t('GitHub connection failed. Check account and retry.')}</p>}
      <CardList>
        {token ? (
          <GitHubIntent token={token} email={email} handoff={handoff} />
        ) : hasIntent ? (
          <p role="alert">{t('Link expired')}</p>
        ) : (
          <GitHubRow scope={scope} workspaceId={workspaceId} handoff={handoff} />
        )}
        {renderSlackRow(t, slack, slackMut, setConfirmSlackUninstall, handoff, outcome)}
        {renderLinearRow(t, linear, linearConnect, linearDisconnect)}
      </CardList>

      {renderIntegrationLinks(t, slackIntent, linearUrl)}
      {confirmSlackUninstall &&
        renderConfirmModal(
          t('Uninstall workspace Slack'),
          t('Uninstalling stops workspace Slack messages and alerts.'),
          t('Confirm uninstall'),
          slackMut.error,
          slackMut.isPending,
          () => setConfirmSlackUninstall(false),
          () => slackMut.mutate('uninstall'),
        )}
    </section>
  )
}
