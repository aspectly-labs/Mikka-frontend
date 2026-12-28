import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type InboxCommand, type InboxItem, type InboxTab } from '@mikka/client'
import { Button, Disclosure, Picker, SegmentedControl } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { localZone, Notice, useDirectory, useIntentKey, type OpenView } from './controls'
import { FactoryHandoff } from './FactoryHandoffCards'
import {
  factoryStageLabel,
  formatInboxTime,
  INBOX_ATTENTION_BADGE,
  INBOX_PENDING_ATTENTION_KINDS,
  INBOX_SPECIFIC_BLOCK_REASONS,
  isBlockedInboxItem,
  resolveInboxAttentionKind,
  type InboxAttentionFilter,
} from './FactoryProjection'
import { SemanticPill } from './PlanningBadges'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { useTaskStates } from './TasksPage'

type InboxBucket = 'waiting' | 'active' | 'blocked' | 'done' | 'snoozed'

const NON_RETRYABLE_STATUSES = new Set([403, 404, 409, 422])

const BUCKETS = [
  { value: 'waiting', label: 'Waiting on you', ns: 'factory' },
  { value: 'active', label: 'Active', ns: 'factory' },
  { value: 'blocked', label: 'Blocked', ns: 'factory' },
  { value: 'done', label: 'Complete', ns: 'factory' },
  { value: 'snoozed', label: 'Snoozed', ns: 'shell' },
] as const

const ACTION_LABELS = {
  open: 'Open',
  reply: 'Reply',
  snooze: 'Snooze 1 hour',
  dismiss: 'Mark done',
  reopen: 'Move to pending',
  reject: 'Dismiss',
  undo_reject: 'Undo dismiss',
  accept: 'Delegate to bot',
} as const

type Props = { scope: string; workspace: string; open: OpenView }

export default function Inbox({ scope, workspace, open, suggestions }: Props & { suggestions: boolean }) {
  const { t } = useTranslation(['shell', 'factory'])
  const [bucket, setBucket] = useState<InboxBucket>('waiting')
  return (
    <div className="capy-scroll h-full">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 p-6">
        {suggestions ? (
          <Suggestions scope={scope} />
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-semibold">{t('Inbox')}</h1>
              <Button variant="outline" onClick={() => void open('suggestions')}>
                {t('View today’s suggestions')}
              </Button>
            </div>
            <div className="max-w-full overflow-x-auto">
              <SegmentedControl
                label={t('Inbox filter')}
                value={bucket}
                options={BUCKETS.map((view) => ({
                  value: view.value,
                  label: view.ns === 'factory' ? t(view.label, { ns: 'factory' }) : t(view.label),
                }))}
                onValueChange={(next) => setBucket(next as InboxBucket)}
              />
            </div>
            {bucket === 'active' ? (
              <ActiveQueue scope={scope} open={open} />
            ) : (
              <Queue key={bucket} scope={scope} workspace={workspace} open={open} bucket={bucket} />
            )}
          </>
        )}
      </div>
    </div>
  )
}

function ActiveQueue({ scope, open }: { scope: string; open: OpenView }) {
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const { query: list, rows } = useDirectory(scope, { search: '', state: 'working', pullState: 'all' })
  return (
    <>
      <Notice error={list.error} retry={list.refetch} />
      {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {list.isSuccess && rows.length === 0 && !list.hasNextPage && (
        <p className="text-muted-foreground">{t('No active threads', { ns: 'factory' })}</p>
      )}
      {rows.map((row) => (
        <article
          key={row.directoryId}
          data-slot="inbox-active-item"
          className="flex flex-col gap-2 border-t py-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold wrap-anywhere">{row.title || t('Work thread')}</h2>
            <SemanticPill slot="inbox-attention-pill" label={t('Working')} tone="working" />
          </div>
          {row.at && (
            <p className="text-sm text-muted-foreground">{formatInboxTime(row.at, i18n.language)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void open(row)}>
              {t('Open')}
            </Button>
          </div>
        </article>
      ))}
      {list.hasNextPage && (
        <Button disabled={list.isFetching} onClick={() => void list.fetchNextPage()}>
          {t('Load more')}
        </Button>
      )}
    </>
  )
}

function InboxItemCard(p: {
  scope: string
  item: InboxItem
  busy: boolean
  approvingTaskId: string | null
  onAction: (item: InboxItem, action: InboxItem['actions'][number]) => void
  onApprovePlan: (taskId: string, revision: number) => void
  onQuestionAnswered: (taskId: string) => Promise<void>
}) {
  const { scope, item, busy, approvingTaskId, onAction, onApprovePlan, onQuestionAnswered } = p
  const { t, i18n } = useTranslation(['shell', 'factory'])
  const [replyOpen, setReplyOpen] = useState(false)
  const kind = resolveInboxAttentionKind(item)
  const badge = kind ? INBOX_ATTENTION_BADGE[kind] : null
  const specificReason =
    item.reason && Object.hasOwn(INBOX_SPECIFIC_BLOCK_REASONS, item.reason)
      ? t(INBOX_SPECIFIC_BLOCK_REASONS[item.reason as keyof typeof INBOX_SPECIFIC_BLOCK_REASONS])
      : undefined
  const specTask =
    item.actions.includes('open') &&
    item.factoryTaskId &&
    item.factoryRevision &&
    item.needsYouKind === 'spec_review'
      ? { taskId: item.factoryTaskId, revision: item.factoryRevision }
      : null
  const questionTaskId =
    item.actions.includes('reply') && item.factoryTaskId && item.needsYouKind === 'question'
      ? item.factoryTaskId
      : null
  const at = item.completion?.at ?? item.occurredAt

  return (
    <article data-slot="inbox-item" className="flex flex-col gap-2 border-t py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold wrap-anywhere">{item.title || t('Untitled thread')}</h2>
        {badge && (
          <SemanticPill
            slot="inbox-attention-pill"
            label={t(badge.label, { ns: 'factory' })}
            tone={badge.tone}
          />
        )}
        {item.factoryStage && (
          <SemanticPill slot="inbox-stage-pill" label={factoryStageLabel(item.factoryStage)} tone="muted" />
        )}
      </div>
      <p className="text-sm text-muted-foreground">
        {specificReason ?? item.source}
        {item.snoozedUntil &&
          ' · ' + t('Snoozed until {{time}}', { time: formatInboxTime(item.snoozedUntil, i18n.language) })}
        {at && ' · ' + formatInboxTime(at, i18n.language)}
      </p>
      <div className="flex flex-wrap gap-2">
        {specTask && (
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => onApprovePlan(specTask.taskId, specTask.revision)}
          >
            {approvingTaskId === specTask.taskId
              ? t('Approving…', { ns: 'factory' })
              : t('Approve plan', { ns: 'factory' })}
          </Button>
        )}
        {item.actions.map((action) => (
          <Button key={action} variant="outline" disabled={busy} onClick={() => onAction(item, action)}>
            {t(ACTION_LABELS[action])}
          </Button>
        ))}
      </div>
      {questionTaskId && (
        <div data-slot="inbox-quick-reply" className="trace-panel">
          <Disclosure
            open={replyOpen}
            onOpenChange={setReplyOpen}
            trigger={t('Quick reply', { ns: 'factory' })}
          >
            {replyOpen && (
              <div className="pt-1">
                <FactoryHandoff
                  scope={scope}
                  handoff={{ kind: 'question', taskId: questionTaskId }}
                  onMutated={async () => {
                    setReplyOpen(false)
                    await onQuestionAnswered(questionTaskId)
                  }}
                />
              </div>
            )}
          </Disclosure>
        </div>
      )}
    </article>
  )
}

function useInboxMutations(
  scope: string,
  workspace: string,
  open: OpenView,
  selectTask: (id: string) => void,
) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const invalidateFactory = (taskId: string, includeQuestions = false) =>
    Promise.all([
      client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
      client.invalidateQueries({ queryKey: [scope, 'directory'] }),
      client.invalidateQueries({ queryKey: [scope, 'factoryFlow', taskId] }),
      client.invalidateQueries({ queryKey: [scope, 'factoryActivity', taskId] }),
      ...(includeQuestions
        ? [client.invalidateQueries({ queryKey: [scope, 'factoryQuestions', taskId] })]
        : []),
    ])
  const thread = useMutation({
    mutationFn: (target: { threadId: string } | { runId: string }) => open(target),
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
  const approvePlan = useMutation({
    mutationFn: ({ taskId, revision }: { taskId: string; revision: number }) => {
      const key = intents.keyFor('approve_spec:' + taskId + ':' + revision)
      return api.factoryApproveSpec(taskId, { binding: { taskId, revision }, eventId: key }, key)
    },
    onSettled: async (_, error, { taskId, revision }) => {
      if (!error) intents.clear('approve_spec:' + taskId + ':' + revision)
      await invalidateFactory(taskId)
    },
  })

  function act(item: InboxItem, action: InboxItem['actions'][number]) {
    approvePlan.reset()
    if (action === 'reply' || action === 'open') {
      update.reset()
      if (item.threadId) return thread.mutate({ threadId: item.threadId })
      if (action === 'open' && item.type === 'task') return selectTask(item.id)
      if (item.runId) thread.mutate({ runId: item.runId })
      return
    }
    thread.reset()
    if (action !== 'snooze') return update.mutate({ id: item.id, type: item.type, action })
    const { isError, variables: prev } = update
    const now = Date.now()
    const until =
      isError &&
      prev.action === 'snooze' &&
      prev.id === item.id &&
      prev.type === item.type &&
      Date.parse(prev.until) > now
        ? prev.until
        : new Date(now + 3600000).toISOString()
    update.mutate({ id: item.id, type: item.type, action, until })
  }

  function submitApprovePlan(taskId: string, revision: number) {
    thread.reset()
    update.reset()
    approvePlan.mutate({ taskId, revision })
  }

  return {
    thread,
    update,
    approvePlan,
    act,
    submitApprovePlan,
    onQuestionAnswered: (taskId: string) => invalidateFactory(taskId, true).then(() => undefined),
  }
}

function Queue({ scope, workspace, open, bucket }: Props & { bucket: Exclude<InboxBucket, 'active'> }) {
  const { t } = useTranslation(['shell', 'factory'])
  const [task, selectTask] = useState<string>()
  const [kindFilter, setKindFilter] = useState<InboxAttentionFilter>('all')
  const apiTab: InboxTab = bucket === 'waiting' || bucket === 'blocked' ? 'pending' : bucket
  const states = useTaskStates(scope, workspace, !!task)
  const list = useInfiniteQuery({
    queryKey: [scope, 'inbox', apiTab],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.inbox(workspace, apiTab, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  const { thread, update, approvePlan, act, submitApprovePlan, onQuestionAnswered } = useInboxMutations(
    scope,
    workspace,
    open,
    selectTask,
  )

  const allItems = list.data?.pages.flatMap((page) => page.items) ?? []
  const items =
    bucket === 'blocked'
      ? allItems.filter(isBlockedInboxItem)
      : bucket === 'waiting' && kindFilter !== 'all'
        ? allItems.filter((item) => resolveInboxAttentionKind(item) === kindFilter)
        : allItems
  const filterLabel =
    kindFilter === 'all'
      ? t('All', { ns: 'factory' })
      : t(INBOX_ATTENTION_BADGE[kindFilter].label, { ns: 'factory' })
  const busy = update.isPending || thread.isPending || approvePlan.isPending
  const approveRetry =
    approvePlan.error && approvePlan.variables
      ? approvePlan.error instanceof ApiError && NON_RETRYABLE_STATUSES.has(approvePlan.error.status)
        ? list.refetch
        : () => submitApprovePlan(approvePlan.variables.taskId, approvePlan.variables.revision)
      : undefined

  return (
    <>
      {bucket === 'waiting' && (
        <div className="flex flex-wrap items-center gap-2">
          <Picker
            label={t('Filter by attention type', { ns: 'factory' })}
            value={kindFilter}
            items={[
              { id: 'all', label: t('All', { ns: 'factory' }) },
              ...INBOX_PENDING_ATTENTION_KINDS.map((id) => ({
                id,
                label: t(INBOX_ATTENTION_BADGE[id].label, { ns: 'factory' }),
              })),
            ]}
            change={(next) => setKindFilter(next as InboxAttentionFilter)}
          >
            <span className="truncate">{filterLabel}</span>
            <ChevronDown aria-hidden="true" />
          </Picker>
        </div>
      )}
      <Notice error={list.error} retry={list.refetch} />
      <Notice error={approvePlan.error ?? update.error ?? thread.error} retry={approveRetry} />
      {list.isPending && <p role="status">{t('Loading…', { ns: 'common' })}</p>}
      {list.isSuccess && items.length === 0 && !list.hasNextPage && (
        <p className="text-muted-foreground">{t('No items')}</p>
      )}
      {list.isSuccess &&
        items.map((item) => (
          <InboxItemCard
            key={item.completion?.id ?? item.type + ':' + item.id}
            scope={scope}
            item={item}
            busy={busy}
            approvingTaskId={approvePlan.isPending ? (approvePlan.variables?.taskId ?? null) : null}
            onAction={act}
            onApprovePlan={submitApprovePlan}
            onQuestionAnswered={onQuestionAnswered}
          />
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
          close={() => selectTask(undefined)}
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
