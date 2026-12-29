import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type ThreadStart } from '@mikka/client'
import { Button } from '@mikka/ui'
import { Composer, submissionRejected, useComposerOnline, type Draft } from './Composer'
import { useThreadPickers, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'

export function NewThread(props: StartProps) {
  const { t } = useTranslation('threads')
  const { account, scope, editor, activeFactory, environments } = props
  const { draft, update, open } = editor
  const factoryKey = activeFactory?.id ?? 'none'
  const [prevFactoryKey, setPrevFactoryKey] = useState(factoryKey)
  const [clearedForFactory, setClearedForFactory] = useState(false)
  if (prevFactoryKey !== factoryKey) {
    setPrevFactoryKey(factoryKey)
    setClearedForFactory(false)
  }
  const factoryEnvId =
    activeFactory?.environmentId && environments.some((env) => env.id === activeFactory.environmentId)
      ? activeFactory.environmentId
      : undefined
  const effectiveEnvId =
    draft.environmentId !== undefined ? draft.environmentId : clearedForFactory ? undefined : factoryEnvId
  const effectiveEnv = environments.find((env) => env.id === effectiveEnvId)
  const effectiveRepoKey =
    draft.repositoryKey && effectiveEnv?.repositoryKeys.includes(draft.repositoryKey)
      ? draft.repositoryKey
      : undefined
  const effectiveDraft: Draft =
    effectiveEnvId === draft.environmentId && effectiveRepoKey === draft.repositoryKey
      ? draft
      : { ...draft, environmentId: effectiveEnvId, repositoryKey: effectiveRepoKey }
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
      if (!replay && submissionRejected(error)) update({ pendingStart: undefined }, input.requestId)
    },
  })
  function change(patch: Partial<Draft>) {
    if ('environmentId' in patch) setClearedForFactory(patch.environmentId === undefined)
    launch.reset()
    update({ ...patch, submissionId: undefined, createdThreadId: undefined })
  }
  const choices = useThreadPickers({ ...props, editor: { ...editor, draft: effectiveDraft } }, locked, change)
  function start() {
    if (client.isMutating({ mutationKey })) return
    const input: ThreadStart = draft.pendingStart ?? {
      requestId: draft.submissionId ?? crypto.randomUUID(),
      expectedOwnerId: account.currentAccountId,
      expectedWorkspaceId: account.workspace.id,
      message: draft.text.trim(),
      environmentId: effectiveEnvId,
      machine: choices.deviceId
        ? { kind: 'device', deviceId: choices.deviceId, agentId: draft.agentId }
        : { kind: 'cloud' },
      repositoryKey: effectiveRepoKey,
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
      <h1 className="sr-only">{t('New thread')}</h1>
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
