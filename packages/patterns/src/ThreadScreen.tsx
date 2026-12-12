import { useRef, useLayoutEffect, useMemo } from 'react'
import { useQuery, useQueryClient, useMutation, useIsMutating } from '@tanstack/react-query'
import { Button } from '@mikka/ui'
import { api, prepend, type Account, type Bot, type Detail, type Message, type Position } from '@mikka/client'
import { Composer, type Draft } from './Composer'
import { MessageRenderer } from './MessageRenderer'
import { BotChat } from './BotChat'
import { Notice } from './controls'

type Props = {
  account: Account
  scope: string
  bots: Bot[]
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
}
export function ThreadScreen({
  account,
  scope,
  bot,
  bots,
  id,
  draft,
  update,
}: Props & { bot?: Bot; id?: string }) {
  if (bot)
    return <BotChat account={account} scope={scope} bot={bot} bots={bots} draft={draft} update={update} />
  if (id) return <WorkThread id={id} account={account} scope={scope} draft={draft} update={update} />
  return <p className="m-auto text-muted-foreground">请选择 Bot 或工作线程</p>
}

function transcript(view: Detail) {
  type Item = Pick<Message, 'from' | 'text' | 'tools'>
  const rows: Item[] = []
  if (view.thread.prompt) rows.push({ from: 'person', text: view.thread.prompt, tools: [] })
  const events = [...view.messages, ...view.chunks].sort((a, b) => a.at.localeCompare(b.at))
  for (const event of events) {
    if ('mine' in event) {
      rows.push({
        from: event.mine ? 'person' : 'event',
        text: event.mine ? event.text : event.author + ' · ' + event.text,
        tools: [],
      })
      continue
    }
    const { type, delta, toolName, text } = event.chunk
    if (type === 'tool-input-start' && toolName)
      rows.push({ from: 'coordinator', text: '', tools: [toolName] })
    const content = type === 'text-delta' ? delta : type === 'text' ? text : undefined
    if (content) {
      const last = rows.at(-1)
      if (last?.from === 'coordinator') last.text += content
      else rows.push({ from: 'coordinator', text: content, tools: [] })
    }
  }
  return rows
}
function WorkThread({ id, scope, account, draft, update }: Omit<Props, 'bots'> & { id: string }) {
  const client = useQueryClient()
  const key = [scope, 'thread', id]
  const history = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.thread(id, client.getQueryData<Detail>(key), signal),
  })
  const view = history.data
  const rows = useMemo(() => (view ? transcript(view) : []), [view])
  const pin = useRef(true)
  const log = useRef<HTMLDivElement>(null)
  const anchor = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (!log.current) return
    if (anchor.current !== null) {
      log.current.scrollTop = log.current.scrollHeight - anchor.current
      anchor.current = null
    } else if (pin.current) log.current.scrollTop = log.current.scrollHeight
  }, [rows])
  const older = useMutation({
    mutationFn: (before: Position) => api.olderThread(id, before),
    onSuccess: async (page, before) => {
      await client.cancelQueries({ queryKey: key })
      const current = client.getQueryData<Detail>(key)
      if (!current) return
      const next = prepend(current, page, before)
      if (next !== current) {
        if (log.current) anchor.current = log.current.scrollHeight - log.current.scrollTop
        client.setQueryData(key, next)
      }
      await client.invalidateQueries({ queryKey: key })
    },
  })
  const mutationKey = [scope, 'reply', id]
  const sending = useIsMutating({ mutationKey }) > 0
  const reply = useMutation({
    mutationKey,
    mutationFn: ({ requestId, text }: { requestId: string; text: string }) =>
      api.reply(id, account, text, requestId),
    onSuccess: async (_, { requestId }) => {
      update({ text: '', submissionId: undefined }, requestId)
      pin.current = true
      await client.invalidateQueries({ queryKey: key })
    },
  })
  const stop = useMutation({
    mutationFn: api.stopThread,
    onSuccess: async () => {
      await history.refetch()
    },
  })
  if (history.error) return <Notice error={history.error} retry={history.refetch} />
  if (!view)
    return (
      <p role="status" className="m-auto">
        正在加载线程…
      </p>
    )
  const {
    thread,
    historyPage: { before },
  } = view
  const working = ['running', 'queued', 'starting'].includes(thread.status)
  return (
    <div className="flex flex-1 flex-col min-h-0">
      <div
        ref={log}
        className="flex-1 overflow-auto"
        onScroll={(e) => {
          const el = e.currentTarget
          pin.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
        }}
      >
        <div className="mx-auto max-w-3xl space-y-6 p-6">
          {before && (
            <Button disabled={older.isPending} onClick={() => older.mutate(before)}>
              加载更早的消息
            </Button>
          )}
          <Notice error={older.error} />
          {rows.map((item, i) => (
            <MessageRenderer key={i} name={thread.detail.agentName ?? 'Mikka'} item={item} />
          ))}
          {working && (
            <p role="status" className="text-muted-foreground">
              {thread.stopping ? '正在停止…' : '处理中…'}
            </p>
          )}
          {thread.status === 'failed' && (
            <p role="alert" className="text-destructive">
              执行失败
            </p>
          )}
          <Notice error={reply.error ?? stop.error} />
        </div>
      </div>
      {thread.ownedByCurrentUser && (thread.replyAvailable || working) ? (
        <Composer
          draft={draft}
          update={(patch) => {
            update({ ...patch, submissionId: undefined })
          }}
          welcome={false}
          working={working}
          disabled={sending || stop.isPending || thread.stopping}
          stop={() => stop.mutate(thread.latestRunId)}
          submit={() => {
            if (client.isMutating({ mutationKey })) return
            const requestId = draft.submissionId ?? crypto.randomUUID()
            update({ submissionId: requestId })
            reply.mutate({ requestId, text: draft.text.trim() })
          }}
        />
      ) : (
        <p className="p-4 text-center text-muted-foreground">此线程当前只读</p>
      )}
    </div>
  )
}
