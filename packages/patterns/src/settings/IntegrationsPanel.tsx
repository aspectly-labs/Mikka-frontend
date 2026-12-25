import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type GitHubConnection, type LinearStatus, type SlackConnection } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ExternalLink } from 'lucide-react'
import { Notice } from '../controls'
import { CardList, renderConfirmModal, Row, useAction } from './shared'

type Mut<T> = { isPending: boolean; mutate: (arg: T) => void }

function renderGithubRow(
  github: { isPending: boolean; data: GitHubConnection | undefined },
  disconnectGh: Mut<{ viewerId: string; accountId: string }>,
) {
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
        <a
          href={api.githubConnectUrl('/settings?section=integrations&app=github')}
          className="btn inline-flex items-center gap-2 rounded-lg border px-3 py-1 text-sm font-medium"
        >
          连接 GitHub
          <ExternalLink />
        </a>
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
    <Row title="Slack" meta={meta}>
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
            disabled={!sl.configured || slackMut.isPending}
            onClick={() => slackMut.mutate('connect')}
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

export function IntegrationsPanel({ scope, workspaceId }: { scope: string; workspaceId: string }) {
  const [slackIntent, setSlackIntent] = useState('')
  const [confirmSlackUninstall, setConfirmSlackUninstall] = useState(false)
  const [linearUrl, setLinearUrl] = useState('')
  const ghKey = [scope, 'github']
  const slackKey = [scope, 'slack']
  const linearKey = [scope, 'linear']

  const github = useQuery({ queryKey: ghKey, queryFn: ({ signal }) => api.githubConnection(signal) })
  const slack = useQuery({
    queryKey: slackKey,
    queryFn: ({ signal }) => api.slackConnection(workspaceId, signal),
  })
  const linear = useQuery({ queryKey: linearKey, queryFn: ({ signal }) => api.linearStatus(signal) })

  const disconnectGh = useAction(
    ({ accountId }: { viewerId: string; accountId: string }) => 'gh:disc:' + accountId,
    ({ viewerId, accountId }, key) => api.disconnectGithub(viewerId, accountId, key),
    [ghKey],
  )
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
          github.error ??
          slack.error ??
          linear.error ??
          disconnectGh.error ??
          slackMut.error ??
          linearConnect.error ??
          linearDisconnect.error
        }
        retry={() => {
          void github.refetch()
          void slack.refetch()
          void linear.refetch()
        }}
      />
      <CardList>
        {renderGithubRow(github, disconnectGh)}
        {renderSlackRow(slack, slackMut, setConfirmSlackUninstall)}
        {renderLinearRow(linear, linearConnect, linearDisconnect)}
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
