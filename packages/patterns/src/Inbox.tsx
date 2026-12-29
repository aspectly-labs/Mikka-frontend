import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Account, type InboxCommand, type InboxItem, type InboxTab } from '@mikka/client'
import { Notice, useIntentKey, useMedia, type OpenView } from './controls'
import {
  inboxItemKey,
  resolveInboxAttentionKind,
  resolveInboxPrimaryAction,
  type InboxAttentionFilter,
} from './FactoryProjection'
import { InboxDetailPane } from './InboxDetailPane'
import { InboxListPane, InboxSuggestions, type MasterTab } from './InboxListPane'
import { TaskDetailDrawer } from './TaskDetailDrawer'
import { useTaskStates } from './TasksPage'
import { useInboxKeyboard } from './useInboxKeyboard'

const NON_RETRYABLE_STATUSES = new Set([403, 404, 409, 422])

type Props = {
  scope: string
  workspace: string
  account: Account
  open: OpenView
  suggestions: boolean
}

function useInboxMutations(
  scope: string,
  workspace: string,
  open: OpenView,
  selectTask: (id: string) => void,
  onConfirmed: (label: string) => void,
) {
  const { t } = useTranslation(['shell', 'factory'])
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
      if (!error) {
        intents.clear(JSON.stringify(command))
        const label =
          command.action === 'snooze'
            ? t('Snoozed', { ns: 'factory' })
            : command.action === 'reopen'
              ? t('Reopened', { ns: 'factory' })
              : command.action === 'accept'
                ? t('Sent', { ns: 'factory' })
                : t('Marked done', { ns: 'factory' })
        onConfirmed(label)
      }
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
      if (!error) {
        intents.clear('approve_spec:' + taskId + ':' + revision)
        onConfirmed(t('Approved', { ns: 'factory' }))
      }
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
    resetErrors: () => {
      approvePlan.reset()
      update.reset()
      thread.reset()
    },
    onQuestionAnswered: async (taskId: string) => {
      onConfirmed(t('Sent', { ns: 'factory' }))
      await invalidateFactory(taskId, true)
    },
    onThreadReplied: async () => {
      onConfirmed(t('Sent', { ns: 'factory' }))
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        client.invalidateQueries({ queryKey: [scope, 'directory'] }),
      ])
    },
  }
}

function useConfirmationToast() {
  const [confirmation, setConfirmation] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  function flash(label: string) {
    setConfirmation(label)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setConfirmation(null), 2400)
  }
  return [confirmation, flash] as const
}

function useInboxData(
  scope: string,
  workspace: string,
  tab: MasterTab,
  kindFilter: InboxAttentionFilter,
  selectedKey: string | null,
) {
  const apiTab: InboxTab = tab === 'done' ? 'done' : kindFilter === 'snoozed' ? 'snoozed' : 'pending'
  const countQuery = useQuery({
    queryKey: [scope, 'inbox', 'count'],
    queryFn: ({ signal }) => api.inboxCount(workspace, signal),
  })
  const list = useInfiniteQuery({
    queryKey: [scope, 'inbox', apiTab],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.inbox(workspace, apiTab, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  const allItems = list.data?.pages.flatMap((page) => page.items) ?? []
  const items =
    tab === 'open' && kindFilter !== 'all' && kindFilter !== 'snoozed'
      ? allItems.filter((item) => resolveInboxAttentionKind(item) === kindFilter)
      : allItems
  const selectedItem =
    (selectedKey ? items.find((item) => inboxItemKey(item) === selectedKey) : null) ?? items[0] ?? null
  const activeKey = selectedItem ? inboxItemKey(selectedItem) : null
  const openCount = countQuery.data?.count ?? (apiTab === 'pending' ? allItems.length : 0)
  return { list, items, selectedItem, activeKey, openCount }
}

function resolveApproveRetry(
  error: unknown,
  variables: { taskId: string; revision: number } | undefined,
  refetch: () => void,
  submit: (taskId: string, revision: number) => void,
) {
  if (!error || !variables) return undefined
  if (error instanceof ApiError && NON_RETRYABLE_STATUSES.has(error.status)) return refetch
  return () => submit(variables.taskId, variables.revision)
}

function useInboxController(scope: string, workspace: string, open: OpenView) {
  const narrow = useMedia('(max-width: 639px)')
  const [tab, setTab] = useState<MasterTab>('open')
  const [kindFilter, setKindFilter] = useState<InboxAttentionFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [task, selectTask] = useState<string>()
  const [confirmation, flashConfirmation] = useConfirmationToast()
  const replyRef = useRef<HTMLTextAreaElement>(null)
  const noteContainerRef = useRef<HTMLDivElement>(null)

  const data = useInboxData(scope, workspace, tab, kindFilter, selectedKey)
  const states = useTaskStates(scope, workspace, !!task)
  const mutations = useInboxMutations(scope, workspace, open, selectTask, flashConfirmation)
  const busy = mutations.update.isPending || mutations.thread.isPending || mutations.approvePlan.isPending

  function selectKey(key: string) {
    if (key !== data.activeKey) mutations.resetErrors()
    setSelectedKey(key)
  }

  function runPrimary(item: InboxItem) {
    const primary = resolveInboxPrimaryAction(item, tab)
    if (primary === 'approve_spec' && item.factoryTaskId && item.factoryRevision) {
      mutations.submitApprovePlan(item.factoryTaskId, item.factoryRevision)
    } else if (primary === 'reply') {
      replyRef.current?.focus()
    } else if (primary === 'open' || primary === 'accept' || primary === 'dismiss' || primary === 'reopen') {
      mutations.act(item, primary)
    }
  }

  useInboxKeyboard({
    items: data.items,
    selectedItem: data.selectedItem,
    tab,
    narrow,
    mobileDetail,
    busy,
    replyRef,
    noteContainerRef,
    onSelectKey: selectKey,
    onBackMobile: () => setMobileDetail(false),
    onSnooze: (item) => mutations.act(item, 'snooze'),
    onPrimary: runPrimary,
  })

  return {
    narrow,
    tab,
    kindFilter,
    mobileDetail,
    task,
    selectTask,
    confirmation,
    replyRef,
    noteContainerRef,
    states,
    busy,
    data,
    mutations,
    setMobileDetail,
    changeTab: (next: MasterTab) => {
      mutations.resetErrors()
      setTab(next)
      setSelectedKey(null)
      setMobileDetail(false)
    },
    changeFilter: (next: InboxAttentionFilter) => {
      mutations.resetErrors()
      setKindFilter(next)
      setSelectedKey(null)
      setMobileDetail(false)
    },
    selectRow: (key: string) => {
      selectKey(key)
      if (narrow) setMobileDetail(true)
    },
  }
}

function InboxMasterDetail({ scope, workspace, account, open }: Omit<Props, 'suggestions'>) {
  const c = useInboxController(scope, workspace, open)
  const { list, items, selectedItem, activeKey, openCount } = c.data
  const { thread, update, approvePlan, act, submitApprovePlan, onQuestionAnswered, onThreadReplied } =
    c.mutations
  const approveRetry = resolveApproveRetry(
    approvePlan.error,
    approvePlan.variables,
    () => void list.refetch(),
    submitApprovePlan,
  )

  return (
    <div data-slot="inbox-layout" className="flex h-full min-h-0 overflow-hidden">
      {(!c.narrow || !c.mobileDetail || !selectedItem) && (
        <InboxListPane
          narrow={c.narrow}
          tab={c.tab}
          kindFilter={c.kindFilter}
          openCount={openCount}
          items={items}
          activeKey={activeKey}
          error={list.error}
          isPending={list.isPending}
          isSuccess={list.isSuccess}
          isFetching={list.isFetching}
          hasNextPage={Boolean(list.hasNextPage)}
          onRefetch={() => void list.refetch()}
          onFetchNext={() => void list.fetchNextPage()}
          onTabChange={c.changeTab}
          onFilterChange={c.changeFilter}
          onSelect={c.selectRow}
          onOpenSuggestions={() => void open('suggestions')}
        />
      )}
      {(!c.narrow || (c.mobileDetail && Boolean(selectedItem))) && (
        <InboxDetailPane
          scope={scope}
          account={account}
          tab={c.tab}
          item={selectedItem}
          hasItems={items.length > 0}
          loading={list.isPending}
          narrow={c.narrow}
          busy={c.busy}
          approvingTaskId={approvePlan.isPending ? (approvePlan.variables?.taskId ?? null) : null}
          confirmation={c.confirmation}
          error={approvePlan.error ?? update.error ?? thread.error}
          retryError={approveRetry}
          replyRef={c.replyRef}
          noteContainerRef={c.noteContainerRef}
          onBack={() => c.setMobileDetail(false)}
          onOpenThreads={open}
          onAction={act}
          onApprovePlan={submitApprovePlan}
          onQuestionAnswered={onQuestionAnswered}
          onThreadReplied={onThreadReplied}
        />
      )}
      {c.task && <Notice error={c.states.error} retry={c.states.refetch} />}
      {c.task && c.states.isSuccess && (
        <TaskDetailDrawer
          key={c.task}
          scope={scope}
          workspace={workspace}
          id={c.task}
          states={c.states.data}
          open={open}
          close={() => c.selectTask(undefined)}
        />
      )}
    </div>
  )
}

export default function Inbox(props: Props) {
  if (props.suggestions) return <InboxSuggestions scope={props.scope} />
  return (
    <InboxMasterDetail
      scope={props.scope}
      workspace={props.workspace}
      account={props.account}
      open={props.open}
    />
  )
}
