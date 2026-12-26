import { useState } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type InboxCommand, type InboxItem, type InboxTab } from '@mikka/client'
import { Button, SegmentedControl } from '@mikka/ui'
import { localZone, Notice, useIntentKey, type OpenView } from './controls'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { useTaskStates } from './TasksPage'
import { formatShortTimestamp } from './schedule'

const views = [
  { value: 'pending', label: '待处理' },
  { value: 'snoozed', label: '稍后处理' },
  { value: 'done', label: '已完成' },
]
const actions = {
  open: '打开',
  reply: '回复',
  snooze: '一小时后提醒',
  dismiss: '标为已处理',
  reopen: '移回待处理',
  reject: '忽略',
  undo_reject: '撤销忽略',
  accept: '交给助手',
}
const reason = {
  needsReply: '等待回复',
  confirm: '等待确认',
  review: '等待审阅',
  offline: '设备离线',
  quota: '额度不足',
  subscription: '订阅异常',
  api_key: '需要 API 密钥',
  access_denied: '无访问权限',
  blocked: '已阻塞',
  failed: '执行失败',
}

type Props = { scope: string; workspace: string; open: OpenView }

export default function Inbox({ scope, workspace, open, suggestions }: Props & { suggestions: boolean }) {
  const [tab, select] = useState<InboxTab>('pending')
  return (
    <div className="capy-scroll h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        {suggestions ? (
          <Suggestions scope={scope} />
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-semibold">收件箱</h1>
              <Button variant="outline" onClick={() => void open('suggestions')}>
                查看今日建议
              </Button>
            </div>
            <div className="max-w-full overflow-x-auto">
              <SegmentedControl
                label="收件箱分类"
                value={tab}
                options={views}
                onValueChange={(v) => select(v as InboxTab)}
              />
            </div>
            <Queue scope={scope} workspace={workspace} open={open} tab={tab} />
          </>
        )}
      </div>
    </div>
  )
}

function Queue({ scope, workspace, open, tab }: Props & { tab: InboxTab }) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const [task, select] = useState<string>()
  const states = useTaskStates(scope, workspace, !!task)
  const thread = useMutation({ mutationFn: (directoryId: string) => open({ directoryId }) })
  const list = useInfiniteQuery({
    queryKey: [scope, 'inbox', tab],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.inbox(workspace, tab, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  const update = useMutation({
    mutationFn: (command: InboxCommand) =>
      api.actOnInbox(workspace, command, intents.keyFor(JSON.stringify(command))),
    onSettled: async (_, error, command) => {
      if (!error) intents.clear(JSON.stringify(command))
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        client.invalidateQueries({ queryKey: [scope, 'suggestions'] }),
      ])
    },
  })
  function act({ id, type, runId }: InboxItem, action: InboxItem['actions'][number]) {
    if (action === 'open' && type === 'task') return select(id)
    if (action === 'reply' || action === 'open') {
      if (runId) thread.mutate(runId)
      return
    }
    if (action !== 'snooze') return update.mutate({ id, type, action })
    const { isError, variables: previous } = update
    const now = Date.now()
    const until =
      isError &&
      previous.action === 'snooze' &&
      previous.id === id &&
      previous.type === type &&
      Date.parse(previous.until) > now
        ? previous.until
        : new Date(now + 3600000).toISOString()
    update.mutate({ id, type, action, until })
  }
  const items = list.data?.pages.flatMap((page) => page.items)
  return (
    <>
      <Notice error={list.error} retry={list.refetch} />
      <Notice error={update.error ?? thread.error} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.isSuccess && items?.length === 0 && <p className="text-muted-foreground">暂无事项</p>}
      {list.isSuccess &&
        items?.map((item) => (
          <article
            key={item.completion?.id ?? item.type + ':' + item.id}
            className="flex flex-col gap-2 border-t py-3"
          >
            <h2 className="font-semibold wrap-anywhere">{item.title || '未命名对话'}</h2>
            <p className="text-sm text-muted-foreground">
              {item.reason ? reason[item.reason] : item.source}
              {item.snoozedUntil && ' · 提醒时间 ' + formatShortTimestamp(item.snoozedUntil)}
              {item.completion && ' · ' + formatShortTimestamp(item.completion.at)}
            </p>
            <div className="flex flex-wrap gap-2">
              {item.actions.map((action) => (
                <Button
                  key={action}
                  variant="outline"
                  disabled={update.isPending || thread.isPending}
                  onClick={() => act(item, action)}
                >
                  {actions[action]}
                </Button>
              ))}
            </div>
          </article>
        ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          加载更多
        </Button>
      )}
      {task && <Notice error={states.error} retry={states.refetch} />}
      {task && states.isSuccess && (
        <TaskDetailDrawer
          key={task}
          scope={scope}
          workspace={workspace}
          id={task}
          states={states.data}
          open={open}
          close={() => select(undefined)}
        />
      )}
    </>
  )
}

function Suggestions({ scope }: { scope: string }) {
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const intents = useIntentKey()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), 'zh-CN', intents.keyFor('suggestions')),
    onSuccess: async (data) => {
      intents.clear('suggestions')
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  return (
    <>
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">今日建议</h1>
        <Button variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          {refresh.isPending ? '正在刷新…' : '刷新建议'}
        </Button>
      </div>
      <Notice error={list.error ?? refresh.error} retry={list.refetch} />
      {list.isPending && <p role="status">加载中…</p>}
      {list.data?.groups.length === 0 && <p className="text-muted-foreground">今天暂无建议</p>}
      {!list.error &&
        list.data?.groups.map((g) => (
          <section key={g.source} className="flex flex-col gap-2">
            <h2 className="text-muted-foreground">{g.source}</h2>
            {g.items.map((i) => (
              <p key={i.id} className="py-3 border-t wrap-anywhere">
                {i.url && i.url.startsWith('https://') ? (
                  <a href={i.url} rel="noreferrer" target="_blank" className="hover:underline">
                    {i.title}
                  </a>
                ) : (
                  i.title
                )}
              </p>
            ))}
          </section>
        ))}
    </>
  )
}
