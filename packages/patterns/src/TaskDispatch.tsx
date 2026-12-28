import { useTranslation } from 'react-i18next'
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, send, type Bot, type Submission } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown, Terminal } from 'lucide-react'
import { Composer, submissionRejected, useComposerOnline, type DispatchRequest, type Draft } from './Composer'
import { ExecutionPickers, useMachineOrder, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'
import { agents } from './schedule'

async function dispatch(request: DispatchRequest, update: StartProps['editor']['update']) {
  const { input, state } = request
  const read = () => api.receipt(input.workspace, input.botId, input.id)
  if (state !== 'draft') {
    const receipt = await read()
    if (receipt || state === 'accepted') return receipt
  }
  try {
    await send(input, AbortSignal.timeout(45000))
  } catch (error) {
    if (state === 'draft' && submissionRejected(error)) update({ taskDispatch: request }, input.id)
    throw error
  }
  update({ taskDispatch: { state: 'accepted', input } }, input.id)
  return read()
}

export function TaskDispatch(props: StartProps & { bot?: Bot }) {
  const { t } = useTranslation('threads')
  const { scope, account, bot, editor, environments } = props
  const { draft, update, createEnvironment, open } = editor
  const { environmentId, taskDispatch } = draft
  const client = useQueryClient()
  const online = useComposerOnline()
  const mutationKey = [scope, 'dispatch']
  const busy = useIsMutating({ mutationKey }) > 0
  const pending = taskDispatch?.state === 'pending' || taskDispatch?.state === 'accepted'
  const locked = busy || pending
  const { order, cloud } = useMachineOrder(scope, account.workspace.id)
  const env = environments.find((e) => e.id === environmentId)
  const agent = draft.dispatchAgent ?? 'codex'
  const auto = { disabled: false, id: 'auto', label: t('Workspace default') }
  const machine = draft.machineId === 'cloud' ? cloud : auto
  const submit = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: async (request: DispatchRequest) => {
      const receipt = await dispatch(request, update)
      if (!receipt) return
      update(
        {
          text: '',
          submissionId: undefined,
          taskDispatch: { state: 'confirmed', identifier: receipt.identifier, botId: receipt.dispatch.botId },
        },
        request.input.id,
      )
      await Promise.all(
        ['directory', 'tasks', 'chat'].map((k) => client.invalidateQueries({ queryKey: [scope, k] })),
      )
    },
  })
  if (taskDispatch?.state === 'confirmed')
    return (
      <div role="status" className="flex flex-wrap items-center gap-2">
        {t('Submitted {{identifier}}', { identifier: taskDispatch.identifier })}
        <Button variant="outline" onClick={() => open('bot:' + taskDispatch.botId)}>
          {t('View bot reply')}
        </Button>
        <Button onClick={() => open('threads')}>{t('View threads')}</Button>
        <Button onClick={() => update({ taskDispatch: undefined })}>{t('Dispatch another task')}</Button>
      </div>
    )
  function change(patch: Partial<Draft>) {
    submit.reset()
    update({ ...patch, submissionId: undefined, taskDispatch: undefined })
  }
  const start = () => {
    if (client.isMutating({ mutationKey })) return
    if (pending) return submit.mutate(taskDispatch)
    if (!bot) return
    const input: Submission =
      taskDispatch?.input.botId === bot.id
        ? taskDispatch.input
        : {
            id: crypto.randomUUID(),
            text: draft.text.trim(),
            dispatch: { agent, environmentId, cloud: machine.id === 'cloud' },
            botId: bot.id,
            owner: account.currentAccountId,
            workspace: account.workspace.id,
          }
    update({ submissionId: input.id, taskDispatch: { state: 'pending', input } })
    submit.mutate({ state: 'draft', input })
  }
  return (
    <div className="flex flex-col gap-2">
      <Composer
        online={online}
        draft={draft}
        update={change}
        welcome={false}
        submit={start}
        placeholder={t('Describe the task to dispatch…')}
        disabled={locked}
        sendDisabled={!bot || machine.disabled || (!!environmentId && !env)}
        context={
          <>
            <Picker
              label={t('Execution agent')}
              value={agent}
              disabled={locked}
              items={agents}
              change={(id) => change({ dispatchAgent: id === 'codex' ? 'codex' : 'claude_code' })}
            >
              <Terminal />
              {agents.find((a) => a.id === agent)?.label}
              <ChevronDown />
            </Picker>
            <ExecutionPickers
              machine={machine}
              machines={[auto, cloud]}
              selection={{ draft, locked, change }}
              env={env}
              environments={environments}
              create={createEnvironment}
            />
          </>
        }
        model={env?.repositoryKeys.join(' · ')}
      />
      {!bot && !pending && <p role="status">{t('Waiting for an available bot')}</p>}
      <Notice error={order.error} retry={order.refetch} />
      <Notice error={submit.error} />
      {pending && !busy && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          {t('Dispatch is unconfirmed.')}
          <Button variant="outline" disabled={!online} onClick={start}>
            {taskDispatch.state === 'accepted' ? t('Check receipt') : t('Retry dispatch')}
          </Button>
        </div>
      )}
    </div>
  )
}
