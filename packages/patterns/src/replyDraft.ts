import type { Detail } from '@mikka/client'
import type { Draft } from './Composer'

export const clearedReply: Draft = {
  text: '',
  quote: undefined,
  image: undefined,
  attachments: undefined,
  mentions: undefined,
  submissionId: undefined,
  replyTarget: undefined,
  foremanModel: undefined,
  modelChoice: undefined,
  modelChoiceScope: undefined,
}

// Native requests have their own replies and leave the ordinary draft's recipient unchanged.
export function threadReplyTarget({ thread, foreman }: Detail) {
  const waiting =
    !thread.inputRequests?.length && (thread.question === 'waiting' || thread.status === 'waiting_input')
  return JSON.stringify([thread.latestRunId, foreman?.turnId, waiting])
}

export function replyDraft(
  draft: Draft,
  current: string | null,
  error: unknown,
  update: (patch: Partial<Draft>) => void,
) {
  // A null target is a draft that began with no open Bot question.
  const target = draft.replyTarget === undefined ? current : draft.replyTarget
  function edit(patch: Partial<Draft>) {
    const text = patch.text ?? draft.text
    const quote = 'quote' in patch ? patch.quote : draft.quote
    const image = 'image' in patch ? patch.image : draft.image
    const attachments = 'attachments' in patch ? patch.attachments : draft.attachments
    update({
      replyTarget: text || quote || image || attachments?.length ? target : undefined,
      ...patch,
      submissionId: undefined,
    })
  }
  const review = target === current ? undefined : { error, confirm: () => edit({ replyTarget: current }) }
  return { edit, review }
}
