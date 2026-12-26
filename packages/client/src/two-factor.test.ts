import { afterEach, expect, it, vi } from 'vitest'
import { api } from './index'

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each([
  ['totp', '001234'],
  ['backup-code', 'ABcde-12345'],
] as const)('submits %s once and returns only the verified identity', async (method, code) => {
  const post = vi.fn().mockResolvedValue(Response.json({ token: 'unused', user: { id: 'member' } }))
  vi.stubGlobal('fetch', post)
  expect(await api.verifyTwoFactor(method, code)).toBe('member')
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/mikka/api/auth/two-factor/verify-' + method,
    expect.objectContaining({ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ code }) }),
  )
})

it.each([
  ['totp', 'INVALID_CODE'],
  ['backup-code', 'INVALID_BACKUP_CODE'],
  ['totp', 'INVALID_TWO_FACTOR_COOKIE'],
] as const)('keeps %s rejection separate from an active account', async (method, code) => {
  const post = vi.fn().mockResolvedValue(Response.json({ code }, { status: 401 }))
  vi.stubGlobal('fetch', post)
  await expect(api.verifyTwoFactor(method, 'invalid')).rejects.toMatchObject({ status: 400, code })
  expect(post).toHaveBeenCalledOnce()
})
