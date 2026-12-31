import { useSyncExternalStore } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { ApiError } from '@mikka/client'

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
