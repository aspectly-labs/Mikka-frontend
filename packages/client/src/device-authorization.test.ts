import { afterEach, expect, it, vi } from 'vitest'
import { coreApi } from './core-api'
import { deviceAuthorization } from './device-authorization'

const account = { user: { id: 'u', email: 'user@example.test' }, session: { id: 's' } }
const device = {
  user_code: 'ABCD-EFGH',
  client_id: 'mikka-daemon',
  status: 'pending',
  device_name: 'build-box',
  device_platform: 'linux',
  device_arch: 'arm64',
  client_version: '0.9.1',
  expires_at: null,
} as const
const fetchApi = vi.fn<typeof fetch>()
const signal = new AbortController().signal

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  fetchApi.mockReset()
})

it('distinguishes manual entry and rejects ambiguous or malformed links before a lookup', async () => {
  vi.stubGlobal('fetch', fetchApi)
  expect(deviceAuthorization.linkCode('')).toBeNull()
  expect(deviceAuthorization.linkCode('?user_code=ABCD-EFGH')).toBe(device.user_code)
  for (const search of [
    '?user_code=',
    '?user_code=x',
    '?user_code=ABCD&user_code=EFGH',
    '?user_code=ABCD&next=https://example.test',
    '?user_code=ABCD%26next',
  ]) {
    expect(deviceAuthorization.linkCode(search)).toBe('')
  }
  expect(await deviceAuthorization.review(account, 'x', signal)).toBeNull()
  expect(fetchApi).not.toHaveBeenCalled()
})

it('does not bind the code to a replacement session before preview', async () => {
  vi.stubGlobal('fetch', fetchApi)
  vi.spyOn(coreApi, 'handoffSession').mockResolvedValue({ ...account, session: { id: 'switched' } })
  await expect(deviceAuthorization.review(account, device.user_code, signal)).rejects.toMatchObject({
    status: 403,
  })
  expect(fetchApi).not.toHaveBeenCalled()
})

it('only reviews a matching pending grant owned by the browser account', async () => {
  vi.stubGlobal('fetch', fetchApi)
  vi.spyOn(coreApi, 'handoffSession').mockResolvedValue(account)
  for (const grant of [
    { user_code: device.user_code, status: 'pending' },
    { ...device, status: 'approved' },
    { ...device, status: 'denied' },
    { ...device, client_id: 'other' },
    { ...device, user_code: 'DIFFERENT' },
    { ...device, expires_at: new Date(0).toISOString() },
  ]) {
    fetchApi.mockResolvedValueOnce(Response.json(grant))
    expect(await deviceAuthorization.review(account, device.user_code, signal)).toBeNull()
  }
  expect(fetchApi.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it.each(['approve', 'deny'] as const)('rechecks the account and exact session before %s', async (action) => {
  vi.stubGlobal('fetch', fetchApi)
  const session = vi.spyOn(coreApi, 'handoffSession')
  for (const current of [
    null,
    { ...account, user: { ...account.user, id: 'another' } },
    { ...account, session: { id: 'changed' } },
  ]) {
    session.mockResolvedValueOnce(current)
    await expect(deviceAuthorization.decide(account, device, action, true, 'key')).rejects.toMatchObject({
      status: 403,
    })
  }
  expect(fetchApi).not.toHaveBeenCalled()
})

it('requires confirmation to approve even when the server would accept the code', async () => {
  vi.stubGlobal('fetch', fetchApi)
  vi.spyOn(coreApi, 'handoffSession').mockResolvedValue(account)
  await expect(deviceAuthorization.decide(account, device, 'approve', false, 'key')).rejects.toMatchObject({
    status: 400,
  })
  expect(fetchApi).not.toHaveBeenCalled()
})

it.each(['approve', 'deny'] as const)('sends only the reviewed code for an explicit %s', async (action) => {
  vi.stubGlobal('fetch', fetchApi)
  vi.spyOn(coreApi, 'handoffSession').mockResolvedValue(account)
  fetchApi
    .mockResolvedValueOnce(Response.json(device))
    .mockResolvedValueOnce(Response.json({ success: true }))
  const review = await deviceAuthorization.review(account, device.user_code, signal)
  expect(review).toEqual(device)
  expect(fetchApi).toHaveBeenCalledTimes(1)
  expect(fetchApi).toHaveBeenCalledWith(
    '/mikka/api/auth/device?user_code=ABCD-EFGH',
    expect.objectContaining({ method: 'GET', credentials: 'same-origin' }),
  )
  if (!review) throw new Error('missing review')
  await deviceAuthorization.decide(account, review, action, action === 'approve', 'key')
  expect(fetchApi).toHaveBeenLastCalledWith(
    '/mikka/api/auth/device/' + action,
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      body: JSON.stringify({ userCode: device.user_code }),
    }),
  )
})
