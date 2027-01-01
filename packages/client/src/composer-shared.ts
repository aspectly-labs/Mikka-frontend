export const CHAT_FILE_MAX_COUNT = 10
export const CHAT_IMAGE_MAX_BYTES = 20 * 1024 * 1024
export const CHAT_FILE_BUFFERED_MAX_BYTES = 25 * 1024 * 1024
export const MAX_DICTATION_AUDIO_BYTES = 10 * 1024 * 1024

export type ChatFileScope = { kind: 'bot' | 'group' | 'thread'; id: string }

export type ChatFile = {
  id: string
  name: string
  mediaType: string
  size: number
}

export type MentionSearchType = 'file' | 'thread' | 'task' | 'pr' | 'bot'
export type StructuredMentionKind = MentionSearchType

export type FileMentionTarget = { runId: string; repoId: string; workspaceId: string }

export type StructuredMention = {
  fileTarget?: FileMentionTarget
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
