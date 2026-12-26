import * as z from 'zod/mini'
import { rest } from './transport'

export function recoverPassword(input: { email: string } | { token: string; newPassword: string }) {
  return 'email' in input
    ? rest(
        z.object({ status: z.literal(true), delivery: z.literal('unconfirmed') }),
        'auth/request-password-reset',
        { body: input },
      )
    : rest(z.object({ status: z.literal(true) }), 'auth/reset-password', { body: input })
}
