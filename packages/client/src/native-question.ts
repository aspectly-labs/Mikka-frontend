import * as z from 'zod/mini'

const text = z.string().check(z.minLength(1))
const field = { header: z.optional(z.string()), question: text }
const option = z.looseObject({ label: text, description: z.string() })
const unique = (keys: string[]) => new Set(keys).size === keys.length

// Preserve SDK metadata at each extensible level of the device protocol.
export const nativeQuestion = z.discriminatedUnion('method', [
  z.object({
    method: z.literal('item/tool/requestUserInput'),
    requestId: text,
    params: z.looseObject({
      threadId: text,
      turnId: text,
      itemId: text,
      isBlocking: z.boolean(),
      questions: z
        .array(
          z.looseObject({
            ...field,
            id: text,
            isOther: z.optional(z.boolean()),
            isSecret: z.optional(z.literal(false)),
            options: z.nullish(z.array(option)),
          }),
        )
        .check(
          z.minLength(1),
          z.refine((fields) => unique(fields.map((f) => f.id))),
        ),
    }),
  }),
  z.object({
    method: z.literal('AskUserQuestion'),
    requestId: text,
    params: z.looseObject({
      questions: z
        .array(
          z.looseObject({
            ...field,
            multiSelect: z.boolean(),
            options: z
              .array(z.extend(option, { preview: z.optional(z.string()) }))
              .check(z.minLength(2), z.maxLength(4)),
          }),
        )
        .check(
          z.minLength(1),
          z.maxLength(4),
          z.refine((fields) => unique(fields.map((f) => f.question))),
        ),
    }),
  }),
])

export type NativeQuestion = z.infer<typeof nativeQuestion>

export type NativeAnswer =
  | {
      method: 'item/tool/requestUserInput'
      requestId: string
      answers: Record<string, { answers: string[] }>
    }
  | { method: 'AskUserQuestion'; requestId: string; answers: Record<string, string> }

export function nativeAnswer(request: NativeQuestion, values: string[][]): NativeAnswer {
  const { method, requestId } = request
  if (method === 'AskUserQuestion')
    return {
      method,
      requestId,
      answers: Object.fromEntries(request.params.questions.map((q, i) => [q.question, values[i].join(', ')])),
    }
  return {
    method,
    requestId,
    answers: Object.fromEntries(request.params.questions.map((q, i) => [q.id, { answers: values[i] }])),
  }
}
