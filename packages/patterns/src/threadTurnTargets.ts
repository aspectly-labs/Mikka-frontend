import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type Detail, type GitCheckpointRestored } from '@mikka/client'
import type { MessageItem } from './MessageRenderer'

export type ForkTurnTarget = {
  runId: string
  messageId?: string | null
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

const CHUNK_RUN_PREFIX = /^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):/i

export function resolveTurnForkTarget(
  item: Pick<MessageItem, 'id' | 'from' | 'text' | 'pending' | 'delivery'>,
  thread: Pick<Detail['thread'], 'ownedByCurrentUser' | 'latestRunId'>,
  runMessageIds?: ReadonlySet<string>,
): ForkTurnTarget | null {
  if (!thread.ownedByCurrentUser || !thread.latestRunId || item.from === 'event' || item.pending) return null
  const runId =
    item.delivery?.turnRunId ?? (item.id && CHUNK_RUN_PREFIX.exec(item.id)?.[1]) ?? thread.latestRunId
  const clean = item.text.replace(/\s+/g, ' ').trim()
  return {
    runId,
    messageId: item.id && runMessageIds?.has(item.id) ? item.id : null,
    excerpt: clean.length > 140 ? clean.slice(0, 139) + '…' : clean,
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
    restoreTarget,
    setRestoreTarget,
    restored,
    setRestored,
  }
}
