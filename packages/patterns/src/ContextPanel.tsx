import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Pull, type Detail, type Environment, type Chat } from '@mikka/client'
import { Button } from '@mikka/ui'
import { GitPullRequest, RefreshCw, ExternalLink, ArrowUpRight } from 'lucide-react'
import { Notice, ThreadLink, useDirectory, type OpenView } from './controls'
import { pages } from './NavigationSidebar'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

function WorkspaceLinks({ scope, open, pulls }: { scope: string; open: OpenView; pulls: boolean }) {
  const filters = { search: '', state: pulls ? 'all' : 'waiting', pullState: pulls ? 'open' : 'all' }
  const list = useDirectory(scope, filters)
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.state === 'waiting'))
    .slice(0, 4)
  return (
    <section>
      <div className="rounded-md bg-muted">
        <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
          <span className="flex-1 text-xs font-medium">{pulls ? '开放的 PR' : '等待回应'}</span>
          <ArrowUpRight />
        </Button>
      </div>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="p-3 text-xs text-muted-foreground">{pulls ? '暂无开放的 PR' : '暂无线程等待回应'}</p>
      )}
      {list.isSuccess &&
        rows.map((item) => (
          <ThreadLink key={item.directoryId} item={item} open={open}>
            <span className="truncate">
              {pulls ? item.pulls?.find((p) => p.state === 'open')?.title || item.title : item.title}
            </span>
          </ThreadLink>
        ))}
      {list.hasNextPage && rows.length < 4 && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
    </section>
  )
}

export function ContextPanel({
  scope,
  threadId,
  bot,
  environments,
  open,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
}) {
  const client = useQueryClient()
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const key = [scope, 'pulls', threadId]
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.pulls(threadId!, signal),
    enabled: !!threadId && !!history.data?.thread.ownedByCurrentUser && !history.error,
  })
  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const result = await api.setMerge(threadId!, pull)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled')) return '请核对最新状态'
        if (result.state === 'cancelled') return '已取消自动合并'
        if (result.outcome?.outcome === 'failed') return '合并失败'
        if (result.outcome?.outcome === 'refused') return '合并请求被拒绝'
        if (result.outcome?.outcome === 'merged') return '已合并'
        return '已设置自动合并'
      }
      const result = await api.syncMerges(threadId!)
      if (!result) return '未能同步'
      if (result.some((row) => row.outcome === 'refused')) return '部分合并请求被拒绝'
      if (result.some((row) => row.outcome === 'failed')) return '部分合并失败'
      return result.length ? '已同步' : '暂无待同步项'
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })
  return (
    <aside aria-label="上下文" className="workspace-nav h-full overflow-y-auto p-3 space-y-4">
      {bot && (
        <>
          <WorkspaceLinks scope={scope} open={open} pulls={false} />
          <WorkspaceLinks scope={scope} open={open} pulls />
          {env && (
            <section className="space-y-2">
              <h3 className="text-muted-foreground">工作环境</h3>
              <p>{env.name}</p>
              {env.repositoryKeys.map((repo) => (
                <p key={repo} className="break-all">
                  {repo}
                </p>
              ))}
            </section>
          )}
          {!chat.error && chat.data && !!Object.keys(chat.data.artifacts).length && (
            <section className="space-y-2">
              <h3 className="text-muted-foreground">产物</h3>
              {Object.values(chat.data.artifacts).map((a) => (
                <p key={a.id}>
                  {a.title} · v{a.latestVersion}
                </p>
              ))}
            </section>
          )}
          <section>
            <h3 className="px-3 py-2 rounded-md bg-muted text-xs font-medium">工作区</h3>
            {pages.slice(2).map(([view, title, Symbol]) => (
              <Button key={view} variant="row" onClick={() => open(view)}>
                <Symbol />
                {title}
              </Button>
            ))}
          </section>
        </>
      )}
      {threadId && !history.error && history.data && (
        <>
          <h2 className="font-semibold wrap-anywhere">{history.data.thread.detail.name || '工作线程'}</h2>
          {history.data.thread.ownedByCurrentUser && (
            <section>
              <div className="flex items-center gap-2 pb-3">
                <GitPullRequest />
                <h3 className="font-medium">拉取请求</h3>
              </div>
              <Notice error={list.error} retry={list.refetch} />
              {list.isPending && <p role="status">加载中…</p>}
              {!list.error && list.data === null && <p>暂时无法读取拉取请求</p>}
              {!list.error && list.data?.length === 0 && (
                <p className="text-muted-foreground">暂无拉取请求</p>
              )}
              {!list.error &&
                list.data?.map((p, i) => (
                  <article key={p.url + i} className="py-4 space-y-2 border-t">
                    <p className="text-xs text-muted-foreground break-all">
                      {p.repo} #{p.number} · {pullState[p.state]}
                    </p>
                    {p.url.startsWith('https://github.com/') && (
                      <a
                        className="flex items-center gap-2 font-medium hover:underline wrap-anywhere"
                        href={p.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {p.title || p.url}
                        <ExternalLink />
                      </a>
                    )}
                    {(p.autoMerge || (p.state === 'open' && /^[a-f0-9]{40}$/.test(p.headSha ?? ''))) && (
                      <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate(p)}>
                        {p.autoMerge ? '取消自动合并' : '检查通过后合并'}
                      </Button>
                    )}
                  </article>
                ))}
              {!list.error && list.data?.some((p) => p.autoMerge) && (
                <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
                  <RefreshCw />
                  同步并尝试合并
                </Button>
              )}
              <Notice error={change.error} />
              {change.isSuccess && <p role="status">{change.data}</p>}
            </section>
          )}
        </>
      )}
    </aside>
  )
}
