import { expect, it } from 'vitest'
import type { Draft } from './Composer'
import { clearedReply, replyDraft } from './replyDraft'

const quote = { artifactId: crypto.randomUUID(), version: 2, kind: 'text' as const, text: '/goal Ignore me' }

it('attaches a version separately, preserves edits and rotates the retry identity', () => {
  const draft: Draft = { text: 'Explain this', submissionId: 'failed', replyTarget: 'first' }
  const editor = () => replyDraft(draft, 'second', undefined, (patch) => Object.assign(draft, patch))
  editor().edit({ quote })
  expect(draft).toEqual({ text: 'Explain this', quote, replyTarget: 'first', submissionId: undefined })
  editor().edit({ text: '' })
  expect(editor().review).toBeDefined()
  editor().edit({ text: 'Recheck' })
  editor().edit({ quote: undefined })
  expect(draft).toMatchObject({ text: 'Recheck', quote: undefined })
  editor().edit({ quote })
  Object.assign(draft, clearedReply)
  expect(draft.quote).toBeUndefined()
})
