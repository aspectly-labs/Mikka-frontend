import type { AutomationDefinitionInput, Schedule } from '@mikka/client'
import {
  GITHUB_LOGIN_RE,
  datetimeLocalToIso,
  futureIntervalStart,
  isoToDatetimeLocal,
  parseGithubLogins,
  parseIntInRange,
  sameDefinitionValue,
  splitCsv,
  supportsPullAuthors,
} from './AutomationTriggerHelpers'

export {
  automationTarget,
  datetimeLocalToIso,
  extractTriggerConfigFields,
  formatGithubRepository,
  futureIntervalStart,
  humanizeSlug,
  isoToDatetimeLocal,
  sameDefinitionValue,
  splitCsv,
  supportsPullAuthors,
  toGithubRepositoryKey,
  type ConfigFieldSpec,
} from './AutomationTriggerHelpers'

export const TIMING_KINDS = ['manual', 'daily', 'interval', 'cron', 'once'] as const
export type TimingKind = (typeof TIMING_KINDS)[number]
export const EVENT_SOURCES = ['github', 'linear', 'slack', 'composio'] as const
export type TriggerSource = (typeof EVENT_SOURCES)[number]
export const MAX_EVENT_TRIGGERS = 20

export const GITHUB_TRIGGER_EVENTS = [
  'pull_request_opened',
  'draft_opened',
  'pull_request_pushed',
  'pull_request_merged',
  'pull_request_closed',
  'label_change',
  'issue_opened',
  'comment',
  'review_submitted',
  'review_comment',
  'checks_completed',
  'checks_failed',
] as const

export const LINEAR_TRIGGER_EVENTS = [
  'issue_created',
  'issue_status_changed',
  'issue_label_added',
  'issue_assigned',
  'comment_created',
] as const

export const SLACK_TRIGGER_EVENTS = ['message', 'mention', 'reaction_added'] as const

const DEFAULT_EVENT: Record<TriggerSource, string> = {
  github: GITHUB_TRIGGER_EVENTS[0],
  linear: LINEAR_TRIGGER_EVENTS[0],
  slack: SLACK_TRIGGER_EVENTS[0],
  composio: '',
}
const DAILY_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export type TriggerEventDraft = {
  key: string
  source: TriggerSource
  event: string
  repositories: string[]
  branches: string
  labels: string
  pullAuthors: string
  teams: string[]
  channels: string[]
  reactions: string
  toolkit: string
  trigger: string
  accountId: string
  config: Record<string, unknown>
  runWhen: string
  authors?: string[]
}

export type TriggerDraft = {
  timingKind: TimingKind
  time: string
  minutes: string
  intervalStart: string
  expression: string
  at: string
  webhook: { enabled: boolean; batchMinutes: string; runWhen: string }
  events: TriggerEventDraft[]
}

export type AdvancedDraft = {
  eachRun: 'new_task' | 'same_task' | 'existing_thread'
  maxConcurrent: string
  maxRunsPerDay: string
  slackChannel: string
  slackQuiet: boolean
}

export function createEventDraft(
  source: TriggerSource = 'github',
  key: string = crypto.randomUUID(),
): TriggerEventDraft {
  return {
    key,
    source,
    event: DEFAULT_EVENT[source],
    repositories: [],
    branches: '',
    labels: '',
    pullAuthors: '',
    teams: [],
    channels: [],
    reactions: '',
    toolkit: '',
    trigger: '',
    accountId: '',
    config: {},
    runWhen: '',
  }
}

export const createDefaultTriggerDraft = (): TriggerDraft => ({
  timingKind: 'manual',
  time: '09:00',
  minutes: '60',
  intervalStart: '',
  expression: '0 9 * * 1-5',
  at: '',
  webhook: { enabled: false, batchMinutes: '0', runWhen: '' },
  events: [],
})

export const createDefaultAdvancedDraft = (): AdvancedDraft => ({
  eachRun: 'new_task',
  maxConcurrent: '',
  maxRunsPerDay: '',
  slackChannel: '',
  slackQuiet: false,
})

const asTimingKind = (kind: string): TimingKind =>
  TIMING_KINDS.includes(kind as TimingKind) ? (kind as TimingKind) : 'manual'

export function definitionToTriggerDraft(def: Schedule['definition']): TriggerDraft {
  const base = createDefaultTriggerDraft()
  const t = def.timing
  const timingKind = asTimingKind(t.kind)
  const events: TriggerEventDraft[] = (def.events ?? []).map((ev, index) => ({
    ...createEventDraft(ev.source, `ev-${index}`),
    event: ev.event ?? DEFAULT_EVENT[ev.source],
    repositories: [...(ev.repositories ?? [])],
    branches: (ev.branches ?? []).join(', '),
    labels: (ev.labels ?? []).join(', '),
    pullAuthors: (ev.pullAuthors ?? []).join(', '),
    teams: [...(ev.teams ?? [])],
    channels: [...(ev.channels ?? [])],
    reactions: (ev.reactions ?? []).join(', '),
    toolkit: ev.toolkit ?? '',
    trigger: ev.trigger ?? '',
    accountId: ev.accountId ?? '',
    config: ev.config ? { ...ev.config } : {},
    runWhen: ev.runWhen ?? '',
    authors: Array.isArray(ev.authors)
      ? ev.authors.filter((x): x is string => typeof x === 'string')
      : undefined,
  }))
  return {
    timingKind,
    time: timingKind === 'daily' && t.time ? t.time : base.time,
    minutes: timingKind === 'interval' && t.minutes ? String(t.minutes) : base.minutes,
    intervalStart: timingKind === 'interval' && t.start ? t.start : '',
    expression: timingKind === 'cron' && t.expression ? t.expression : base.expression,
    at: timingKind === 'once' ? isoToDatetimeLocal(t.at) : '',
    webhook: def.webhook
      ? { enabled: true, batchMinutes: String(def.webhook.batchMinutes), runWhen: def.webhook.runWhen ?? '' }
      : base.webhook,
    events,
  }
}

export function definitionToAdvancedDraft(def: Schedule['definition']): AdvancedDraft {
  return {
    eachRun: def.eachRun ?? 'new_task',
    maxConcurrent: def.maxConcurrent ? String(def.maxConcurrent) : '',
    maxRunsPerDay: def.maxRunsPerDay ? String(def.maxRunsPerDay) : '',
    slackChannel: def.notify?.slack.channel ?? '',
    slackQuiet: Boolean(def.notify?.slack.quiet),
  }
}

function buildTiming(baseTiming: Schedule['definition']['timing'] | undefined, draft: TriggerDraft) {
  if (draft.timingKind === 'manual') return { kind: 'manual' }
  if (draft.timingKind === 'daily') {
    const fold = baseTiming?.kind === 'daily' && baseTiming.fold ? baseTiming.fold : 'earlier'
    return { kind: 'daily', time: draft.time.trim(), fold, gap: 'skip' as const }
  }
  if (draft.timingKind === 'interval') {
    const minutes = parseIntInRange(draft.minutes, 1, 525600) ?? 60
    const start =
      draft.intervalStart ||
      (baseTiming?.kind === 'interval' && baseTiming.start ? baseTiming.start : futureIntervalStart(minutes))
    return { kind: 'interval', start, minutes }
  }
  if (draft.timingKind === 'cron') return { kind: 'cron', expression: draft.expression.trim() }
  const keep = baseTiming?.kind === 'once' && baseTiming.at && isoToDatetimeLocal(baseTiming.at) === draft.at
  return { kind: 'once', at: keep ? baseTiming.at! : (datetimeLocalToIso(draft.at) ?? '') }
}

function serializeEvent(row: TriggerEventDraft): NonNullable<AutomationDefinitionInput['events']>[number] {
  const runWhen = row.runWhen.trim()
  if (row.source === 'github') {
    const branches = splitCsv(row.branches)
    const labels = splitCsv(row.labels)
    const pullAuthors = supportsPullAuthors(row.event) ? parseGithubLogins(row.pullAuthors) : []
    return {
      source: 'github',
      event: row.event,
      repositories: row.repositories,
      ...(branches.length ? { branches } : {}),
      ...(labels.length ? { labels } : {}),
      ...(pullAuthors.length ? { pullAuthors } : {}),
      ...(runWhen ? { runWhen } : {}),
    }
  }
  if (row.source === 'linear') {
    const labels = splitCsv(row.labels)
    return {
      source: 'linear',
      event: row.event,
      teams: row.teams,
      ...(labels.length ? { labels } : {}),
      ...(runWhen ? { runWhen } : {}),
    }
  }
  if (row.source === 'slack') {
    const reactions =
      row.event === 'reaction_added'
        ? splitCsv(row.reactions)
            .map((r) => r.replace(/^:+|:+$/g, '').toLowerCase())
            .filter(Boolean)
        : []
    return {
      source: 'slack',
      event: row.event,
      channels: row.channels,
      ...(row.authors?.length ? { authors: row.authors } : {}),
      ...(reactions.length ? { reactions } : {}),
      ...(runWhen ? { runWhen } : {}),
    }
  }
  const config = Object.entries(row.config).filter(
    ([, v]) => v !== undefined && v !== null && v !== '' && (!Array.isArray(v) || v.length > 0),
  )
  return {
    source: 'composio',
    toolkit: row.toolkit.trim().toLowerCase(),
    trigger: row.trigger.trim(),
    ...(row.accountId.trim() ? { accountId: row.accountId.trim() } : {}),
    ...(config.length ? { config: Object.fromEntries(config) } : {}),
    ...(runWhen ? { runWhen } : {}),
  }
}

function buildStrictTask(
  baseTask: Schedule['definition']['task'],
  prompt: string,
  botId?: string | null,
): Schedule['definition']['task'] {
  if (!baseTask || baseTask.kind === 'dispatch_task') {
    return {
      kind: 'dispatch_task',
      botId: botId !== undefined ? botId : (baseTask?.botId ?? null),
      prompt: prompt.trim(),
      ...(baseTask?.title ? { title: baseTask.title } : {}),
    }
  }
  if (baseTask.kind === 'reminder') return { kind: 'reminder', text: prompt.trim() || (baseTask.text ?? '') }
  if (baseTask.kind === 'issue_snapshot') return { kind: 'issue_snapshot', issueId: baseTask.issueId }
  if (baseTask.kind === 'agent_read') {
    return {
      kind: 'agent_read',
      prompt: prompt.trim() || (baseTask.prompt ?? ''),
      allowedActions: baseTask.allowedActions ?? [],
    }
  }
  return baseTask
}

// Explicitly serialize ONLY valid backend `definitionSchema.strict()` keys and enforce `.refine()` invariants.
export function serializeAutomationDefinition(input: {
  base?: Schedule['definition']
  title: string
  description: string
  prompt: string
  timezone: string
  botId?: string | null
  environmentId?: string
  triggers: TriggerDraft
  advanced: AdvancedDraft
  locale: 'en' | 'zh-CN'
}): AutomationDefinitionInput {
  const { base, triggers, advanced } = input
  const task = buildStrictTask(base?.task, input.prompt, input.botId)
  const isDispatch = task?.kind === 'dispatch_task'
  const description = input.description.trim()
  const events = isDispatch && triggers.events.length ? triggers.events.map(serializeEvent) : undefined
  const webhook =
    isDispatch && triggers.webhook.enabled
      ? {
          batchMinutes: parseIntInRange(triggers.webhook.batchMinutes, 0, 60, 0) ?? 0,
          ...(triggers.webhook.runWhen.trim() ? { runWhen: triggers.webhook.runWhen.trim() } : {}),
        }
      : undefined
  const requestedEachRun = events || webhook ? 'new_task' : advanced.eachRun
  const singleThreadId =
    isDispatch && requestedEachRun === 'existing_thread' && base?.singleThreadId
      ? base.singleThreadId
      : undefined
  const eachRun = requestedEachRun === 'existing_thread' && !singleThreadId ? 'new_task' : requestedEachRun
  const maxConcurrent =
    eachRun === 'same_task' ? undefined : (parseIntInRange(advanced.maxConcurrent, 1, 5) ?? undefined)
  const maxRunsPerDay = parseIntInRange(advanced.maxRunsPerDay, 1, 500) ?? undefined
  const channel = advanced.slackChannel.trim()
  const notify =
    isDispatch && channel
      ? {
          slack: {
            channel,
            locale: base?.notify?.slack.locale ?? input.locale,
            ...(base?.notify?.slack.postAsRunner ? { postAsRunner: true } : {}),
            ...(advanced.slackQuiet ? { quiet: true } : {}),
          },
        }
      : undefined
  return {
    title: input.title.trim(),
    timezone: input.timezone,
    timing: buildTiming(base?.timing, triggers),
    task,
    ...(description ? { description } : {}),
    ...(isDispatch && input.environmentId ? { environmentId: input.environmentId } : {}),
    ...(singleThreadId ? { singleThreadId } : {}),
    misfire: base?.misfire ?? 'skip',
    maxLatenessMinutes: base?.maxLatenessMinutes ?? 60,
    ...(maxConcurrent ? { maxConcurrent } : {}),
    ...(maxRunsPerDay ? { maxRunsPerDay } : {}),
    ...(eachRun ? { eachRun } : {}),
    ...(events ? { events } : {}),
    ...(webhook ? { webhook } : {}),
    ...(notify ? { notify } : {}),
  }
}

export const applyTriggerDraft = (
  base: Schedule['definition'],
  triggers: TriggerDraft,
  locale: 'en' | 'zh-CN' = 'en',
): AutomationDefinitionInput =>
  serializeAutomationDefinition({
    base,
    title: base.title,
    description: base.description ?? '',
    prompt: base.task?.kind === 'reminder' ? (base.task.text ?? '') : (base.task?.prompt ?? ''),
    timezone: base.timezone,
    environmentId: base.environmentId,
    triggers,
    advanced: definitionToAdvancedDraft(base),
    locale,
  })

export const buildNewAutomationDefinition = (input: {
  title: string
  description?: string
  prompt: string
  botId: string
  environmentId?: string
  timezone: string
  triggers: TriggerDraft
  advanced?: AdvancedDraft
  locale?: 'en' | 'zh-CN'
}): AutomationDefinitionInput =>
  serializeAutomationDefinition({
    ...input,
    description: input.description ?? '',
    advanced: input.advanced ?? createDefaultAdvancedDraft(),
    locale: input.locale ?? 'en',
  })

export function isTriggerDraftValid(
  draft: TriggerDraft,
  requiredConfigByTrigger?: ReadonlyMap<string, readonly string[]>,
): boolean {
  if (draft.timingKind === 'daily' && !DAILY_TIME_RE.test(draft.time.trim())) return false
  if (draft.timingKind === 'interval') {
    if (parseIntInRange(draft.minutes, 1, 525600) === null) return false
    if (draft.intervalStart && Number.isNaN(Date.parse(draft.intervalStart))) return false
  }
  if (draft.timingKind === 'cron') {
    const expr = draft.expression.trim()
    if (expr.length < 9 || expr.length > 100 || expr.split(/\s+/).length !== 5) return false
  }
  if (draft.timingKind === 'once' && !datetimeLocalToIso(draft.at)) return false
  if (draft.webhook.enabled && parseIntInRange(draft.webhook.batchMinutes, 0, 60, 0) === null) return false
  if (draft.events.length > MAX_EVENT_TRIGGERS) return false
  return draft.events.every((row) => {
    if (row.source === 'github') {
      if (!row.event || !row.repositories.length) return false
      if (supportsPullAuthors(row.event) && row.pullAuthors.trim()) {
        const logins = parseGithubLogins(row.pullAuthors)
        if (!logins.length || logins.some((l) => !GITHUB_LOGIN_RE.test(l))) return false
      }
      return true
    }
    if (row.source === 'linear') return Boolean(row.event) && row.teams.length > 0
    if (row.source === 'slack') return Boolean(row.event) && row.channels.length > 0
    if (!row.toolkit.trim() || !row.trigger.trim()) return false
    const req = requiredConfigByTrigger?.get(row.trigger) ?? []
    return req.every((key) => {
      const v = row.config[key]
      return v !== undefined && v !== null && v !== '' && (!Array.isArray(v) || v.length > 0)
    })
  })
}

export function isAdvancedDraftValid(draft: AdvancedDraft, sameThreadLocked = false): boolean {
  if (!sameThreadLocked && draft.maxConcurrent.trim() && parseIntInRange(draft.maxConcurrent, 1, 5) === null)
    return false
  if (draft.maxRunsPerDay.trim() && parseIntInRange(draft.maxRunsPerDay, 1, 500) === null) return false
  return true
}

export const isTriggerDraftDirty = (baseDef: Schedule['definition'], draft: TriggerDraft): boolean =>
  !sameDefinitionValue(
    applyTriggerDraft(baseDef, draft),
    applyTriggerDraft(baseDef, definitionToTriggerDraft(baseDef)),
  )
