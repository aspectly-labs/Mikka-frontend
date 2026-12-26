import { afterEach, expect, it, vi } from 'vitest'
import { readSharedThread } from './shared-thread'

const token = 'mkt_' + 'Ab-_'.repeat(8)
const signal = new AbortController().signal

afterEach(() => {
  vi.unstubAllGlobals()
})

it('reads only the public transcript and strips extra fields before caching', async () => {
  const message = {
    id: crypto.randomUUID(),
    text: 'Review',
    origin: 'owner',
    createdAt: new Date().toISOString(),
  }
  const thread = { title: null, lastReply: null, lastReplyAt: null, messages: [message] }
  const request = vi.fn().mockResolvedValue(
    Response.json({
      thread: { ...thread, prompt: 'private', messages: [{ ...message, images: 2, userId: 'private' }] },
    }),
  )
  vi.stubGlobal('fetch', request)
  expect(await readSharedThread(token, signal)).toEqual(thread)
  expect(request).toHaveBeenCalledExactlyOnceWith(
    '/mikka/api/threads/shared/' + token,
    expect.objectContaining({ method: 'GET', cache: 'no-store' }),
  )
})

it('rejects a malformed share without reading a private thread or workspace', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  await expect(readSharedThread('mkt_../private', signal)).rejects.toMatchObject({ status: 404 })
  expect(request).not.toHaveBeenCalled()
})
