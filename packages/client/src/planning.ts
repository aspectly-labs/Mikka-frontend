import * as z from 'zod/mini'

const status = z.enum(['backlog', 'todo', 'doing', 'review', 'done', 'canceled', 'duplicate'])
const cursor = z.object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) })
export type TaskCursor = z.infer<typeof cursor> | null

// Project the editor document into plain text for the read-only task panel.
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
const owner = z.nullable(z.object({ name: z.string() }))
export const taskDetail = (id: string) =>
  z.object({
    issue: z.object({
      id: z.literal(id),
      title: z.string(),
      issuedIdentifier: z.nullable(z.string()),
      status,
      content: documentText,
      metadata: z.object({ assignee: owner, delegate: owner }),
    }),
  })

export const tasks = (workspace: string) =>
  z.object({
    workspaceId: z.literal(workspace),
    reset: z.boolean(),
    next: z.nullable(cursor),
    items: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        status,
        stateId: z.nullable(z.uuid()),
        issuedIdentifier: z.nullable(z.string()),
        revision: z.int().check(z.positive()),
        canSteer: z.boolean(),
      }),
    ),
  })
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
const timestamp = z.iso.datetime({ offset: true })
export const schedule = z.object({
  id: z.uuid(),
  version: z.int().check(z.positive()),
  owner_id: z.string(),
  definition: z.object({ title: z.string(), timezone: z.string(), timing: z.object({ kind: z.string() }) }),
  status: z.enum(['active', 'paused', 'cancelled', 'completed']),
  next_at: z.nullable(
    z.union([
      timestamp,
      z.pipe(
        z.object({ $mikka: z.literal('date'), value: timestamp }),
        z.transform((d) => d.value),
      ),
    ]),
  ),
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
