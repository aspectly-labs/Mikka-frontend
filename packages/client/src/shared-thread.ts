import * as z from 'zod/mini'
import { ApiError } from './error'
import { rest } from './transport'

const timestamp = z.iso.datetime({ offset: true })
const transcript = z.object({
  thread: z.object({
    title: z.nullable(z.string()),
    lastReply: z.nullable(z.string()),
    lastReplyAt: z.nullable(timestamp),
    messages: z.array(
      z.object({
        id: z.string(),
        origin: z.string(),
        text: z.string(),
        createdAt: timestamp,
      }),
    ),
  }),
})

export async function readSharedThread(token: string, signal: AbortSignal) {
  if (!/^mkt_[A-Za-z0-9_-]{32}$/.test(token)) throw new ApiError(404, 'shareNotFound')
  const { thread } = await rest(transcript, 'threads/shared/' + token, { signal })
  return thread
}
