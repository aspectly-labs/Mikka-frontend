import { useEffect, useRef, useState } from 'react'
import { usePageState } from './workspaceRoutes'
import { useTranslation } from 'react-i18next'
import { useInfiniteQuery, useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type FactoryFlowData, type InboxCommand, type InboxItem, type InboxTab } from '@mikka/client'
import { useIntentKey, useMedia, type OpenView } from './controls'
import {
  inboxItemKey,
  resolveInboxAttentionKind,
  currentFactoryQuestions,
  currentInboxFlow,
  currentInboxThread,
  resolveFactoryHandoff,
  INBOX_PENDING_ATTENTION_KINDS,
  type InboxAttentionFilter,
} from './FactoryProjection'
import {
  decisionNeedsRefresh,
  reviewResults,
  useFactoryDecisionPending,
  type ReviewResult,
  type DecisionScope,
} from './factoryDecision'
import type { InboxConfirmation } from './InboxDetailViews'
import type { QuestionKeyboardHandle } from './InboxItemForms'
import type { MasterTab } from './InboxListPane'
import { useTaskStates } from './TasksPage'
import { useInboxKeyboard } from './useInboxKeyboard'

const updateLabels = {
  snooze: 'Snoozed',
  reopen: 'Reopened',
  accept: 'Delegated',
  dismiss: 'Marked done',
  reject: 'Rejected',
  undo_reject: 'Reopened',
} as const satisfies Record<InboxCommand['action'], string>

function useInboxMutations(
  decision: DecisionScope,
  selected: InboxItem | null,
  workspace: string,
  open: OpenView,
  selectTask: (id: string) => void,
  confirm: (title: string, detail?: string) => void,
) {
  const { t } = useTranslation('factory')
  const { scope, mutationKey, intents } = decision
  const client = useQueryClient()
  const snoozes = useRef(new Map<string, string>())
  const refreshInbox = (taskId?: string | null) => {
    const keys = [
      [scope, 'inbox'],
      [scope, 'directory'],
    ]
    if (taskId) {
      for (const name of ['factoryFlow', 'factoryActivity', 'factoryQuestions', 'factoryApproval'])
        keys.push([scope, name, taskId])
    }
    return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })))
  }
  const thread = useMutation({
    mutationKey,
    mutationFn: (target: { threadId: string } | { runId: string }) => open(target),
  })
  const update = useMutation({
    mutationKey,
    networkMode: 'always',
    mutationFn: ({ command, intent }: { command: InboxCommand; intent: string }) =>
      api.actOnInbox(workspace, command, intents.keyFor(intent)),
    onSettled: async (changed, error, { command, intent }) => {
      if (!error) {
        intents.clear(intent)
        snoozes.current.delete(inboxItemKey(command))
        if (changed) confirm(t(updateLabels[command.action]))
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'inbox'] }),
        client.invalidateQueries({ queryKey: [scope, 'suggestions'] }),
      ])
    },
  })

  function act(item: InboxItem, action: InboxItem['actions'][number]) {
    if (!item.actions.includes(action) || client.isMutating({ mutationKey })) return
    if (action === 'reply' || action === 'open') {
      update.reset()
      if (item.threadId) return thread.mutate({ threadId: item.threadId })
      if (action === 'open' && item.type === 'task') return selectTask(item.id)
      if (item.runId) thread.mutate({ runId: item.runId })
      return
    }
    thread.reset()
    const { id, type } = item
    let command: InboxCommand
    if (action === 'snooze') {
      const key = inboxItemKey(item)
      const prev = snoozes.current.get(key)
      const now = Date.now()
      const until = prev && Date.parse(prev) > now ? prev : new Date(now + 3600000).toISOString()
      snoozes.current.set(key, until)
      command = { id, type, action, until }
    } else command = { id, type, action }
    update.mutate({ command, intent: JSON.stringify([mutationKey, command]) })
  }

  function retryError() {
    if (decisionNeedsRefresh(update.error)) {
      update.reset()
      return client.invalidateQueries({ queryKey: [scope, 'inbox'] })
    }
    if (update.error && update.variables) update.mutate(update.variables)
    else if (thread.error && thread.variables) thread.mutate(thread.variables)
  }

  return {
    act,
    error: update.error ?? thread.error,
    retryError,
    resetErrors() {
      update.reset()
      thread.reset()
    },
    async onReviewed(taskId: string, receipt?: ReviewResult) {
      if (receipt) confirm(t(reviewResults[receipt]))
      await refreshInbox(taskId)
    },
    async onQuestionAnswered(taskId: string, detail?: string) {
      confirm(t('Sent'), detail)
      await refreshInbox(taskId)
    },
    async refreshThread(sentText?: string) {
      if (sentText) confirm(t('Sent'), sentText)
      await Promise.all([
        refreshInbox(selected?.factoryTaskId),
        client.invalidateQueries({ queryKey: [scope, 'thread', selected?.threadId] }),
      ])
    },
  }
}

function useConfirmationToast(itemKey: string | null) {
  const [confirmation, setConfirmation] = useState<InboxConfirmation | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const current = useRef(itemKey)
  current.current = itemKey
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  // Capture the originating decision. Navigation can change the current row
  // before the server acknowledges a submission.
  function flash(title: string, detail?: string) {
    if (!itemKey || current.current !== itemKey) return
    setConfirmation({ itemKey, title, detail })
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
  botId?: string,
) {
  const apiTab: InboxTab = tab === 'done' ? 'done' : kindFilter === 'snoozed' ? 'snoozed' : 'pending'
  const countQuery = useQuery({
    queryKey: [scope, 'inbox', 'count', botId],
    queryFn: ({ signal }) => api.inboxCount(workspace, signal, botId),
  })
  const list = useInfiniteQuery({
    queryKey: [scope, 'inbox', apiTab, botId],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.inbox(workspace, apiTab, pageParam, signal, botId),
    getNextPageParam: (page) => page.nextCursor,
  })
  const allItems = list.error ? [] : (list.data?.pages.flatMap((page) => page.items) ?? [])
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
  const flow = item && !flowQuery.error ? currentInboxFlow(item, flowQuery.data) : null
  const handoff = resolveFactoryHandoff(flow, item)
  // Only the review control requests approval evidence. Track its binding here
  // so a late receipt cannot confirm a replacement candidate on the same revision.
  const approvalQuery = useQuery({
    queryKey: [scope, 'factoryApproval', item?.factoryTaskId, item?.factoryRevision],
    queryFn: ({ signal }) => api.factoryApprovalEvidence(item!.factoryTaskId!, signal),
    enabled: false,
    retry: false,
  })
  const approval = handoff?.kind === 'pr_review' && approvalQuery.isSuccess ? approvalQuery.data : null
  const questionsQuery = useQuery({
    queryKey: [scope, 'factoryQuestions', item?.factoryTaskId, item?.factoryRevision],
    queryFn: ({ signal }) => api.factoryPendingQuestions(item!.factoryTaskId!, signal),
    enabled: handoff?.kind === 'question',
    retry: false,
  })
  const activeQuestion =
    handoff?.kind === 'question' && !questionsQuery.error
      ? (currentFactoryQuestions(questionsQuery.data?.questions ?? [], handoff)[0] ?? null)
      : null
  return {
    flowQuery,
    flow,
    threadQuery,
    thread: threadQuery.error ? null : currentInboxThread(item, threadQuery.data),
    questionsQuery,
    approval,
    activeQuestion,
    target: handoff?.kind === 'question' ? activeQuestion : handoff,
  }
}

function inboxDecisionKey(
  item: InboxItem | null,
  { activeQuestion, approval }: ReturnType<typeof useSelectedInboxContext>,
) {
  if (!item) return null
  return JSON.stringify([
    inboxItemKey(item),
    item.threadId,
    item.runId,
    item.factoryTaskId,
    item.factoryRevision,
    item.workStatus,
    item.factoryStage,
    item.needsYouKind,
    activeQuestion?.reference,
    approval?.binding,
    approval?.mergeTarget,
    resolveInboxAttentionKind(item),
    item.actions,
  ])
}

export function useInboxController(scope: string, workspace: string, open: OpenView, botId?: string) {
  const narrow = useMedia('(max-width: 639px)')
  const compactPanel = useMedia('(max-width: 1023px)')
  const [page, updatePage, closeDetail] = usePageState([scope, botId, 'inbox'].join(':'))
  const tab: MasterTab = page.tab === 'done' ? 'done' : 'open'
  const kindFilter: InboxAttentionFilter =
    page.kind === 'snoozed'
      ? 'snoozed'
      : (INBOX_PENDING_ATTENTION_KINDS.find((kind) => kind === page.kind) ?? 'all')
  const selectedKey = typeof page.item === 'string' ? page.item : null
  const mobileDetail = page.detail === true
  const backToList = () => closeDetail({ detail: false })
  const [panelOpen, setPanelOpen] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [readKeys, setReadKeys] = useState<Set<string>>(() => new Set())
  const [task, selectTask] = useState<string>()
  const replyRef = useRef<HTMLTextAreaElement>(null)
  const noteContainerRef = useRef<HTMLDivElement>(null)
  const questionControlRef = useRef<QuestionKeyboardHandle | null>(null)

  const data = useInboxData(scope, workspace, tab, kindFilter, selectedKey, botId)
  const context = useSelectedInboxContext(scope, data.selectedItem)
  const states = useTaskStates(scope, workspace, !!task)
  const decisionKey = inboxDecisionKey(data.selectedItem, context)
  const [confirmation, flashConfirmation] = useConfirmationToast(decisionKey)
  const decision = {
    scope,
    mutationKey: [scope, 'inboxDecision', decisionKey ?? ''],
    intents: useIntentKey(),
  }
  const mutations = useInboxMutations(
    decision,
    data.selectedItem,
    workspace,
    open,
    selectTask,
    flashConfirmation,
  )
  const pending = useFactoryDecisionPending(scope, context.target)
  const busy = useIsMutating({ mutationKey: decision.mutationKey }) > 0 || pending

  // Keep the decision being edited when a live update inserts an earlier row.
  useEffect(() => {
    if (data.activeKey && data.activeKey !== selectedKey && (!narrow || mobileDetail))
      updatePage({ item: data.activeKey })
  }, [data.activeKey, selectedKey, narrow, mobileDetail, updatePage])

  useEffect(() => {
    const key = data.activeKey
    if (!key || tab !== 'open' || (narrow && !mobileDetail)) return
    const timer = setTimeout(() => {
      setReadKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
    }, 600)
    return () => clearTimeout(timer)
  }, [data.activeKey, tab, narrow, mobileDetail])

  function selectKey(key: string, detail = false) {
    if (key !== data.activeKey) mutations.resetErrors()
    updatePage({ item: key, detail: detail || mobileDetail }, detail && !mobileDetail)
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
    onBackMobile: backToList,
    onSnooze: (item) => mutations.act(item, 'snooze'),
    onPickOption: (index) => questionControlRef.current?.pickIndex(index) ?? false,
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
    decision,
    decisionKey,
    replyRef,
    noteContainerRef,
    questionControlRef,
    states,
    busy,
    data,
    context,
    mutations,
    backToList,
    openPanel: () => (compactPanel ? setDrawerOpen(true) : setPanelOpen(true)),
    closePanel: () => (compactPanel ? setDrawerOpen(false) : setPanelOpen(false)),
    changeTab: (next: MasterTab) => {
      mutations.resetErrors()
      updatePage({ tab: next, item: null, detail: false })
    },
    changeFilter: (next: InboxAttentionFilter) => {
      mutations.resetErrors()
      updatePage({ kind: next, item: null, detail: false })
    },
    selectRow: (key: string) => selectKey(key, narrow),
  }
}
