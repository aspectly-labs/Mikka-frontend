import { useState } from 'react'
import { useQuery, useInfiniteQuery } from '@tanstack/react-query'
import { api, type Bot, type Account, type Cursor } from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import {
  Bot as BotIcon,
  Settings,
  Sparkles,
  MessageSquare,
  ChevronDown,
  Plus,
  LogIn,
  MessagesSquare,
} from 'lucide-react'
import { Logo, Icon, Notice } from './controls'

export function NavigationSidebar({
  scope,
  account,
  bots,
  active,
  open,
  create,
  login,
  switchTo,
}: {
  scope: string
  account: Account | null
  bots: Bot[]
  active: string
  open: (view: string) => void
  create: () => void
  login: () => void
  switchTo: (workspace: string) => void
}) {
  const [term, setTerm] = useState('')
  const directory = useInfiniteQuery({
    queryKey: [scope, 'directory'],
    enabled: !!account,
    initialPageParam: null as Cursor,
    queryFn: ({ pageParam, signal }) => api.directory(pageParam, signal),
    getNextPageParam: (p) => p.cursor ?? undefined,
  })
  const search = useQuery({
    queryKey: [scope, 'search', term],
    enabled: !!account && !!term.trim(),
    queryFn: ({ signal }) => api.findThreads(account!.workspace.id, term.trim(), signal),
  })
  const threads =
    directory.data?.pages.flatMap((page) =>
      page.items
        .filter((item) => item.kind === 'run')
        .map((item) => ({ id: item.threadId ?? item.id, title: item.title, botId: item.botId })),
    ) ?? []
  const current = (key: string) => (active === key ? ('page' as const) : undefined)
  function row(id: string, title: string) {
    const view = 'thread:' + id
    return (
      <Button key={view} variant="row" onClick={() => open(view)} aria-current={current(view)} title={title}>
        <MessageSquare />
        <span className="truncate">{title || '工作线程'}</span>
      </Button>
    )
  }
  return (
    <nav aria-label="工作区" className="flex flex-col gap-2 min-h-0 h-full">
      <div className="flex items-center gap-1 px-2 py-2">
        <Logo />
        {account ? (
          <Picker
            label="切换工作区"
            value={account.workspace.id}
            change={switchTo}
            items={account.accounts[0].choices.map((w) => ({ id: w.id, label: w.name }))}
          >
            <span className="truncate">{account.workspace.name}</span>
            <ChevronDown />
          </Picker>
        ) : (
          <span className="ml-1.5 font-semibold text-base">Mikka</span>
        )}
      </div>
      {account ? (
        <>
          <Input
            type="search"
            aria-label="搜索线程"
            placeholder="搜索线程"
            value={term}
            maxLength={120}
            onChange={(e) => setTerm(e.currentTarget.value)}
          />
          <Button variant="row" aria-current={current('suggestions')} onClick={() => open('suggestions')}>
            <Sparkles />
            今日建议
          </Button>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {term.trim() ? (
              <>
                <Notice error={search.error} />
                {search.isFetching && <p role="status">搜索中…</p>}
                {search.data
                  ?.filter((t) => t.kind === 'thread' && t.conversationKind !== 'chat')
                  .map((t) => row(t.id, t.title))}
                {search.data?.length === 0 && <p className="p-3 text-muted-foreground">未找到线程</p>}
              </>
            ) : (
              <>
                <div className="flex justify-between items-center pl-3 mt-3 text-xs text-muted-foreground">
                  <h2>Bot 聊天</h2>
                  <Icon label="新建 Bot" action={create}>
                    <Plus />
                  </Icon>
                </div>
                {bots.map((bot) => (
                  <div key={bot.id}>
                    <Button
                      variant="row"
                      aria-current={current('bot:' + bot.id)}
                      onClick={() => open('bot:' + bot.id)}
                    >
                      <BotIcon />
                      <span className="truncate">{bot.name}</span>
                    </Button>
                    {!directory.error && (
                      <div className="ml-4 pl-1 border-l">
                        {threads.filter((t) => t.botId === bot.id).map((t) => row(t.id, t.title))}
                      </div>
                    )}
                  </div>
                ))}
                <h2 className="px-3 mt-6 mb-2 text-xs text-muted-foreground">工作线程</h2>
                <Notice error={directory.error} retry={directory.refetch} />
                {!directory.error &&
                  threads
                    .filter((t) => !bots.some((bot) => bot.id === t.botId))
                    .map((t) => row(t.id, t.title))}
                {directory.isPending && <p role="status">正在加载…</p>}
                {directory.hasNextPage && (
                  <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
                    加载更多
                  </Button>
                )}
                {directory.isSuccess && !threads.length && !directory.hasNextPage && (
                  <p className="px-3 text-muted-foreground">暂无线程</p>
                )}
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <Button variant="row" aria-current={current('home')} onClick={() => open('home')}>
            <MessagesSquare />
            开始聊天
          </Button>
          <div className="flex-1" />
        </>
      )}
      <div className="border-t pt-2">
        <Button variant="row" aria-current={current('settings')} onClick={() => open('settings')}>
          <Settings />
          设置
        </Button>
        {!account && (
          <Button variant="row" onClick={login}>
            <LogIn />
            登录
          </Button>
        )}
      </div>
    </nav>
  )
}
