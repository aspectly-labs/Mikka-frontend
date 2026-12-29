import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  selectedWebServer,
  type GitHubConnection,
  type LinearStatus,
  type SlackConnection,
} from '@mikka/client'
import { Button } from '@mikka/ui'
import { ExternalLink, GitBranch, Layers, MessageSquare } from 'lucide-react'
import { Notice } from '../controls'
import { IconTile, StatusPill, type SettingsT, type Tone } from './shared'

export type Mut<T> = { isPending: boolean; mutate: (arg: T) => void }
export type Handoff = Mut<'github' | 'slack'> | undefined

export function IntegrationCard({
  icon,
  tileTone,
  title,
  statusTone,
  statusLabel,
  description,
  meta,
  pending,
  pendingLabel,
  error,
  onRetry,
  actions,
}: {
  icon: ReactNode
  tileTone: Tone
  title: string
  statusTone: Tone
  statusLabel: string
  description: string
  meta: ReactNode
  pending?: boolean
  pendingLabel?: string
  error?: unknown
  onRetry?: () => void
  actions?: ReactNode
}) {
  return (
    <article
      data-slot="integration-card"
      className="flex h-full flex-col justify-between gap-4 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <IconTile tone={tileTone}>{icon}</IconTile>
            <div className="flex flex-col gap-0.5 min-w-0">
              <h2 className="text-sm font-semibold text-foreground">{title}</h2>
              <p className="text-xs text-muted-foreground">{description}</p>
            </div>
          </div>
          <StatusPill tone={statusTone} dot>
            {statusLabel}
          </StatusPill>
        </div>
        {error ? (
          <Notice error={error} retry={onRetry} />
        ) : pending ? (
          <div aria-busy="true" className="flex flex-col gap-1.5">
            {pendingLabel && (
              <span role="status" className="sr-only">
                {pendingLabel}
              </span>
            )}
            <span aria-hidden="true" className="settings-skeleton-bar h-3.5 w-44" />
          </div>
        ) : meta ? (
          <div className="text-xs text-muted-foreground wrap-anywhere">{meta}</div>
        ) : null}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">{actions}</div>
      )}
    </article>
  )
}

export function GitHubIntentCard({
  token,
  email,
  handoff,
}: {
  token: string
  email: string
  handoff: Handoff
}) {
  const { t } = useTranslation('settings')
  const query = useQuery({
    queryKey: ['githubIntent', token, email],
    queryFn: ({ signal }) => api.githubIntent(token, signal),
    gcTime: 0,
  })
  const intent = query.data
  const statusLabel = !intent
    ? t('Checking')
    : intent.state === 'waiting'
      ? t('Awaiting authorization')
      : intent.state === 'started'
        ? t('Authorization started')
        : intent.state === 'otherAccount'
          ? t('Not connected')
          : t('Link expired')
  const meta =
    intent?.state === 'waiting'
      ? email
      : intent?.state === 'otherAccount'
        ? t('Switch to {{account}}', { account: intent.appAccount })
        : null
  return (
    <IntegrationCard
      icon={<GitBranch />}
      tileTone="working"
      title="GitHub"
      statusTone={intent?.state === 'waiting' ? 'attention' : 'neutral'}
      statusLabel={statusLabel}
      description={t('Sync repositories, branches, and pull requests')}
      pending={!intent && !query.error}
      pendingLabel={t('Loading integration status')}
      error={query.error}
      onRetry={() => void query.refetch()}
      meta={meta}
      actions={
        intent?.state === 'waiting' ? (
          <Button
            variant="primary"
            disabled={handoff?.isPending}
            onClick={() => (handoff ? handoff.mutate('github') : location.assign(api.githubResumeUrl(token)))}
          >
            {t('Continue connecting GitHub')}
          </Button>
        ) : undefined
      }
    />
  )
}

export function renderGitHubCard(
  t: SettingsT,
  workspaceId: string,
  github: { isPending: boolean; data: GitHubConnection | undefined; error: unknown; refetch: () => unknown },
  connect: { isPending: boolean; error: unknown; mutate: (arg: undefined) => void; reset: () => void },
  disconnectGh: {
    isPending: boolean
    error: unknown
    mutate: (arg: { viewerId: string; accountId: string }) => void
    reset: () => void
  },
  handoff: Handoff,
) {
  const gh = github.data
  const error = github.error ?? disconnectGh.error ?? connect.error
  const statusTone: Tone = gh?.connected ? 'success' : gh?.configured === false ? 'attention' : 'neutral'
  const statusLabel = github.isPending
    ? t('Checking')
    : gh?.connected
      ? t('Connected')
      : gh?.configured === false
        ? t('Unavailable')
        : t('Not connected')
  const meta = gh?.connected
    ? (gh.login || t('Connected account')) +
      ' · ' +
      t('{{count, number}} repositories', { count: gh.repositories.length })
    : gh && !gh.configured
      ? t('GitHub not configured')
      : null
  const actions =
    gh?.connected && gh.githubAccountId && gh.source !== 'cloud' ? (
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
          {t('Connect GitHub')}
          <ExternalLink />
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
    ) : undefined

  return (
    <IntegrationCard
      icon={<GitBranch />}
      tileTone={gh?.connected ? 'success' : 'working'}
      title="GitHub"
      statusTone={statusTone}
      statusLabel={statusLabel}
      description={t('Sync repositories, branches, and pull requests')}
      pending={github.isPending}
      pendingLabel={t('Loading integration status')}
      error={error}
      onRetry={() => {
        connect.reset()
        disconnectGh.reset()
        void github.refetch()
      }}
      meta={meta}
      actions={actions}
    />
  )
}

export function renderSlackCard(
  t: SettingsT,
  slack: { isPending: boolean; data: SlackConnection | undefined },
  slackMut: Mut<'connect' | 'unlink' | 'uninstall'>,
  setConfirmSlackUninstall: (open: boolean) => void,
  handoff: Handoff,
  outcome: string | undefined,
) {
  const sl = slack.data
  const connected = Boolean(sl?.installation?.connected)
  const statusTone: Tone = connected ? 'success' : sl?.configured === false ? 'attention' : 'neutral'
  const statusLabel = slack.isPending
    ? t('Checking')
    : connected
      ? t('Connected')
      : sl?.configured === false
        ? t('Unavailable')
        : t('Not connected')
  const metaText = connected
    ? sl!.installation!.teamName +
      ' · ' +
      t('Watching {{count, number}} channels', { count: sl!.installation!.watched.length })
    : sl && !sl.configured
      ? t('Slack not configured')
      : null
  const hasSlackMeta = Boolean(metaText || outcome)

  return (
    <IntegrationCard
      icon={<MessageSquare />}
      tileTone={connected ? 'success' : 'working'}
      title="Slack"
      statusTone={statusTone}
      statusLabel={statusLabel}
      description={t('Receive alerts and start threads from channels')}
      pending={slack.isPending}
      pendingLabel={t('Loading integration status')}
      meta={
        hasSlackMeta ? (
          <div className="flex flex-col gap-1">
            {metaText && <span>{metaText}</span>}
            {outcome === 'failed' && (
              <span role="alert" className="text-destructive">
                {t('Slack connection failed. Check account and retry.')}
              </span>
            )}
            {outcome === 'cancelled' && <span role="status">{t('Slack authorization cancelled')}</span>}
            {outcome === 'connected' && connected && <span role="status">{t('Slack connected')}</span>}
          </div>
        ) : null
      }
      actions={
        sl ? (
          connected ? (
            <>
              <Button
                variant="outline"
                disabled={slackMut.isPending}
                onClick={() => slackMut.mutate('unlink')}
              >
                {t('Unlink account')}
              </Button>
              {sl.installation!.canUninstall && (
                <Button
                  aria-label={t('Uninstall workspace Slack')}
                  disabled={slackMut.isPending}
                  onClick={() => setConfirmSlackUninstall(true)}
                >
                  {t('Uninstall')}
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
          )
        ) : undefined
      }
    />
  )
}

export function renderLinearCard(
  t: SettingsT,
  linear: { isPending: boolean; data: LinearStatus | undefined },
  linearConnect: Mut<undefined>,
  linearDisconnect: Mut<undefined>,
) {
  const ln = linear.data
  const connected = Boolean(ln?.enabled && ln.state === 'connected')
  const statusTone: Tone = connected ? 'success' : ln?.enabled ? 'working' : 'neutral'
  const statusLabel = linear.isPending
    ? t('Checking')
    : connected
      ? t('Connected')
      : ln?.enabled
        ? t('Enabled')
        : t('Disabled')
  const meta = !ln ? null : ln.enabled ? t('Enabled for OAuth task sync') : t('Linear sync is disabled')
  const actions = !ln ? undefined : connected ? (
    <>
      <Button
        variant="outline"
        disabled={linearConnect.isPending}
        onClick={() => linearConnect.mutate(undefined)}
      >
        {t('Reconnect')}
      </Button>
      <Button
        aria-label={t('Disconnect Linear')}
        disabled={linearDisconnect.isPending}
        onClick={() => linearDisconnect.mutate(undefined)}
      >
        {t('Disconnect', { ns: 'auth' })}
      </Button>
    </>
  ) : (
    <Button
      variant="outline"
      disabled={!ln.enabled || linearConnect.isPending}
      onClick={() => linearConnect.mutate(undefined)}
    >
      {t('Connect Linear')}
    </Button>
  )

  return (
    <IntegrationCard
      icon={<Layers />}
      tileTone={connected ? 'success' : ln?.enabled ? 'working' : 'neutral'}
      title="Linear"
      statusTone={statusTone}
      statusLabel={statusLabel}
      description={t('Sync issues and status updates via OAuth')}
      pending={linear.isPending}
      pendingLabel={t('Loading integration status')}
      meta={meta}
      actions={actions}
    />
  )
}

export function renderIntegrationLinks(t: SettingsT, slackIntent: string, linearUrl: string) {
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
