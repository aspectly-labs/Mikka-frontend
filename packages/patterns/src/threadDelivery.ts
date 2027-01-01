import { loadComposerApi, type api, type Detail, type StructuredMention } from '@mikka/client'
import type { ComposerAttachment, Draft } from './Composer'
import { ACTIVE_THREAD_STATUSES } from './FactoryProjection'

export function replyAction({ thread, foreman, delivery }: Detail): 'send' | 'steer' | 'queue' | undefined {
  if (!thread.ownedByCurrentUser || !thread.replyAvailable || thread.stopping) return
  const working = ACTIVE_THREAD_STATUSES.has(thread.status)
  if (!foreman) {
    if (!working) return 'send'
    if (delivery?.modes.includes('queue') && !delivery.modes.includes('steer')) return 'queue'
    return 'steer'
  }
  if (foreman.target === 'foreman') return !working && thread.detail.botId ? 'send' : undefined
  if (!thread.latestRunId || thread.question === 'resuming') return
  if (thread.question === 'waiting' || thread.status === 'waiting_input') return 'send'
  if (working && delivery?.modes.includes('queue')) return 'queue'
}

export function alternateReplyAction(
  view: Detail | undefined,
  primary: 'send' | 'steer' | 'queue' | undefined,
): 'queue' | 'steer' | undefined {
  if (!view || !ACTIVE_THREAD_STATUSES.has(view.thread.status)) return
  const modes = view.delivery?.modes ?? []
  if (!modes.includes('queue') || !modes.includes('steer')) return
  if (primary === 'queue') return 'steer'
  if (primary === 'steer') return 'queue'
}

export function replyChoices(
  current: Detail,
  draft: Draft,
  deliveryOverride?: 'queue' | 'steer',
): Parameters<typeof api.replyToThread>[5] {
  if (deliveryOverride) return { delivery: deliveryOverride }
  if (current.foreman?.target === 'worker') {
    const mode = replyAction(current)
    return mode === 'queue' || mode === 'steer' ? { delivery: mode } : undefined
  }
  if (!current.foreman && ACTIVE_THREAD_STATUSES.has(current.thread.status)) {
    const mode = replyAction(current)
    if (mode === 'queue') return { delivery: 'queue' }
    return undefined
  }
  return current.foreman?.target === 'foreman'
    ? {
        expectedTurnId: current.foreman.turnId,
        attachmentDraftId: draft.attachments?.[0]?.target?.draftId,
        foremanModel: draft.foremanModel,
        workerModel: draft.modelChoice,
      }
    : draft.modelChoice
      ? { modelChoice: draft.modelChoice }
      : undefined
}

export async function formatReplyPayload(
  text: string,
  mentions?: readonly StructuredMention[],
  attachments?: readonly ComposerAttachment[],
): Promise<string> {
  const readyFiles = (attachments ?? []).flatMap((item) =>
    item.status === 'ready' && item.fileId ? [{ id: item.fileId, name: item.name }] : [],
  )
  if (!mentions?.length && !readyFiles.length) return text
  const { formatTextWithMentions, withChatFiles } = await loadComposerApi()
  const withMentions = mentions?.length ? formatTextWithMentions(text, mentions) : text
  return withChatFiles(withMentions, readyFiles)
}
