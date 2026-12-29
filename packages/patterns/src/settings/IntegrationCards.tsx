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
import { Button, DropdownMenu } from '@mikka/ui'
import {
  Check,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Layers,
  MessageSquare,
  MoreHorizontal,
  Plus,
} from 'lucide-react'
import { Notice } from '../controls'
import type { SettingsT, Tone } from './shared'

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
  footer,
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
  footer?: ReactNode
  pending?: boolean
  pendingLabel?: string
  error?: unknown
  onRetry?: () => void
  actions?: ReactNode
}) {
  const line2 = meta ?? description
  const line2Title = typeof line2 === 'string' ? line2 : undefined
  return (
    <article data-slot="integration-card" className="flex flex-col gap-1.5">
      <div className="integration-row">
        <span aria-hidden="true" data-slot="icon-tile" data-tone={tileTone} className="integration-logo">
          {icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-sm font-medium text-foreground">{title}</h3>
            {statusTone === 'success' && (
              <span className="integration-badge" title={statusLabel}>
                <CheckCircle2 aria-hidden="true" />
                <span className="sr-only">{statusLabel}</span>
              </span>
            )}
            {statusTone === 'attention' && (
              <span className="shrink-0 text-xs text-status-attention">{statusLabel}</span>
            )}
          </div>
          {pending ? (
            <div aria-busy="true" className="flex items-center">
              {pendingLabel && (
                <span role="status" className="sr-only">
                  {pendingLabel}
                </span>
              )}
              <span aria-hidden="true" className="settings-skeleton-bar h-3 w-36" />
            </div>
          ) : (
            <p className="truncate text-xs text-muted-foreground" title={line2Title}>
              {line2}
            </p>
          )}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
      </div>
      {footer}
      {error ? <Notice error={error} retry={onRetry} /> : null}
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
  const meta = !intent
    ? null
    : intent.state === 'waiting'
      ? email
      : intent.state === 'otherAccount'
        ? t('Switch to {{account}}', { account: intent.appAccount })
        : intent.state === 'started'
          ? t('Authorization started')
          : t('Link expired')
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

function renderToggle(
  connected: boolean,
  label: string,
  disabled: boolean | undefined,
  onClick?: () => void,
  title?: string,
) {
  return (
    <span className="integration-toggle" data-state={connected ? 'on' : 'off'}>
      <Button variant="icon" aria-label={label} title={title ?? label} disabled={disabled} onClick={onClick}>
        {connected ? <Check /> : <Plus />}
      </Button>
    </span>
  )
}

function renderActionMenu(
  label: string,
  disabled: boolean,
  items: { id: string; label: string; destructive?: boolean; action: () => void }[],
) {
  return (
    <span className="integration-menu">
      <DropdownMenu variant="icon" align="end" label={label} title={label} disabled={disabled} items={items}>
        <MoreHorizontal />
      </DropdownMenu>
    </span>
  )
}

function renderSlackOutcome(t: SettingsT, outcome: string | undefined, connected: boolean) {
  if (outcome === 'failed') {
    return (
      <p role="alert" className="text-xs text-destructive">
        {t('Slack connection failed. Check account and retry.')}
      </p>
    )
  }
  if (outcome === 'cancelled') {
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('Slack authorization cancelled')}
      </p>
    )
  }
  if (outcome === 'connected' && connected) {
    return (
      <p role="status" className="text-xs text-status-success">
        {t('Slack connected')}
      </p>
    )
  }
  return null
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
      renderToggle(true, t('Disconnect GitHub'), disconnectGh.isPending, () =>
        disconnectGh.mutate({ viewerId: gh.viewerId, accountId: gh.githubAccountId! }),
      )
    ) : gh?.configured && !gh.connected ? (
      handoff || selectedWebServer() ? (
        renderToggle(false, t('Connect GitHub'), handoff?.isPending || connect.isPending, () =>
          handoff ? handoff.mutate('github') : connect.mutate(undefined),
        )
      ) : (
        <a
          href={api.githubConnectUrl(workspaceId)}
          aria-label={t('Connect GitHub')}
          title={t('Connect GitHub')}
          className="integration-toggle-link"
        >
          <Plus />
        </a>
      )
    ) : gh && !gh.configured ? (
      renderToggle(false, t('Connect GitHub'), true, undefined, t('GitHub not configured'))
    ) : undefined

  return (
    <IntegrationCard
      icon={<GitBranch />}
      tileTone={gh?.connected ? 'success' : gh?.configured === false ? 'neutral' : 'working'}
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
  const actions = !sl ? undefined : connected ? (
    sl.installation!.canUninstall ? (
      <>
        {renderActionMenu(t('Slack actions'), slackMut.isPending, [
          { id: 'unlink', label: t('Unlink account'), action: () => slackMut.mutate('unlink') },
          {
            id: 'uninstall',
            label: t('Uninstall'),
            destructive: true,
            action: () => setConfirmSlackUninstall(true),
          },
        ])}
        {renderToggle(true, t('Uninstall workspace Slack'), slackMut.isPending, () =>
          setConfirmSlackUninstall(true),
        )}
      </>
    ) : (
      renderToggle(true, t('Unlink account'), slackMut.isPending, () => slackMut.mutate('unlink'))
    )
  ) : (
    renderToggle(false, t('Connect Slack'), !sl.configured || slackMut.isPending || handoff?.isPending, () =>
      handoff ? handoff.mutate('slack') : slackMut.mutate('connect'),
    )
  )

  return (
    <IntegrationCard
      icon={<MessageSquare />}
      tileTone={connected ? 'success' : sl?.configured === false ? 'neutral' : 'working'}
      title="Slack"
      statusTone={statusTone}
      statusLabel={statusLabel}
      description={t('Receive alerts and start threads from channels')}
      pending={slack.isPending}
      pendingLabel={t('Loading integration status')}
      meta={metaText}
      footer={renderSlackOutcome(t, outcome, connected)}
      actions={actions}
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
      {renderActionMenu(t('Linear actions'), linearConnect.isPending || linearDisconnect.isPending, [
        { id: 'reconnect', label: t('Reconnect'), action: () => linearConnect.mutate(undefined) },
        {
          id: 'disconnect',
          label: t('Disconnect', { ns: 'auth' }),
          destructive: true,
          action: () => linearDisconnect.mutate(undefined),
        },
      ])}
      {renderToggle(true, t('Disconnect Linear'), linearDisconnect.isPending, () =>
        linearDisconnect.mutate(undefined),
      )}
    </>
  ) : (
    renderToggle(
      false,
      t('Connect Linear'),
      !ln.enabled || linearConnect.isPending,
      () => linearConnect.mutate(undefined),
      ln.enabled ? t('Connect Linear') : t('Linear sync is disabled'),
    )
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
