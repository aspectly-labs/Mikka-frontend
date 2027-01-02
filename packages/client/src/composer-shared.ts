export const CHAT_FILE_MAX_COUNT = 10
export const CHAT_IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const CHAT_FILE_BUFFERED_MAX_BYTES = 25 * 1024 * 1024
export const MAX_DICTATION_AUDIO_BYTES = 10 * 1024 * 1024

export type ChatFileScope =
  | { kind: 'bot' | 'group' | 'thread'; id: string }
  | { kind: 'foreman'; id: string; threadId?: string; draftId: string }

export type ChatFile = {
  id: string
  name: string
  mediaType: string
  size: number
}

export type MentionSearchType = 'file' | 'thread' | 'task' | 'pr' | 'bot'
export type StructuredMentionKind = MentionSearchType

export type ReferencedFile = {
  repositoryKey: string
  path: string
}

export type RepoFileMentionItem = {
  type: 'repo_file'
  id: string
  repositoryKey: string
  repository: string
  path: string
}

export type FileMentionTarget =
  | { kind: 'live'; runId: string; repoId: string; workspaceId: string }
  | {
      kind: 'repo'
      workspaceId: string
      threadId?: string
      environmentId?: string
      repositoryKeys?: string[]
      repositoryKey?: string
    }

export type StructuredMention = {
  fileTarget?: FileMentionTarget
  kind: StructuredMentionKind
  id: string
  label: string
  repositoryKey?: string
  path?: string
  start: number
  end: number
}

export type MentionSearchItem = {
  type: MentionSearchType
  id: string
  title: string | null
  detail: string | null
  offset?: number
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

// Only a reference emitted by the composer may turn into a download link.
export function personMessageFiles(message: string) {
  const files: { name: string; href: string }[] = []
  let text = message
  while (files.length < CHAT_FILE_MAX_COUNT) {
    const match =
      /^\[mikka-file:([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}):([^\]\r\n]{1,2048})\](?:\n|$)/i.exec(text)
    if (!match) break
    let name: string
    try {
      name = decodeURIComponent(match[2])
      if (name.length > 255 || encodeURIComponent(name) !== match[2]) break
    } catch {
      // boundary-fallback: a malformed marker remains literal message text.
      break
    }
    files.push({ name, href: `/mikka/api/chat/attachments/${match[1]}?download` })
    text = text.slice(match[0].length)
  }
  return { files, text: files.length ? text.replace(/^\n/, '') : text }
}
