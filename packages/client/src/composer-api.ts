import * as z from 'zod/mini'
import { commandItem } from './contracts'
import { isDesktop } from './desktop'
import { ApiError } from './error'
import { mutateRpc, postBinary, rest, rpc } from './transport'
import type {
  ChatFile,
  ChatFileScope,
  FileMentionTarget,
  MentionSearchItem,
  MentionSearchType,
  StructuredMention,
} from './composer-shared'

const CHAT_RASTER_IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export function isChatRasterImageMediaType(mediaType: string): boolean {
  return CHAT_RASTER_IMAGE_MEDIA_TYPES.has(mediaType.toLowerCase())
}

export function supportedChatFile(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed || name.length > 255 || trimmed === '.' || trimmed === '..') return false
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i)
    if (code < 32 || code === 127 || code === 47 || code === 92) return false
  }
  return true
}

export function chatFileReference(file: Pick<ChatFile, 'id' | 'name'>): string {
  return `[mikka-file:${file.id}:${encodeURIComponent(file.name)}]`
}

export function withChatFiles(text: string, files: readonly Pick<ChatFile, 'id' | 'name'>[]): string {
  if (!files.length) return text
  const refs = files.map(chatFileReference).join('\n')
  return text ? `${refs}\n\n${text}` : refs
}

export function formatTextWithMentions(text: string, mentions: readonly StructuredMention[]): string {
  if (!mentions.length) return text
  const valid = [...mentions]
    .filter((item) => text.slice(item.start, item.end) === '@' + item.label)
    .sort((a, b) => b.start - a.start)
  let output = text
  for (const item of valid) {
    if (item.kind === 'task') {
      output = output.slice(0, item.start) + `[[issue:${item.id}]]` + output.slice(item.end)
    } else if (item.kind === 'thread') {
      output = output.slice(0, item.start) + `[[run:${item.id}]]` + output.slice(item.end)
    } else if (item.kind === 'bot') {
      output = output.slice(0, item.start) + `[[bot:${item.id}]]` + output.slice(item.end)
    } else if (item.kind === 'pr') {
      output = output.slice(0, item.start) + item.id + output.slice(item.end)
    }
  }
  return output
}

const chatFileSchema = z.object({
  id: z.uuid(),
  name: z.string().check(z.minLength(1), z.maxLength(255)),
  mediaType: z.string(),
  size: z.int().check(z.positive()),
})

const initAttachmentResult = z.union([
  z.object({
    id: z.uuid(),
    uploadUrl: z.url(),
    headers: z.record(z.string(), z.string()),
  }),
  z.object({
    id: z.uuid(),
    chunkSize: z.int().check(z.positive()),
  }),
])

const partAckResult = z.object({
  id: z.optional(z.uuid()),
  received: z.optional(z.int().check(z.nonnegative())),
})

const deleteAttachmentResult = z.object({ removed: z.literal(true) })

const mentionSearchType = z.enum(['file', 'thread', 'task', 'pr', 'bot'])
const mentionSearchResult = z.object({
  type: mentionSearchType,
  items: z.array(
    z.object({
      type: mentionSearchType,
      id: z.string().check(z.minLength(1)),
      title: z.nullable(z.string()),
      detail: z.nullable(z.string()),
      offset: z.optional(z.int().check(z.nonnegative())),
    }),
  ),
})

const dictationResult = z.object({ text: z.string() })

const threadCommandsResult = z.object({
  harness: z.string(),
  commands: z.array(commandItem),
  discovering: z.boolean(),
  terminalSlashCommands: z.optional(z.array(z.string())),
})

const compactThreadResult = z.object({
  requested: z.literal(true),
  runId: z.uuid(),
  continued: z.boolean(),
})

const btwThreadResult = z.object({
  stored: z.literal(true),
  sideThreadId: z.uuid(),
})

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function isSafeDirectUploadUrl(raw: string): boolean {
  const parsed = URL.parse(raw)
  if (!parsed || parsed.username || parsed.password) return false
  if (parsed.protocol === 'https:') return true
  return (
    parsed.protocol === 'http:' &&
    isLoopbackHost(parsed.hostname) &&
    typeof window !== 'undefined' &&
    window.location?.protocol === 'http:' &&
    isLoopbackHost(window.location.hostname)
  )
}

function filterDirectUploadHeaders(headers: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase()
    if (
      lower === 'content-type' ||
      lower === 'content-md5' ||
      lower === 'content-disposition' ||
      lower.startsWith('x-amz-')
    ) {
      safe[key] = value
    }
  }
  return safe
}

function normalizeAudioMediaType(raw: string): string {
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? ''
  return base.startsWith('audio/') ? base : 'audio/webm'
}

async function uploadDirectGrant(
  id: string,
  uploadUrl: string,
  headers: Record<string, string>,
  file: File,
  idempotencyKey?: string,
  signal?: AbortSignal,
): Promise<ChatFile> {
  if (!isSafeDirectUploadUrl(uploadUrl)) throw new ApiError(502, 'invalid_upload_url')
  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: filterDirectUploadHeaders(headers),
    body: file,
    credentials: 'omit',
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(120_000)]),
  })
  if (!put.ok) throw new ApiError(put.status, 'unavailable')
  return rest(chatFileSchema, 'chat/attachments', {
    body: { operation: 'complete', id },
    idempotencyKey: idempotencyKey ? idempotencyKey + ':complete' : undefined,
    signal,
    timeoutMs: 120_000,
  })
}

async function uploadChunked(
  id: string,
  chunkSize: number,
  file: File,
  idempotencyKey?: string,
  signal?: AbortSignal,
): Promise<ChatFile> {
  if (file.size <= chunkSize) {
    return postBinary(
      chatFileSchema,
      'chat/attachments?' + new URLSearchParams({ id }),
      file,
      'application/octet-stream',
      { idempotencyKey: idempotencyKey ? idempotencyKey + ':body' : undefined, signal, timeoutMs: 120_000 },
    )
  }
  const totalParts = Math.ceil(file.size / chunkSize)
  for (let part = 0; part < totalParts; part++) {
    const start = part * chunkSize
    const slice = file.slice(start, Math.min(file.size, start + chunkSize))
    await postBinary(
      partAckResult,
      'chat/attachments?' + new URLSearchParams({ id, part: String(part) }),
      slice,
      'application/octet-stream',
      {
        idempotencyKey: idempotencyKey ? `${idempotencyKey}:part:${part}` : undefined,
        signal,
        timeoutMs: 120_000,
      },
    )
  }
  return rest(chatFileSchema, 'chat/attachments', {
    body: { operation: 'complete', id },
    idempotencyKey: idempotencyKey ? idempotencyKey + ':complete' : undefined,
    signal,
    timeoutMs: 120_000,
  })
}

export const composerApi = {
  async workspaceFiles(
    { runId, workspaceId, repoId }: FileMentionTarget,
    query: string,
    signal: AbortSignal,
  ) {
    const params = new URLSearchParams({ workspaceId, repoId, kind: query ? 'search' : 'tree', limit: '30' })
    if (query) params.set('query', query)
    const result = await rest(
      z.object({
        ok: z.literal(true),
        identity: z.object({
          runId: z.literal(runId),
          repoId: z.literal(repoId),
          workspaceId: z.literal(workspaceId),
        }),
        entries: z.array(
          z.object({ kind: z.enum(['file', 'directory']), path: z.string().check(z.minLength(1)) }),
        ),
      }),
      'runs/' + encodeURIComponent(runId) + '/workspace/files?' + params,
      { signal },
    )
    return result.entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path)
  },

  async createFileMention({ runId, workspaceId, repoId }: FileMentionTarget, path: string) {
    const { mention } = await rest(
      z.object({
        ok: z.literal(true),
        mention: z.object({
          id: z.uuid(),
          runId: z.literal(runId),
          repoId: z.literal(repoId),
          files: z.tuple([z.object({ path: z.literal(path) })]),
          omitted: z.literal(0),
        }),
      }),
      'runs/' + encodeURIComponent(runId) + '/workspace/mentions',
      {
        body: { action: 'create', workspaceId, repoId, selection: { kind: 'file', path } },
      },
    )
    return mention.id
  },

  submitFileMentions(
    { runId, workspaceId, repoId }: FileMentionTarget,
    ids: string[],
    text: string,
    requestId: string,
  ) {
    return rest(
      z.object({
        ok: z.literal(true),
        runId: z.literal(runId),
        continued: z.literal(false),
        messageId: z.uuid(),
      }),
      'runs/' + encodeURIComponent(runId) + '/workspace/mentions',
      {
        body: { action: 'submit', delivery: 'steer', workspaceId, repoId, ids, text, requestId },
        idempotencyKey: requestId,
      },
    )
  },

  searchMentions: (
    workspaceId: string,
    type: MentionSearchType,
    q: string,
    signal?: AbortSignal,
  ): Promise<{ type: MentionSearchType; items: MentionSearchItem[] }> =>
    rest(mentionSearchResult, 'mentions?' + new URLSearchParams({ workspaceId, type, q }), { signal }),

  async uploadChatAttachment(
    scope: ChatFileScope,
    file: File,
    idempotencyKey?: string,
    signal?: AbortSignal,
  ): Promise<ChatFile> {
    const initPath = isDesktop() ? 'chat/attachments' : 'chat/attachments?transport=direct'
    const init = await rest(initAttachmentResult, initPath, {
      body: {
        operation: 'init',
        scope,
        name: file.name,
        size: file.size,
        mediaType: file.type || 'application/octet-stream',
      },
      idempotencyKey,
      signal,
    })
    if ('uploadUrl' in init) {
      return uploadDirectGrant(init.id, init.uploadUrl, init.headers, file, idempotencyKey, signal)
    }
    return uploadChunked(init.id, init.chunkSize, file, idempotencyKey, signal)
  },

  deleteChatAttachment: (id: string, idempotencyKey?: string, signal?: AbortSignal) =>
    rest(deleteAttachmentResult, 'chat/attachments/' + encodeURIComponent(id), {
      method: 'DELETE',
      idempotencyKey,
      signal,
    }),

  transcribeDictation: (audio: Blob, idempotencyKey?: string, signal?: AbortSignal) =>
    postBinary(dictationResult, 'tasks/dictation', audio, normalizeAudioMediaType(audio.type), {
      idempotencyKey,
      signal,
      timeoutMs: 120_000,
    }),

  threadCommands: (issueId: string | null, runId: string, signal?: AbortSignal) =>
    rpc(threadCommandsResult, 'agents.getThreadCommands', [{ issueId, runId }], signal),

  compactThread: (issueId: string | null, runId: string, instructions?: string, idempotencyKey?: string) =>
    mutateRpc(
      compactThreadResult,
      'agents.compactThread',
      [
        {
          issueId,
          runId,
          ...(instructions?.trim() ? { instructions: instructions.trim().slice(0, 4000) } : {}),
        },
      ],
      idempotencyKey,
    ),

  btwThreadMessage: (issueId: string | null, runId: string, text: string, idempotencyKey?: string) =>
    mutateRpc(btwThreadResult, 'agents.btwIssueThreadMessage', [{ issueId, runId, text }], idempotencyKey),
}
