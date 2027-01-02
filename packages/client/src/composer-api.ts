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
  RepoFileMentionItem,
} from './composer-shared'

type LiveFileMentionTarget = Extract<FileMentionTarget, { kind: 'live' }>
type RepoFileMentionTarget = Extract<FileMentionTarget, { kind: 'repo' }>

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

const ok = z.literal(true)
const uuid = z.uuid()
const str = z.string()
const nonEmpty = str.check(z.minLength(1))
const posInt = z.int().check(z.positive())
const nonNegInt = z.int().check(z.nonnegative())
const UPLOAD_TIMEOUT_MS = 120_000

const chatFileSchema = z.object({
  id: uuid,
  name: str.check(z.minLength(1), z.maxLength(255)),
  mediaType: str,
  size: posInt,
})

const initAttachmentResult = z.union([
  z.object({ id: uuid, uploadUrl: z.url(), headers: z.record(str, str) }),
  z.object({ id: uuid, chunkSize: posInt }),
])

const partAckResult = z.object({ id: z.optional(uuid), received: z.optional(nonNegInt) })
const deleteAttachmentResult = z.object({ removed: ok })

const mentionSearchType = z.enum(['file', 'thread', 'task', 'pr', 'bot'])
const mentionSearchResult = z.object({
  type: mentionSearchType,
  items: z.array(
    z.object({
      type: mentionSearchType,
      id: nonEmpty,
      title: z.nullable(str),
      detail: z.nullable(str),
      offset: z.optional(nonNegInt),
    }),
  ),
})
const repoFileMentionResult = z.object({
  items: z.array(
    z.object({
      type: z.literal('repo_file'),
      id: nonEmpty,
      repositoryKey: nonEmpty,
      repository: nonEmpty,
      path: nonEmpty,
    }),
  ),
  unavailableReason: z.optional(str),
})

const dictationResult = z.object({ text: str })
const threadCommandsResult = z.object({
  harness: str,
  commands: z.array(commandItem),
  discovering: z.boolean(),
  terminalSlashCommands: z.optional(z.array(str)),
})
const compactThreadResult = z.object({ requested: ok, runId: uuid, continued: z.boolean() })
const btwThreadResult = z.object({ stored: ok, sideThreadId: uuid })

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

function completeAttachment(id: string, idempotencyKey?: string, signal?: AbortSignal): Promise<ChatFile> {
  return rest(chatFileSchema, 'chat/attachments', {
    body: { operation: 'complete', id },
    idempotencyKey: idempotencyKey ? idempotencyKey + ':complete' : undefined,
    signal,
    timeoutMs: UPLOAD_TIMEOUT_MS,
  })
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
    signal: AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(UPLOAD_TIMEOUT_MS)]),
  })
  if (!put.ok) throw new ApiError(put.status, 'unavailable')
  return completeAttachment(id, idempotencyKey, signal)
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
      {
        idempotencyKey: idempotencyKey ? idempotencyKey + ':body' : undefined,
        signal,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      },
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
        timeoutMs: UPLOAD_TIMEOUT_MS,
      },
    )
  }
  return completeAttachment(id, idempotencyKey, signal)
}

const workspacePath = (runId: string, tail: string) =>
  'runs/' + encodeURIComponent(runId) + '/workspace/' + tail

export const composerApi = {
  async workspaceFiles(
    { runId, workspaceId, repoId }: LiveFileMentionTarget,
    query: string,
    signal: AbortSignal,
  ) {
    const params = new URLSearchParams({ workspaceId, repoId, kind: query ? 'search' : 'tree', limit: '30' })
    if (query) params.set('query', query)
    const result = await rest(
      z.object({
        ok,
        identity: z.object({
          runId: z.literal(runId),
          repoId: z.literal(repoId),
          workspaceId: z.literal(workspaceId),
        }),
        entries: z.array(z.object({ kind: z.enum(['file', 'directory']), path: nonEmpty })),
      }),
      workspacePath(runId, 'files?' + params),
      { signal },
    )
    return result.entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path)
  },

  searchRepositoryFiles(
    target: RepoFileMentionTarget,
    query: string,
    signal: AbortSignal,
  ): Promise<{ items: RepoFileMentionItem[]; unavailableReason?: string }> {
    const params = new URLSearchParams({
      workspaceId: target.workspaceId,
      type: 'repo_file',
      q: query,
      limit: '25',
    })
    if (target.threadId) {
      params.set('threadId', target.threadId)
    } else {
      if (target.environmentId) params.set('environmentId', target.environmentId)
      if (target.repositoryKeys?.length) params.set('repositoryKeys', target.repositoryKeys.join(','))
      if (target.repositoryKey) params.set('repositoryKey', target.repositoryKey)
    }
    return rest(repoFileMentionResult, 'mentions?' + params, { signal })
  },

  async createFileMention(
    { runId, workspaceId, repoId }: LiveFileMentionTarget,
    path: string,
    signal?: AbortSignal,
  ) {
    const { mention } = await rest(
      z.object({
        ok,
        mention: z.object({
          id: uuid,
          runId: z.literal(runId),
          repoId: z.literal(repoId),
          files: z.tuple([z.object({ path: z.literal(path) })]),
          omitted: z.literal(0),
        }),
      }),
      workspacePath(runId, 'mentions'),
      {
        body: { action: 'create', workspaceId, repoId, selection: { kind: 'file', path } },
        signal,
      },
    )
    return mention.id
  },

  submitFileMentions(
    { runId, workspaceId, repoId }: LiveFileMentionTarget,
    ids: string[],
    text: string,
    requestId: string,
  ) {
    return rest(
      z.object({ ok, runId: z.literal(runId), continued: z.literal(false), messageId: uuid }),
      workspacePath(runId, 'mentions'),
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
        ...(scope.kind === 'foreman'
          ? {
              scope: { kind: 'bot', id: scope.id },
              foremanDraft: { id: scope.draftId, threadId: scope.threadId },
            }
          : { scope }),
        name: file.name,
        size: file.size,
        mediaType: file.type || 'application/octet-stream',
      },
      idempotencyKey,
      signal,
    })
    try {
      return 'uploadUrl' in init
        ? await uploadDirectGrant(init.id, init.uploadUrl, init.headers, file, idempotencyKey, signal)
        : await uploadChunked(init.id, init.chunkSize, file, idempotencyKey, signal)
    } catch (error) {
      await composerApi.deleteChatAttachment(init.id).catch(() => {
        // boundary-fallback: offline cleanup falls back to draft expiry. Preserve the upload failure.
      })
      throw error
    }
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
