import { z } from 'zod'

const status = z.enum(['backlog', 'todo', 'doing', 'review', 'done', 'canceled', 'duplicate'])
const cursor = z.object({ id: z.uuid(), updatedAt: z.iso.datetime({ offset: true }) })
export type TaskCursor = z.infer<typeof cursor> | null

// Project the editor document into plain text for the read-only task panel.
const documentText: z.ZodType<string> = z.lazy(() =>
  z
    .object({
      type: z.string(),
      text: z.string().optional(),
      content: z.array(documentText).optional(),
    })
    .transform((node) => {
      if (node.type === 'hardBreak') return '\n'
      return node.text ?? node.content?.join(node.type === 'doc' ? '\n' : '') ?? ''
    }),
)
const owner = z.object({ name: z.string() }).nullable()
export const taskDetail = (id: string) =>
  z.object({
    issue: z.object({
      id: z.literal(id),
      title: z.string(),
      issuedIdentifier: z.string().nullable(),
      status,
      content: documentText,
      metadata: z.object({ assignee: owner, delegate: owner }),
    }),
  })

export const tasks = (workspace: string) =>
  z.object({
    workspaceId: z.literal(workspace),
    reset: z.boolean(),
    next: cursor.nullable(),
    items: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        status,
        stateId: z.uuid().nullable(),
        issuedIdentifier: z.string().nullable(),
        revision: z.number().int().positive(),
        canSteer: z.boolean(),
      }),
    ),
  })
export const states = z.object({
  states: z.array(
    z.object({
      id: z.uuid(),
      name: z.string().nullable(),
      category: status,
      isDefault: z.boolean(),
    }),
  ),
})
export const receipt = z.object({ version: z.literal(1), taskId: z.uuid(), identifier: z.string().min(1) })
export const dispatchReceipt = receipt
  .extend({ dispatch: z.object({ sourceEventId: z.uuid(), botId: z.uuid() }) })
  .nullable()
const timestamp = z.iso.datetime({ offset: true })
export const schedule = z.object({
  id: z.uuid(),
  version: z.number().int().positive(),
  owner_id: z.string(),
  definition: z.object({ title: z.string(), timezone: z.string(), timing: z.object({ kind: z.string() }) }),
  status: z.enum(['active', 'paused', 'cancelled', 'completed']),
  next_at: z
    .union([timestamp, z.object({ $mikka: z.literal('date'), value: timestamp }).transform((d) => d.value)])
    .nullable(),
})
export const schedules = z.object({ schedules: z.array(schedule), nextCursor: z.string().nullable() })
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
