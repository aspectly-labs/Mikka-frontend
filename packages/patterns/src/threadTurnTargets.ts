import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  api,
  type Detail,
  type GitCheckpointRestored,
  type ThreadBranchAnchor,
  type threadMessages,
} from '@mikka/client'
import type { MessageItem } from './MessageRenderer'

export type ForkTurnTarget = {
  runId: string
  messageId: string
  excerpt: string
}

export type BranchTurnTarget = {
  threadId: string
  anchor: ThreadBranchAnchor
  excerpt: string
}

export type CheckpointRestoreTarget = {
  runId: string
  repoId: string
  workspaceId: string
  checkpointId?: string
}

export type RestoredCheckpointReceipt = {
  runId: string
  repoId: string
  workspaceId: string
  receipt: GitCheckpointRestored
}

function formatTurnExcerpt(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return null
  return clean.length > 140 ? clean.slice(0, 139) + '…' : clean
}

export function resolveTurnForkTarget(
  item: Pick<ReturnType<typeof threadMessages>[number], 'id' | 'text' | 'quoteSourceRunId'>,
  thread: Pick<Detail['thread'], 'ownedByCurrentUser'>,
): ForkTurnTarget | null {
  if (!thread.ownedByCurrentUser || !item.id || !item.quoteSourceRunId) return null
  const excerpt = formatTurnExcerpt(item.text)
  if (!excerpt) return null
  return {
    runId: item.quoteSourceRunId,
    messageId: item.id,
    excerpt,
  }
}

export function resolveTurnBranchTarget(
  item: Pick<ReturnType<typeof threadMessages>[number], 'text' | 'branchAnchor'> & { pending?: boolean },
  thread: Pick<Detail['thread'], 'ownedByCurrentUser' | 'threadId'>,
): BranchTurnTarget | null {
  if (!thread.ownedByCurrentUser || !item.branchAnchor || item.pending) return null
  const excerpt = formatTurnExcerpt(item.text)
  if (!excerpt) return null
  return {
    threadId: thread.threadId,
    anchor: item.branchAnchor,
    excerpt,
  }
}

export function resolveTurnCheckpointTarget(
  item: Pick<MessageItem, 'from' | 'delivery'>,
  thread: Pick<Detail['thread'], 'ownedByCurrentUser' | 'latestRunId'>,
  repo: { repoId: string; workspaceId: string } | null,
  isLatestAssistantTurn: boolean,
): CheckpointRestoreTarget | null {
  if (!thread.ownedByCurrentUser || !repo || item.from !== 'coordinator') return null
  if (item.delivery?.state === 'ready') {
    return { runId: item.delivery.turnRunId, repoId: repo.repoId, workspaceId: repo.workspaceId }
  }
  if (isLatestAssistantTurn && thread.latestRunId) {
    return { runId: thread.latestRunId, repoId: repo.repoId, workspaceId: repo.workspaceId }
  }
  return null
}

export function useThreadTurnActions(scope: string, workspaceId: string, view: Detail | undefined) {
  const [forkTarget, setForkTarget] = useState<ForkTurnTarget | null>(null)
  const [branchTarget, setBranchTarget] = useState<BranchTurnTarget | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<CheckpointRestoreTarget | null>(null)
  const [restored, setRestored] = useState<RestoredCheckpointReceipt | null>(null)
  const latestRunId = view?.thread.latestRunId ?? null
  const owned = Boolean(view?.thread.ownedByCurrentUser)
  const gitStatus = useQuery({
    queryKey: [scope, 'threadGitStatus', latestRunId],
    queryFn: ({ signal }) => api.threadGitStatus(latestRunId!, signal),
    enabled: Boolean(owned && latestRunId),
    retry: false,
  }).data
  const liveRepo =
    owned &&
    latestRunId &&
    gitStatus?.availability === 'online' &&
    gitStatus.identity?.runId === latestRunId &&
    gitStatus.identity.workspaceId === workspaceId
      ? { repoId: gitStatus.identity.repoId, workspaceId }
      : null
  return {
    latestRunId,
    liveRepo,
    forkTarget,
    setForkTarget,
    branchTarget,
    setBranchTarget,
    restoreTarget,
    setRestoreTarget,
    restored,
    setRestored,
  }
}
