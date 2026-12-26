import * as z from 'zod/mini'
import { coreApi } from './core-api'
import { ApiError } from './error'
import { rest } from './transport'

const text = z.string().check(z.minLength(1))
const authorization = z.object({
  client_id: text,
  redirect_uri: z.url(),
  response_type: z.literal('code'),
  scope: text,
  sig: text,
  exp: text,
})
const client = z.object({ client_id: text, client_name: z.optional(z.string()) })
const redirect = z.object({ redirect: z.literal(true), url: z.url() })

export async function oauthConsent(
  account: NonNullable<Awaited<ReturnType<typeof coreApi.handoffSession>>>,
  search: string,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams(search)
  const input = authorization.parse(Object.fromEntries(query))
  const scopes = input.scope.split(' ').filter(Boolean)
  const callback = new URL(input.redirect_uri)
  const loopback =
    callback.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(callback.hostname)
  if (
    !(Number(input.exp) * 1000 > Date.now()) ||
    [...query.keys()].some((name) => name !== 'resource' && query.getAll(name).length > 1) ||
    !scopes.length ||
    scopes.some((scope) => scope !== 'mikka' && scope !== 'offline_access') ||
    (callback.protocol !== 'https:' && !loopback) ||
    callback.username ||
    callback.password ||
    callback.hash
  )
    throw new ApiError(400, 'invalid_request')

  const app = await rest(
    client,
    'auth/oauth2/public-client?client_id=' + encodeURIComponent(input.client_id),
    { signal },
  )
  if (app.client_id !== input.client_id) throw new ApiError(400, 'invalid_client')

  return {
    name: app.client_name || app.client_id,
    destination: callback.origin,
    scopes,
    async decide(accept: boolean) {
      const current = await coreApi.handoffSession()
      if (current?.user.id !== account.user.id || current.session.id !== account.session.id)
        throw new ApiError(401)
      // Better Auth verifies the signed query on submission. Never navigate to the input URI.
      const response = await rest(redirect, 'auth/oauth2/consent', {
        body: { accept, oauth_query: query.toString() },
      })
      const target = new URL(response.url)
      const result = target.searchParams
      const original = new URLSearchParams(result)
      for (const key of ['code', 'state', 'iss', 'error', 'error_description']) original.delete(key)
      if (
        original.toString() !== callback.searchParams.toString() ||
        target.origin !== callback.origin ||
        target.pathname !== callback.pathname ||
        target.username ||
        target.password ||
        target.hash ||
        result.get('state') !== query.get('state') ||
        (accept
          ? !result.get('code') || result.has('error')
          : result.get('error') !== 'access_denied' || result.has('code'))
      )
        throw new ApiError(400, 'invalid_redirect')
      return target.href
    },
  }
}
