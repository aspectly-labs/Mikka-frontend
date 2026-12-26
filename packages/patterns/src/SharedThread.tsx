import { useQuery } from '@tanstack/react-query'
import { ApiError, readSharedThread } from '@mikka/client'
import { MessageRenderer } from './MessageRenderer'
import { Notice, usePersonalPreferences } from './controls'

const timestamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })

export default function SharedThread({ token }: { token: string }) {
  usePersonalPreferences()
  const { data, error, refetch } = useQuery({
    queryKey: ['sharedThread', token],
    queryFn: ({ signal }) => readSharedThread(token, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      {error instanceof ApiError && [401, 403, 404, 410].includes(error.status) ? (
        <p role="alert">分享链接不可用或已过期。</p>
      ) : error ? (
        <Notice error={error} retry={refetch} />
      ) : data ? (
        <>
          <header>
            <p className="text-sm text-muted-foreground">共享线程 · 只读</p>
            <h1 className="text-xl font-semibold wrap-anywhere">{data.title || '未命名线程'}</h1>
          </header>
          {data.messages.map(({ id, origin, text, createdAt }) => (
            <div key={id} className="flex flex-col gap-1">
              <time dateTime={createdAt} className="self-center text-xs text-muted-foreground">
                {timestamp.format(new Date(createdAt))}
              </time>
              <MessageRenderer
                item={{ from: origin === 'owner' ? 'person' : 'event', text, tools: [] }}
                name=""
              />
            </div>
          ))}
          {data.lastReply ? (
            <section className="border-t pt-5">
              <MessageRenderer
                item={{ from: 'coordinator', text: data.lastReply, tools: [] }}
                name={
                  data.lastReplyAt
                    ? '最近回复摘录 · ' + timestamp.format(new Date(data.lastReplyAt))
                    : '最近回复摘录'
                }
              />
            </section>
          ) : !data.messages.length ? (
            <p className="text-muted-foreground">暂无公开消息。</p>
          ) : null}
        </>
      ) : (
        <p role="status">正在加载…</p>
      )}
    </main>
  )
}
