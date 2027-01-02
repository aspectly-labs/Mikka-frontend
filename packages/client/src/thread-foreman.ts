import * as z from 'zod/mini'

const turns = z
  .array(
    z.object({
      id: z.uuid(),
      message: z.string(),
      response: z.nullable(z.string()),
      childThreadId: z.optional(z.uuid()),
      outcome: z.nullable(z.enum(['answer', 'question', 'execution', 'failed', 'cancelled'])),
      at: z.string(),
      finishedAt: z.nullable(z.string()),
      modelLabel: z.optional(z.string()),
    }),
  )
  .check(z.maxLength(100))
const turnCursor = z.nullable(z.uuid())
const validCursor = ({ before, turns }: { before?: string | null; turns: { id: string }[] }) =>
  !before || before === turns[0]?.id
export const olderTurns = z
  .object({ threadId: z.uuid(), turns, before: turnCursor })
  .check(z.refine(validCursor))
const nonEmpty = z.string().check(z.trim(), z.minLength(1))
const foremanRaw = z
  .object({
    turnId: turnCursor,
    target: z.enum(['foreman', 'worker']),
    model: z.nullable(z.string()),
    effort: z.nullish(z.string()),
    choice: z.nullish(
      z
        .object({
          id: z.string().check(z.minLength(1)),
          effort: z.optional(z.string()),
          entryId: z.optional(
            z.string().check(z.regex(/^subscription:[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}:.+$/i)),
          ),
        })
        .check(z.refine(({ id, entryId }) => !entryId || z.uuid().safeParse(id).success)),
    ),
    turns,
    before: z.optional(turnCursor),
    repositoryKeys: z.optional(z.array(nonEmpty)),
    repositories: z.optional(z.array(z.object({ key: nonEmpty, baseBranch: z.nullish(z.string()) }))),
  })
  .check(
    z.refine(validCursor),
    z.refine(({ turnId, turns }) => (turnId === null) === (turns.length === 0)),
  )
type ForemanOutput = Omit<z.infer<typeof foremanRaw>, 'repositories' | 'repositoryKeys'> & {
  repositoryKeys?: string[]
}
export const foreman = z.pipe(
  foremanRaw,
  z.transform(({ repositories, repositoryKeys, ...rest }): ForemanOutput => {
    const keys = repositoryKeys ?? repositories?.map((entry) => entry.key)
    return keys ? { ...rest, repositoryKeys: keys } : rest
  }),
)
