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
export const wireTimestamp = z.union([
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
      botIds: z.array(z.uuid()),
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
export type SaveTaskInput = {
  id: string
  revision: number
  workspaceId: string
  title: string
  content?: TaskDocument | string
  status: z.infer<typeof status>
  stateId?: string | null
  priority: IssuePriority
}

export const savedTask = (expectedId: string) =>
  z.object({
    issue: z.object({
      id: z.literal(expectedId),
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

export const priorityChangedTask = (id: string, priority: IssuePriority) =>
  z.object({
    issue: z.object({
      id: z.literal(id),
      priority: z.literal(priority),
      revision: z.int().check(z.positive()),
    }),
  })

// Issue linked threads (`agents.pollIssueThreads`)
const issueThreadQuestion = z.enum(['waiting', 'resuming'])

const issueThread = z.object({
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
  events: z.optional(
    z.array(
      z.looseObject({
        source: z.enum(['github', 'linear', 'slack', 'composio']),
        event: z.optional(z.string()),
        toolkit: z.optional(z.string()),
        trigger: z.optional(z.string()),
        accountId: z.optional(z.string()),
        config: z.optional(z.record(z.string(), z.unknown())),
        repositories: z.optional(z.array(z.string())),
        branches: z.optional(z.array(z.string())),
        labels: z.optional(z.array(z.string())),
        pullAuthors: z.optional(z.array(z.string())),
        teams: z.optional(z.array(z.string())),
        channels: z.optional(z.array(z.string())),
        authors: z.optional(z.array(z.string())),
        reactions: z.optional(z.array(z.string())),
        runWhen: z.optional(z.string()),
      }),
    ),
  ),
  webhook: z.optional(
    z.looseObject({
      batchMinutes: z.int().check(z.nonnegative()),
      runWhen: z.optional(z.string()),
    }),
  ),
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
  run_as_user_id: z.nullish(z.string()),
  run_as_name: z.nullish(z.string()),
  definition: scheduleDefinition,
  status: z.enum(['active', 'paused', 'cancelled', 'completed']),
  deleted: z.optional(z.boolean()),
  pinned: z.optional(z.boolean()),
  folder: z.nullish(z.string()),
  tags: z.optional(z.array(z.string())),
  disabled_reason: z.nullish(z.string()),
  webhook_key_set: z.optional(z.boolean()),
  code_review: z.nullish(
    z.union([
      z.object({ repository: z.string().check(z.minLength(1)), enabled: z.boolean() }),
      z.literal('unavailable'),
    ]),
  ),
  can_take_over: z.optional(z.boolean()),
  next_at: z.nullable(wireTimestamp),
  last_run_at: z.nullish(wireTimestamp),
  created_at: z.optional(wireTimestamp),
  updated_at: z.optional(wireTimestamp),
})
export const schedules = z.object({ schedules: z.array(schedule), nextCursor: z.nullable(z.string()) })
export type Schedule = z.infer<typeof schedule>

export const automationDetail = z.object({
  automation: z.nullable(schedule),
})

const automationOccurrenceStatus = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'cancelled',
])
export type AutomationOccurrenceStatus = z.infer<typeof automationOccurrenceStatus>

const automationResult = z.union([
  z.object({
    threadId: z.uuid(),
    requestedBy: z.string().check(z.minLength(1)),
    title: z.string(),
    continued: z.optional(z.literal(true)),
  }),
  z.object({
    id: z.uuid(),
    title: z.string(),
    status: z.string(),
    identifier: z.nullish(z.string()),
    eventId: z.optional(z.uuid()),
    requestedBy: z.optional(z.string()),
  }),
  z.object({ text: z.string() }),
])
export type AutomationResult = z.infer<typeof automationResult>

const automationOccurrenceTrigger = z.union([
  z.object({
    event: z.union([
      z.object({
        source: z.literal('linear'),
        event: z.string(),
        identifier: z.nullish(z.string()),
        title: z.nullish(z.string()),
        url: z.nullish(z.string()),
      }),
      z.object({
        source: z.literal('slack'),
        event: z.string(),
        channel: z.string(),
        reaction: z.nullish(z.string()),
      }),
      z.object({
        source: z.literal('composio'),
        toolkit: z.string(),
        trigger: z.string(),
        accountId: z.nullish(z.string()),
      }),
      z.object({
        source: z.optional(z.literal('github')),
        event: z.string(),
        repository: z.string(),
        number: z.nullish(z.number()),
        title: z.nullish(z.string()),
        url: z.nullish(z.string()),
      }),
    ]),
  }),
  z.object({
    webhook: z.looseObject({}),
  }),
])
export type AutomationOccurrenceTrigger = z.infer<typeof automationOccurrenceTrigger>

const automationOccurrence = z.object({
  id: z.uuid(),
  due_at: wireTimestamp,
  started_at: z.nullable(wireTimestamp),
  finished_at: z.nullable(wireTimestamp),
  status: automationOccurrenceStatus,
  can_cancel: z.optional(z.boolean()),
  attempts: z.int().check(z.nonnegative()),
  error: z.nullable(z.string()),
  result: z.nullish(automationResult),
  trigger: z.nullish(automationOccurrenceTrigger),
})

export const automationHistory = z.object({
  occurrences: z.array(automationOccurrence),
})

export const automationPinResult = z.object({
  pinned: z.boolean(),
})

export type AutomationDefinitionInput = Schedule['definition']

export type UpdateAutomationInput = {
  scheduleId: string
  version: number
  definition: AutomationDefinitionInput
}
