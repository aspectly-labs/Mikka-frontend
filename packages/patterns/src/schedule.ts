import { i18n } from '@mikka/i18n'
import { useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  api,
  ApiError,
  type AutomationDefinitionInput,
  type AutomationOccurrenceStatus,
  type AutomationTaskInput,
  type AutomationTimingInput,
  type IssuePriority,
  type IssueStatus,
  type IssueThread,
  type Schedule,
  type TaskPresentationView,
} from '@mikka/client'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { linkId, useIntentKey } from './controls'
import {
  ACTIVE_THREAD_STATUSES,
  WAITING_THREAD_STATUSES,
  factoryCompletionLabel,
  factoryStageLabel,
} from './FactoryProjection'

export function usePlanningSelection(key: 'issue' | 'automation') {
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const navigate = useNavigate()
  const selected = linkId(search[key])
  function select(id?: string) {
    const view = key === 'issue' ? 'tasks' : 'automations'
    void navigate({ to: '/', search: { view, [key]: id }, replace: true })
  }
  return [selected, select] as const
}

export const agents = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude_code', label: 'Claude Code' },
]

export type AutomationStatusFilter = 'all' | 'active' | 'paused'
export type SemanticTone = 'working' | 'attention' | 'success' | 'destructive' | 'neutral' | 'muted'
export type StateOption = { id: string; label: string; status: IssueStatus; default: boolean }

export type TaskListRow = {
  id: string
  title: string
  status: IssueStatus
  stateId: string | null
  issuedIdentifier: string | null
  priority?: IssuePriority
  revision: number
  canSteer: boolean
}

const pt = i18n.getFixedT(null, 'planning')

function localizedRecord<K extends string>(entries: Record<K, () => string>) {
  const out = {} as Record<K, string>
  for (const [k, get] of Object.entries(entries) as [K, () => string][])
    Object.defineProperty(out, k, { enumerable: true, get })
  return out
}

export const localizedOption = <K extends string, V extends string>(k: K, v: V, get: () => string) =>
  Object.defineProperty({ [k]: v } as Record<K, V> & { label: string }, 'label', { enumerable: true, get })

export const TASK_STATUS_LABELS: Record<IssueStatus, string> = localizedRecord({
  backlog: () => pt('Backlog'),
  todo: () => pt('To do'),
  doing: () => i18n.t('In progress', { ns: 'factory' }),
  review: () => pt('In review'),
  done: () => pt('Done'),
  canceled: () => i18n.t('Cancelled', { ns: 'factory' }),
  duplicate: () => pt('Duplicate'),
})

export const TASK_PRIORITY_LABELS: Record<IssuePriority, string> = localizedRecord({
  urgent: () => pt('Urgent'),
  high: () => pt('High'),
  normal: () => pt('Normal'),
  low: () => pt('Low'),
})

const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const
export const TASK_PRIORITY_ITEMS: { id: IssuePriority; label: string }[] = PRIORITIES.map((id) =>
  localizedOption('id', id, () => TASK_PRIORITY_LABELS[id]),
)

export const AUTOMATION_STATUS_LABELS: Record<Schedule['status'], string> = localizedRecord({
  active: () => pt('Active'),
  paused: () => pt('Paused'),
  cancelled: () => i18n.t('Cancelled', { ns: 'factory' }),
  completed: () => pt('Done'),
})

export const AUTOMATION_STATUS_FILTER_OPTIONS: { value: AutomationStatusFilter; label: string }[] = [
  localizedOption('value', 'all', () => pt('All')),
  localizedOption('value', 'active', () => pt('Active')),
  localizedOption('value', 'paused', () => pt('Paused')),
]

const NEEDS_ACTION_LABELS = {
  spec_review: 'Review plan',
  question: 'Awaiting reply',
  pr_review: 'Review PR',
  blocked: 'Blocked',
  failed: 'Execution failed',
  dependency: 'Waiting on a dependency',
  flagged: 'Awaiting confirmation',
  quota: 'Quota reached',
} as const

export function normalizeTaskPriority(priority?: IssuePriority | null): IssuePriority {
  return priority ?? 'normal'
}

export function resolveTaskState(
  options: StateOption[],
  stateId: string | null | undefined,
  status: IssueStatus,
): StateOption | undefined {
  return options.find((s) => (stateId ? s.id === stateId : s.status === status && s.default))
}

export function isTaskTitleDirty(taskTitle: string, draftTitle: string): boolean {
  return draftTitle.trim() !== taskTitle.trim()
}

export function canSaveTaskTitle(taskTitle: string, draftTitle: string): boolean {
  return draftTitle.trim().length > 0 && isTaskTitleDirty(taskTitle, draftTitle)
}

export function describeTaskFactoryStage(
  presentation: TaskPresentationView | null | undefined,
  loading: boolean,
  failed: boolean,
): { label: string; tone: SemanticTone; linked: boolean } {
  if (loading)
    return { label: i18n.t('Loading Factory status…', { ns: 'factory' }), tone: 'muted', linked: false }
  if (failed)
    return { label: i18n.t('Factory status unavailable', { ns: 'factory' }), tone: 'muted', linked: false }
  if (!presentation || !presentation.factoryStage)
    return { label: i18n.t('No linked Factory', { ns: 'factory' }), tone: 'muted', linked: false }
  const base = factoryStageLabel(presentation.factoryStage)
  if (presentation.needsAction) {
    const tone: SemanticTone = presentation.needsAction === 'failed' ? 'destructive' : 'attention'
    return {
      label: base + ' · ' + i18n.t(NEEDS_ACTION_LABELS[presentation.needsAction], { ns: 'factory' }),
      tone,
      linked: true,
    }
  }
  if (presentation.factoryStage === 'completed') {
    const suffix = presentation.completion ? ' · ' + factoryCompletionLabel(presentation.completion) : ''
    return { label: base + suffix, tone: 'success', linked: true }
  }
  if (presentation.factoryStage === 'cancelled') return { label: base, tone: 'muted', linked: true }
  if (presentation.workStatus === 'working' || presentation.state === 'running') {
    return {
      label: i18n.t('{{stage}} in progress', { stage: base, ns: 'factory' }),
      tone: 'working',
      linked: true,
    }
  }
  return { label: base, tone: 'neutral', linked: true }
}

export function summarizeIssueThread(thread: IssueThread): {
  title: string
  statusLabel: string
  tone: SemanticTone
  view: string | null
} {
  const effectiveStatus = thread.continuation?.status ?? thread.status
  const title = thread.ownedByCurrentUser
    ? thread.detail?.name?.trim() || i18n.t('Work thread', { ns: 'shell' })
    : thread.ownerName
      ? pt("{{name}}'s thread", { name: thread.ownerName })
      : pt("Teammate's thread")
  let statusLabel = effectiveStatus
  let tone: SemanticTone = 'neutral'
  if (thread.question === 'waiting' || WAITING_THREAD_STATUSES.has(effectiveStatus)) {
    statusLabel = i18n.t('Waiting for a reply', { ns: 'shell' })
    tone = 'attention'
  } else if (ACTIVE_THREAD_STATUSES.has(effectiveStatus)) {
    statusLabel = i18n.t('Working', { ns: 'shell' })
    tone = 'working'
  } else if (effectiveStatus === 'failed') {
    statusLabel = i18n.t('Failed', { ns: 'shell' })
    tone = 'destructive'
  } else if (effectiveStatus === 'succeeded') {
    statusLabel = pt('Done')
    tone = 'success'
  } else if (effectiveStatus === 'cancelled') {
    statusLabel = i18n.t('Cancelled', { ns: 'factory' })
    tone = 'muted'
  }
  const view = thread.ownedByCurrentUser && thread.threadId ? 'thread:' + thread.threadId : null
  return { title, statusLabel, tone, view }
}

export function getAutomationPrompt(definition: Schedule['definition']): string {
  const task = definition.task
  if (!task) return ''
  return task.kind === 'reminder' ? (task.text ?? '') : (task.prompt ?? '')
}

export function canEditAutomationPrompt(definition: Schedule['definition']): boolean {
  const kind = definition.task?.kind
  return !kind || kind === 'dispatch_task' || kind === 'agent_read' || kind === 'reminder'
}

export function formatShortTimestamp(iso: string | null | undefined): string {
  if (!iso) return ''
  const parsed = Date.parse(iso)
  if (Number.isNaN(parsed)) return iso
  return new Date(parsed).toLocaleString(i18n.language, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

export function formatAutomationTiming(definition: Schedule['definition']): string {
  const timing = definition.timing
  if (timing.kind === 'manual') return pt('Manual')
  if (timing.kind === 'daily') return timing.time ? pt('Daily {{time}}', { time: timing.time }) : pt('Daily')
  if (timing.kind === 'cron') return timing.expression ? 'Cron · ' + timing.expression : pt('Cron schedule')
  if (timing.kind === 'interval')
    return timing.minutes ? pt('Every {{count, number}} min', { count: timing.minutes }) : pt('Interval')
  if (timing.kind === 'once')
    return timing.at ? pt('Once · {{time}}', { time: formatShortTimestamp(timing.at) }) : pt('Once')
  return timing.kind
}

export function automationRowSubtitle(item: Schedule): string {
  const base = AUTOMATION_STATUS_LABELS[item.status]
  if (item.status === 'active' && item.next_at)
    return pt('{{status}} · Next {{time}}', { status: base, time: formatShortTimestamp(item.next_at) })
  if (item.definition.timing.kind === 'manual') return base + ' · ' + pt('Manual')
  return base + ' · ' + formatAutomationTiming(item.definition)
}

export function filterAutomations(
  items: Schedule[],
  filters: { search: string; status: AutomationStatusFilter },
): Schedule[] {
  const query = filters.search.trim().toLowerCase()
  const matched = items.filter((item) => {
    if (item.deleted) return false
    if (filters.status !== 'all' && item.status !== filters.status) return false
    if (!query) return true
    return [item.definition.title, item.definition.description ?? '', getAutomationPrompt(item.definition)]
      .join(' ')
      .toLowerCase()
      .includes(query)
  })
  return [...matched.filter((item) => item.pinned), ...matched.filter((item) => !item.pinned)]
}

export function occurrenceStatusMeta(status: AutomationOccurrenceStatus): {
  label: string
  tone: SemanticTone
} {
  if (status === 'running') return { label: pt('Running'), tone: 'working' }
  if (status === 'pending') return { label: pt('Queued'), tone: 'attention' }
  if (status === 'succeeded') return { label: pt('Succeeded'), tone: 'success' }
  if (status === 'failed') return { label: i18n.t('Failed', { ns: 'shell' }), tone: 'destructive' }
  return {
    label: status === 'skipped' ? pt('Skipped') : i18n.t('Cancelled', { ns: 'factory' }),
    tone: 'muted',
  }
}

export function buildAutomationUpdateDefinition(
  item: Schedule,
  patch: { title: string; prompt: string },
): AutomationDefinitionInput {
  const def = item.definition
  const rawTiming = def.timing
  const timing: AutomationTimingInput =
    rawTiming.kind === 'daily' && rawTiming.time
      ? { ...rawTiming, kind: 'daily', time: rawTiming.time, fold: rawTiming.fold ?? 'earlier', gap: 'skip' }
      : { ...rawTiming }

  const rawTask = def.task
  const trimmedPrompt = patch.prompt.trim()
  let task: AutomationTaskInput
  if (rawTask?.kind === 'reminder') task = { ...rawTask, kind: 'reminder', text: trimmedPrompt }
  else if (rawTask?.kind === 'agent_read') {
    task = {
      ...rawTask,
      kind: 'agent_read',
      prompt: trimmedPrompt,
      allowedActions: rawTask.allowedActions ?? [],
    }
  } else if (rawTask?.kind === 'issue_snapshot' && rawTask.issueId) {
    task = { ...rawTask, kind: 'issue_snapshot', issueId: rawTask.issueId }
  } else {
    task = { ...rawTask, kind: 'dispatch_task', botId: rawTask?.botId ?? null, prompt: trimmedPrompt }
  }

  return {
    ...def,
    title: patch.title.trim(),
    timezone: def.timezone,
    timing,
    task,
    misfire: def.misfire ?? 'skip',
    maxLatenessMinutes: def.maxLatenessMinutes ?? 60,
  }
}

export function extractOccurrenceTask(
  result: unknown,
): { id: string; title: string; identifier: string | null } | null {
  if (!result || typeof result !== 'object') return null
  const record = result as Record<string, unknown>
  if (typeof record.id !== 'string' || typeof record.title !== 'string') return null
  return {
    id: record.id,
    title: record.title,
    identifier: typeof record.identifier === 'string' ? record.identifier : null,
  }
}

export function formatOccurrenceDuration(startedAt: string | null, finishedAt: string | null): string | null {
  if (!startedAt || !finishedAt) return null
  const startMs = Date.parse(startedAt)
  const endMs = Date.parse(finishedAt)
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return null
  const seconds = Math.round((endMs - startMs) / 1000)
  if (seconds < 60) return pt('{{count, number}}s', { count: seconds })
  const minutes = Math.floor(seconds / 60)
  const remSeconds = seconds % 60
  return remSeconds
    ? pt('{{minutes, number}}m {{seconds, number}}s', { minutes, seconds: remSeconds })
    : pt('{{count, number}}m', { count: minutes })
}

// The server checks the current version before looking up a run by schedule
// and request ID. Keep only the ID when the outcome is uncertain.
export function useScheduleActions(scope: string, workspace: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const unresolved = useRef(new Map<string, string>())
  const storageKey = (id: string) => scope + ':manual-run:' + id
  function clear(id: string, requestId: string) {
    if (unresolved.current.get(id) !== requestId) return
    unresolved.current.delete(id)
    try {
      sessionStorage.removeItem(storageKey(id))
    } catch {
      // boundary-fallback: browser storage can be disabled in private or sandboxed contexts
    }
  }
  const change = useMutation({
    mutationFn: ({ item, requestId }: { item: Schedule; requestId?: string; retry?: boolean }) =>
      api.changeSchedule(
        workspace,
        item,
        requestId,
        requestId ?? intents.keyFor('toggle:' + item.id + ':' + item.version + ':' + item.status),
      ),
    onSuccess: (result, { item, requestId }) => {
      if (requestId) clear(item.id, requestId)
      else intents.clear('toggle:' + item.id + ':' + item.version + ':' + item.status)
      client.setQueryData([scope, 'automationDetail', item.id], { automation: result.schedule })
    },
    onError: (error, { item, requestId, retry }) => {
      if (requestId && !retry && error instanceof ApiError && error.code === 'scheduleVersionConflict')
        clear(item.id, requestId)
    },
    onSettled: (_, __, { item }) =>
      Promise.all([
        client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
        client.invalidateQueries({ queryKey: [scope, 'automationDetail', item.id] }),
        client.invalidateQueries({ queryKey: [scope, 'automationHistory', item.id] }),
      ]),
  })
  function run(item: Schedule) {
    let prior = unresolved.current.get(item.id)
    try {
      prior ??= sessionStorage.getItem(storageKey(item.id)) ?? undefined
    } catch {
      // boundary-fallback: browser storage can be disabled in private or sandboxed contexts
    }
    const requestId = prior ?? crypto.randomUUID()
    unresolved.current.set(item.id, requestId)
    try {
      sessionStorage.setItem(storageKey(item.id), requestId)
    } catch {
      // boundary-fallback: browser storage can be disabled in private or sandboxed contexts
    }
    change.mutate({ item, requestId, retry: !!prior })
  }
  return { ...change, run }
}

export function useAutomationDetailActions(scope: string, workspace: string, id: string) {
  const client = useQueryClient()
  const intents = useIntentKey()
  const detailKey = [scope, 'automationDetail', id]
  const key = (op: string, v: string | number) => `${op}:${id}:${v}`
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: [scope, 'schedules'] }),
      client.invalidateQueries({ queryKey: detailKey }),
    ])

  const update = useMutation({
    mutationFn: ({ version, definition }: { version: number; definition: AutomationDefinitionInput }) =>
      api.updateAutomation(
        workspace,
        { scheduleId: id, version, definition },
        intents.keyFor(key('update', version + ':' + JSON.stringify(definition))),
      ),
    onSuccess: (result, { version, definition }) => {
      intents.clear(key('update', version + ':' + JSON.stringify(definition)))
      client.setQueryData(detailKey, { automation: result.schedule })
    },
    onSettled: refresh,
  })

  const pin = useMutation({
    mutationFn: (pinned: boolean) =>
      api.pinAutomation(workspace, id, pinned, intents.keyFor(key('pin', String(pinned)))),
    onSuccess: (_, pinned) => intents.clear(key('pin', String(pinned))),
    onSettled: refresh,
  })

  const remove = useMutation({
    mutationFn: (version: number) =>
      api.deleteAutomation(workspace, id, version, intents.keyFor(key('delete', version))),
    onSuccess: (_, version) => {
      intents.clear(key('delete', version))
      client.setQueryData(detailKey, { automation: null })
    },
    onSettled: () =>
      Promise.all([refresh(), client.invalidateQueries({ queryKey: [scope, 'automationHistory', id] })]),
  })

  return { update, pin, remove }
}
