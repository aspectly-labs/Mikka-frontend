import { afterEach, expect, it, vi } from 'vitest'
import { recoverPassword } from './password-recovery'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('requests a reset without a caller-controlled redirect and preserves the non-disclosing response', async () => {
  const result = { status: true, delivery: 'unconfirmed' }
  const post = vi.fn().mockResolvedValue(Response.json(result, { status: 202 }))
  vi.stubGlobal('fetch', post)
  const email = 'someone@example.test'
  expect(await recoverPassword({ email })).toEqual(result)
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/mikka/api/auth/request-password-reset',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ email }),
    }),
  )
})

it('posts the token and exact password only in the reset body', async () => {
  const post = vi.fn().mockResolvedValue(Response.json({ status: true }))
  vi.stubGlobal('fetch', post)
  const input = { token: 'sample', newPassword: ' preserve spaces ' }
  expect(await recoverPassword(input)).toEqual({ status: true })
  expect(post).toHaveBeenCalledExactlyOnceWith(
    '/mikka/api/auth/reset-password',
    expect.objectContaining({ method: 'POST', body: JSON.stringify(input) }),
  )
})

it.each([
  [400, 'INVALID_TOKEN'],
  [429, 'TOO_MANY_REQUESTS'],
  [503, 'AUTH_EMAIL_DELIVERY_UNAVAILABLE'],
] as const)('distinguishes HTTP %i without retrying', async (status, code) => {
  const post = vi.fn().mockResolvedValue(Response.json({ code }, { status }))
  vi.stubGlobal('fetch', post)
  await expect(recoverPassword({ token: 'sample', newPassword: 'a new password' })).rejects.toMatchObject({
    status,
    code,
  })
  expect(post).toHaveBeenCalledOnce()
})
