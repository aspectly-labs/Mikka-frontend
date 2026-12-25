import * as z from 'zod/mini'
import { ApiError } from './error'
import { envelope } from './contracts'

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

export type RestOptions = {
  method?: HttpMethod
  body?: unknown
  signal?: AbortSignal
  idempotencyKey?: string
  timeoutMs?: number
}

async function requestWithMeta(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
  method?: HttpMethod,
  timeoutMs = 30000,
) {
  const httpMethod: HttpMethod = method ?? (body === undefined ? 'GET' : 'POST')
  const mutating = httpMethod !== 'GET'
  const headers: Record<string, string> = {
    'X-Mikka-Rpc': '1',
    'X-Mikka-Api-Version': '1',
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
  else if (mutating && path !== 'rpc') headers['Idempotency-Key'] = crypto.randomUUID()
  const response = await fetch('/mikka/api/' + path, {
    method: httpMethod,
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(timeoutMs)]),
  })
  const headerRequestId = response.headers?.get('x-request-id') ?? ''
  if (!response.ok) {
    const failure = await response.json().catch(() => null) // boundary-fallback: non-JSON HTTP error body
    const code =
      typeof failure?.error?.code === 'string'
        ? failure.error.code
        : typeof failure?.code === 'string'
          ? failure.code
          : typeof failure?.error === 'string'
            ? failure.error
            : ''
    const bodyRequestId =
      typeof failure?.error?.requestId === 'string'
        ? failure.error.requestId
        : typeof failure?.requestId === 'string'
          ? failure.requestId
          : ''
    throw new ApiError(response.status, code, headerRequestId || bodyRequestId)
  }
  if (noContent) {
    if (response.status !== 204) throw new ApiError(502, '', headerRequestId)
    return { data: undefined as unknown, requestId: headerRequestId }
  }
  const data = JSON.parse(await response.text(), (_, value) =>
    value?.$mikka === 'undefined' ? undefined : value,
  ) as unknown
  return { data, requestId: headerRequestId }
}

export async function request(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  noContent = false,
  idempotencyKey?: string,
  method?: HttpMethod,
) {
  return (await requestWithMeta(path, body, signal, noContent, idempotencyKey, method)).data
}

export async function rest<T>(schema: z.ZodMiniType<T>, path: string, options?: RestOptions) {
  const { data, requestId } = await requestWithMeta(
    path,
    options?.body,
    options?.signal,
    false,
    options?.idempotencyKey,
    options?.method,
    options?.timeoutMs,
  )
  const failed = z
    .object({
      ok: z.literal(false),
      code: z.optional(z.string()),
      error: z.optional(z.string()),
    })
    .safeParse(data)
  if (failed.success) throw new ApiError(400, failed.data.code ?? failed.data.error ?? '', requestId)
  return schema.parse(data)
}

export async function restOrNull<T>(
  schema: z.ZodMiniType<T>,
  path: string,
  nullStatuses: readonly number[],
  options?: RestOptions,
): Promise<T | null> {
  try {
    return await rest(schema, path, options)
  } catch (error) {
    if (error instanceof ApiError && nullStatuses.includes(error.status)) return null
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
  const { data, requestId } = await requestWithMeta(
    'rpc',
    { version: 1, action, args },
    signal,
    false,
    idempotencyKey,
    undefined,
    timeoutMs,
  )
  const { result } = envelope.parse(data)
  const failure = z
    .object({
      code: z.optional(z.string()),
      error: z.union([z.string(), z.object({ code: z.string(), requestId: z.optional(z.string()) })]),
    })
    .safeParse(result)
  if (failure.success) {
    const err = failure.data.error
    const code = failure.data.code || (typeof err === 'string' ? err : err.code)
    const serverMessage = failure.data.code && typeof err === 'string' && err !== code ? err : ''
    const rid = (typeof err === 'string' ? '' : (err.requestId ?? '')) || requestId
    if (code === 'authRequired') throw new ApiError(401, code, rid, serverMessage)
    if (['botNotFound', 'workspaceAccessDenied'].includes(code))
      throw new ApiError(403, code, rid, serverMessage)
    if (code === 'update_required' || code === 'hosted_api_upgrade_required')
      throw new ApiError(426, code, rid, serverMessage)
    throw new ApiError(400, code, rid, serverMessage)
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
