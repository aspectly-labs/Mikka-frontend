import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query'
import { api, send, type Bot, type Submission } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import { ChevronDown, Terminal } from 'lucide-react'
import { Composer, useComposerOnline, type Draft } from './Composer'
import { ExecutionPickers, useMachineOrder, type StartProps } from './NewThreadPickers'
import { Notice } from './controls'
import { agents } from './schedule'

export function TaskDispatch(props: StartProps & { bot?: Bot }) {
  const { scope, account, bot, editor, environments } = props
  const { draft, update, createEnvironment, open } = editor
  const { pendingDispatch: pending, awaitingReceipt, environmentId } = draft
  const client = useQueryClient()
  const online = useComposerOnline()
  const mutationKey = [scope, 'dispatch']
  const busy = useIsMutating({ mutationKey }) > 0
  const locked = busy || !!pending
  const { order, cloud } = useMachineOrder(scope, account.workspace.id)
  const env = environments.find((e) => e.id === environmentId)
  const agent = draft.dispatchAgent ?? 'codex'
  const auto = { disabled: false, id: 'auto', label: '按工作区设置' }
  const machine = draft.machineId === 'cloud' ? cloud : auto
  const submit = useMutation({
    networkMode: 'always',
    mutationKey,
    mutationFn: async (input: Submission) => {
      if (!awaitingReceipt) {
        await send(input, AbortSignal.timeout(45000))
        update({ awaitingReceipt: true }, input.id)
      }
      const receipt = await api.receipt(input.workspace, input.botId, input.id)
      if (!receipt) return null
      update(
        { text: '', submissionId: undefined, pendingDispatch: undefined, awaitingReceipt: undefined },
        input.id,
      )
      await Promise.all(
        ['directory', 'tasks', 'chat'].map((k) => client.invalidateQueries({ queryKey: [scope, k] })),
      )
      return receipt
    },
  })
  function change(patch: Partial<Draft>) {
    submit.reset()
    update({ ...patch, submissionId: undefined, pendingDispatch: undefined, awaitingReceipt: undefined })
  }
  function start() {
    if (client.isMutating({ mutationKey })) return
    if (pending) return submit.mutate(pending)
    if (!bot) return
    const input: Submission = {
      id: crypto.randomUUID(),
      text: draft.text.trim(),
      dispatch: { agent, environmentId, cloud: machine.id === 'cloud' },
      botId: bot.id,
      owner: account.currentAccountId,
      workspace: account.workspace.id,
    }
    update({ submissionId: input.id, pendingDispatch: input })
    submit.mutate(input)
  }
  const receipt = submit.data
  return (
    <div className="flex flex-col gap-2">
      <Composer
        online={online}
        draft={draft}
        update={change}
        welcome={false}
        submit={start}
        placeholder="描述要派发的任务…"
        disabled={locked}
        sendDisabled={!bot || machine.disabled || (!!environmentId && !env)}
        context={
          <>
            <Picker
              label="执行 Agent"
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
      {!bot && !pending && <p role="status">等待可用的 Bot</p>}
      <Notice error={order.error} retry={order.refetch} />
      <Notice error={submit.error} />
      {pending && !busy && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          派发结果待确认
          <Button variant="outline" disabled={!online} onClick={start}>
            {awaitingReceipt ? '查询回执' : '重试派发'}
          </Button>
          <Button onClick={() => change({})}>作为新任务编辑</Button>
        </div>
      )}
      {receipt && (
        <div role="status" className="flex flex-wrap items-center gap-2">
          已提交{receipt.identifier}
          <Button variant="outline" onClick={() => open('bot:' + receipt.dispatch.botId)}>
            查看 Bot 回复
          </Button>
          <Button onClick={() => open('threads')}>查看线程</Button>
        </div>
      )}
    </div>
  )
}
