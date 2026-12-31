import * as z from 'zod/mini'
import { commandItem } from './contracts'

export const threadPlanStatus = z.enum(['pending', 'in_progress', 'completed'])
export const threadPlanItem = z.object({
  id: z.string(),
  text: z.string(),
  status: threadPlanStatus,
})
export const threadPlan = z.nullable(z.array(threadPlanItem))
export type ThreadPlanItem = z.infer<typeof threadPlanItem>

export const runtimeCommands = z.nullable(
  z.object({
    harness: z.string(),
    commands: z.array(commandItem),
    terminalSlashCommands: z.optional(z.array(z.string())),
  }),
)
export type RuntimeCommands = z.infer<typeof runtimeCommands>

export const threadPlanFields = {
  plan: z.optional(threadPlan),
  runtimeCommands: z.optional(runtimeCommands),
}

const deliveredFiles = {
  turnRunId: z.uuid(),
  fileCount: z.int().check(z.positive()),
  files: z.array(z.string().check(z.minLength(1))).check(z.minLength(1), z.maxLength(5)),
}
export const reportedDelivery = z
  .discriminatedUnion('state', [
    z.object({
      ...deliveredFiles,
      state: z.literal('ready'),
      additions: z.int().check(z.nonnegative()),
      deletions: z.int().check(z.nonnegative()),
    }),
    z.object({ ...deliveredFiles, state: z.enum(['reported', 'tooLarge']) }),
  ])
  .check(
    z.refine(({ files, fileCount }) => files.length <= fileCount && files.length === new Set(files).size),
  )
export type ReportedDelivery = z.infer<typeof reportedDelivery>
