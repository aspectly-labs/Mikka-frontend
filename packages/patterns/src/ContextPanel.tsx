import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type Pull, type Detail, type Environment, type Chat } from '@mikka/client'
import { useState } from 'react'
import { Button, Input, Tabs } from '@mikka/ui'
import { GitPullRequest, RefreshCw, ExternalLink, ChevronRight, MessagesSquare } from 'lucide-react'
import {
  Notice,
  ThreadLink,
  useDirectory,
  useDisplayPreferences,
  type DiffView,
  type OpenView,
} from './controls'
import { projectWarpFactory } from './FactoryFlow'
import { pages } from './NavigationSidebar'

export const pullState = { open: '开放中', draft: '草稿', merged: '已合并', closed: '已关闭' }

function WorkspaceLinks({
  scope,
  open,
  route,
  pulls,
}: {
  scope: string
  open: OpenView
  route?: OpenView
  pulls: boolean
}) {
  // The heading browses the directory beside the conversation; only PR rows need the full thread view.
  const rowOpen = pulls && route ? route : open
  const filters = { search: '', state: pulls ? 'all' : 'waiting', pullState: pulls ? 'open' : 'all' }
  const list = useDirectory(scope, filters)
  const rows = (list.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((item) => (pulls ? item.pulls?.some((p) => p.state === 'open') : item.state === 'waiting'))
    .slice(0, 4)
  return (
    <section>
      <Button variant="row" onClick={() => open(pulls ? 'pulls' : 'threads')}>
        {pulls ? <GitPullRequest /> : <MessagesSquare />}
        <span className="flex-1 font-medium">{pulls ? '开放的 PR' : '等待回应'}</span>
        <span className="text-muted-foreground">
          <ChevronRight />
        </span>
      </Button>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="pl-9 pt-1 pb-2 text-xs text-muted-foreground">
          {pulls ? '暂无开放的 PR' : '暂无线程等待回应'}
        </p>
      )}
      {list.isSuccess &&
        rows.map((item) => (
          <ThreadLink key={item.directoryId} item={item} open={rowOpen}>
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

function Results({ scope, search, open }: { scope: string; search: string; open: OpenView }) {
  const list = useDirectory(scope, { search, state: 'all', pullState: 'all' })
  const rows = list.error ? [] : (list.data?.pages.flatMap((page) => page.items) ?? [])
  return (
    <section>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && !rows.length && !list.hasNextPage && (
        <p className="text-muted-foreground">未找到线程</p>
      )}
      {rows.map((row) => (
        <ThreadLink key={row.directoryId} item={row} open={open}>
          <MessagesSquare />
          <span className="truncate">{row.title || '工作线程'}</span>
        </ThreadLink>
      ))}
      {list.hasNextPage && (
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
  route,
  tabs,
  summary,
}: {
  scope: string
  threadId?: string
  bot?: Bot
  environments: Environment[]
  open: OpenView
  // PR rows need the owning thread's full view, where its merge controls live.
  route: OpenView
  tabs: { id: string; label: string }[]
  summary: boolean
}) {
  const client = useQueryClient()
  const [term, setTerm] = useState('')
  const { diffView, setDiffView } = useDisplayPreferences()
  const matches = tabs.filter((tab) => tab.label.toLowerCase().includes(term.trim().toLowerCase()))
  const env = environments.find((e) => e.id === bot?.environmentId)
  const chat = useQuery<Chat>({ queryKey: [scope, 'chat', bot?.id], enabled: false })
  const history = useQuery<Detail>({ queryKey: [scope, 'thread', threadId], enabled: false })
  const key = [scope, 'pulls', threadId]
  const list = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.pulls(threadId!, signal),
    enabled: summary && !!threadId && !!history.data?.thread.ownedByCurrentUser && !history.error,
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
  const flow = history.data ? projectWarpFactory(history.data, list.error ? null : list.data) : null
  return (
    <aside aria-label="上下文" className="workspace-nav flex h-full flex-col gap-4 overflow-y-auto p-3">
      <Input
        type="search"
        aria-label="查找工作线程"
        placeholder="查找工作线程"
        maxLength={120}
        value={term}
        onChange={(event) => setTerm(event.currentTarget.value)}
      />
      {matches.length > 0 && (
        <section>
          <h3 className="rounded-md bg-muted px-2 py-1 text-xs font-medium">已打开</h3>
          {matches.map((tab) => (
            <Button key={tab.id} variant="row" onClick={() => open(tab.id)}>
              <span className="truncate">{tab.label}</span>
            </Button>
          ))}
        </section>
      )}
      {term.trim() ? (
        <Results scope={scope} search={term.trim()} open={open} />
      ) : (
        <>
          <div className="flex items-center flex-wrap">
            {pages
              .filter(([id]) => ['threads', 'pulls', 'environments'].includes(id))
              .map(([id, label, Symbol]) => (
                <Button key={id} aria-label={'打开' + label} onClick={() => open(id)}>
                  <Symbol />
                  {label}
                </Button>
              ))}
          </div>
          {summary && bot && (
            <>
              <WorkspaceLinks scope={scope} open={open} pulls={false} />
              <WorkspaceLinks scope={scope} open={open} route={route} pulls />
              {env && (
                <section className="flex flex-col gap-2">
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
                <section className="flex flex-col gap-2">
                  <h3 className="text-muted-foreground">产物</h3>
                  {Object.values(chat.data.artifacts).map((a) => (
                    <p key={a.id}>
                      {a.title} · v{a.latestVersion}
                    </p>
                  ))}
                </section>
              )}
            </>
          )}
          {summary && threadId && !history.error && history.data && (
            <>
              <h2 className="font-semibold wrap-anywhere">{history.data.thread.detail.name || '工作线程'}</h2>
              {flow && (
                <section
                  aria-label="Warp Factory 验收概览"
                  className="flex flex-col gap-2 rounded-xl border bg-card p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-xs">验收概览</span>
                    <span className="rounded-md bg-muted px-2 py-1 text-xs text-foreground">
                      {flow.outcome === 'answer' ? '快速问答' : '代码与交付'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{flow.summary}</p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-xs text-muted-foreground">差异布局</span>
                    <Tabs
                      label="验收差异布局"
                      value={diffView}
                      change={(next) => setDiffView(next as DiffView)}
                      items={[
                        { id: 'unified', label: '统一' },
                        { id: 'split', label: '分栏' },
                      ]}
                    />
                  </div>
                  <div data-diff-view={diffView} className="diff-grid text-xs">
                    <div className="rounded-md bg-muted p-2 text-foreground">
                      工具调用：{flow.toolCount} 次
                    </div>
                    <div className="rounded-md bg-muted p-2 text-foreground">
                      关联 PR：{list.data ? list.data.length : 0} 项
                    </div>
                  </div>
                </section>
              )}
              {history.data.thread.ownedByCurrentUser && (
                <section className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 pb-1">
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
                      <article key={p.url + i} className="flex flex-col gap-2 border-t py-3">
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
                          <Button
                            variant="outline"
                            disabled={change.isPending}
                            onClick={() => change.mutate(p)}
                          >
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
        </>
      )}
    </aside>
  )
}
