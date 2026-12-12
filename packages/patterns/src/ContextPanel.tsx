import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Pull, type Detail, type Environment, type Chat } from '@mikka/client'
import { Button } from '@mikka/ui'
import { GitPullRequest, RefreshCw, ExternalLink } from 'lucide-react'
import { Notice } from './controls'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

export function ContextPanel({
  scope,
  id,
  bot,
  environments,
}: {
  scope: string
  id?: string
  bot?: Bot
  environments: Environment[]
}) {
  const client = useQueryClient()
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', id], enabled: false })
  const key = [scope, 'pulls', id]
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.pulls(id!, signal),
    enabled: !!id && !!history.data?.thread.ownedByCurrentUser && !history.error,
  })
  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const result = await api.setMerge(id!, pull)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled')) return '请核对最新状态'
        if (result.state === 'cancelled') return '已取消自动合并'
        if (result.outcome?.outcome === 'failed') return '合并失败'
        if (result.outcome?.outcome === 'refused') return '合并请求被拒绝'
        if (result.outcome?.outcome === 'merged') return '已合并'
        return '已设置自动合并'
      }
      const result = await api.syncMerges(id!)
      if (!result) return '未能同步'
      if (result.some((row) => row.outcome === 'refused')) return '部分合并请求被拒绝'
      if (result.some((row) => row.outcome === 'failed')) return '部分合并失败'
      return result.length ? '已同步' : '暂无待同步项'
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })
  return (
    <aside aria-label="上下文" className="h-full overflow-y-auto p-5 space-y-6">
      {bot && (
        <>
          <h2 className="font-semibold">{bot.name}</h2>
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
          {!chat.error && chat.data && (
            <section className="space-y-2">
              <h3 className="text-muted-foreground">产物</h3>
              {Object.values(chat.data.artifacts).map((a) => (
                <p key={a.id}>
                  {a.title} · v{a.latestVersion}
                </p>
              ))}
              {!Object.keys(chat.data.artifacts).length && <p>暂无产物</p>}
            </section>
          )}
        </>
      )}
      {id && !history.error && history.data && (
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
                  <article key={p.runId + p.url + i} className="py-4 space-y-2 border-t">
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
