import type {
  Bot,
  Environment,
  InstalledSkill,
  McpServer,
  SkillSearchResult,
  WorkspaceMcpServer,
} from '@mikka/client'
import { Button, Input, Picker } from '@mikka/ui'
import { ChevronDown, Search, Wrench } from 'lucide-react'
import { Notice } from '../controls'
import { Block, CardList, Field, Row } from './shared'

type MutationLike<T> = { isPending: boolean; mutate: (arg: T) => void }
type QueryLike<T> = {
  data: T | undefined
  error: unknown
  isPending: boolean
  isError: boolean
  refetch: () => unknown
}

export function renderInstalledSkills(
  skills: InstalledSkill[],
  isPending: boolean,
  toggleSkill: MutationLike<{ id: string; enabled: boolean }>,
  removeSkill: MutationLike<string>,
) {
  return (
    <Block title={'已安装技能 · ' + skills.length}>
      {isPending && <p role="status">正在加载技能…</p>}
      <CardList>
        {!isPending && !skills.length && <p className="p-4 text-xs text-muted-foreground">暂无匹配技能</p>}
        {skills.map((skill) => (
          <Row key={skill.id} title={skill.name} meta={skill.source + ' · ' + skill.slug}>
            <Button
              variant="outline"
              aria-pressed={skill.enabled}
              disabled={toggleSkill.isPending}
              onClick={() => toggleSkill.mutate({ id: skill.id, enabled: !skill.enabled })}
            >
              {skill.enabled ? '已启用' : '已停用'}
            </Button>
            <Button disabled={removeSkill.isPending} onClick={() => removeSkill.mutate(skill.id)}>
              移除
            </Button>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

export function renderSkillsCatalog(
  catalogSearch: string,
  onCatalogSearch: (value: string) => void,
  catalog: QueryLike<{ data: SkillSearchResult[] }>,
  installedKeys: Set<string>,
  installSkill: MutationLike<{ source: string; slug: string }>,
) {
  const items = catalog.data?.data
  return (
    <Block
      title="技能目录"
      action={
        <div className="flex items-center gap-2">
          <Search aria-hidden="true" />
          <Input
            type="search"
            aria-label="搜索技能目录"
            placeholder="输入 2 个以上字符检索目录…"
            maxLength={80}
            value={catalogSearch}
            onChange={(e) => onCatalogSearch(e.currentTarget.value)}
          />
        </div>
      }
    >
      <Notice error={catalog.error} retry={catalog.refetch} />
      {catalog.isPending && <p role="status">正在检索技能目录…</p>}
      {items && (
        <CardList>
          {!items.length && <p className="p-4 text-xs text-muted-foreground">未找到匹配的目录技能</p>}
          {items.slice(0, 6).map((item) => {
            const installed = installedKeys.has(item.source + '/' + item.slug)
            return (
              <Row key={item.id} title={item.name} meta={item.source + ' · ' + item.installs + ' 次安装'}>
                <Button
                  variant="outline"
                  disabled={installed || installSkill.isPending}
                  onClick={() => installSkill.mutate({ source: item.source, slug: item.slug })}
                >
                  {installed ? '已安装' : '安装'}
                </Button>
              </Row>
            )
          })}
        </CardList>
      )}
    </Block>
  )
}

export function renderMcpServers(
  personalPending: boolean,
  personalServers: McpServer[],
  workspaceServers: WorkspaceMcpServer[],
  toggleMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  toggleWsMcp: MutationLike<{ id: string; enabled: boolean; revision: number }>,
  removePending: boolean,
  onRequestRemove: (target: { id: string; name: string }) => void,
) {
  return (
    <Block title={'MCP 服务器 · ' + (personalServers.length + workspaceServers.length)}>
      <CardList>
        {!personalPending && !personalServers.length && !workspaceServers.length && (
          <p className="p-4 text-xs text-muted-foreground">暂无 MCP 服务器</p>
        )}
        {workspaceServers.map((srv) => (
          <Row
            key={srv.id}
            title={
              <span className="inline-flex items-center gap-2">
                <Wrench aria-hidden="true" />
                <span>{srv.name + ' · 工作区'}</span>
              </span>
            }
            meta={srv.url + ' · ' + srv.toolCount + ' 个工具'}
          >
            <Button
              variant="outline"
              aria-pressed={srv.enabled}
              disabled={toggleWsMcp.isPending}
              onClick={() =>
                toggleWsMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })
              }
            >
              {srv.enabled ? '已启用' : '已停用'}
            </Button>
          </Row>
        ))}
        {personalServers.map((srv) => (
          <Row
            key={srv.id}
            title={
              <span className="inline-flex items-center gap-2">
                <Wrench aria-hidden="true" />
                <span>{srv.name}</span>
              </span>
            }
            meta={(srv.url ?? '本地命令') + ' · ' + srv.transport.toUpperCase()}
          >
            <Button
              variant="outline"
              aria-pressed={srv.enabled}
              disabled={toggleMcp.isPending}
              onClick={() => toggleMcp.mutate({ id: srv.id, enabled: !srv.enabled, revision: srv.revision })}
            >
              {srv.enabled ? '已启用' : '已停用'}
            </Button>
            <Button disabled={removePending} onClick={() => onRequestRemove({ id: srv.id, name: srv.name })}>
              删除
            </Button>
          </Row>
        ))}
      </CardList>
    </Block>
  )
}

function renderBotEnvMcpBindings(
  activeBotEnv: Environment,
  environments: Environment[],
  personalServers: McpServer[],
  hydratedEnvByServer: Map<string, string[]>,
  mcpConnsPending: boolean,
  mcpConnsError: boolean,
  bindEnvMcp: MutationLike<{ serverId: string; environmentIds: string[] }>,
) {
  const wsEnvIds = new Set(environments.map((e) => e.id))
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        当前环境：{activeBotEnv.name} · 勾选分配给此 Bot 环境的个人 MCP
      </p>
      {mcpConnsPending ? (
        <p role="status" className="text-xs text-muted-foreground">
          正在读取环境绑定…
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {personalServers.map((srv) => {
            const rawEnvIds = hydratedEnvByServer.get(srv.id)
            const ready = rawEnvIds !== undefined && !mcpConnsError
            const wsBoundIds = (rawEnvIds ?? []).filter((id) => wsEnvIds.has(id))
            const bound = wsBoundIds.includes(activeBotEnv.id)
            const nextIds = bound
              ? wsBoundIds.filter((id) => id !== activeBotEnv.id)
              : [...wsBoundIds, activeBotEnv.id]
            return (
              <Button
                key={srv.id}
                variant="outline"
                aria-pressed={bound}
                disabled={!ready || bindEnvMcp.isPending}
                onClick={() => bindEnvMcp.mutate({ serverId: srv.id, environmentIds: nextIds })}
              >
                {srv.name + ' · ' + (bound ? '已分配' : '未分配')}
              </Button>
            )
          })}
          {!personalServers.length && (
            <span className="text-xs text-muted-foreground">请先添加个人 MCP 服务器</span>
          )}
        </div>
      )}
    </div>
  )
}

export function renderBotMcpInstructions(
  bots: Bot[],
  activeBot: Bot,
  activeBotEnv: Environment | undefined,
  environments: Environment[],
  personalServers: McpServer[],
  hydratedEnvByServer: Map<string, string[]>,
  mcpConnsPending: boolean,
  mcpConnsError: boolean,
  bindEnvMcp: MutationLike<{ serverId: string; environmentIds: string[] }>,
  currentInstructions: string,
  saveInst: MutationLike<string>,
  onSelectBot: (id: string) => void,
  onInstructionsChange: (value: string) => void,
) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">按 Bot 分配 MCP 与专属指令</h2>
        <Picker
          label="选择 Bot"
          value={activeBot.id}
          items={bots.map((b) => ({ id: b.id, label: b.name }))}
          change={onSelectBot}
        >
          <span className="truncate">{activeBot.name}</span>
          <ChevronDown />
        </Picker>
      </div>
      {activeBotEnv ? (
        renderBotEnvMcpBindings(
          activeBotEnv,
          environments,
          personalServers,
          hydratedEnvByServer,
          mcpConnsPending,
          mcpConnsError,
          bindEnvMcp,
        )
      ) : (
        <p className="text-xs text-muted-foreground">该 Bot 尚未绑定云端环境，绑定环境后可按环境分配 MCP</p>
      )}
      <form
        className="flex flex-col gap-2 pt-2 border-t"
        onSubmit={(event) => {
          event.preventDefault()
          if (!saveInst.isPending) saveInst.mutate(currentInstructions)
        }}
      >
        <Field label="Bot 专属指令">
          <Input
            name="botInstructions"
            maxLength={2000}
            placeholder="例如：优先使用已启用的安全审计技能与代码检查规范"
            value={currentInstructions}
            onChange={(e) => onInstructionsChange(e.currentTarget.value)}
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="outline" disabled={saveInst.isPending}>
            保存指令
          </Button>
        </div>
      </form>
    </div>
  )
}
