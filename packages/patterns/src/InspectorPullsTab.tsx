import { lazy, Suspense, useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, isValidHeadSha, type Pull } from '@mikka/client'
import { Button, Modal } from '@mikka/ui'
import { ChevronRight, ExternalLink, GitPullRequest, RefreshCw } from 'lucide-react'
import { Notice, useIntentKey } from './controls'
import type { PullTarget } from './PullDiffSections'

const PullDetailDrawer = lazy(() => import('./PullDetailDrawer'))

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

function InspectorPullRow({
  pull,
  pending,
  onOpenDetail,
  onToggleMerge,
}: {
  pull: Pull
  pending: boolean
  onOpenDetail: (target: PullTarget) => void
  onToggleMerge: (pull: Pull) => void
}) {
  const displayTitle = pull.title || `${pull.repo} #${pull.number}`
  const canAutoMerge = pull.autoMerge || (pull.state === 'open' && isValidHeadSha(pull.headSha))
  return (
    <article data-slot="inspector-pull-item" className="flex flex-col gap-2 border-t py-3">
      <div className="flex items-start justify-between gap-1.5">
        <div className="min-w-0 flex-1">
          <Button
            variant="row"
            aria-label={`查看 PR 详情 ${displayTitle}`}
            onClick={() =>
              onOpenDetail({
                repo: pull.repo,
                number: pull.number,
                title: pull.title ?? undefined,
                url: pull.url,
              })
            }
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
              <span className="truncate font-medium text-foreground">{displayTitle}</span>
              <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <span className="min-w-0 truncate">{pull.repo}</span>
                <span className="shrink-0 tabular-nums">
                  #{pull.number} · {pullState[pull.state]}
                </span>
              </span>
            </span>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {pull.url.startsWith('https://github.com/') && (
          <a
            data-slot="inspector-pull-link"
            className="btn shrink-0 text-muted-foreground hover:text-foreground"
            data-variant="icon"
            href={pull.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={pull.title || pull.url}
            title="在 GitHub 打开"
          >
            <ExternalLink aria-hidden="true" />
          </a>
        )}
      </div>
      {canAutoMerge && (
        <Button variant="outline" disabled={pending} onClick={() => onToggleMerge(pull)}>
          {pull.autoMerge ? '取消自动合并' : '检查通过后合并'}
        </Button>
      )}
    </article>
  )
}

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
  const [selectedPull, setSelectedPull] = useState<PullTarget | null>(null)
  const [prevThreadId, setPrevThreadId] = useState(threadId)
  if (threadId !== prevThreadId) {
    setPrevThreadId(threadId)
    setSelectedPull(null)
  }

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
          <InspectorPullRow
            key={p.url + i}
            pull={p}
            pending={change.isPending}
            onOpenDetail={setSelectedPull}
            onToggleMerge={(target) => change.mutate(target)}
          />
        ))}
      {!pullsError && pulls?.some((p) => p.autoMerge) && (
        <Button disabled={change.isPending} onClick={() => change.mutate(null)}>
          <RefreshCw aria-hidden="true" />
          同步并尝试合并
        </Button>
      )}
      <Notice error={change.error} />
      {change.isSuccess && <p role="status">{change.data}</p>}
      {selectedPull && (
        <Suspense
          fallback={
            <Modal
              side="right"
              title={selectedPull.title || `${selectedPull.repo} #${selectedPull.number}`}
              close={() => setSelectedPull(null)}
            >
              <p role="status" className="text-xs text-muted-foreground">
                正在加载 PR 详情…
              </p>
            </Modal>
          }
        >
          <PullDetailDrawer
            scope={scope}
            target={selectedPull}
            threadId={threadId}
            close={() => setSelectedPull(null)}
          />
        </Suspense>
      )}
    </section>
  )
}
