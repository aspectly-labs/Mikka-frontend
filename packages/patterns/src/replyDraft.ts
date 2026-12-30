import type { Detail } from '@mikka/client'
import type { Draft } from './Composer'

export const clearedReply: Draft = {
  text: '',
  image: undefined,
  mentions: undefined,
  submissionId: undefined,
  replyTarget: undefined,
  foremanModel: undefined,
  machineId: undefined,
  modelChoice: undefined,
  modelChoiceScope: undefined,
}

// A Worker can request input once per execution. Streaming, queue availability
// and progress alone do not change the intended recipient.
export function threadReplyTarget({ thread, foreman }: Detail) {
  const waiting = thread.question === 'waiting' || thread.status === 'waiting_input'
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
    const image = 'image' in patch ? patch.image : draft.image
    update({ replyTarget: text || image ? target : undefined, ...patch, submissionId: undefined })
  }
  const review = target === current ? undefined : { error, confirm: () => edit({ replyTarget: current }) }
  return { edit, review }
}
