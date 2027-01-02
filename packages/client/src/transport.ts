import * as z from 'zod/mini'
import { desktop, isDesktop } from './desktop'
import { ApiError, billingRefusalCode } from './error'
import { webTransport } from './servers'
import { envelope } from './contracts'

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

type RestOptions = {
  method?: HttpMethod
  body?: unknown
  rawBody?: { body: Blob | Uint8Array; contentType: string }
  signal?: AbortSignal
  idempotencyKey?: string
  timeoutMs?: number
  turnstileToken?: string
  redirect?: 'error'
}

function fetchApi(
  path: string,
  { body, rawBody, signal, idempotencyKey, method, turnstileToken, redirect, timeoutMs = 30000 }: RestOptions,
) {
  const httpMethod: HttpMethod = method ?? (body === undefined && !rawBody ? 'GET' : 'POST')
  const mutating = httpMethod !== 'GET'
  const native = desktop()
  const headers: Record<string, string> = { 'X-Mikka-Api-Version': '1' }
  if (!native) headers['X-Mikka-Rpc'] = '1'
  if (rawBody) headers['Content-Type'] = rawBody.contentType
  else if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (turnstileToken) headers['x-turnstile-token'] = turnstileToken
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  else if (mutating && path !== 'rpc') headers['Idempotency-Key'] = crypto.randomUUID()
  const endpoint = native && path === 'rpc' ? 'desktop/rpc' : path
  const payload = rawBody
    ? rawBody.body instanceof Uint8Array
      ? new Blob([rawBody.body as BlobPart], { type: rawBody.contentType })
      : rawBody.body
    : body === undefined
      ? undefined
      : JSON.stringify(body)
  return fetch('/mikka/api/' + endpoint, {
    method: httpMethod,
    credentials: native ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect,
    headers,
    body: payload,
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]),
  })
}

const contractSource = z.object({ error: z.object({ sourceCode: z.string() }) })
const modelRefusal = z.object({ params: z.object({ reason: z.string() }) })

function billingSource(code: string, body: unknown) {
  const source = contractSource.safeParse(body).data?.error.sourceCode
  const reason =
    code === 'threadModelUnavailable' ? modelRefusal.safeParse(body).data?.params.reason : undefined
  return billingRefusalCode(source ?? reason)
}

export async function readFailure(response: Response) {
  const failure = await response.json().catch(() => null) // boundary-fallback: non-JSON HTTP error body
  const code =
    typeof failure?.error?.code === 'string'
      ? failure.error.code
      : typeof failure?.code === 'string'
        ? failure.code
        : typeof failure?.error === 'string'
          ? failure.error
          : ''
  const detail = typeof failure?.error?.detail === 'string' ? failure.error.detail : ''
  const bodyRequestId =
    typeof failure?.error?.requestId === 'string'
      ? failure.error.requestId
      : typeof failure?.requestId === 'string'
        ? failure.requestId
        : ''
  return {
    failure,
    error: new ApiError(
      response.status,
      code,
      response.headers?.get('x-request-id') || bodyRequestId,
      '',
      isDesktop() && response.headers.get('x-mikka-session-active') === '1',
      billingSource(code, failure),
      detail,
    ),
  }
}

async function readResponse<T>(path: string, options: RestOptions, read: (response: Response) => Promise<T>) {
  const response = await fetchApi(path, options)
  const result = response.ok
    ? {
        body: await read(response),
        status: response.status,
        requestId: response.headers?.get('x-request-id') ?? '',
      }
    : await readFailure(response)
  // A server or workspace switch can race the body, including an error body.
  const current = webTransport()
  if (
    current &&
    !path.startsWith('auth/') &&
    path !== 'version' &&
    path !== 'desktop/config' &&
    !current(response)
  )
    throw new ApiError(409, 'web_connection_session_changed')
  return result
}

const imageType = z.enum(['image/png', 'image/jpeg', 'image/webp'])

export async function requestImage(path: string, signal: AbortSignal) {
  const result = await readResponse(path, { signal, redirect: 'error' }, (response) => response.blob())
  if ('error' in result) throw result.error
  if (!imageType.safeParse(result.body.type).success) throw new ApiError(502, '', result.requestId)
  return result.body
}

export async function readApi(path: string, options: RestOptions & { noContent?: boolean }) {
  const result = await readResponse(path, options, async (response) =>
    options.noContent ? null : response.text(),
  )
  if ('error' in result) return result
  const { body: text, status, requestId } = result
  if (options.noContent && status !== 204) throw new ApiError(502, '', requestId)
  const data: unknown =
    text === null
      ? undefined
      : JSON.parse(text, (_, value) => (value?.$mikka === 'undefined' ? undefined : value))
  return { data, requestId }
}

export async function request(path: string, options: RestOptions & { noContent?: boolean } = {}) {
  const result = await readApi(path, options)
  if ('error' in result) throw result.error
  return result
}

const restFailure = z.object({
  ok: z.literal(false),
  code: z.optional(z.string()),
  error: z.optional(z.string()),
})
const rpcFailure = z.object({
  code: z.optional(z.string()),
  error: z.union([z.string(), z.object({ code: z.string(), requestId: z.optional(z.string()) })]),
})

export async function rest<T>(schema: { parse(data: unknown): T }, path: string, options?: RestOptions) {
  const { data, requestId } = await request(path, options)
  const failed = restFailure.safeParse(data)
  if (failed.success) {
    const code = failed.data.code ?? failed.data.error ?? ''
    throw new ApiError(400, code, requestId, '', false, billingSource(code, data))
  }
  return schema.parse(data)
}

export function postBinary<T>(
  schema: { parse(data: unknown): T },
  path: string,
  body: Blob | Uint8Array,
  contentType: string,
  options: { signal?: AbortSignal; idempotencyKey?: string; timeoutMs?: number } = {},
) {
  return rest(schema, path, {
    method: 'POST',
    rawBody: { body, contentType },
    signal: options.signal,
    idempotencyKey: options.idempotencyKey,
    timeoutMs: options.timeoutMs ?? 60000,
  })
}

export async function restOrNull<T>(
  schema: z.ZodMiniType<T>,
  path: string,
  options?: RestOptions,
): Promise<T | null> {
  try {
    return await rest(schema, path, options)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export async function rpc<T>(
  schema: z.ZodMiniType<T>,
  action: string,
  args: unknown[],
  signal?: AbortSignal,
  idempotencyKey?: string,
  timeoutMs?: number,
) {
  const { data, requestId } = await request('rpc', {
    body: { version: 1, action, args },
    signal,
    idempotencyKey,
    timeoutMs,
  })
  const { result } = envelope.parse(data)
  const failure = rpcFailure.safeParse(result)
  if (failure.success) {
    const err = failure.data.error
    const code = failure.data.code || (typeof err === 'string' ? err : err.code)
    const serverMessage = failure.data.code && typeof err === 'string' && err !== code ? err : ''
    const rid = (typeof err === 'string' ? '' : (err.requestId ?? '')) || requestId
    let status = 400
    if (code === 'authRequired') status = 401
    else if (code === 'botNotFound' || code === 'workspaceAccessDenied') status = 403
    else if (code === 'update_required' || code === 'hosted_api_upgrade_required') status = 426
    throw new ApiError(status, code, rid, serverMessage, false, billingSource(code, result))
  }
  return schema.parse(result)
}

export function mutateRpc<T>(
  schema: z.ZodMiniType<T>,
  action: string,
  args: unknown[],
  idempotencyKey?: string,
  signal?: AbortSignal,
  timeoutMs?: number,
) {
  return rpc(schema, action, args, signal, idempotencyKey || crypto.randomUUID(), timeoutMs)
}
