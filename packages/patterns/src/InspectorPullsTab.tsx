import { useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Pull } from '@mikka/client'
import { Button } from '@mikka/ui'
import { ExternalLink, GitPullRequest, RefreshCw } from 'lucide-react'
import { Notice, useIntentKey } from './controls'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

export function InspectorPullsSection({
  scope,
  threadId,
  pulls,
  pullsError,
  pullsPending,
  refetchPulls,
}: {
  scope: string
  threadId: string
  pulls: Pull[] | null | undefined
  pullsError: unknown
  pullsPending: boolean
  refetchPulls: () => void
}) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const pullsKey = [scope, 'pulls', threadId]
  const change = useMutation({
    mutationFn: async (pull: Pull | null) => {
      if (pull) {
        const intent = 'merge:' + pull.repo + ':' + pull.number + ':' + String(pull.autoMerge)
        const result = await api.setMerge(threadId, pull, intents.keyFor(intent))
        intents.clear(intent)
        if (!result?.state || (pull.autoMerge && result.state !== 'cancelled')) return '请核对最新状态'
        if (result.state === 'cancelled') return '已取消自动合并'
        if (result.outcome?.outcome === 'failed') return '合并失败'
        if (result.outcome?.outcome === 'refused') return '合并请求被拒绝'
        if (result.outcome?.outcome === 'merged') return '已合并'
        return '已设置自动合并'
      }
      const intent = 'sync:' + threadId
      const result = await api.syncMerges(threadId, intents.keyFor(intent))
      intents.clear(intent)
      if (!result) return '未能同步'
      if (result.some((row) => row.outcome === 'refused')) return '部分合并请求被拒绝'
      if (result.some((row) => row.outcome === 'failed')) return '部分合并失败'
      return result.length ? '已同步' : '暂无待同步项'
    },
    onSettled: () => client.invalidateQueries({ queryKey: pullsKey }),
  })
  const resetChange = change.reset
  useEffect(() => {
    resetChange()
  }, [threadId, resetChange])

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-2 pb-1">
        <GitPullRequest aria-hidden="true" />
        <h3 className="font-medium">拉取请求</h3>
      </div>
      <Notice error={pullsError} retry={refetchPulls} />
      {pullsPending && <p role="status">加载中…</p>}
      {!pullsError && pulls === null && <p>暂时无法读取拉取请求</p>}
      {!pullsError && pulls?.length === 0 && <p className="text-muted-foreground">暂无拉取请求</p>}
      {!pullsError &&
        pulls?.map((p, i) => (
          <article key={p.url + i} className="flex flex-col gap-2 border-t py-3">
            <p className="text-xs text-muted-foreground break-all">
              {p.repo} #{p.number} · {pullState[p.state]}
            </p>
            {p.url.startsWith('https://github.com/') && (
              <a
                className="flex items-center gap-2 font-medium hover:underline wrap-anywhere"
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="min-w-0 flex-1">{p.title || p.url}</span>
                <ExternalLink aria-hidden="true" />
              </a>
            )}
            {(p.autoMerge || (p.state === 'open' && /^[a-f0-9]{40}$/.test(p.headSha ?? ''))) && (
              <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate(p)}>
                {p.autoMerge ? '取消自动合并' : '检查通过后合并'}
              </Button>
            )}
          </article>
        ))}
      {!pullsError && pulls?.some((p) => p.autoMerge) && (
        <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
          <RefreshCw aria-hidden="true" />
          同步并尝试合并
        </Button>
      )}
      <Notice error={change.error} />
      {change.isSuccess && <p role="status">{change.data}</p>}
    </section>
  )
}
