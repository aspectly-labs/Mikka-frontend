import { useTranslation } from 'react-i18next'
import { useRef } from 'react'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Bot, type FileMentionTarget, type ThreadStart } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown } from 'lucide-react'
import { Composer, submissionRejected, useComposerOnline, type Draft } from './Composer'
import { extractReferencedFiles } from './fileMentions'
import { useThreadPickers, type StartProps } from './NewThreadPickers'
import { useScheduleActions } from './schedule'
import { Notice } from './controls'
import { formatReplyPayload } from './composerShared'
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
        {
          text: '',
          attachments: undefined,
          mentions: undefined,
          submissionId: undefined,
          pendingStart: undefined,
          createdThreadId: threadId,
        },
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
      repositoryKeys: choices.repositoryKeys,
      ...patch,
      ...(selected &&
        (selected.id !== botId || stale) && {
          repositoryKey: undefined,
          repositoryKeys: undefined,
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

function FactoryTargetPicker({
  factories,
  factory,
  botId,
  stale,
  locked,
  createFactory,
  onSelect,
}: {
  factories: Bot[]
  factory?: Bot
  botId?: string
  stale: boolean
  locked: boolean
  createFactory: () => void
  onSelect: (factoryId: string) => void
}) {
  const { t } = useTranslation('threads')
  if (!factories.length) {
    return (
      <Button disabled={locked} onClick={createFactory}>
        {t('New factory')}
      </Button>
    )
  }
  if (!stale && factory && factories.length <= 1) return null
  return (
    <Picker
      label={t('Choose factory')}
      value={stale ? '' : (botId ?? '')}
      disabled={locked}
      items={factories.map((bot) => ({ id: bot.id, label: bot.name }))}
      change={onSelect}
    >
      <span className="truncate">{factory && !stale ? factory.name : t('Choose factory')}</span>
      <ChevronDown />
    </Picker>
  )
}

function buildThreadStartPayload({
  account,
  draft,
  botId,
  effectiveEnvId,
  choices,
  mentions,
}: {
  account: NewThreadProps['account']
  draft: Draft
  botId: string
  effectiveEnvId?: string
  choices: ReturnType<typeof useThreadPickers>
  mentions?: Draft['mentions']
}): ThreadStart {
  const raw = draft.text.trim()
  const message = formatReplyPayload(raw, mentions, draft.attachments)
  const referencedFiles = extractReferencedFiles(mentions)
  return {
    requestId: draft.submissionId ?? crypto.randomUUID(),
    expectedOwnerId: account.currentAccountId,
    expectedWorkspaceId: account.workspace.id,
    message,
    attachmentDraftId: draft.attachments?.[0]?.target?.draftId,
    botId,
    environmentId: effectiveEnvId,
    repositoryKey: choices.repositoryKey,
    repositoryKeys:
      choices.supportsRepositorySelection && choices.repositoryKeys?.length
        ? choices.repositoryKeys
        : undefined,
    referencedFiles: referencedFiles.length ? referencedFiles : undefined,
    delivery: draft.delivery,
    needsSpec: draft.needsSpec,
    foremanModel: choices.foremanModel,
    expectedUnavailableDeviceId: draft.expectedUnavailableDeviceId,
  }
}

function resolveNewThreadFileTarget(
  workspaceId: string,
  stale: boolean,
  environmentId: string | undefined,
  choices: Pick<ReturnType<typeof useThreadPickers>, 'repositoryKey' | 'repositoryKeys'>,
): FileMentionTarget | undefined {
  if (stale || !environmentId || (!choices.repositoryKeys?.length && !choices.repositoryKey)) return undefined
  return {
    kind: 'repo',
    workspaceId,
    environmentId,
    repositoryKeys: choices.repositoryKeys,
    repositoryKey: choices.repositoryKey,
  }
}

export function NewThread(props: NewThreadProps) {
  const { t } = useTranslation('threads')
  const { account, editor } = props
  const { draft, update, open } = editor
  const automation = useScheduleActions(props.scope, account.workspace.id)
  const startingRef = useRef(false)
  const state = useNewThreadDraft(props)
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
  } = state
  const repoFileTarget = resolveNewThreadFileTarget(account.workspace.id, stale, effectiveEnvId, choices)
  function start(extras?: { mentions?: Draft['mentions'] }) {
    if (
      startingRef.current ||
      client.isMutating({ mutationKey }) ||
      (!draft.pendingStart && (!factory || stale || !choices.ready || !botId))
    ) {
      return
    }
    startingRef.current = true
    try {
      const input =
        draft.pendingStart ??
        buildThreadStartPayload({
          account,
          draft,
          botId: botId!,
          effectiveEnvId,
          choices,
          mentions: extras?.mentions ?? draft.mentions,
        })
      update({ submissionId: input.requestId, pendingStart: input })
      state.launch.mutate({ input, replay: !!draft.pendingStart })
    } finally {
      startingRef.current = false
    }
  }
  const disconnected = !!draft.pendingStart && lostConnection(state.launch.error)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center gap-3 px-4 py-8 sm:px-7">
        <h1 className="mb-2 text-xl font-semibold tracking-tight">{t('New chat')}</h1>
        <Composer
          online={online}
          scope={props.scope}
          workspaceId={account.workspace.id}
          botId={botId}
          bots={props.factories}
          attachmentScope={botId && !stale ? { kind: 'foreman', id: botId } : undefined}
          fileTarget={repoFileTarget}
          draft={draft}
          update={(patch) => change({ ...patch, foremanModel: draft.foremanModel ?? choices.foremanModel })}
          welcome={false}
          submit={(extras) => void start(extras)}
          retrySend={disconnected && !busy ? () => void start() : undefined}
          onSlashAction={(action) => {
            automation.reset()
            if (action.kind === 'automation') automation.run(action.schedule)
          }}
          dock={
            <>
              <Notice error={automation.error} />
              {automation.isSuccess && (
                <p role="status" className="text-xs text-muted-foreground">
                  {t('Automation started.')}
                </p>
              )}
            </>
          }
          placeholder={t('Describe a task or ask a question…')}
          disabled={locked}
          sendDisabled={!factory || !choices.ready || stale}
          context={
            <>
              <FactoryTargetPicker
                factories={props.factories}
                factory={factory}
                botId={botId}
                stale={stale}
                locked={locked || !!draft.attachments?.length}
                createFactory={props.createFactory}
                onSelect={(factoryId) => change({ factoryId })}
              />
              {choices.context}
            </>
          }
          model={choices.model}
        />
        {draft.attachments?.length && props.factories.length > 1 ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('Remove attachments to change factories.')}
          </p>
        ) : null}
        {stale && <p role="status">{t('This draft’s factory changed. Choose a factory to continue.')}</p>}
        {choices.notices}
        {!disconnected && <Notice sendFailure error={state.launch.error} />}
        {draft.pendingStart && !busy && !disconnected && (
          <div role="status" className="flex flex-wrap items-center gap-2">
            {t('Thread creation is unconfirmed.')}
            <Button disabled={!online} onClick={() => start()}>
              {t('Retry creation')}
            </Button>
            <Button onClick={() => open('threads')}>{t('View threads')}</Button>
          </div>
        )}
      </div>
    </div>
  )
}
