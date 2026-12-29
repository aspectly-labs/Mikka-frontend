import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type ThreadStart } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { Composer, submissionRejected, useComposerOnline, type Draft } from './Composer'
import { useThreadPickers, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'

// Undefined follows the selected Factory until the first edit. Null is an
// explicit environment/default selection and must survive leaving the tab.
export function draftTarget(draft: Draft, active?: Pick<Bot, 'id' | 'environmentId'>) {
  if (draft.pendingStart)
    return { botId: draft.pendingStart.botId, environmentId: draft.pendingStart.environmentId ?? undefined }
  if (draft.factoryId !== undefined)
    return { botId: draft.factoryId ?? undefined, environmentId: draft.environmentId }
  const environmentId = draft.environmentId ?? active?.environmentId ?? undefined
  return {
    botId: environmentId === (active?.environmentId ?? undefined) ? active?.id : undefined,
    environmentId,
  }
}

export function factoryForEnvironment(factories: Bot[], environmentId?: string, preferred?: string) {
  if (!environmentId)
    return factories.find((f) => f.coordinator) ?? (factories.length === 1 ? factories[0] : undefined)
  const matches = factories.filter((f) => f.environmentId === environmentId)
  return matches.length === 1 ? matches[0] : matches.find((f) => f.id === preferred)
}

type NewThreadProps = StartProps & { factories: Bot[]; createFactory: () => void }

function useNewThreadDraft(props: NewThreadProps) {
  const { scope, editor, activeFactory, environments } = props
  const { draft, update } = editor
  const target = draftTarget(draft, activeFactory)
  const factory = target.botId
    ? props.factories.find((bot) => bot.id === target.botId)
    : factoryForEnvironment(props.factories, target.environmentId)
  const botId = target.botId ?? factory?.id
  const effectiveEnvId =
    target.environmentId ?? (target.botId ? undefined : (factory?.environmentId ?? undefined))
  const stale = !!target.botId && (!factory || (factory.environmentId ?? undefined) !== effectiveEnvId)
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
    launch.reset()
    const selecting = 'environmentId' in patch
    const selected = patch.factoryId
      ? props.factories.find((entry) => entry.id === patch.factoryId)
      : selecting
        ? factoryForEnvironment(props.factories, patch.environmentId, botId)
        : undefined
    update({
      ...patch,
      factoryId: selecting || patch.factoryId ? (selected?.id ?? null) : (botId ?? null),
      environmentId: selected
        ? (selected.environmentId ?? undefined)
        : selecting
          ? patch.environmentId
          : effectiveEnvId,
      submissionId: undefined,
      createdThreadId: undefined,
    })
  }
  const choices = useThreadPickers({ ...props, editor: { ...editor, draft: effectiveDraft } }, locked, change)
  return {
    factory,
    botId,
    effectiveEnvId,
    effectiveRepoKey,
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
    effectiveRepoKey,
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
    const input: ThreadStart = draft.pendingStart ?? {
      requestId: draft.submissionId ?? crypto.randomUUID(),
      expectedOwnerId: account.currentAccountId,
      expectedWorkspaceId: account.workspace.id,
      message: draft.text.trim(),
      botId,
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
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {props.factories.length ? (
            <Picker
              label={t('Choose factory')}
              value={stale ? '' : (botId ?? '')}
              disabled={locked}
              items={props.factories.map((bot) => ({ id: bot.id, label: bot.name }))}
              change={(factoryId) => change({ factoryId, repositoryKey: undefined })}
            >
              {factory && !stale ? t('Factory · {{name}}', { name: factory.name }) : t('Choose factory')}
            </Picker>
          ) : (
            <Button disabled={locked} onClick={props.createFactory}>
              {t('New factory')}
            </Button>
          )}
          {stale && (
            <span role="status">{t('This draft’s factory changed. Choose a factory to continue.')}</span>
          )}
        </div>
        <Composer
          online={online}
          draft={draft}
          update={change}
          welcome={false}
          submit={start}
          placeholder={t('Ask anything…')}
          disabled={locked}
          sendDisabled={!factory || !choices.ready || stale}
          context={choices.context}
          model={choices.model}
        />
        {factory && !stale && !locked && (
          <div className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-muted-foreground">
            <span>{t('Answers and files appear directly in this thread.')}</span>
            <Button variant="ghost" onClick={() => open('bot:' + factory.id)}>
              {t('Start a PR task in Bot Chat')}
            </Button>
          </div>
        )}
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
