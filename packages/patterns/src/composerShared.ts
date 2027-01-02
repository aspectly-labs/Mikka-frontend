import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { ApiError, formatTextWithMentions, withChatFiles, type StructuredMention } from '@mikka/client'
import type { ComposerAttachment } from './ComposerAttachments'

export const COMPOSER_MAX_LENGTH = 10000

// Gate user actions here. Their mutations use 'always' to prevent queued sends on reconnect.
export function useComposerOnline() {
  return useSyncExternalStore(onlineManager.subscribe, () => onlineManager.isOnline())
}

// Only a definitive rejection of the initial request allows editing the draft.
export function submissionRejected(error: unknown) {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![408, 429].includes(error.status)
  )
}

export function formatReplyPayload(
  text: string,
  mentions?: readonly StructuredMention[],
  attachments?: readonly ComposerAttachment[],
): string {
  const readyFiles = (attachments ?? []).flatMap((item) =>
    item.status === 'ready' && item.fileId ? [{ id: item.fileId, name: item.name }] : [],
  )
  return withChatFiles(formatTextWithMentions(text, mentions ?? []), readyFiles)
}
