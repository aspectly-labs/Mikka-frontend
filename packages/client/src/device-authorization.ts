import * as z from 'zod/mini'
import { coreApi } from './core-api'
import { ApiError } from './error'
import { request, rest } from './transport'

const pending = z.object({
  client_id: z.literal('mikka-daemon'),
  user_code: z.string(),
  status: z.literal('pending'),
  device_name: z.nullable(z.string()),
  device_platform: z.nullable(z.string()),
  device_arch: z.nullable(z.string()),
  client_version: z.nullable(z.string()),
  expires_at: z.nullable(z.iso.datetime()),
})

type Account = NonNullable<Awaited<ReturnType<typeof coreApi.handoffSession>>>
type Review = z.infer<typeof pending>
const valid = (code: string) => /^[A-Z0-9-]{4,32}$/.test(code)
const expired = (review: Review) => review.expires_at !== null && Date.parse(review.expires_at) <= Date.now()

// Even a review can bind an unclaimed code to the current browser account.
async function verifySession(account: Account, signal?: AbortSignal) {
  const current = await coreApi.handoffSession(signal)
  if (current?.user.id !== account.user.id || current.session.id !== account.session.id)
    throw new ApiError(403)
}

export const deviceAuthorization = {
  linkCode(search: string) {
    if (!search) return null
    const params = new URLSearchParams(search)
    const code = params.get('user_code')
    return params.size === 1 && code && valid(code) ? code : ''
  },

  async review(account: Account, code: string, signal: AbortSignal) {
    if (!valid(code)) return null
    await verifySession(account, signal)
    const { data } = await request('auth/device?user_code=' + encodeURIComponent(code), { signal })
    // Better Auth withholds the client and device details from other accounts.
    const result = pending.safeParse(data)
    if (!result.success || result.data.user_code !== code || expired(result.data)) return null
    return result.data
  },

  async decide(
    account: Account,
    review: Review,
    decision: 'approve' | 'deny',
    confirmed: boolean,
    idempotencyKey: string,
  ) {
    if (decision === 'approve' && !confirmed) throw new ApiError(400)
    await verifySession(account)
    if (expired(review)) throw new ApiError(400)
    await rest(
      z.object({ success: z.literal(true) }),
      decision === 'approve' ? 'auth/device/approve' : 'auth/device/deny',
      {
        body: { userCode: review.user_code },
        idempotencyKey,
      },
    )
  },
}
