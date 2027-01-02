import { afterEach, expect, it, vi } from 'vitest'
import { readPosition, savePosition } from './readingPosition'

afterEach(() => vi.unstubAllGlobals())

it('ignores malformed bookmarks and unavailable tab storage', () => {
  for (const raw of ['{', '[1,"a"]', '["a",1e400]']) {
    vi.stubGlobal('sessionStorage', { getItem: () => raw })
    expect(readPosition('thread')).toBeUndefined()
  }
  vi.stubGlobal('sessionStorage', undefined)
  expect(readPosition('thread')).toBeUndefined()
  expect(() => savePosition('thread', ['a', -12])).not.toThrow()
})
