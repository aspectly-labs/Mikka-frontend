import * as z from 'zod/mini'
import { revisions } from './contracts'

const status = z.enum(['backlog', 'todo', 'doing', 'review', 'done', 'canceled', 'duplicate'])
export const issuePriority = z.enum(['urgent', 'high', 'normal', 'low'])
export type IssuePriority = z.infer<typeof issuePriority>

const cursor = z.object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) })
export type TaskCursor = z.infer<typeof cursor> | null

const timestamp = z.iso.datetime({ offset: true })
export const taskSearch = z.object({
  source: z.literal('tasks'),
  items: z.array(
    z.object({
      type: z.literal('task'),
      id: z.uuid(),
      title: z.string(),
      identifier: z.nullable(z.string()),
    }),
  ),
  nextCursor: z.nullable(z.string().check(z.regex(/^[A-Za-z0-9_-]{1,1024}$/))),
})
const wireTimestamp = z.union([
  timestamp,
  z.pipe(
    z.object({ $mikka: z.literal('date'), value: timestamp }),
    z.transform((d) => d.value),
  ),
])
const wireDate = z.union([
  z.string(),
  z.pipe(
    z.object({ $mikka: z.literal('date'), value: z.string() }),
    z.transform((d) => d.value),
  ),
])

// Project the ProseMirror editor document into plain text for read-only task views.
const documentText: z.ZodMiniType<string> = z.lazy(() =>
  z.pipe(
    z.object({
      type: z.string(),
      text: z.optional(z.string()),
      content: z.optional(z.array(documentText)),
    }),
    z.transform((node) => {
      if (node.type === 'hardBreak') return '\n'
      return node.text ?? node.content?.join(node.type === 'doc' ? '\n' : '') ?? ''
    }),
  ),
)

export type TaskDocumentNode = {
  type: string
  text?: string
  content?: TaskDocumentNode[]
  attrs?: Record<string, unknown>
}

export type TaskDocument = {
  type: 'doc'
  content?: TaskDocumentNode[]
  attrs?: Record<string, unknown>
}

export const EMPTY_TASK_DOCUMENT: TaskDocument = { type: 'doc', content: [{ type: 'paragraph' }] }

export function plainTextToTaskDocument(text: string): TaskDocument {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  return {
    type: 'doc',
    content: lines.map((line) =>
      line.length ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' },
    ),
  }
}

const owner = z.nullable(z.object({ name: z.string() }))

export const taskDetail = (id: string) =>
  z.object({
    issue: z.object({
      id: z.literal(id),
      title: z.string(),
      issuedIdentifier: z.nullable(z.string()),
      status,
      stateId: z.nullish(z.uuid()),
      priority: z.optional(issuePriority),
      revision: z.int().check(z.positive()),
      canSteer: z.optional(z.boolean()),
      content: documentText,
      metadata: z.object({ assignee: owner, delegate: owner }),
    }),
  })

export const tasks = (workspace: string) =>
  z.object({
    workspaceId: z.literal(workspace),
    reset: z.boolean(),
    live: z.optional(z.object({ revisions })),
    next: z.nullable(cursor),
    items: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        status,
        stateId: z.nullable(z.uuid()),
        issuedIdentifier: z.nullable(z.string()),
        priority: z.optional(issuePriority),
        revision: z.int().check(z.positive()),
        canSteer: z.boolean(),
      }),
    ),
  })

export type TaskPage = z.infer<ReturnType<typeof tasks>>

export const states = z.object({
  states: z.array(
    z.object({
      id: z.uuid(),
      name: z.nullable(z.string()),
      category: status,
      isDefault: z.boolean(),
    }),
  ),
})
export const receipt = z.object({
  version: z.literal(1),
  taskId: z.uuid(),
  identifier: z.string().check(z.minLength(1)),
})
export const dispatchReceipt = z.nullable(
  z.extend(receipt, { dispatch: z.object({ sourceEventId: z.uuid(), botId: z.uuid() }) }),
)

export type SaveTaskInput = {
  id?: string
  revision?: number
  workspaceId?: string
  title: string
  /** Persisted only when creating a task; existing task updates preserve the collaborative document server-side. */
  content?: TaskDocument | string
  status: z.infer<typeof status>
  stateId?: string | null
  priority: IssuePriority
}

export const savedTask = (expectedId?: string) =>
  z.object({
    issue: z.object({
      id: expectedId ? z.literal(expectedId) : z.uuid(),
      title: z.string(),
      issuedIdentifier: z.nullish(z.string()),
      status,
      stateId: z.nullish(z.uuid()),
      priority: issuePriority,
      revision: z.int().check(z.positive()),
      content: z.optional(documentText),
      metadata: z.optional(z.object({ assignee: owner, delegate: owner })),
    }),
  })
export type SavedTaskResult = z.infer<ReturnType<typeof savedTask>>

export const priorityChangedTask = (id: string, priority: IssuePriority) =>
  z.object({
    issue: z.object({
      id: z.literal(id),
      priority: z.literal(priority),
      revision: z.int().check(z.positive()),
    }),
  })
export type PriorityChangedTaskResult = z.infer<ReturnType<typeof priorityChangedTask>>

// Issue linked threads (`agents.pollIssueThreads`)
export const issueThreadQuestion = z.enum(['waiting', 'resuming'])
export type IssueThreadQuestion = z.infer<typeof issueThreadQuestion>

export const issueThread = z.object({
  id: z.uuid(),
  threadId: z.nullish(z.uuid()),
  latestRunId: z.uuid(),
  status: z.string(),
  outcome: z.nullish(z.string()),
  stopping: z.boolean(),
  createdAt: wireDate,
  startedAt: z.nullish(wireDate),
  finishedAt: z.nullish(wireDate),
  ownedByCurrentUser: z.boolean(),
  ownerName: z.nullish(z.string()),
  detail: z.nullable(
    z.object({
      name: z.string(),
      agentName: z.string(),
      harness: z.string(),
      summary: z.nullish(z.string()),
      botId: z.nullish(z.string()),
    }),
  ),
  question: z.nullish(issueThreadQuestion),
  continuation: z.nullish(
    z.object({
      id: z.uuid(),
      status: z.string(),
      outcome: z.nullish(z.string()),
      stopping: z.boolean(),
    }),
  ),
})
export type IssueThread = z.infer<typeof issueThread>

export const issueThreads = z.object({
  threads: z.array(issueThread),
  live: z.optional(z.object({ workspaceId: z.nullable(z.uuid()) })),
})
export type IssueThreadsResult = z.infer<typeof issueThreads>

// Automations (`automations.*`): preserve full backend definition contract via looseObject so edits never drop persisted fields.
const scheduleTiming = z.looseObject({
  kind: z.string(),
  at: z.optional(z.string()),
  start: z.optional(z.string()),
  minutes: z.optional(z.int().check(z.positive())),
  time: z.optional(z.string()),
  fold: z.optional(z.enum(['earlier', 'later'])),
  gap: z.optional(z.literal('skip')),
  expression: z.optional(z.string()),
})

const scheduleTask = z.looseObject({
  kind: z.string(),
  botId: z.nullish(z.uuid()),
  prompt: z.optional(z.string()),
  text: z.optional(z.string()),
  issueId: z.optional(z.uuid()),
  title: z.optional(z.string()),
  agent: z.optional(z.string()),
  allowedActions: z.optional(z.array(z.string())),
  destination: z.optional(z.unknown()),
  profileId: z.optional(z.string()),
  outcome: z.optional(z.string()),
})

const scheduleDefinition = z.looseObject({
  title: z.string(),
  timezone: z.string(),
  description: z.optional(z.string()),
  timing: scheduleTiming,
  task: z.optional(scheduleTask),
  environmentId: z.optional(z.uuid()),
  singleThreadId: z.optional(z.uuid()),
  model: z.optional(z.looseObject({ id: z.string(), effort: z.optional(z.string()) })),
  machineSize: z.optional(z.string()),
  runs: z.optional(z.looseObject({ pin: z.optional(z.literal(true)) })),
  eachRun: z.optional(z.enum(['new_task', 'same_task', 'existing_thread'])),
  misfire: z.optional(z.enum(['skip', 'catch_up_once'])),
  maxLatenessMinutes: z.optional(z.int().check(z.positive())),
  maxConcurrent: z.optional(z.int().check(z.positive())),
  maxRunsPerDay: z.optional(z.int().check(z.positive())),
  events: z.optional(z.array(z.record(z.string(), z.unknown()))),
  webhook: z.optional(z.looseObject({ batchMinutes: z.int().check(z.nonnegative()) })),
  notify: z.optional(
    z.looseObject({
      slack: z.looseObject({
        channel: z.string(),
        locale: z.enum(['zh-CN', 'en']),
        postAsRunner: z.optional(z.boolean()),
        quiet: z.optional(z.boolean()),
      }),
    }),
  ),
})

export const schedule = z.object({
  id: z.uuid(),
  version: z.int().check(z.positive()),
  owner_id: z.string(),
  owner_name: z.nullish(z.string()),
  definition: scheduleDefinition,
  status: z.enum(['active', 'paused', 'cancelled', 'completed']),
  deleted: z.optional(z.boolean()),
  pinned: z.optional(z.boolean()),
  folder: z.nullish(z.string()),
  tags: z.optional(z.array(z.string())),
  disabled_reason: z.nullish(z.string()),
  next_at: z.nullable(wireTimestamp),
  created_at: z.optional(wireTimestamp),
  updated_at: z.optional(wireTimestamp),
})
export const schedules = z.object({ schedules: z.array(schedule), nextCursor: z.nullable(z.string()) })
export type Schedule = z.infer<typeof schedule>

export type NewSchedule = {
  title: string
  prompt: string
  agent: 'codex' | 'claude_code'
  botId: string | null
  environmentId?: string
  time: string
  timezone: string
}

export const automationDetail = z.object({
  automation: z.nullable(schedule),
})
export type AutomationDetailResult = z.infer<typeof automationDetail>

export const automationOccurrenceStatus = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'cancelled',
])
export type AutomationOccurrenceStatus = z.infer<typeof automationOccurrenceStatus>

export const automationOccurrence = z.object({
  id: z.uuid(),
  due_at: wireTimestamp,
  started_at: z.nullable(wireTimestamp),
  finished_at: z.nullable(wireTimestamp),
  status: automationOccurrenceStatus,
  can_cancel: z.optional(z.boolean()),
  attempts: z.int().check(z.nonnegative()),
  error: z.nullable(z.string()),
  result: z.optional(z.unknown()),
})
export type AutomationOccurrence = z.infer<typeof automationOccurrence>

export const automationHistory = z.object({
  occurrences: z.array(automationOccurrence),
})
export type AutomationHistory = z.infer<typeof automationHistory>

export const automationPinResult = z.object({
  pinned: z.boolean(),
})
export type AutomationPinResult = z.infer<typeof automationPinResult>

export type AutomationTimingInput = (
  | { kind: 'manual' }
  | { kind: 'daily'; time: string; fold: 'earlier' | 'later'; gap: 'skip' }
  | { kind: 'cron'; expression: string }
  | { kind: 'once'; at: string }
  | { kind: 'interval'; start: string; minutes: number }
  | { kind: string }
) &
  Record<string, unknown>

export type AutomationTaskInput = (
  | {
      kind: 'dispatch_task'
      botId: string | null
      prompt: string
      agent?: string
      title?: string
      destination?: unknown
      profileId?: string
      outcome?: string
    }
  | { kind: 'reminder'; text: string }
  | { kind: 'issue_snapshot'; issueId: string }
  | { kind: 'agent_read'; prompt: string; allowedActions: string[] }
) &
  Record<string, unknown>

export type AutomationDefinitionInput = {
  title: string
  timezone: string
  timing: AutomationTimingInput
  task: AutomationTaskInput
  description?: string
  environmentId?: string
  singleThreadId?: string
  model?: { id: string; effort?: string; [key: string]: unknown }
  machineSize?: string
  runs?: { pin?: true; [key: string]: unknown }
  eachRun?: 'new_task' | 'same_task' | 'existing_thread'
  misfire: 'skip' | 'catch_up_once'
  maxLatenessMinutes: number
  maxConcurrent?: number
  maxRunsPerDay?: number
  events?: Record<string, unknown>[]
  webhook?: { batchMinutes: number; [key: string]: unknown }
  notify?: {
    slack: {
      channel: string
      locale: 'zh-CN' | 'en'
      postAsRunner?: boolean
      quiet?: boolean
      [key: string]: unknown
    }
    [key: string]: unknown
  }
  [key: string]: unknown
}

export type UpdateAutomationInput = {
  scheduleId: string
  version: number
  definition: AutomationDefinitionInput
}
