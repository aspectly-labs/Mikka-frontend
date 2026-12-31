import * as z from 'zod/mini'

export type CardEnvelope = { id: string; raw: unknown }

const CARD_KIND_RE =
  /^(?:plan_approval|clarify_choice|diff_summary|pr_ci_status|artifact_ref|plugin_mcp_result|ui_spec)$/

export const threadChunkSchema = z.pipe(
  z.object({
    type: z.string(),
    delta: z.optional(z.string()),
    id: z.optional(z.string()),
    toolName: z.optional(z.string()),
    toolCallId: z.optional(z.string()),
    preliminary: z.optional(z.boolean()),
    text: z.optional(z.string()),
    input: z.optional(z.unknown()),
    output: z.optional(z.unknown()),
    errorText: z.optional(z.string()),
    toolDurationMs: z.optional(z.number()),
    outputTruncated: z.optional(z.boolean()),
    data: z.optional(z.unknown()),
  }),
  z.transform((c) => (c.type === 'data-card' || c.type === 'data-usage' ? c : { ...c, data: undefined })),
)

export function extractCardEnvelope(chunk: { type: string; data?: unknown }): CardEnvelope | undefined {
  if (chunk.type !== 'data-card' || !chunk.data || typeof chunk.data !== 'object') return undefined
  const raw = chunk.data as Record<string, unknown>
  const c = (raw.card && typeof raw.card === 'object' ? raw.card : raw) as Record<string, unknown>
  const id = typeof c.id === 'string' ? c.id.trim() : ''
  return c.version === 1 && id && typeof c.kind === 'string' && CARD_KIND_RE.test(c.kind)
    ? { id, raw: c }
    : undefined
}
