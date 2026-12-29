import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type FactoryFlowData,
  type InboxCommand,
  type InboxItem,
  type InboxTab,
} from '@mikka/client'
import { useIntentKey, useMedia, type OpenView } from './controls'
import {
  inboxItemKey,
  resolveInboxAttentionKind,
  resolveInboxPrimaryAction,
  type InboxAttentionFilter,
} from './FactoryProjection'
import type { InboxConfirmation } from './InboxDetailViews'
import type { QuestionKeyboardHandle } from './InboxItemForms'
import type { MasterTab } from './InboxListPane'
import { useTaskStates } from './TasksPage'
import { useInboxKeyboard } from './useInboxKeyboard'

const NON_RETRYABLE_STATUSES = new Set([403, 404, 409, 422])

function nextSnoozeDeadline(isError: boolean, prev: InboxCommand | undefined, item: InboxItem): string {
  const now = Date.now()
  if (
    isError &&
    prev?.action === 'snooze' &&
    prev.id === item.id &&
    prev.type === item.type &&
    Date.parse(prev.until) > now
  )
    return prev.until
  return new Date(now + 3600000).toISOString()
}

function useInboxMutations(
  scope: string,
  workspace: string,
  open: OpenView,
  selectTask: (id: string) => void,
  onConfirmed: (next: InboxConfirmation) => void,
  activeKeyRef: { current: string | null },
) {
  const { t } = useTranslation('factory')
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
        const title =
          command.action === 'snooze'
            ? t('Snoozed')
            : command.action === 'reopen'
              ? t('Reopened')
              : command.action === 'accept'
                ? t('Sent – it’ll take it from here')
                : t('Marked done')
        onConfirmed({ itemKey: activeKeyRef.current ?? command.type + ':' + command.id, title })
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
        onConfirmed({
          itemKey: activeKeyRef.current ?? 'task:' + taskId,
          title: t('Approved'),
          detail: t('Sent – it’ll take it from here'),
        })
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
    update.mutate({
      id: item.id,
      type: item.type,
      action,
      until: nextSnoozeDeadline(update.isError, update.variables, item),
    })
  }

  return {
    thread,
    update,
    approvePlan,
    act,
    submitApprovePlan(taskId: string, revision: number) {
      thread.reset()
      update.reset()
      approvePlan.mutate({ taskId, revision })
    },
    resetErrors() {
      approvePlan.reset()
      update.reset()
      thread.reset()
    },
    async onQuestionAnswered(taskId: string, detail?: string) {
      onConfirmed({
        itemKey: activeKeyRef.current ?? 'task:' + taskId,
        title: t('Sent – it’ll take it from here'),
        detail,
      })
      await invalidateFactory(taskId, true)
    },
    async onThreadReplied(detail?: string) {
      onConfirmed({
        itemKey: activeKeyRef.current ?? 'thread',
        title: t('Sent – it’ll take it from here'),
        detail,
      })
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        client.invalidateQueries({ queryKey: [scope, 'directory'] }),
      ])
    },
  }
}

function useConfirmationToast() {
  const [confirmation, setConfirmation] = useState<InboxConfirmation | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  function flash(next: InboxConfirmation) {
    setConfirmation(next)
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

function useSelectedInboxContext(scope: string, item: InboxItem | null) {
  // Done rows join a historical receipt to today's source. Neither the latest
  // Thread nor the pending-question endpoint describes that past decision.
  if (item?.completion) item = null
  const flowQuery = useQuery<FactoryFlowData | null>({
    queryKey: [scope, 'factoryFlow', item?.factoryTaskId],
    queryFn: ({ signal }) => api.factoryFlow(item!.factoryTaskId!, signal),
    enabled: Boolean(item?.factoryTaskId),
    retry: false,
  })
  const threadQuery = useQuery({
    queryKey: [scope, 'thread', item?.threadId],
    queryFn: ({ signal }) => api.thread(item!.threadId!, undefined, signal),
    enabled: Boolean(item?.threadId),
    retry: false,
  })
  const questionsQuery = useQuery({
    queryKey: [scope, 'factoryQuestions', item?.factoryTaskId],
    queryFn: ({ signal }) => api.factoryPendingQuestions(item!.factoryTaskId!, signal),
    enabled: Boolean(
      item?.factoryTaskId && item.actions.includes('reply') && resolveInboxAttentionKind(item) === 'question',
    ),
    retry: false,
  })
  const questions = questionsQuery.data?.questions ?? []
  const activeQuestion = questions.find((q) => q.status === 'waiting_user' || q.status === 'open') ?? null
  return {
    flowQuery,
    threadQuery,
    questionsQuery,
    activeQuestion,
  }
}

export function resolveApproveRetry(
  error: unknown,
  variables: { taskId: string; revision: number } | undefined,
  refetch: () => void,
  submit: (taskId: string, revision: number) => void,
) {
  if (!error || !variables) return undefined
  if (error instanceof ApiError && NON_RETRYABLE_STATUSES.has(error.status)) return refetch
  return () => submit(variables.taskId, variables.revision)
}

export function useInboxController(scope: string, workspace: string, open: OpenView) {
  const narrow = useMedia('(max-width: 639px)')
  const compactPanel = useMedia('(max-width: 1023px)')
  const [tab, setTab] = useState<MasterTab>('open')
  const [kindFilter, setKindFilter] = useState<InboxAttentionFilter>('all')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [panelOpen, setPanelOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [readKeys, setReadKeys] = useState<Set<string>>(() => new Set())
  const [task, selectTask] = useState<string>()
  const [confirmation, flashConfirmation] = useConfirmationToast()
  const replyRef = useRef<HTMLTextAreaElement>(null)
  const noteContainerRef = useRef<HTMLDivElement>(null)
  const questionControlRef = useRef<QuestionKeyboardHandle | null>(null)
  const activeKeyRef = useRef<string | null>(null)

  const data = useInboxData(scope, workspace, tab, kindFilter, selectedKey)
  activeKeyRef.current = data.activeKey
  const context = useSelectedInboxContext(scope, data.selectedItem)
  const states = useTaskStates(scope, workspace, !!task)
  const mutations = useInboxMutations(scope, workspace, open, selectTask, flashConfirmation, activeKeyRef)
  const busy = mutations.update.isPending || mutations.thread.isPending || mutations.approvePlan.isPending

  useEffect(() => {
    const key = data.activeKey
    if (!key || tab !== 'open' || (narrow && !mobileDetail)) return
    const timer = setTimeout(() => {
      setReadKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    }, 600)
    return () => clearTimeout(timer)
  }, [data.activeKey, tab, narrow, mobileDetail])

  function selectKey(key: string) {
    if (key !== data.activeKey) mutations.resetErrors()
    setSelectedKey(key)
  }

  function runPrimary(item: InboxItem) {
    const primary = resolveInboxPrimaryAction(item, tab)
    if (primary === 'approve_spec' && item.factoryTaskId && item.factoryRevision) {
      mutations.submitApprovePlan(item.factoryTaskId, item.factoryRevision)
    } else if (primary === 'reply') {
      if (questionControlRef.current) questionControlRef.current.submit()
      else replyRef.current?.focus()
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
    onPickOption: (index) => questionControlRef.current?.pickIndex(index) ?? false,
    onPrimary: runPrimary,
  })

  return {
    narrow,
    compactPanel,
    tab,
    kindFilter,
    mobileDetail,
    panelOpen,
    drawerOpen,
    readKeys,
    task,
    selectTask,
    confirmation,
    replyRef,
    noteContainerRef,
    questionControlRef,
    states,
    busy,
    data,
    context,
    mutations,
    setMobileDetail,
    openPanel: () => (compactPanel ? setDrawerOpen(true) : setPanelOpen(true)),
    closePanel: () => (compactPanel ? setDrawerOpen(false) : setPanelOpen(false)),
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
