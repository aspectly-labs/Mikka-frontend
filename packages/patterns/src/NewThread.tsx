import { useMutation, useQueryClient, useIsMutating } from '@tanstack/react-query'
import { api, send, type Account, type Bot, type Environment, type Submission } from '@mikka/client'
import { Button, Picker } from '@mikka/ui'
import {
  ArrowUpRight,
  ChevronDown,
  CodeXml,
  Folder,
  GitPullRequest,
  Monitor,
  Terminal,
  FlaskConical,
} from 'lucide-react'
import { Composer, type Draft } from './Composer'
import { Notice } from './controls'

const examples = [
  ['分析代码', CodeXml, '分析当前仓库的目录结构和主要模块，梳理一次请求的完整调用链。'],
  ['审查改动', GitPullRequest, '审查当前分支相对默认分支的改动，按影响列出可能的回归和对应代码位置。'],
  ['补充测试', FlaskConical, '为最近一次提交中变更的逻辑补充边界测试，运行相关测试并报告结果。'],
] as const
export const agents = [
  { id: 'codex', label: 'Codex' },
  { id: 'claude_code', label: 'Claude Code' },
]
export function NewThread({
  account,
  scope,
  bot,
  draft,
  update,
  environments,
  create,
  open,
}: {
  account: Account
  scope: string
  bot?: Bot
  draft: Draft
  update: (patch: Partial<Draft>, completedId?: string) => void
  environments: Environment[]
  create: () => void
  open: (view: string) => void
}) {
  const client = useQueryClient()
  const dispatch = draft.dispatch ?? { agent: 'codex', cloud: false }
  const env = environments.find((e) => e.id === dispatch.environmentId)
  const key = [scope, 'dispatch']
  const busy = useIsMutating({ mutationKey: key }) > 0
  const submit = useMutation({
    mutationKey: key,
    mutationFn: async (input: Submission) => {
      if (!draft.receiptBotId) {
        await send(input, AbortSignal.timeout(45000))
        update({ receiptBotId: input.botId }, input.id)
      }
      const receipt = await api.receipt(input.workspace, input.botId, input.id)
      if (!receipt) return null
      update({ text: '', submissionId: undefined, receiptBotId: undefined }, input.id)
      await Promise.all(
        ['directory', 'tasks', 'chat'].map((k) => client.invalidateQueries({ queryKey: [scope, k] })),
      )
      return receipt
    },
  })
  function change(patch: Partial<Draft>) {
    submit.reset()
    update({ ...patch, submissionId: undefined, receiptBotId: undefined })
  }
  function start() {
    const botId = draft.receiptBotId ?? bot?.id
    if (!botId || busy) return
    const id = draft.submissionId ?? crypto.randomUUID()
    update({ submissionId: id })
    submit.mutate({
      id,
      text: draft.text.trim(),
      dispatch,
      botId,
      owner: account.currentAccountId,
      workspace: account.workspace.id,
    })
  }
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-8 sm:px-7">
        <h1 className="mb-4 text-2xl font-semibold tracking-tight">新建线程</h1>
        <Composer
          draft={draft}
          update={change}
          welcome={false}
          submit={start}
          placeholder="描述要完成的开发工作，例如修复登录跳转并补上测试…"
          disabled={busy || !!draft.receiptBotId || !bot || (!!dispatch.environmentId && !env)}
          tools={
            <Picker
              label="执行 Agent"
              value={dispatch.agent}
              items={agents}
              disabled={busy || !!draft.receiptBotId}
              change={(id) =>
                change({ dispatch: { ...dispatch, agent: id === 'codex' ? 'codex' : 'claude_code' } })
              }
            >
              <Terminal />
              {agents.find((a) => a.id === dispatch.agent)?.label}
              <ChevronDown />
            </Picker>
          }
        />
        <div className="-mt-4 flex flex-wrap items-center text-muted-foreground">
          <Picker
            label="环境"
            value={dispatch.environmentId ?? 'default'}
            disabled={busy || !!draft.receiptBotId}
            items={[
              { id: 'default', label: '默认环境' },
              ...environments.map((e) => ({ id: e.id, label: e.name })),
              { id: 'create', label: '新建环境' },
            ]}
            change={(id) =>
              id === 'create'
                ? create()
                : change({ dispatch: { ...dispatch, environmentId: id === 'default' ? undefined : id } })
            }
          >
            <Folder />
            <span className="truncate">
              {env?.name ?? (dispatch.environmentId ? '环境不可用' : '默认环境')}
            </span>
            <ChevronDown />
          </Picker>
          <Picker
            label="执行机器"
            value={dispatch.cloud ? 'cloud' : 'auto'}
            disabled={busy || !!draft.receiptBotId}
            items={[
              { id: 'auto', label: '按工作区设置' },
              { id: 'cloud', label: 'Mikka Cloud' },
            ]}
            change={(id) => change({ dispatch: { ...dispatch, cloud: id === 'cloud' } })}
          >
            <Monitor />
            {dispatch.cloud ? 'Mikka Cloud' : '按工作区设置'}
            <ChevronDown />
          </Picker>
        </div>
        {env && <p className="px-3 text-muted-foreground wrap-anywhere">{env.repositoryKeys.join(' · ')}</p>}
        <p className="px-3 text-xs text-muted-foreground">发送时同步创建任务</p>
        {!bot && !draft.receiptBotId && <p role="status">等待可用的 Bot</p>}
        <Notice error={submit.error} />
        {draft.receiptBotId && !busy && (
          <div role="status" className="flex flex-wrap items-center gap-2 py-5">
            派发结果待确认
            <Button variant="outline" onClick={start}>
              查询回执
            </Button>
            <Button onClick={() => change({})}>作为新任务编辑</Button>
          </div>
        )}
        {submit.data && (
          <div role="status" className="flex items-center gap-2 py-5">
            已提交{submit.data.identifier}
            <Button variant="outline" onClick={() => open('home')}>
              查看 Bot 回复
            </Button>
            <Button onClick={() => open('threads')}>查看线程</Button>
          </div>
        )}
        {!draft.text && !submit.isSuccess && (
          <section className="mt-8 px-1">
            <h2 className="mb-2 px-2 text-xs text-muted-foreground">从示例开始</h2>
            {examples.map(([title, Icon, text]) => (
              <Button variant="row" aria-label={title} key={title} onClick={() => change({ text })}>
                <Icon />
                {title}
                <span className="flex-1 truncate text-muted-foreground">{text}</span>
                <ArrowUpRight />
              </Button>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}
