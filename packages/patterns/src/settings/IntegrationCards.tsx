import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  api,
  selectedWebServer,
  type GitHubConnection,
  type LinearStatus,
  type SlackConnection,
} from '@mikka/client'
import { Button, DropdownMenu } from '@mikka/ui'
import { Check, ExternalLink, MoreHorizontal, Plus } from 'lucide-react'
import { Notice } from '../controls'
import { AgentBrandMark, serviceNames } from '../ProviderMark'
import type { SettingsT, Tone } from './shared'

export type Mut<T> = { isPending: boolean; mutate: (arg: T) => void }
export type Handoff = Mut<'github' | 'slack'> | undefined

export function IntegrationCard(props: {
  brand: 'github' | 'linear' | 'slack'
  tileTone: Tone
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
  const line2 = props.meta ?? props.description
  const line2Title = typeof line2 === 'string' ? line2 : undefined
  return (
    <article data-slot="integration-card" className="flex flex-col gap-1.5">
      <div className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/50">
        <span
          aria-hidden="true"
          data-slot="icon-tile"
          data-tone={props.tileTone}
          className="integration-logo flex size-8 shrink-0 items-center justify-center rounded-lg border bg-card text-foreground shadow-xs"
        >
          <AgentBrandMark brand={props.brand} size="md" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-sm font-medium text-foreground">{serviceNames[props.brand]}</h3>
            {props.statusTone === 'attention' && (
              <span className="shrink-0 text-xs text-status-attention">{props.statusLabel}</span>
            )}
          </div>
          {props.pending ? (
            <div aria-busy="true" className="flex items-center">
              {props.pendingLabel && (
                <span role="status" className="sr-only">
                  {props.pendingLabel}
                </span>
              )}
              <span aria-hidden="true" className="settings-skeleton-bar block h-3 w-36 rounded-md bg-muted" />
            </div>
          ) : (
            <p className="truncate text-xs text-muted-foreground" title={line2Title}>
              {line2}
            </p>
          )}
        </div>
        {props.actions && <div className="flex shrink-0 items-center gap-1">{props.actions}</div>}
      </div>
      {props.footer}
      {props.error ? <Notice error={props.error} retry={props.onRetry} /> : null}
    </article>
  )
}

export function GitHubIntentCard(props: {
  token: string
  email: string
  handoff: Handoff
  intent?: Awaited<ReturnType<typeof api.githubIntent>>
  pending: boolean
}) {
  const { token, email, handoff, intent } = props
  const { t } = useTranslation('settings')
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
      brand="github"
      tileTone="working"
      statusTone={intent?.state === 'waiting' ? 'attention' : 'neutral'}
      statusLabel={statusLabel}
      description={t('Sync repositories, branches, and pull requests')}
      pending={props.pending}
      pendingLabel={t('Loading integration status')}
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

function renderConnectButton(
  label: string,
  disabled: boolean | undefined,
  onClick?: () => void,
  title?: string,
) {
  return (
    <span className="integration-toggle">
      <Button variant="icon" aria-label={label} title={title ?? label} disabled={disabled} onClick={onClick}>
        <Plus />
      </Button>
    </span>
  )
}

type MenuAction = { id: string; label: string; destructive?: boolean; action: () => void }

function renderConnectedActions(t: SettingsT, menuLabel: string, menuDisabled: boolean, items: MenuAction[]) {
  const connectedLabel = t('Connected')
  return (
    <>
      {items.length > 0 && (
        <span className="integration-menu">
          <DropdownMenu
            variant="icon"
            align="end"
            label={menuLabel}
            title={menuLabel}
            disabled={menuDisabled}
            items={items}
          >
            <MoreHorizontal />
          </DropdownMenu>
        </span>
      )}
      <span
        className="integration-connected inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"
        title={connectedLabel}
      >
        <Check aria-hidden="true" />
        <span className="sr-only">{connectedLabel}</span>
      </span>
    </>
  )
}

function connectionStatus(
  t: SettingsT,
  pending: boolean,
  connected: boolean,
  configured: boolean | undefined,
) {
  return {
    statusTone: (connected ? 'success' : configured === false ? 'attention' : 'neutral') as Tone,
    tileTone: (connected ? 'success' : configured === false ? 'neutral' : 'working') as Tone,
    statusLabel: pending
      ? t('Checking')
      : connected
        ? t('Connected')
        : configured === false
          ? t('Unavailable')
          : t('Not connected'),
  }
}

function renderSlackOutcome(t: SettingsT, outcome: string | undefined, connected: boolean) {
  if (outcome === 'failed')
    return (
      <p role="alert" className="text-xs text-destructive">
        {t('Slack connection failed. Check account and retry.')}
      </p>
    )
  if (outcome === 'cancelled')
    return (
      <p role="status" className="text-xs text-muted-foreground">
        {t('Slack authorization cancelled')}
      </p>
    )
  if (outcome === 'connected' && connected)
    return (
      <p role="status" className="text-xs text-status-success">
        {t('Slack connected')}
      </p>
    )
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
  const error = gh && (disconnectGh.error ?? connect.error)
  const status = connectionStatus(t, github.isPending, Boolean(gh?.connected), gh?.configured)
  const meta = gh?.connected
    ? (gh.login || t('Connected account')) +
      ' · ' +
      t('{{count, number}} repositories', { count: gh.repositories.length })
    : gh && !gh.configured
      ? t('GitHub not configured')
      : null
  const disconnectItem: MenuAction[] =
    gh?.connected && gh.githubAccountId && gh.source !== 'cloud'
      ? [
          {
            id: 'disconnect',
            label: t('Disconnect GitHub'),
            destructive: true,
            action: () => disconnectGh.mutate({ viewerId: gh.viewerId, accountId: gh.githubAccountId! }),
          },
        ]
      : []
  const actions = gh?.connected ? (
    renderConnectedActions(t, t('GitHub actions'), disconnectGh.isPending, disconnectItem)
  ) : gh?.configured ? (
    handoff || selectedWebServer() ? (
      renderConnectButton(t('Connect GitHub'), handoff?.isPending || connect.isPending, () =>
        handoff ? handoff.mutate('github') : connect.mutate(undefined),
      )
    ) : (
      <a
        href={api.githubConnectUrl(workspaceId)}
        aria-label={t('Connect GitHub')}
        title={t('Connect GitHub')}
        className="integration-toggle-link inline-flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground shadow-xs hover:text-foreground"
      >
        <Plus />
      </a>
    )
  ) : gh && !gh.configured ? (
    renderConnectButton(t('Connect GitHub'), true, undefined, t('GitHub not configured'))
  ) : undefined

  return (
    <IntegrationCard
      brand="github"
      tileTone={status.tileTone}
      statusTone={status.statusTone}
      statusLabel={status.statusLabel}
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
  const status = connectionStatus(t, slack.isPending, connected, sl?.configured)
  const metaText = connected
    ? sl!.installation!.teamName +
      ' · ' +
      t('Watching {{count, number}} channels', { count: sl!.installation!.watched.length })
    : sl && !sl.configured
      ? t('Slack not configured')
      : null
  const slackItems: MenuAction[] = connected
    ? [
        {
          id: 'unlink',
          label: t('Unlink account'),
          destructive: !sl!.installation!.canUninstall,
          action: () => slackMut.mutate('unlink'),
        },
        ...(sl!.installation!.canUninstall
          ? [
              {
                id: 'uninstall',
                label: t('Uninstall'),
                destructive: true,
                action: () => setConfirmSlackUninstall(true),
              },
            ]
          : []),
      ]
    : []
  const actions = !sl
    ? undefined
    : connected
      ? renderConnectedActions(t, t('Slack actions'), slackMut.isPending, slackItems)
      : renderConnectButton(
          t('Connect Slack'),
          !sl.configured || slackMut.isPending || handoff?.isPending,
          () => (handoff ? handoff.mutate('slack') : slackMut.mutate('connect')),
        )

  return (
    <IntegrationCard
      brand="slack"
      tileTone={status.tileTone}
      statusTone={status.statusTone}
      statusLabel={status.statusLabel}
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
  const actions = !ln
    ? undefined
    : connected
      ? renderConnectedActions(
          t,
          t('Linear actions'),
          linearConnect.isPending || linearDisconnect.isPending,
          [
            { id: 'reconnect', label: t('Reconnect'), action: () => linearConnect.mutate(undefined) },
            {
              id: 'disconnect',
              label: t('Disconnect Linear'),
              destructive: true,
              action: () => linearDisconnect.mutate(undefined),
            },
          ],
        )
      : renderConnectButton(
          t('Connect Linear'),
          !ln.enabled || linearConnect.isPending,
          () => linearConnect.mutate(undefined),
          ln.enabled ? t('Connect Linear') : t('Linear sync is disabled'),
        )

  return (
    <IntegrationCard
      brand="linear"
      tileTone={connected ? 'success' : ln?.enabled ? 'working' : 'neutral'}
      statusTone={statusTone}
      statusLabel={statusLabel}
      description={t('Sync issues and status updates via OAuth')}
      pending={linear.isPending}
      pendingLabel={t('Loading integration status')}
      meta={connected ? t('Enabled for OAuth task sync') : null}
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
