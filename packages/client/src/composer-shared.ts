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

export type StructuredMention = {
  kind: StructuredMentionKind
  id: string
  label: string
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
