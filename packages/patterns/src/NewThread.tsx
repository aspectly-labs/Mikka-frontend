import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type ThreadStart } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { useThreadPickers, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'

export function NewThread(props: StartProps) {
  const { t } = useTranslation('threads')
  const { account, scope, editor } = props
  const { draft, update, open } = editor
  const online = useComposerOnline()
  const client = useQueryClient()
  const mutationKey = [scope, 'startThread']
  const busy = useIsMutating({ mutationKey }) > 0
  const locked = busy || !!draft.pendingStart
  const launch = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: ({ input }: { input: ThreadStart; replay: boolean }) => api.startThread(input),
    onSuccess: ({ threadId }, { input }) => {
      update(
        { text: '', submissionId: undefined, pendingStart: undefined, createdThreadId: threadId },
        input.requestId,
      )
      void client.invalidateQueries({ queryKey: [scope, 'directory'] })
    },
    onError: (error, { input, replay }) => {
      // A rejection of a replay cannot rule out a previously accepted request.
      if (replay) return
      if (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        ![408, 429].includes(error.status)
      )
        update({ pendingStart: undefined }, input.requestId)
    },
  })
  function change(patch: Partial<Draft>) {
    launch.reset()
    update({ ...patch, submissionId: undefined, createdThreadId: undefined })
  }
  const choices = useThreadPickers(props, locked, change)
  function start() {
    if (client.isMutating({ mutationKey })) return
    const input: ThreadStart = draft.pendingStart ?? {
      requestId: draft.submissionId ?? crypto.randomUUID(),
      expectedOwnerId: account.currentAccountId,
      expectedWorkspaceId: account.workspace.id,
      message: draft.text.trim(),
      environmentId: draft.environmentId,
      machine: choices.deviceId
        ? { kind: 'device', deviceId: choices.deviceId, agentId: draft.agentId }
        : { kind: 'cloud' },
      repositoryKey: draft.repositoryKey,
      model: draft.model,
    }
    update({ submissionId: input.requestId, pendingStart: input })
    launch.mutate(
      { input, replay: !!draft.pendingStart },
      { onSuccess: ({ threadId }) => open('thread:' + threadId) },
    )
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-3 px-4 py-8 sm:px-7">
        <Composer
          online={online}
          draft={draft}
          update={change}
          welcome={false}
          submit={start}
          placeholder={t('Ask anything…')}
          disabled={locked}
          sendDisabled={!choices.ready}
          context={choices.context}
          model={choices.model}
        />
        {choices.notices}
        <Notice error={launch.error} />
        {draft.pendingStart && !busy && (
          <div role="status" className="flex flex-wrap items-center gap-2">
            {t('Thread creation is unconfirmed.')}
            <Button disabled={!online} onClick={start}>
              {t('Retry creation')}
            </Button>
            <Button onClick={() => open('threads')}>{t('View threads')}</Button>
          </div>
        )}
        {draft.createdThreadId && (
          <Button onClick={() => open('thread:' + draft.createdThreadId)}>{t('Open created thread')}</Button>
        )}
      </div>
    </div>
  )
}
