import { useState } from 'react'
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
import { HostedConnections } from './HostedConnections'
import { CardList, renderConfirmModal, Row, useAction } from './shared'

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
    ? '正在检查连接…'
    : gh?.connected
      ? (gh.login || '已连接账号') + ' · ' + gh.repositories.length + ' 个仓库'
      : gh?.configured
        ? '未连接'
        : '服务端未配置 GitHub 集成'

  return (
    <Row title="GitHub" meta={meta}>
      {gh?.connected && gh.githubAccountId && gh.source !== 'cloud' ? (
        <Button
          variant="outline"
          disabled={disconnectGh.isPending}
          onClick={() => disconnectGh.mutate({ viewerId: gh.viewerId, accountId: gh.githubAccountId! })}
        >
          断开 GitHub
        </Button>
      ) : gh?.configured && !gh.connected ? (
        handoff || selectedWebServer() ? (
          <Button
            variant="outline"
            disabled={handoff?.isPending || connect.isPending}
            onClick={() => (handoff ? handoff.mutate('github') : connect.mutate(undefined))}
          >
            连接 GitHub <ExternalLink />
          </Button>
        ) : (
          <a
            href={api.githubConnectUrl(workspaceId)}
            className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-sm font-medium"
          >
            连接 GitHub
            <ExternalLink />
          </a>
        )
      ) : gh && !gh.configured ? (
        <Button variant="outline" disabled>
          连接 GitHub
        </Button>
      ) : null}
    </Row>
  )
}

function renderSlackRow(
  slack: { isPending: boolean; data: SlackConnection | undefined },
  slackMut: Mut<'connect' | 'unlink' | 'uninstall'>,
  setConfirmSlackUninstall: (open: boolean) => void,
  handoff: Handoff,
  outcome: string | undefined,
) {
  const sl = slack.data
  const meta = slack.isPending
    ? '正在检查连接…'
    : sl?.installation?.connected
      ? sl.installation.teamName + ' · 监听 ' + sl.installation.watched.length + ' 个频道'
      : sl?.configured
        ? '未连接'
        : '服务端未配置 Slack 集成'

  return (
    <Row
      title="Slack"
      meta={
        <>
          {meta} {outcome === 'failed' && <span role="alert">Slack 连接失败，请核对登录账号后重试。</span>}
          {outcome === 'cancelled' && <span role="status">已取消 Slack 授权</span>}
          {outcome === 'connected' && sl?.installation?.connected && <span role="status">已连接 Slack</span>}
        </>
      }
    >
      {sl &&
        (sl.installation?.connected ? (
          <>
            <Button variant="outline" disabled={slackMut.isPending} onClick={() => slackMut.mutate('unlink')}>
              解绑个人账号
            </Button>
            {sl.installation.canUninstall && (
              <Button disabled={slackMut.isPending} onClick={() => setConfirmSlackUninstall(true)}>
                卸载工作区 Slack
              </Button>
            )}
          </>
        ) : (
          <Button
            variant="outline"
            disabled={!sl.configured || slackMut.isPending || handoff?.isPending}
            onClick={() => (handoff ? handoff.mutate('slack') : slackMut.mutate('connect'))}
          >
            连接 Slack
          </Button>
        ))}
    </Row>
  )
}

function renderLinearRow(
  linear: { isPending: boolean; data: LinearStatus | undefined },
  linearConnect: Mut<undefined>,
  linearDisconnect: Mut<undefined>,
) {
  const ln = linear.data
  const meta = linear.isPending
    ? '正在检查状态…'
    : ln?.enabled
      ? '已启用，可发起 OAuth 授权同步任务'
      : '当前环境未启用 Linear 同步'

  return (
    <Row title="Linear" meta={meta}>
      {ln && (
        <>
          <Button
            variant="outline"
            disabled={!ln.enabled || linearConnect.isPending}
            onClick={() => linearConnect.mutate(undefined)}
          >
            连接 Linear
          </Button>
          {ln.enabled && (
            <Button disabled={linearDisconnect.isPending} onClick={() => linearDisconnect.mutate(undefined)}>
              断开 Linear
            </Button>
          )}
        </>
      )}
    </Row>
  )
}

function GitHubIntent({ token, email, handoff }: { token: string; email: string; handoff: Handoff }) {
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
          继续连接 GitHub
        </Button>
      </Row>
    )
  return (
    <Row
      title="GitHub"
      meta={
        !intent
          ? '正在检查连接…'
          : intent.state === 'otherAccount'
            ? '请切换至 ' + intent.appAccount
            : intent.state === 'started'
              ? '已开始授权'
              : '链接已失效'
      }
    />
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
      {failed && <p role="alert">GitHub 连接失败，请检查登录账号后重试。</p>}
      <CardList>
        {token ? (
          <GitHubIntent token={token} email={email} handoff={handoff} />
        ) : hasIntent ? (
          <p role="alert">链接已失效</p>
        ) : (
          <GitHubRow scope={scope} workspaceId={workspaceId} handoff={handoff} />
        )}
        {renderSlackRow(slack, slackMut, setConfirmSlackUninstall, handoff, outcome)}
        {renderLinearRow(linear, linearConnect, linearDisconnect)}
        <HostedConnections scope={scope} />
      </CardList>

      {slackIntent && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-xs"
        >
          <span>Slack 授权会话已就绪，请跳转至 Slack 完成安装</span>
          <a
            href={api.slackConnectUrl(slackIntent)}
            className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-xs font-medium"
          >
            继续完成 Slack 授权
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
          打开 Linear 授权页
          <ExternalLink />
        </a>
      )}
      {confirmSlackUninstall &&
        renderConfirmModal(
          '卸载工作区 Slack',
          '卸载后整个工作区将停止接收 Slack 频道消息与提醒',
          '确认卸载',
          slackMut.error,
          slackMut.isPending,
          () => setConfirmSlackUninstall(false),
          () => slackMut.mutate('uninstall'),
        )}
    </section>
  )
}
