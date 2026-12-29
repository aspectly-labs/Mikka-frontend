import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type InboxCommand, type InboxItem, type InboxTab } from '@mikka/client'
import { Button, SegmentedControl } from '@mikka/ui'
import { localZone, Notice, useIntentKey, type OpenView } from './controls'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { useTaskStates } from './TasksPage'
import { formatShortTimestamp } from './schedule'

const views = [
  { value: 'pending', label: 'Pending' },
  { value: 'snoozed', label: 'Snoozed' },
  { value: 'done', label: 'Done' },
] as const
const actions = {
  open: 'Open',
  reply: 'Reply',
  snooze: 'Snooze 1 hour',
  dismiss: 'Mark done',
  reopen: 'Move to pending',
  reject: 'Dismiss',
  undo_reject: 'Undo dismiss',
  accept: 'Delegate to bot',
} as const
const reason = {
  needsReply: 'Needs reply',
  confirm: 'Needs confirmation',
  review: 'Needs review',
  offline: 'Device offline',
  quota: 'Out of quota',
  subscription: 'Subscription issue',
  api_key: 'API key required',
  access_denied: 'Access denied',
} as const

type Props = { scope: string; workspace: string; open: OpenView }

export default function Inbox({ scope, workspace, open, suggestions }: Props & { suggestions: boolean }) {
  const { t } = useTranslation('shell')
  const [tab, select] = useState<InboxTab>('pending')
  return (
    <div className="capy-scroll h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        {suggestions ? (
          <Suggestions scope={scope} />
        ) : (
          <>
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-semibold">{t('Inbox')}</h1>
              <Button variant="outline" onClick={() => void open('suggestions')}>
                {t('View today’s suggestions')}
              </Button>
            </div>
            <div className="max-w-full overflow-x-auto">
              <SegmentedControl
                label={t('Inbox filter')}
                value={tab}
                options={views.map((view) => ({ value: view.value, label: t(view.label) }))}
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
  const { t } = useTranslation('shell')
  const client = useQueryClient()
  const intents = useIntentKey()
  const [task, select] = useState<string>()
  const states = useTaskStates(scope, workspace, !!task)
  const thread = useMutation({ mutationFn: (runId: string) => open({ runId }) })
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
  const reasonText = (value: InboxItem['reason']) => {
    if (!value) return undefined
    if (value === 'blocked') return t('Blocked', { ns: 'factory' })
    if (value === 'failed') return t('Execution failed', { ns: 'factory' })
    return t(reason[value])
  }
  return (
    <>
      <Notice error={list.error} retry={list.refetch} />
      <Notice error={update.error ?? thread.error} />
      {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {list.isSuccess && items?.length === 0 && <p className="text-muted-foreground">{t('No items')}</p>}
      {list.isSuccess &&
        items?.map((item) => (
          <article
            key={item.completion?.id ?? item.type + ':' + item.id}
            className="flex flex-col gap-2 border-t py-3"
          >
            <h2 className="font-semibold wrap-anywhere">{item.title || t('Untitled thread')}</h2>
            <p className="text-sm text-muted-foreground">
              {reasonText(item.reason) ?? item.source}
              {item.snoozedUntil &&
                ' · ' + t('Snoozed until {{time}}', { time: formatShortTimestamp(item.snoozedUntil) })}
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
                  {t(actions[action])}
                </Button>
              ))}
            </div>
          </article>
        ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          {t('Load more')}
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
  const { t, i18n } = useTranslation('shell')
  const key = [scope, 'suggestions']
  const client = useQueryClient()
  const intents = useIntentKey()
  const list = useQuery({ queryKey: key, queryFn: ({ signal }) => api.suggestions(signal) })
  const refresh = useMutation({
    mutationFn: () => api.refreshSuggestions(localZone(), i18n.language, intents.keyFor('suggestions')),
    onSuccess: async (data) => {
      intents.clear('suggestions')
      await client.cancelQueries({ queryKey: key })
      client.setQueryData(key, data)
    },
  })
  return (
    <>
      <div className="flex justify-between items-center">
        <h1 className="text-xl font-semibold">{t('Today’s suggestions')}</h1>
        <Button variant="outline" disabled={refresh.isPending} onClick={() => refresh.mutate()}>
          {refresh.isPending ? t('Refreshing…') : t('Refresh suggestions')}
        </Button>
      </div>
      <Notice error={list.error ?? refresh.error} retry={list.refetch} />
      {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {list.data?.groups.length === 0 && <p className="text-muted-foreground">{t('No suggestions today')}</p>}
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
