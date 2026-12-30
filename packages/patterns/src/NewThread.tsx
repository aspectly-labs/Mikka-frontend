import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type ThreadStart } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Composer, submissionRejected, useComposerOnline, type Draft } from './Composer'
import { useThreadPickers, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'
import { lostConnection } from './SendFailure'

// A pinned draft never switches to another Bot that happens to share an environment.
export function draftTarget(draft: Draft, active?: Pick<Bot, 'id' | 'environmentId'>) {
  const target = draft.pendingStart
  if (target) return { botId: target.botId, environmentId: target.environmentId ?? undefined }
  return draft.factoryId !== undefined
    ? { botId: draft.factoryId ?? undefined, environmentId: draft.environmentId }
    : { botId: active?.id, environmentId: active?.environmentId ?? undefined }
}

type NewThreadProps = StartProps & {
  draftKey: string
  factories: Bot[]
  createFactory: () => void
  selectFactory: (factoryId: string) => void
}

function useNewThreadDraft(props: NewThreadProps) {
  const { scope, editor, activeFactory } = props
  const { draft, update } = editor
  const target = draftTarget(draft, activeFactory)
  const factory = props.factories.find((bot) => bot.id === target.botId)
  const { botId, environmentId: effectiveEnvId } = target
  const stale = !!botId && (!factory || (factory.environmentId ?? undefined) !== effectiveEnvId)
  const effectiveDraft: Draft =
    effectiveEnvId === draft.environmentId ? draft : { ...draft, environmentId: effectiveEnvId }
  const online = useComposerOnline()
  const client = useQueryClient()
  const mutationKey = [scope, 'startThread', props.draftKey]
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
      for (const key of ['directory', 'tasks']) void client.invalidateQueries({ queryKey: [scope, key] })
    },
    onError: (error, { input, replay }) => {
      if (!replay && submissionRejected(error)) update({ pendingStart: undefined }, input.requestId)
    },
  })
  function change(patch: Partial<Draft>) {
    launch.reset()
    const selected = patch.factoryId
      ? props.factories.find((entry) => entry.id === patch.factoryId)
      : undefined
    if (selected) props.selectFactory(selected.id)
    update({
      ...patch,
      ...(selected &&
        selected.id !== botId && {
          foremanModel: undefined,
          expectedUnavailableDeviceId: undefined,
        }),
      factoryId: selected?.id ?? botId ?? null,
      environmentId: selected ? (selected.environmentId ?? undefined) : effectiveEnvId,
      submissionId: undefined,
      createdThreadId: undefined,
    })
  }
  const choices = useThreadPickers(
    { ...props, activeFactory: factory, editor: { ...editor, draft: effectiveDraft } },
    locked,
    change,
    launch.error,
  )
  return {
    factory,
    botId,
    effectiveEnvId,
    stale,
    change,
    client,
    choices,
    mutationKey,
    online,
    busy,
    locked,
    launch,
  }
}

export function NewThread(props: NewThreadProps) {
  const { t } = useTranslation('threads')
  const { account, editor } = props
  const { draft, update, open } = editor
  const {
    factory,
    botId,
    effectiveEnvId,
    stale,
    change,
    client,
    choices,
    mutationKey,
    online,
    busy,
    locked,
    launch,
  } = useNewThreadDraft(props)
  function start() {
    if (client.isMutating({ mutationKey }) || (!draft.pendingStart && (!factory || stale || !choices.ready)))
      return
    if (!draft.pendingStart && !botId) return
    const input: ThreadStart = draft.pendingStart ?? {
      requestId: draft.submissionId ?? crypto.randomUUID(),
      expectedOwnerId: account.currentAccountId,
      expectedWorkspaceId: account.workspace.id,
      message: draft.text.trim(),
      botId: botId!,
      environmentId: effectiveEnvId,
      repositoryKey: choices.repositoryKey,
      delivery: draft.delivery,
      needsSpec: draft.needsSpec,
      foremanModel: choices.foremanModel,
      expectedUnavailableDeviceId: draft.expectedUnavailableDeviceId,
    }
    update({ submissionId: input.requestId, pendingStart: input })
    launch.mutate({ input, replay: !!draft.pendingStart })
  }
  const disconnected = !!draft.pendingStart && lostConnection(launch.error)
  const targetPicker = props.factories.length ? (
    (stale || !factory || props.factories.length > 1) && (
      <Picker
        label={t('Choose factory')}
        value={stale ? '' : (botId ?? '')}
        disabled={locked}
        items={props.factories.map((bot) => ({ id: bot.id, label: bot.name }))}
        change={(factoryId) =>
          change({ factoryId, repositoryKey: undefined, delivery: undefined, needsSpec: undefined })
        }
      >
        <span className="truncate">{factory && !stale ? factory.name : t('Choose factory')}</span>
        <ChevronDown />
      </Picker>
    )
  ) : (
    <Button disabled={locked} onClick={props.createFactory}>
      {t('New factory')}
    </Button>
  )
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-3 px-4 py-8 sm:px-7">
        <h1 className="mb-2 text-xl font-semibold tracking-tight">{t('New chat')}</h1>
        <Composer
          online={online}
          draft={draft}
          update={(patch) => change({ ...patch, foremanModel: draft.foremanModel ?? choices.foremanModel })}
          welcome={false}
          submit={start}
          retrySend={disconnected && !busy ? start : undefined}
          placeholder={t('Describe a task or ask a question…')}
          disabled={locked}
          sendDisabled={!factory || !choices.ready || stale}
          context={
            <>
              {targetPicker}
              {choices.context}
            </>
          }
          model={choices.model}
        />
        {stale && <p role="status">{t('This draft’s factory changed. Choose a factory to continue.')}</p>}
        {choices.notices}
        {!disconnected && <Notice error={launch.error} />}
        {draft.pendingStart && !busy && !disconnected && (
          <div role="status" className="flex flex-wrap items-center gap-2">
            {t('Thread creation is unconfirmed.')}
            <Button disabled={!online} onClick={start}>
              {t('Retry creation')}
            </Button>
            <Button onClick={() => open('threads')}>{t('View threads')}</Button>
          </div>
        )}
      </div>
    </div>
  )
}
